"""Contract v5 integration tests against a running backend + PostGIS + GraphHopper + Martin.
    RAINROUTE_API=http://localhost:8020 backend/.venv/bin/python -m pytest tests/test_geo.py"""
import gzip
import os

import httpx
import psycopg
import pytest

BASE = os.getenv("RAINROUTE_API", "http://localhost:8020")
API, TILES = BASE + "/api/v1", os.getenv("RAINROUTE_TILES", "http://localhost:3010")
DB = os.getenv("DATABASE_URL", "postgresql://rainroute:rainroute-dev@127.0.0.1:55432/rainroute")
H = httpx.Client(timeout=60)
SN = ({"lat": 13.0725, "lng": 77.5800}, {"lat": 13.0620, "lng": 77.5930})          # car route uses Sahakar Nagar railway underpass
MG = ({"lat": 12.9767, "lng": 77.5713}, {"lat": 12.9719, "lng": 77.6412})          # Majestic -> Indiranagar


@pytest.fixture(scope="module")
def pg():
    with psycopg.connect(DB, autocommit=True) as c:
        yield c


def sim(events, trip=MG, **k):
    r = H.post(f"{API}/sim/run", json={"start": trip[0], "end": trip[1], "events": events, **k})
    assert r.status_code == 200, r.text
    return r.json()


# ---- road graph ----
def test_graph_is_connected_and_directed(pg):
    assert pg.execute("SELECT count(*) FROM road_segments WHERE length_m <= 0 OR NOT ST_IsValid(geometry)").fetchone()[0] == 0
    # endpoints really sit on their nodes, so segments sharing a node are topologically joined
    assert pg.execute("""SELECT count(*) FROM road_segments r JOIN road_nodes a ON a.node_id=r.from_node JOIN road_nodes b ON b.node_id=r.to_node
        WHERE ST_DistanceSphere(ST_StartPoint(r.geometry),a.geometry)>0.1 OR ST_DistanceSphere(ST_EndPoint(r.geometry),b.geometry)>0.1""").fetchone()[0] == 0
    assert pg.execute("SELECT count(*) FROM road_segments WHERE oneway AND car_forward AND car_backward").fetchone()[0] == 0
    one = pg.execute("SELECT segment_id FROM road_segments WHERE oneway AND car_forward LIMIT 1").fetchone()[0]
    assert [r[0] for r in pg.execute("SELECT edge_id FROM directed_edges WHERE segment_id=%s AND car", (one,))] == [one + ":f"]


def test_source_provenance(pg):
    s = {x["source_id"]: x for x in H.get(f"{API}/geo/status").json()["sources"]}
    assert s["osm"]["license"] == "ODbL-1.0" and s["osm"]["snapshot_at"]
    assert pg.execute("SELECT count(*) FROM flood_incidents WHERE source_url IS NULL AND verification_status='source_cited'").fetchone()[0] == 0


def test_spatial_queries_use_index(pg):
    plan = "\n".join(r[0] for r in pg.execute("EXPLAIN ANALYZE SELECT count(*) FROM road_segments WHERE geometry && ST_MakeEnvelope(77.59,12.97,77.60,12.98,4326)"))
    assert "idx_roads_geom" in plan, plan
    plan = "\n".join(r[0] for r in pg.execute("EXPLAIN ANALYZE SELECT * FROM road_segments WHERE ST_DWithin(geometry::geography, ST_SetSRID(ST_MakePoint(77.6,12.97),4326)::geography, 100)"))
    assert "idx_roads_geog" in plan, plan


def test_features_bbox(pg):
    d = H.get(f"{API}/geo/features", params={"bbox": "77.58,12.96,77.60,12.98", "layers": "underpasses,incidents"}).json()
    assert "reports" not in d
    ids = {f["id"] for f in d["underpasses"]["features"]}
    want = {r[0] for r in pg.execute("SELECT underpass_id FROM underpasses WHERE ST_Intersects(geometry, ST_MakeEnvelope(77.58,12.96,77.60,12.98,4326))")}
    assert ids == want and "kr-circle-underpass" in ids
    assert H.get(f"{API}/geo/features", params={"bbox": "1,2,3"}).status_code == 422


def test_history_never_sets_current_status():
    d = H.get(f"{API}/geo/underpasses/kr-circle-underpass").json()
    assert d["historically_vulnerable"] is True and d["current_status"] == "unknown" and d["link_status"] == "exact" and len(d["edges"]) == 1
    o = H.get(f"{API}/geo/underpasses/osm-w133763758").json()
    assert o["historically_vulnerable"] is None
    assert H.get(f"{API}/geo/underpasses/lingarajapuram-underpass").json()["edges"] == []


def test_segment_detail():
    sid = H.get(f"{API}/geo/underpasses/kr-circle-underpass").json()["edges"][0]["segment_id"]
    d = H.get(f"{API}/geo/segments/{sid}", params={"rain_mm": 60}).json()
    a = d["assessment"]
    assert a["data_kind"] == "simulated" and a["hazard"] > 0.3 and a["confidence"] in ("medium", "high")
    assert a["susceptibility"]["components"][0]["ref"] == "kr-circle-underpass" and d["osm_url"].endswith(str(d["osm_way_id"]))
    assert H.get(f"{API}/geo/segments/nope").status_code == 404


def test_search():
    q = lambda s: H.get(f"{API}/geo/search", params={"q": s}).json()["results"]
    assert q("koramangala")[0]["category"] == "locality"
    assert any(r["id"] == "tagore-circle-underpass" for r in q("tagore circle"))
    assert q("zzzzqqqq") == []


@pytest.mark.parametrize("t", ["mvt_roads/14/11723/7598", "mvt_water/13/5861/3799", "basemap/14/11723/7598", "terrain/12/2930/1899"])
def test_tiles(t):
    r = H.get(f"{TILES}/{t}")
    assert r.status_code == 200 and len(r.content) > 1000


# ---- navigation ----
@pytest.mark.parametrize("profile", ["foot", "car"])
def test_route_maps_to_real_edges(profile, pg):
    d = H.post(f"{API}/nav/route", json={"start": MG[0], "end": MG[1], "profile": profile}).json()
    best = d["routes"][0]
    assert d["recommended_id"] == best["id"] and best["match_quality"]["matched_fraction"] > 0.99
    ids = [e["segment_id"] for e in best["edges"]]
    assert pg.execute("SELECT count(*) FROM road_segments WHERE segment_id = ANY(%s)", (ids,)).fetchone()[0] == len(set(ids))
    # consecutive edges share a node and respect direction
    ends = {r[0]: (r[1], r[2]) for r in pg.execute("SELECT edge_id, source, target FROM directed_edges WHERE edge_id = ANY(%s)", ([e["edge_id"] for e in best["edges"]],))}
    chain = [ends[e["edge_id"]] for e in best["edges"] if e["edge_id"] in ends]
    assert len(chain) / len(ids) > 0.98, "route uses edges whose direction PostGIS says is not allowed"
    joined = sum(a[1] == b[0] for a, b in zip(chain, chain[1:]))
    assert joined / max(1, len(chain) - 1) > 0.98
    assert best["generalized_cost"] == pytest.approx(best["duration_s"] + best["risk_penalty_s"], abs=0.2)


def test_outside_area_rejected():
    assert H.post(f"{API}/nav/route", json={"start": {"lat": 28.6, "lng": 77.2}, "end": MG[1]}).status_code == 422


# ---- simulation ----
def test_underpass_closure_reroutes_on_exact_edges():
    d = sim([{"type": "underpass_blocked", "underpass_id": "sahakar-nagar-railway-underpass"}], SN)
    assert d["decision"] == "rerouted" and d["baseline_under_scenario"]["blocked"]
    closed = set(d["blocked_edge_ids"])
    assert closed and closed & {e["segment_id"] for e in d["baseline"]["edges"]}
    for r in [d["simulated"], *d["alternatives"]]:
        assert not closed & {e["segment_id"] for e in r["edges"]}


def test_closure_elsewhere_changes_nothing_and_says_why():
    d = sim([{"type": "underpass_blocked", "underpass_id": "tagore-circle-underpass"}], SN)
    assert d["decision"] == "unchanged" and d["simulated"]["id"] == d["baseline"]["id"]
    assert "NO_CHANGE" in d["reason_codes"] and "not on this route" in d["explanation"]["summary"]


def test_unresolved_underpass_is_refused():
    d = sim([{"type": "underpass_blocked", "underpass_id": "lingarajapuram-underpass"}])
    assert d["resolved_events"][0]["status"] == "rejected" and d["blocked_edge_ids"] == [] and not d["route_changed"]


def test_rain_raises_hazard_but_never_closes():
    d = sim([{"type": "heavy_rainfall", "mm_per_h": 60, "duration_h": 3}])
    assert d["blocked_edge_ids"] == [] and d["affected_summary"]["total"] > 100
    assert d["baseline_under_scenario"]["risk_exposure"]["max_hazard"] > (d["baseline"]["risk_exposure"]["max_hazard"] or 0)


def test_rain_area_is_local():
    d = sim([{"type": "heavy_rainfall", "mm_per_h": 60, "duration_h": 3, "area": {"lat": 12.9767, "lng": 77.5713, "radius_m": 1000}}])
    from math import cos, hypot, radians
    for f in d["affected_edges"]["features"]:
        c = f["geometry"]["coordinates"]
        near = min(hypot((x - 77.5713) * 111320 * cos(radians(12.97)), (y - 12.9767) * 110574) for x, y in c)
        assert near < 1100


def test_deterministic_and_real_state_untouched(pg):
    ev = [{"type": "heavy_rainfall", "mm_per_h": 50, "duration_h": 3}, {"type": "drainage_failure", "on_route": True, "radius_m": 1500},
          {"type": "community_report", "fraction_on_route": 0.5, "category": "flooding", "severity": "high", "corroborated": True}]
    n = H.get(f"{API}/reports").json()["total"]
    h0 = H.get(f"{API}/sim/state-hash").json()
    a, b = sim(ev), sim(ev)
    for x in (a, b):
        assert x["state_hash_before"] == x["state_hash_after"] == h0["hash"]
        x.pop("created_at")
        x["data_quality_notes"] = []          # live vs cached forecast wording may differ between calls
    assert a == b
    assert H.get(f"{API}/sim/state-hash").json() == h0 and H.get(f"{API}/reports").json()["total"] == n
    assert pg.execute("SELECT count(*) FROM community_reports WHERE report_id LIKE 'sim-%'").fetchone()[0] == 0
    assert H.get(f"{API}/sim/runs/{a['run_id']}").json()["decision"] == a["decision"]


def test_source_outage_is_unknown():
    d = sim([{"type": "data_source_unavailable", "sources": ["weather"]}])
    assert d["baseline_under_scenario"]["risk_exposure"]["max_hazard"] is None
    assert d["baseline_under_scenario"]["risk_exposure"]["unknown_m"] > 0


@pytest.mark.parametrize("ev", [[], [{"type": "nope"}], [{"type": "heavy_rainfall", "mm_per_h": -1, "duration_h": 1}], [{"type": "road_waterlogging"}],
                                [{"type": "drainage_failure", "radius_m": 500}], [{"type": "community_report"}]])
def test_bad_events_rejected(ev):
    assert H.post(f"{API}/sim/run", json={"start": MG[0], "end": MG[1], "events": ev}).status_code == 422


def test_sse_announces_changed_feature():
    with httpx.stream("GET", f"{API}/events", timeout=10) as r:
        it = r.iter_lines()
        assert any("hello" in next(it) for _ in range(4))
        rid = H.post(f"{API}/reports", json={"category": "waterlogging", "severity": "low", "latitude": 12.90, "longitude": 77.50, "description": "sse test"}).json()["id"]
        for line in it:
            if rid in line:
                break
        assert '"layer": "reports"' in line
    H.post(f"{API}/demo/reset")

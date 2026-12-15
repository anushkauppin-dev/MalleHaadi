"""v3 tests: underpass status, evidence coverage, simulation rules, OSRM steps, client_id privacy, change payloads."""
from datetime import datetime, timedelta, timezone

from app.schemas import (ApiStatus, Evidence, EvaluatedRoute, EvaluationResponse, ExposureSummary, LatLng, Report,
                         ReportCreate, RouteWeather, Segment, SegmentWeather, UnderpassRecord, Weather, WeatherCurrent,
                         WeatherSample, Coord, Coverage, EvidenceSummary)
from app.services import coverage, decision, journeys, simulation, steps, underpasses
from app.services.geo import iso

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)
LAT, LNG = 13.0, 77.58
SEG = [[LAT, LNG - 0.0025], [LAT, LNG + 0.0025]]


def rep(i, cat="underpass_obstruction", sev="high", mins=10, obs="hazard", status="UNVERIFIED", sha=None, dup=None, dlat=0.0):
    return Report(id=i, category=cat, severity=sev, latitude=LAT + dlat, longitude=LNG, description="", created_at=iso(NOW - timedelta(minutes=mins)),
                  source="community", observation=obs, status=status, image_sha256=sha, duplicate_of=dup)


UG = UnderpassRecord(id="u1", name="Test underpass", type="road_underpass", latitude=LAT, longitude=LNG, area="X",
                     coordinate_quality="approximate_landmark",
                     historical={"period": "p", "hazard_type": "underpass_flooding", "description": "d", "source_name": "s", "confidence_note": "n"},
                     last_updated="2026-12-15")


def status_of(reports):
    near = underpasses.nearby_reports(UG, reports, NOW)
    return underpasses.derive_status(near, NOW)[0]


# ---------- underpass status ----------
def test_underpass_unknown_without_reports_and_history_never_changes_it():
    s, text, acc = underpasses.derive_status([], NOW)
    assert s == "unknown" and "Historically vulnerable does not mean flooded now" in text and acc == "unverified"


def test_underpass_reported_vs_verified_blocked():
    assert status_of([rep("a")]) == "reported_obstructed"
    assert status_of([rep("a", status="COMMUNITY_CORROBORATED")]) == "verified_blocked"
    assert status_of([rep("a", sha="1"), rep("b", sha="2")]) == "verified_blocked"
    assert status_of([rep("a", sha="1"), rep("b", sha="1", dup="a")]) == "reported_obstructed"


def test_underpass_possible_waterlogging_and_clear():
    assert status_of([rep("a", "waterlogging", "medium")]) == "possible_waterlogging"
    assert status_of([rep("p", "other", "low", obs="passable")]) == "recent_clear_observation"
    assert status_of([rep("p", "other", "low", obs="passable"), rep("a", "waterlogging", "medium")]) == "possible_waterlogging"


def test_underpass_ignores_stale_and_far_reports_and_affects_eligibility():
    assert status_of([rep("a", mins=13 * 60, status="EXPIRED")]) == "unknown"
    assert status_of([rep("a", dlat=0.001)]) == "unknown"         # ~111 m away
    assert underpasses.affects("verified_blocked") == "BLOCKED" and underpasses.affects("reported_obstructed") == "UNCERTAIN"
    assert underpasses.affects("possible_waterlogging") is None


def test_underpass_blocks_segment_via_decision_engine():
    u = underpasses.build(UG, [rep("a", status="COMMUNITY_CORROBORATED")], NOW)
    ru = underpasses.on_route([u], SEG)[0]
    assert ru.affects_eligibility and ru.distance_to_route_m < 1
    status, expl = decision.apply_underpass("UNKNOWN", "UNKNOWN: x", [], ru, u)
    assert status == "BLOCKED"
    assert decision.apply_underpass("CLEAR", "x", [], underpasses.on_route([underpasses.build(UG, [rep("a")], NOW)], SEG)[0],
                                    underpasses.build(UG, [rep("a")], NOW))[0] == "UNCERTAIN"


# ---------- evidence coverage ----------
def _ev(ref, effect, freshness="fresh", status="UNVERIFIED", age=10.0):
    return Evidence(type="ground_report", ref_id=ref, title=ref, kind="current_report", effect=effect, status=status,
                    freshness=freshness, age_minutes=age, source="community", location_quality="q", detail="")


def _seg(i, evid):
    return Segment(id=f"s{i}", index=i, start_distance_m=i * 500, end_distance_m=i * 500 + 500, length_m=500,
                   coordinates=[[LAT, LNG + i * 0.005], [LAT, LNG + i * 0.005 + 0.0045]], eta="x", status="UNKNOWN",
                   explanation="", evidence=evid)


def _rw(n_with, n_total):
    samples = [WeatherSample(id=f"w{i}", index=i, distance_along_m=0, eta="x", point=Coord(lat=0, lng=0), requested=Coord(lat=0, lng=0),
                             expected=SegmentWeather(sample_id=f"w{i}", precipitation_mm=0.0 if i < n_with else None)) for i in range(n_total)]
    return RouteWeather(is_live=True, fetched_at=iso(NOW - timedelta(minutes=4)), samples=samples, grid_groups=[],
                        exposure=ExposureSummary(level="none"), api_status=ApiStatus(ok=True))


def test_evidence_coverage_fractions():
    segs = [_seg(0, [_ev("p1", "supports_clear")]), _seg(1, [_ev("h1", "raises_concern", status="COMMUNITY_CORROBORATED"), _ev("p2", "supports_clear")]),
            _seg(2, []), _seg(3, [_ev("old", "ignored_stale", "stale", age=900)])]
    cov = coverage.compute(segs, _rw(3, 4), {}, 0.25, [(LAT, LNG + 0.0045 * 0.5)], [], NOW)
    assert cov.weather.fraction == 0.75 and cov.weather.freshness_minutes == 4.0 and cov.weather.samples_with_data == 3
    assert cov.ground_observation.fraction == 0.25 and cov.ground_observation.fresh_observation_count == 3
    assert cov.unobserved.segment_indices == [2, 3] and cov.unobserved.fraction == 0.5 and cov.unobserved.length_m == 1000
    assert cov.conflicts.count == 1 and cov.conflicts.segment_indices == [1]
    assert cov.freshness.fresh_count == 3 and cov.freshness.stale_count == 1 and cov.freshness.newest_age_minutes == 10.0
    assert cov.verification.corroborated == 1 and cov.verification.unverified == 2
    assert cov.historical.fraction == 0.25 and cov.historical.records_nearby == 1 and cov.historical.underpasses_nearby == 0


def test_evidence_coverage_weather_null_when_no_samples():
    cov = coverage.compute([_seg(0, [])], _rw(0, 0), {}, 0.0, [], [], NOW)
    assert cov.weather.fraction is None and cov.historical.fraction == 0.0


# ---------- simulation rules (same engine) ----------
def sim_status(stype, params=None, rain=None):
    reports = simulation.reports_for(stype, params or {}, LAT, LNG, NOW)
    sw = SegmentWeather(sample_id="s", precipitation_mm=rain, exposure="heavy" if rain else "unknown")
    return decision.decide_segment(SEG, reports, [], sw if rain else None, NOW)[0], reports


def test_sim_rain_never_blocks():
    status, _ = sim_status("rain_increase" if False else "conflicting_reports", rain=None)
    assert status == "UNCERTAIN"
    st, _, _ = decision.decide_segment(SEG, [], [], SegmentWeather(sample_id="s", precipitation_mm=250.0, exposure="heavy"), NOW)
    assert st == "UNKNOWN"


def test_sim_segment_unavailable_blocks_and_unverified_is_uncertain():
    assert sim_status("segment_unavailable")[0] == "BLOCKED"
    assert sim_status("unverified_report", {"category": "waterlogging", "severity": "high"})[0] == "UNCERTAIN"
    assert sim_status("unverified_report")[0] == "UNCERTAIN"


def test_sim_multiple_independent_blocks():
    st, reps = sim_status("multiple_independent_reports", {"count": 3})
    assert st == "BLOCKED" and len({r.image_sha256 for r in reps}) == 3 and all(r.source == "simulation" for r in reps)


def test_sim_scenario_validation():
    r = _resp()
    for bad in ([], [{"type": "rain_increase", "params": {}}], [{"type": "nope", "params": {}}],
                [{"type": "multiple_independent_reports", "params": {"route_id": "r1", "segment_index": 0, "count": 9}}],
                [{"type": "segment_unavailable", "params": {"route_id": "zz", "segment_index": 0}}],
                [{"type": "rain_increase", "params": {"precipitation_mm_per_h": 5}}] * 7):
        try:
            simulation.build(bad, r, NOW)
            assert False, bad
        except simulation.SimError:
            pass
    extra, rain, applied = simulation.build([{"type": "rain_increase", "params": {"precipitation_mm_per_h": 12, "probability_pct": 90}},
                                             {"type": "segment_unavailable", "params": {"route_id": "r1", "segment_index": 0}}], r, NOW)
    assert rain == {"mm": 12.0, "prob": 90.0} and len(extra) == 1 and len(applied) == 2


# ---------- OSRM steps ----------
OSRM = {"legs": [{"steps": [
    {"distance": 100.0, "name": "Doddaballapur Road", "maneuver": {"type": "depart", "bearing_after": 90, "location": [77.5681, 13.1337]}},
    {"distance": 250.5, "name": "Doddaballapur Road", "maneuver": {"type": "turn", "modifier": "left", "location": [77.569, 13.1338]}},
    {"distance": 50.0, "name": "", "maneuver": {"type": "roundabout", "modifier": "right", "exit": 2, "location": [77.57, 13.134]}},
    {"distance": 0.0, "name": "", "maneuver": {"type": "arrive", "modifier": "left", "location": [77.58, 13.14]}}]}]}


def test_osrm_steps_conversion():
    st = steps.osrm_steps(OSRM)
    assert [s.maneuver for s in st] == ["depart", "turn", "roundabout", "arrive"]
    assert st[0].instruction == "Head east on Doddaballapur Road"
    assert st[1].instruction == "Turn left onto Doddaballapur Road" and st[1].modifier == "left"
    assert st[2].instruction == "Enter the roundabout and take exit 2"
    assert st[3].instruction == "Arrive at your destination, on the left"
    assert [s.start_distance_m for s in st] == [0.0, 100.0, 350.5, 400.5]
    assert st[1].location == [13.1338, 77.569] and st[1].duration_s == round(250.5 / 1.25, 1)


def test_step_segment_index_mapping():
    from app.services.segmentation import build_segments
    coords = [[LAT, 77.58 + i * 0.001] for i in range(0, 25)]
    segs = build_segments(coords, 1000, NOW)
    st = steps.osrm_steps({"legs": [{"steps": [{"distance": 1, "name": "a", "maneuver": {"type": "turn", "modifier": "left", "location": [77.58, LAT]}},
                                              {"distance": 1, "name": "a", "maneuver": {"type": "arrive", "location": [77.58 + 0.024, LAT]}}]}]})
    steps.assign_segment_indices(st, segs)
    assert st[0].segment_index == 0 and st[1].segment_index == segs[-1].index


# ---------- categories + client_id ----------
def test_road_obstruction_alias_and_client_id_never_serialised():
    b = ReportCreate(category="road_obstruction", latitude=LAT, longitude=LNG, client_id="abcdef0123456789")
    assert b.category == "blocked_pedestrian_path"
    r = Report(id="x", category="road_obstruction", severity="low", latitude=LAT, longitude=LNG, description="", created_at="x",
               source="community", client_id="abcdef0123456789")
    assert r.category == "blocked_pedestrian_path" and r.client_id == "abcdef0123456789"
    assert "client_id" not in r.model_dump() and "abcdef" not in r.model_dump_json()


def test_client_id_filter_only_returns_own_reports():
    from app.models import store
    from app.services import community
    store.reports.clear()
    store.reports["a"] = Report(id="a", category="other", severity="low", latitude=LAT, longitude=LNG, description="", created_at=iso(NOW),
                                source="community", client_id="mine-mine-mine-mine")
    store.reports["b"] = Report(id="b", category="other", severity="low", latitude=LAT, longitude=LNG, description="", created_at=iso(NOW),
                                source="community", client_id="someone-else-1234567")
    items, total = community.query(NOW, client_id="mine-mine-mine-mine")
    assert [r.id for r in items] == ["a"] and total == 1
    store.reports.clear()


# ---------- reassessment payloads ----------
def _route(rid, label, status, rec, dist=1000, dur=800):
    rw = _rw(0, 0)
    return EvaluatedRoute(id=rid, label=label, distance_m=dist, duration_s=dur, coordinates=[], source="osrm", status=status, recommended=rec,
                          reasons=[], evidence_freshness="", segments=[_seg(0, [])], route_weather=rw,
                          coverage=Coverage(covered_fraction=0, policy=""),
                          evidence_summary=EvidenceSummary(fresh_reports=0, stale_reports=0, historical_hotspots=0, unverified_reports=0, corroborated_reports=0))


def _resp(routes=None, rec=None):
    routes = routes or [_route("r1", "Route A", "CLEAR", True)]
    w = Weather(source="open-meteo", is_live=True, fetched_at="x", latitude=0, longitude=0, current=WeatherCurrent(summary="s"), forecast_hourly=[], rain_level="none")
    return EvaluationResponse(journey_id="j", evaluated_at="x", departure_time="x", start=LatLng(lat=LAT, lng=LNG), end=LatLng(lat=LAT, lng=LNG),
                              provider="osrm", routes=routes, recommended_route_id=rec, no_safe_recommendation=rec is None,
                              recommendation_summary="", weather=w)


def test_changes_and_reroute_suggestion():
    old = _resp([_route("a", "Route A", "CLEAR", True, 1000, 800), _route("b", "Route B", "CLEAR", False, 1400, 1100)], "a")
    new = _resp([_route("a", "Route A", "BLOCKED", False, 1000, 800), _route("b", "Route B", "CLEAR", True, 1400, 1100)], "b")
    rpt = rep("x", "fallen_tree", "high")
    changes, sug = journeys.build_changes(old, new, ["a"], rpt)
    assert len(changes) == 1 and changes[0]["previous_status"] == "CLEAR" and changes[0]["status"] == "BLOCKED"
    assert changes[0]["previous_recommended"] and not changes[0]["recommended"] and changes[0]["report_id"] == "x"
    assert sug["from_route_id"] == "a" and sug["to_route_id"] == "b" and sug["extra_distance_m"] == 400 and sug["extra_duration_s"] == 300
    none_old = _resp([_route("a", "Route A", "CLEAR", True)], "a")
    none_new = _resp([_route("a", "Route A", "UNCERTAIN", False)], None)
    assert journeys.build_changes(none_old, none_new, ["a"], None)[1] is None


def test_reports_newest_first_on_same_second_ties():
    from app.models import store
    from app.services import community
    store.reports.clear()
    for i in ("a", "b", "c"):
        store.reports[i] = Report(id=i, category="other", severity="low", latitude=LAT, longitude=LNG, description="",
                                  created_at=iso(NOW), source="community", client_id="tie-client-1234567")
    store.reports["old"] = Report(id="old", category="other", severity="low", latitude=LAT, longitude=LNG, description="",
                                  created_at=iso(NOW - timedelta(seconds=5)), source="community", client_id="tie-client-1234567")
    assert [r.id for r in community.query(NOW)[0]] == ["c", "b", "a", "old"]
    assert [r.id for r in community.query(NOW, client_id="tie-client-1234567")[0]] == ["c", "b", "a", "old"]
    store.reports.clear()

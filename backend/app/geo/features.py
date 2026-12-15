"""Read queries for map features, search and single-feature detail. Viewport queries only; large layers come from Martin tiles."""
import json

from ..services import underpasses as ug
from ..services.geo import iso, utcnow
from . import db, graphhopper as gh, nav, rainfall, risk

LIMIT = 2000


def _fc(rows):
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "id": r["id"], "geometry": json.loads(r.pop("g")), "properties": r} for r in rows]}


async def status() -> dict:
    out = {"ok": False, "postgis": {"ok": False}, "graphhopper": {"ok": False}, "sources": [], "baseline_version": None, "susceptibility_model": None}
    try:
        r = await db.one("""SELECT (SELECT count(*) FROM road_segments) segments, (SELECT count(*) FROM underpasses) underpasses, (SELECT count(*) FROM flood_incidents) incidents,
            (SELECT model_version FROM road_susceptibility LIMIT 1) m""")
        out["susceptibility_model"] = r.pop("m")
        out["postgis"] = {"ok": r["segments"] > 0, **r}
        out["sources"] = [s | {"snapshot_at": s["snapshot_at"] and iso(s["snapshot_at"]), "ingested_at": iso(s["ingested_at"])} for s in
                          await db.rows("SELECT source_id,name,organisation,license,source_url,snapshot_at,ingested_at,meta FROM data_sources ORDER BY source_id")]
        out["baseline_version"] = await nav.baseline_version()
    except Exception as e:  # noqa: status must always answer
        out["postgis"]["error"] = f"{type(e).__name__}: {e}"[:200]
    try:
        i = await gh.info()
        out["graphhopper"] = {"ok": True, "version": i["version"], "profiles": [p["name"] for p in i["profiles"]]}
    except db.GeoUnavailable as e:
        out["graphhopper"]["error"] = str(e)
    out["ok"] = out["postgis"]["ok"] and out["graphhopper"]["ok"]
    return out


def _near(lat, lng, reports):
    from ..services.geo import haversine_m
    return sorted((r | {"distance_m": round(haversine_m(lat, lng, r["lat"], r["lng"]), 1)} for r in reports if haversine_m(lat, lng, r["lat"], r["lng"]) <= 60), key=lambda r: r["distance_m"])


def _status_for(lat, lng):
    """Current status comes only from recent reports near the point: never from history or weather."""
    from types import SimpleNamespace as NS
    from ..services import community
    now = utcnow()
    near = ug.nearby_reports(NS(latitude=lat, longitude=lng), community.refresh_all(now), now)
    st, text, _ = ug.derive_status(near, now)
    return st, text, near, now


async def features(w, s, e, n, layers) -> dict:
    out, trunc = {}, {}
    box = (w, s, e, n, LIMIT + 1)
    if "underpasses" in layers:
        rows = await db.rows("""SELECT underpass_id AS id, name, record_kind, historically_vulnerable, link_status, ST_AsGeoJSON(geometry,6) g, ST_Y(geometry) la, ST_X(geometry) lo
            FROM underpasses WHERE geometry && ST_MakeEnvelope(%s,%s,%s,%s,4326) ORDER BY record_kind, underpass_id LIMIT %s""", box)
        trunc["underpasses"] = len(rows) > LIMIT
        for r in rows:
            r["current_status"] = _status_for(r.pop("la"), r.pop("lo"))[0]
            r["data_kind"] = "historical" if r["record_kind"] == "documented" else "mapped"
        out["underpasses"] = _fc(rows[:LIMIT])
    if "incidents" in layers:
        rows = await db.rows("""SELECT incident_id AS id, name, area, category, event_period, source_org, source_year, coordinate_quality, verification_status, 'historical' AS data_kind, ST_AsGeoJSON(geometry,6) g
            FROM flood_incidents WHERE geometry && ST_MakeEnvelope(%s,%s,%s,%s,4326) ORDER BY incident_id LIMIT %s""", box)
        trunc["incidents"] = len(rows) > LIMIT
        out["incidents"] = _fc(rows[:LIMIT])
    if "reports" in layers:
        from ..services import community
        now = utcnow()
        rs = [nav.report_dict(r, now) for r in community.refresh_all(now) if w <= r.longitude <= e and s <= r.latitude <= n]
        trunc["reports"] = len(rs) > LIMIT
        out["reports"] = {"type": "FeatureCollection", "features": [{"type": "Feature", "id": r["id"], "geometry": {"type": "Point", "coordinates": [r["lng"], r["lat"]]},
                          "properties": {k: r[k] for k in ("id", "category", "severity", "status", "observation", "source", "observed_at", "freshness")} | {"data_kind": "observed"}} for r in rs[:LIMIT]]}
    return out | {"truncated": trunc}


async def incident(iid):
    r = await db.one("SELECT *, ST_AsGeoJSON(geometry,6) g FROM flood_incidents WHERE incident_id=%s", (iid,))
    if r:
        r["id"], r["geometry"], r["data_kind"] = r.pop("incident_id"), json.loads(r.pop("g")), "historical"
        r.pop("raw")
        r["disclaimer"] = "A past event near an approximate location. It does not mean the place is flooded now."
    return r


async def underpass(uid):
    r = await db.one("SELECT *, ST_AsGeoJSON(geometry,6) g, ST_Y(geometry) la, ST_X(geometry) lo FROM underpasses WHERE underpass_id=%s", (uid,))
    if not r:
        return None
    r["id"], r["geometry"] = r.pop("underpass_id"), json.loads(r.pop("g"))
    edges = await db.rows("""SELECT r.segment_id, r.osm_way_id, r.name, r.road_class, round(r.length_m::numeric,1)::float length_m, e.link_method, round(e.distance_m::numeric)::float distance_m, ST_AsGeoJSON(r.geometry,6) g
        FROM underpass_edges e JOIN road_segments r USING (segment_id) WHERE e.underpass_id=%s ORDER BY r.segment_id""", (uid,))
    for e in edges:
        e["geometry"] = json.loads(e.pop("g"))
    st, text, near, now = _status_for(r.pop("la"), r.pop("lo"))
    if not near:
        text = "No recent reports. Current condition is unknown."
    return r | {"edges": edges, "current_status": st, "status_basis": text, "data_kind": "historical" if r["record_kind"] == "documented" else "mapped", "nearby_reports": [nav.report_dict(x, now) for x in near]}


async def segment(sid, at, rain_mm=None):
    r = await db.one("""SELECT r.*, ST_AsGeoJSON(r.geometry,7) g, s.score, s.components, s.model_version sm, d.snapshot_at, d.license,
            ST_X(ST_LineInterpolatePoint(r.geometry,0.5)) AS mid_lon, ST_Y(ST_LineInterpolatePoint(r.geometry,0.5)) AS mid_lat
        FROM road_segments r LEFT JOIN road_susceptibility s USING (segment_id) JOIN data_sources d ON d.source_id=r.source_id WHERE segment_id=%s""", (sid,))
    if not r:
        return None
    g = json.loads(r["g"])
    now = utcnow()
    c = await nav.real_conditions(at, now)
    if rain_mm is not None:
        c.rain_events.append({"mm": rain_mm, "hours": 1, "lat": None, "lng": None, "radius_m": None, "index": 0})
    a = nav.assess_edge({"segment_id": sid, "mid_lon": r["mid_lon"], "mid_lat": r["mid_lat"], "susceptibility": r["score"], "components": r["components"], "coordinates": g["coordinates"]}, c)
    ups = await db.rows("SELECT u.underpass_id id, u.name, u.record_kind FROM underpass_edges e JOIN underpasses u USING (underpass_id) WHERE e.segment_id=%s ORDER BY 1", (sid,))
    lvl = risk.exposure_level(a["rain_mm"])
    if a["hazard"] is None:
        ex = "Hazard is unknown: there is no rain forecast for this place and time, and no recent report."
    else:
        why = "; ".join(x["note"] for x in a["components"]) or "no flood record, drain or low point is mapped here"
        ex = f"Hazard index {a['hazard']:.2f} from {lvl} rain ({a['rain_mm']:g} mm/h)" if a["rain_mm"] is not None else f"Hazard index {a['hazard']:.2f} from reports only"
        ex += f". Site evidence: {why}."
        if a["reports"]:
            ex += f" {len(a['reports'])} recent report(s) within {risk.REPORT_MATCH_M:.0f} m."
    return {"segment_id": sid, "osm_way_id": r["osm_way_id"], "osm_url": f"https://www.openstreetmap.org/way/{r['osm_way_id']}", **{k: r[k] for k in ("name", "ref", "road_class", "surface", "is_tunnel", "is_bridge", "layer", "elevation_m", "relative_elevation_m", "tags")},
            "length_m": round(r["length_m"], 1), "access": {k: r[k] for k in ("foot_forward", "foot_backward", "car_forward", "car_backward")}, "geometry": g, "nodes": {"from": r["from_node"], "to": r["to_node"]}, "underpasses": ups,
            "assessment": {"data_kind": "simulated" if a["rain_simulated"] else "forecast",
                           "susceptibility": {"score": a["susceptibility"], "components": a["components"], "model_version": r["sm"]},
                           "exposure": {"level": lvl, "rain_mm_per_h": a["rain_mm"], "factor": a["rain_factor"], "valid_at": iso(a["rain_valid"]) if a["rain_valid"] else None, "fetched_at": iso(c.grid["fetched_at"]) if c.grid["fetched_at"] else None,
                                        "data_kind": "simulated" if a["rain_simulated"] else "forecast"},
                           "reports": [{k: x[k] for k in ("id", "category", "severity", "status", "observation", "observed_at", "distance_m")} | {"weight": risk.report_weight(x)} for x in a["reports"]],
                           "hazard": a["hazard"], "confidence": a["confidence"], "reason_codes": a["reason_codes"], "explanation": ex, "assessed_at": iso(now), "model_version": risk.MODEL_VERSION},
            "provenance": {"source_id": r["source_id"], "snapshot_at": iso(r["snapshot_at"]), "license": r["license"]}}


async def search(q, limit, lat=None, lng=None):
    q = " ".join(q.lower().split())
    rows = await db.rows("""
        WITH all_p AS (
          SELECT place_id id, name, kind, category, rank, geometry, bbox, source_id FROM places
          UNION ALL SELECT underpass_id, name, record_kind, 'underpass', CASE record_kind WHEN 'documented' THEN 85 ELSE 45 END, geometry, NULL, source_id FROM underpasses WHERE name NOT LIKE 'Unnamed%%'
          UNION ALL SELECT incident_id, name, category, 'incident', 60, geometry, NULL, source_id FROM flood_incidents),
        m AS (SELECT *, CASE WHEN lower(name)=%(q)s THEN 3 WHEN lower(name) LIKE %(p)s THEN 2 WHEN lower(name) LIKE %(w)s THEN 1.4 ELSE 0 END
                     + word_similarity(%(q)s, lower(name)) + similarity(%(q)s, lower(name)) + rank/100.0
                     - CASE WHEN %(la)s::float8 IS NULL THEN 0 ELSE least(0.5, ST_DistanceSphere(geometry, ST_SetSRID(ST_MakePoint(%(lo)s::float8,%(la)s::float8),4326))/60000) END AS s
              FROM all_p WHERE lower(name) LIKE %(c)s OR word_similarity(%(q)s, lower(name)) > 0.55)
        SELECT id, name, kind, category, ST_X(geometry) lon, ST_Y(geometry) lat, bbox, source_id FROM m ORDER BY s DESC, id LIMIT %(l)s""",
                         {"q": q, "p": q + "%", "w": "% " + q + "%", "c": "%" + q + "%", "la": lat, "lo": lng, "l": limit})
    return {"results": rows}

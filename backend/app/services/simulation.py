"""What-if simulator. Reuses the REAL decision engine (journeys.assess) with hypothetical evidence.
Never writes to the report store, never broadcasts, never remembers journeys."""
from datetime import datetime, timedelta
from typing import Optional

from .. import config as C
from ..schemas import EvaluationResponse, LatLng, Report
from . import journeys, routing, underpasses
from .geo import iso, utcnow
from .segmentation import point_at

BANNER = "SIMULATION. Not real evidence. Nothing was stored or broadcast."
RULES_NOTE = ("The simulator runs the same decision engine as real evaluations. Simulated reports are fresh, flagged "
              "source=simulation and are never stored or broadcast. rain_increase only changes weather exposure: heavy rain "
              "never makes a segment BLOCKED. segment_unavailable simulates a credible (community-corroborated) critical "
              "obstruction. A single unverified report gives UNCERTAIN; conflicting evidence gives UNCERTAIN; two or more "
              "independent fresh critical reports give BLOCKED.")
TYPES = ["rain_increase", "underpass_obstructed", "unverified_report", "multiple_independent_reports",
         "conflicting_reports", "segment_unavailable"]

SCENARIOS = [
    {"type": "rain_increase", "label": "Heavier rain", "description": "Forces a higher rain forecast along the route. Changes weather exposure only; never blocks a route.",
     "params": [{"name": "precipitation_mm_per_h", "type": "number", "required": True, "default": 10},
                {"name": "probability_pct", "type": "number", "required": False, "default": 90}]},
    {"type": "underpass_obstructed", "label": "Underpass obstructed", "description": "Hypothetical obstruction report at a documented underpass.",
     "params": [{"name": "underpass_id", "type": "underpass_id", "required": True},
                {"name": "credible", "type": "enum", "required": False, "enum": ["true", "false"], "default": "false"}]},
    {"type": "unverified_report", "label": "One unverified photo report", "description": "A single unverified hazard report on a segment.",
     "params": [{"name": "route_id", "type": "route_id", "required": True}, {"name": "segment_index", "type": "segment_index", "required": True},
                {"name": "category", "type": "enum", "required": False, "enum": ["waterlogging", "flooding", "fallen_tree", "damaged_footpath", "blocked_pedestrian_path", "open_manhole", "underpass_obstruction", "other"], "default": "waterlogging"},
                {"name": "severity", "type": "enum", "required": False, "enum": ["low", "medium", "high"], "default": "medium"}]},
    {"type": "multiple_independent_reports", "label": "Multiple independent reports", "description": "2-5 independent fresh critical reports on a segment.",
     "params": [{"name": "route_id", "type": "route_id", "required": True}, {"name": "segment_index", "type": "segment_index", "required": True},
                {"name": "count", "type": "number", "required": True, "default": 2}]},
    {"type": "conflicting_reports", "label": "Conflicting reports", "description": "A hazard report and a passable report on the same segment.",
     "params": [{"name": "route_id", "type": "route_id", "required": True}, {"name": "segment_index", "type": "segment_index", "required": True}]},
    {"type": "segment_unavailable", "label": "Segment unavailable", "description": "Simulates a credible critical obstruction on a segment.",
     "params": [{"name": "route_id", "type": "route_id", "required": True}, {"name": "segment_index", "type": "segment_index", "required": True}]},
]


class SimError(ValueError):
    pass


def _num(params: dict, key: str, lo: float, hi: float, required=True, default=None):
    v = params.get(key, default)
    if v is None:
        if required:
            raise SimError(f"params.{key} is required")
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not (lo <= v <= hi):
        raise SimError(f"params.{key} must be a number between {lo} and {hi}")
    return float(v)


def reports_for(stype: str, params: dict, lat: float, lng: float, now: datetime, start_id: int = 1) -> list[Report]:
    """Pure: hypothetical reports for a location-based scenario (fresh, source=simulation, never stored)."""
    ts = iso(now - timedelta(minutes=1))
    n = [start_id]

    def mk(cat, sev, obs="hazard", status="UNVERIFIED", sha=None, verifies=0):
        rid = f"sim_{n[0]:03d}"
        n[0] += 1
        return Report(id=rid, category=cat, severity=sev, latitude=lat, longitude=lng, description="SIMULATED",
                      created_at=ts, source="simulation", status=status, observation=obs, image_sha256=sha,
                      verify_count=verifies, location_source="seed")

    if stype == "segment_unavailable":
        return [mk("blocked_pedestrian_path", "high", status="COMMUNITY_CORROBORATED", verifies=2)]
    if stype == "unverified_report":
        return [mk(params.get("category") or "waterlogging", params.get("severity") or "medium")]
    if stype == "multiple_independent_reports":
        c = int(params.get("count", 2))
        return [mk("blocked_pedestrian_path", "medium", sha=f"sim_hash_{i}") for i in range(c)]
    if stype == "conflicting_reports":
        return [mk("waterlogging", "medium"), mk("other", "low", obs="passable")]
    if stype == "underpass_obstructed":
        if params.get("credible") in (True, "true"):
            return [mk("underpass_obstruction", "high", status="COMMUNITY_CORROBORATED", verifies=2)]
        return [mk("underpass_obstruction", "high")]
    raise SimError(f"Unknown scenario type: {stype}")


def _segment_ref(params: dict, before: EvaluationResponse):
    rid, idx = params.get("route_id"), params.get("segment_index")
    route = next((r for r in before.routes if r.id == rid), None)
    if route is None:
        raise SimError(f"params.route_id '{rid}' is not one of this journey's routes: {[r.id for r in before.routes]}")
    if isinstance(idx, bool) or not isinstance(idx, int) or not (0 <= idx < len(route.segments)):
        raise SimError(f"params.segment_index must be an integer in 0..{len(route.segments) - 1}")
    seg = route.segments[idx]
    mid = point_at(seg.coordinates, seg.length_m / 2) if len(seg.coordinates) > 1 else seg.coordinates[0]
    return mid


def build(scenarios: list, before: EvaluationResponse, now: datetime):
    """Validate scenarios and build (hypothetical reports, rain_override, applied list)."""
    if not scenarios or len(scenarios) > C.MAX_SIM_SCENARIOS:
        raise SimError(f"Provide between 1 and {C.MAX_SIM_SCENARIOS} scenarios")
    extra, rain, applied = [], None, []
    ug = {u.id: u for u in underpasses.records()}
    for sc in scenarios:
        t, p = sc["type"], sc.get("params") or {}
        if t not in TYPES:
            raise SimError(f"Unknown scenario type '{t}'")
        if t == "rain_increase":
            rain = {"mm": _num(p, "precipitation_mm_per_h", 0, 300), "prob": _num(p, "probability_pct", 0, 100, required=False)}
        elif t == "underpass_obstructed":
            u = ug.get(p.get("underpass_id"))
            if u is None:
                raise SimError(f"params.underpass_id '{p.get('underpass_id')}' not found")
            extra += reports_for(t, p, u.latitude, u.longitude, now, len(extra) + 1)
        else:
            if t == "unverified_report":
                if p.get("category") not in (None, "waterlogging", "flooding", "fallen_tree", "damaged_footpath", "blocked_pedestrian_path",
                                             "open_manhole", "underpass_obstruction", "other", "road_obstruction"):
                    raise SimError("params.category is not a valid category")
                if p.get("severity") not in (None, "low", "medium", "high"):
                    raise SimError("params.severity must be low, medium or high")
                if p.get("category") == "road_obstruction":
                    p = {**p, "category": "blocked_pedestrian_path"}
            if t == "multiple_independent_reports":
                c = p.get("count")
                if isinstance(c, bool) or not isinstance(c, int) or not 2 <= c <= 5:
                    raise SimError("params.count must be an integer between 2 and 5")
            la, lo = _segment_ref(p, before)
            extra += reports_for(t, p, la, lo, now, len(extra) + 1)
        applied.append({"type": t, "params": p})
    return extra, rain, applied


def diff(before: EvaluationResponse, after: EvaluationResponse) -> list[dict]:
    out = []
    bmap = {r.id: r for r in before.routes}
    for a in after.routes:
        b = bmap.get(a.id)
        if b is None:
            continue
        if a.status != b.status or a.recommended != b.recommended:
            out.append({"route_id": a.id, "label": a.label, "segment_index": None, "before_status": b.status,
                        "after_status": a.status, "before_recommended": b.recommended, "after_recommended": a.recommended,
                        "reason": f"{a.label} changes from {b.status} to {a.status}" + ("; it is no longer the recommended route" if b.recommended and not a.recommended else
                                                                                         "; it becomes the recommended route" if a.recommended and not b.recommended else "") + "."})
        bs = {s.index: s for s in b.segments}
        for s in a.segments:
            o = bs.get(s.index)
            if o is not None and o.status != s.status:
                out.append({"route_id": a.id, "label": a.label, "segment_index": s.index, "before_status": o.status,
                            "after_status": s.status, "before_recommended": b.recommended, "after_recommended": a.recommended,
                            "reason": s.explanation})
    return out


async def run(start: LatLng, end: LatLng, start_name, end_name, scenarios: list) -> dict:
    now = utcnow()
    routes, provider, note = await routing.fetch_routes((start.lat, start.lng), (end.lat, end.lng))
    jid = journeys.journey_id(start, end, now)
    args = (routes, provider, note, jid, start, end, start_name, end_name, now)
    before = await journeys.assess(*args, now=now, simulated=False)   # the real current assessment
    extra, rain, applied = build(scenarios, before, now)
    after = await journeys.assess(*args, now=now, extra_reports=extra, rain_override=rain, simulated=True)
    return {"simulated": True, "banner": BANNER, "applied_scenarios": applied, "before": before, "after": after,
            "changes": diff(before, after), "rules_note": RULES_NOTE}

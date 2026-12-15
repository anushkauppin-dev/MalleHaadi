"""Underpass intelligence: JSON loader, pure current-status derivation from nearby reports, route intersection."""
import json
import logging
from datetime import datetime
from typing import Optional

from .. import config as C
from ..schemas import LastObservation, Report, RouteUnderpass, Underpass, UnderpassRecord
from . import decision
from .freshness import age_minutes, freshness_of
from .geo import haversine_m, locate_on_polyline

log = logging.getLogger("rainroute.underpasses")
DISCLAIMER = "Historically vulnerable does not mean flooded now."
_state = {"mtime": None, "items": [], "last_updated": None}


def _load():
    m = C.UNDERPASSES_FILE.stat().st_mtime
    if _state["mtime"] == m:
        return
    raw = json.loads(C.UNDERPASSES_FILE.read_text(encoding="utf-8"))
    items = raw if isinstance(raw, list) else raw.get("underpasses", [])
    out = []
    for it in items:
        try:
            out.append(UnderpassRecord.model_validate(it))
        except Exception as e:  # noqa
            log.warning("Skipping invalid underpass %s: %s", it.get("id") or it.get("name"), e)
    last = None if isinstance(raw, list) else raw.get("last_updated")
    _state.update(mtime=m, items=out, last_updated=last or max((u.last_updated for u in out), default=None))


def records() -> list[UnderpassRecord]:
    _load()
    return _state["items"]


def last_updated() -> Optional[str]:
    _load()
    return _state["last_updated"]


def nearby_reports(u: UnderpassRecord, reports: list[Report], now: datetime) -> list[Report]:
    """Reports within 60 m that are not stale (<= 12 h, not EXPIRED)."""
    out = []
    for r in reports:
        if haversine_m(u.latitude, u.longitude, r.latitude, r.longitude) <= C.UNDERPASS_MATCH_M \
                and age_minutes(r.created_at, now) <= C.AGING_MAX_MIN and r.status != "EXPIRED":
            out.append(r)
    return out


def derive_status(near: list[Report], now: datetime) -> tuple[str, str, str]:
    """Pure. Returns (current_status, current_assessment, pedestrian_accessibility). Weather/history never matter."""
    fresh = lambda r: freshness_of(age_minutes(r.created_at, now)) == "fresh"
    hazards = [r for r in near if r.observation == "hazard" and r.status != "DISPUTED"]
    passables = [r for r in near if r.observation == "passable" and r.status != "DISPUTED" and not r.duplicate_of]
    crit = [r for r in hazards if fresh(r) and decision.is_critical(r.category, r.severity)]
    independent = {r.image_sha256 or r.id for r in crit if not r.duplicate_of}
    credible = [r for r in crit if r.status == "COMMUNITY_CORROBORATED"] or \
        (crit if len(independent) >= C.INDEPENDENT_REPORTS_FOR_CREDIBLE else [])
    acc = ("obstruction_reported" if hazards else
           "recent_passable_report" if any(fresh(r) for r in passables) else "unverified")
    if credible:
        return "verified_blocked", "Credible recent obstruction: community-corroborated or multiple independent fresh reports. Treat as blocked.", acc
    if crit:
        return "reported_obstructed", "A recent critical obstruction report exists but is not yet community-corroborated. Treat with caution.", acc
    soft = [r for r in hazards if fresh(r) and r.category in ("waterlogging", "flooding")]
    if soft:
        return "possible_waterlogging", "A recent unverified waterlogging report is nearby; this is not confirmed.", acc
    if any(fresh(r) for r in passables) and not hazards:
        return "recent_clear_observation", "A recent passable observation exists. This is a community report, not a safety guarantee.", acc
    if hazards:
        return "unknown", "Older or minor hazard reports exist nearby; no recent confirmation either way.", acc
    return "unknown", "No recent observations. Historically vulnerable does not mean flooded now.", acc


def weather_note(hourly: list[dict], local_now_key: str) -> Optional[str]:
    """hourly rows ({time, precipitation}) in local time. Next 12 h summary; never changes status."""
    rows = [r for r in hourly if r["time"] >= local_now_key][:12]
    known = [r for r in rows if r.get("precipitation") is not None]
    if not known:
        return None
    mod = [r for r in known if r["precipitation"] >= C.RAIN_MODERATE_MM]
    suffix = " (model grid, not underpass-level)"
    if mod:
        lvl = "Heavy" if any(r["precipitation"] >= C.RAIN_HEAVY_MM for r in mod) else "Moderate"
        return f"{lvl} rain expected {mod[0]['time'][11:16]}-{mod[-1]['time'][11:16]}{suffix}"
    if any(r["precipitation"] > 0 for r in known):
        return "Light rain possible in the next 12 h" + suffix
    return "No rain expected in the next 12 h" + suffix


def build(u: UnderpassRecord, reports: list[Report], now: datetime, note: Optional[str] = None) -> Underpass:
    near = nearby_reports(u, reports, now)
    status, text, acc = derive_status(near, now)
    last = max(near, key=lambda r: r.created_at, default=None)
    return Underpass(**u.model_dump(), current_status=status, current_assessment=text, pedestrian_accessibility=acc,
                     nearby_report_ids=[r.id for r in sorted(near, key=lambda r: r.created_at, reverse=True)],
                     last_known_observation=LastObservation(report_id=last.id, category=last.category, status=last.status,
                                                            observed_at=last.created_at, observation=last.observation) if last else None,
                     weather_note=note)


def affects(status: str) -> Optional[str]:
    return {"reported_obstructed": "UNCERTAIN", "verified_blocked": "BLOCKED"}.get(status)


def historical_summary(u: UnderpassRecord) -> str:
    h = u.historical
    return f"{h.hazard_type.replace('_', ' ')} ({h.period}); source: {h.source_name}. Coordinates: {u.coordinate_quality.replace('_', ' ')}."


def on_route(built: list[Underpass], coords) -> list[RouteUnderpass]:
    """Underpasses within 60 m of the route polyline (segment_index filled by caller)."""
    out = []
    for u in built:
        d, along = locate_on_polyline(u.latitude, u.longitude, coords)
        if d <= C.UNDERPASS_MATCH_M:
            eff = affects(u.current_status)
            expl = (f"{u.current_status.replace('_', ' ').capitalize()}: makes this route "
                    f"{eff} until conditions are confirmed. " if eff else
                    f"Current status {u.current_status.replace('_', ' ')}; does not change route eligibility. ") + u.current_assessment
            if u.coordinate_quality == "approximate_area_centre":
                expl += " Low-confidence location: the coordinate is an area centre, so route intersection is approximate."
            if not u.pedestrian_use_documented:
                expl += " Pedestrian use of this underpass is not documented in the source."
            out.append(RouteUnderpass(underpass_id=u.id, name=u.name, current_status=u.current_status,
                                      distance_to_route_m=round(d, 1), distance_along_m=round(along, 1), segment_index=0,
                                      affects_eligibility=eff is not None, effect_explanation=expl,
                                      historical_summary=historical_summary(u)))
    return sorted(out, key=lambda x: x.distance_along_m)

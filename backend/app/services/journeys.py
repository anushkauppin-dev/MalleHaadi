"""Journey orchestrator: routes -> segmentation -> weather sampling -> decision engine -> recommendation.
Remembers the last N journeys, re-assesses them when evidence changes and notifies WebSocket rooms."""
import asyncio
import hashlib
import logging
from datetime import datetime, timedelta
from typing import Optional

from .. import config as C
from ..models import store
from ..schemas import (Coverage, EvaluatedRoute, EvaluationResponse, EvidenceSummary, LatLng, RouteGeometry, Segment)
from ..websocket.manager import manager
from . import coverage as coverage_svc, community, decision, historical, routing, segmentation, steps as stp, underpasses, weather as wx
from .freshness import age_minutes, freshness_text
from .geo import iso, parse_dt, point_to_polyline_m, utcnow

log = logging.getLogger("rainroute.journeys")


_parts_cache: dict = {}      # route_id -> split_polyline parts (geometry only)
_steps_cache: dict = {}      # route_id -> steps with segment_index assigned


def _cached_parts(r):
    p = _parts_cache.get(r.id)
    if p is None:
        if len(_parts_cache) > 300:
            _parts_cache.clear()
        p = _parts_cache[r.id] = segmentation.split_polyline(r.coordinates)
    return p


def journey_id(start: LatLng, end: LatLng, departure: datetime) -> str:
    bucket = int(departure.timestamp() // (C.JOURNEY_DEPARTURE_BUCKET_MIN * 60))
    key = f"{start.lat:.5f},{start.lng:.5f};{end.lat:.5f},{end.lng:.5f};{bucket}"
    return "jny_" + hashlib.sha1(key.encode()).hexdigest()[:10]


def _evidence_summary(segments: list[Segment], now: datetime) -> EvidenceSummary:
    by_id = {}
    hist = set()
    for s in segments:
        for e in s.evidence:
            if e.type == "ground_report":
                by_id[e.ref_id] = e
            elif e.type == "historical":
                hist.add(e.ref_id)
    live = [e for e in by_id.values() if e.effect not in ("ignored_stale",)]
    fresh = [e for e in live if e.freshness == "fresh"]
    newest = min((e.age_minutes for e in live if e.age_minutes is not None), default=None)
    return EvidenceSummary(
        fresh_reports=len(fresh), stale_reports=sum(1 for e in by_id.values() if e.effect == "ignored_stale"),
        historical_hotspots=len(hist), unverified_reports=sum(1 for e in live if e.status in ("UNVERIFIED", "AI_ANALYZED")),
        corroborated_reports=sum(1 for e in live if e.status == "COMMUNITY_CORROBORATED"),
        newest_evidence_at=iso(now - timedelta(minutes=newest)) if newest is not None else None)


def fingerprint(route: EvaluatedRoute) -> tuple:
    return (route.status, tuple((s.status, tuple(sorted((e.ref_id, e.effect, e.status or "") for e in s.evidence if e.type != "weather")))
                                for s in route.segments))


async def assess(routes: list[RouteGeometry], provider: str, note: Optional[str], jid: str, start: LatLng, end: LatLng,
                 start_name, end_name, departure: datetime, now: Optional[datetime] = None,
                 extra_reports: Optional[list] = None, rain_override: Optional[dict] = None,
                 simulated: bool = False, reuse_weather: bool = False) -> EvaluationResponse:
    """Full evaluation. extra_reports / rain_override are hypothetical inputs used only by the simulator."""
    now = now or utcnow()
    reports = community.refresh_all(now) + list(extra_reports or [])
    reports_by_id = {r.id: r for r in reports}
    ug_records = underpasses.records()
    skip_hist = {u.source_historical_id for u in ug_records if u.source_historical_id}
    hist = [h for h in historical.all_locations() if h.id not in skip_hist]
    # ---- segmentation + weather sample plan (all routes in ONE batched, deduplicated request) ----
    plans = []
    all_points = [(start.lat, start.lng)] + [(u.latitude, u.longitude) for u in ug_records]
    for r in routes:
        segs = segmentation.build_segments(r.coordinates, r.duration_s, departure, _cached_parts(r))
        spec = [(s.start_m, s.eta, s.coords[0][0], s.coords[0][1]) for s in segs]
        if segs:
            last = segs[-1]
            spec.append((last.end_m, departure + timedelta(seconds=r.duration_s), last.coords[-1][0], last.coords[-1][1]))
        plans.append((segs, spec))
        all_points += [(la, lo) for _, _, la, lo in spec]
    fr = await wx.fetch_points(all_points, allow_stale=reuse_weather)
    w_start = wx.weather_from_point(start.lat, start.lng, fr.points.get(wx.dedupe_key(start.lat, start.lng)), fr)
    def _compute():   # CPU-bound and pure: runs in a worker thread so the event loop stays responsive
        built = []
        for u in ug_records:
            pd = fr.points.get(wx.dedupe_key(u.latitude, u.longitude))
            wn = underpasses.weather_note(wx.hourly_rows(pd), wx.local_now_key(pd)) if pd else None
            built.append(underpasses.build(u, reports, now, wn))
        built_by_id = {u.id: u for u in built}

        evaluated = []
        for r, (segs, spec) in zip(routes, plans):
            rw, expected = wx.build_route_weather(r.id, spec, fr)
            if rain_override:
                wx.apply_rain_override(rw, expected, rain_override["mm"], rain_override.get("prob"))
            rus = underpasses.on_route(built, r.coordinates)
            for ru in rus:
                ru.segment_index = next((s.index for s in segs if s.start_m <= ru.distance_along_m < s.end_m), segs[-1].index if segs else 0)
            steps = _steps_cache.get(r.id)
            if steps is None:
                steps = [st.model_copy() for st in r.steps]
                stp.assign_segment_indices(steps, segs)
                if len(_steps_cache) > 300:
                    _steps_cache.clear()
                _steps_cache[r.id] = steps
            out_segs, infos = [], []
            for s in segs:
                sw = expected[s.index] if s.index < len(expected) else None
                status, expl, evid = decision.decide_segment(s.coords, reports, hist, sw, now)
                for ru in rus:
                    if ru.segment_index == s.index:
                        status, expl = decision.apply_underpass(status, expl, evid, ru, built_by_id[ru.underpass_id])
                out_segs.append(Segment(id=f"{r.id}_seg{s.index}", index=s.index, start_distance_m=round(s.start_m, 1),
                                        end_distance_m=round(s.end_m, 1), length_m=round(s.length_m, 1), coordinates=s.coords,
                                        eta=iso(s.eta), status=status, explanation=expl, weather=sw, evidence=evid))
                infos.append((s.index, s.start_m, s.end_m, status, expl))
            rstatus, covered = decision.aggregate_route([(s.length_m, s.status) for s in out_segs])
            summary = _evidence_summary(out_segs, now)
            newest_age = age_minutes(iso(parse_dt(summary.newest_evidence_at)), now) if summary.newest_evidence_at else None
            reasons = decision.route_reasons(rstatus, covered, infos, summary.historical_hotspots, rw.exposure.level)
            cov = coverage_svc.compute(out_segs, rw, reports_by_id, covered, [(h.latitude, h.longitude) for h in hist],
                                       [(u.latitude, u.longitude) for u in ug_records], now)
            data = r.model_dump()
            data["steps"] = [st.model_dump() for st in steps]
            evaluated.append(EvaluatedRoute(
                **data, status=rstatus, recommended=False, rank=None, score=None, reasons=reasons,
                evidence_freshness=freshness_text(newest_age), segments=out_segs, route_weather=rw,
                coverage=Coverage(covered_fraction=round(covered, 3), policy=C.COVERAGE_POLICY), evidence_summary=summary,
                underpasses=rus, evidence_coverage=cov))
        # alternative route for each eligibility-affecting underpass: best other CLEAR/UNKNOWN route that avoids it
        for rt in evaluated:
            for ru in rt.underpasses:
                if not ru.affects_eligibility:
                    continue
                cands = [o for o in evaluated if o.id != rt.id and o.status in ("CLEAR", "UNKNOWN")
                         and all(x.underpass_id != ru.underpass_id for x in o.underpasses)]
                if cands:
                    ru.alternative_route_id = min(cands, key=lambda o: (o.status != "CLEAR", o.duration_s)).id
        rec_id, rec_summary = decision.recommend(evaluated)
        if note:
            rec_summary += f" (Note: {note})"
        return EvaluationResponse(journey_id=jid, evaluated_at=iso(now), departure_time=iso(departure), start=start, end=end,
                                  start_name=start_name, end_name=end_name, provider=provider, provider_note=note,
                                  routes=evaluated, recommended_route_id=rec_id, no_safe_recommendation=rec_id is None,
                                  recommendation_summary=rec_summary, weather=w_start, simulated=simulated,
                                  **decision.recommendation_meta(evaluated, rec_id))
    return await asyncio.to_thread(_compute)


def _bbox(routes) -> tuple:
    lats = [c[0] for r in routes for c in r.coordinates]
    lngs = [c[1] for r in routes for c in r.coordinates]
    return (min(lats), max(lats), min(lngs), max(lngs)) if lats else (0, 0, 0, 0)


def near_report(entry: dict, lat: float, lng: float, radius_m: float = C.REASSESS_RADIUS_M) -> bool:
    """Cheap prefilter (bbox) then polyline distance: does any route of this journey pass within radius of the point?"""
    pad = radius_m / 105000.0 + 0.0005          # degrees, generous
    la0, la1, lo0, lo1 = entry.get("bbox") or _bbox(entry["routes"])
    if not (la0 - pad <= lat <= la1 + pad and lo0 - pad <= lng <= lo1 + pad):
        return False
    return any(point_to_polyline_m(lat, lng, r.coordinates) <= radius_m for r in entry["routes"])


def _remember(jid: str, entry: dict):
    entry.setdefault("bbox", _bbox(entry["routes"]))
    store.journeys[jid] = entry
    store.journeys.move_to_end(jid)
    while len(store.journeys) > C.MAX_REMEMBERED_JOURNEYS:
        store.journeys.popitem(last=False)


async def evaluate(start: LatLng, end: LatLng, start_name=None, end_name=None,
                   departure_time: Optional[str] = None) -> EvaluationResponse:
    dep = parse_dt(departure_time) if departure_time else utcnow()
    jid = journey_id(start, end, dep)
    routes, provider, note = await routing.fetch_routes((start.lat, start.lng), (end.lat, end.lng))
    resp = await assess(routes, provider, note, jid, start, end, start_name, end_name, dep)
    _remember(jid, {"start": start, "end": end, "start_name": start_name, "end_name": end_name, "departure": dep,
                    "routes": routes, "provider": provider, "note": note, "response": resp,
                    "fp": {r.id: fingerprint(r) for r in resp.routes}})
    return resp


def get(jid: str) -> Optional[EvaluationResponse]:
    e = store.journeys.get(jid)
    return e["response"] if e else None


def build_changes(old: EvaluationResponse, new: EvaluationResponse, changed: list, report) -> tuple[list, Optional[dict]]:
    """Pure: per-route change records + reroute suggestion (never auto-applied)."""
    old_by = {r.id: r for r in old.routes}
    changes = []
    for r in new.routes:
        o = old_by.get(r.id)
        if r.id not in changed or o is None:
            continue
        old_seg = {s.index: s.status for s in o.segments}
        affected = sorted({s.index for s in r.segments
                           if old_seg.get(s.index) != s.status
                           or (report is not None and any(ev.ref_id == report.id and ev.effect in ("blocks", "raises_concern") for ev in s.evidence))})
        what = (f"{r.label} changed from {o.status} to {r.status}" if o.status != r.status
                else f"{r.label} remains {r.status} but its evidence changed")
        if report is not None:
            what += f" after a {report.category.replace('_', ' ')} report ({report.severity})"
        changes.append({"route_id": r.id, "label": r.label, "previous_status": o.status, "status": r.status,
                        "previous_recommended": o.recommended, "recommended": r.recommended, "reason": what + ".",
                        "report_id": report.id if report is not None else None, "affected_segment_indices": affected})
    suggestion = None
    prev = old_by.get(old.recommended_route_id) if old.recommended_route_id else None
    new_by = {r.id: r for r in new.routes}
    if prev is not None and prev.id in new_by and new_by[prev.id].status != "CLEAR" and new.recommended_route_id \
            and new.recommended_route_id != prev.id:
        to = new_by[new.recommended_route_id]
        cur = new_by[prev.id]
        suggestion = {"from_route_id": prev.id, "to_route_id": to.id,
                      "extra_distance_m": round(to.distance_m - cur.distance_m, 1),
                      "extra_duration_s": round(to.duration_s - cur.duration_s, 1),
                      "reason": f"{cur.label} is now {cur.status}; {to.label} is {to.status}" + (" (limited live ground evidence)" if to.status == "UNKNOWN" else "") + ". Suggestion only, never applied automatically."}
    return changes, suggestion


async def _reassess_one(jid: str, e: dict, reason: str, report):
    try:
        resp = await assess(e["routes"], e["provider"], e["note"], jid, e["start"], e["end"], e["start_name"],
                            e["end_name"], e["departure"], reuse_weather=True)
    except Exception as ex:  # noqa
        log.warning("reassess failed for %s: %s", jid, ex)
        return
    old_fp, old_resp = e["fp"], e["response"]
    new_fp = {r.id: fingerprint(r) for r in resp.routes}
    changed = [rid for rid, fp in new_fp.items() if old_fp.get(rid) != fp]
    e["response"], e["fp"] = resp, new_fp
    if changed or reason == "state.reset":
        changes, suggestion = build_changes(old_resp, resp, changed, report)
        await manager.send_room(jid, "assessment.updated", {
            "journey_id": jid, "reason": reason, "changed_route_ids": changed, "assessment": resp.model_dump(),
            "previous_recommended_route_id": old_resp.recommended_route_id, "changes": changes,
            "reroute_suggestion": suggestion})
    if report is None:
        return
    old_status = {r.id: r.status for r in old_resp.routes}
    for r in resp.routes:
        touched = any(ev.ref_id == report.id and ev.effect in ("blocks", "raises_concern")
                      for s in r.segments for ev in s.evidence)
        old = old_status.get(r.id, r.status)
        if old != r.status or touched:
            msg = (f"{r.label}: {old} -> {r.status}. " if old != r.status else f"{r.label} is affected by a report. ")
            msg += (f"{report.category.replace('_', ' ').capitalize()} ({report.severity}) report. "
                    "Recommendation: " + resp.recommendation_summary.split(" (Note")[0])
            await manager.broadcast("route.alert", {
                "journey_id": jid, "route_id": r.id, "label": r.label, "previous_status": old, "status": r.status,
                "report_id": report.id, "message": msg, "start": e["start"].model_dump(),
                "end": e["end"].model_dump(), "timestamp": iso(utcnow())})


async def _run(items: list, reason: str, report):
    sem = asyncio.Semaphore(C.REASSESS_CONCURRENCY)

    async def guarded(jid, e):
        async with sem:
            await _reassess_one(jid, e, reason, report)
    await asyncio.gather(*(guarded(j, e) for j, e in items))


async def reassess_all(reason: str, report=None):
    """Re-evaluate the most recent MAX_REASSESS_JOURNEYS journeys (used for state.reset)."""
    await _run(list(store.journeys.items())[-C.MAX_REASSESS_JOURNEYS:], reason, report)


async def reassess_for_report(reason: str, report):
    """Re-evaluate only journeys whose routes pass within REASSESS_RADIUS_M of the report (most recent first, capped)."""
    items = [(j, e) for j, e in store.journeys.items() if near_report(e, report.latitude, report.longitude)]
    items = items[-C.MAX_REASSESS_JOURNEYS:]
    items.sort(key=lambda it: it[0] not in manager.rooms)      # journeys with a live client first
    await _run(items, reason, report)

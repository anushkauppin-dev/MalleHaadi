"""Report pipeline: dedupe -> vision -> status -> store -> broadcast -> reassess affected journeys."""
import asyncio
import logging
from typing import Optional

from .. import config as C
from ..geo import report_store
from ..data.seed import build_seed_reports
from ..models import store
from ..schemas import Report, ReportCreate
from ..websocket.manager import manager
from . import community, journeys, media, verification, vision
from .geo import haversine_m, iso, utcnow
from .media import StoredImage

log = logging.getLogger("rainroute.reports")
now = utcnow


_bg: set = set()


def seed(reset: bool = False):
    store.reports.clear()
    store.hash_index.clear()
    store.hash_analysis.clear()
    for r in (build_seed_reports(utcnow()) if C.DEMO_MODE else []):
        r.area = community.area_for(r.latitude, r.longitude)
        store.reports[r.id] = community.refresh(r, utcnow())
    if reset:
        store.journeys.clear()


def _event_data(rep: Report, **extra) -> dict:
    d = {"report_id": rep.id, "category": rep.category, "latitude": rep.latitude, "longitude": rep.longitude,
         "severity": rep.severity, "timestamp": iso(now()), "report": rep.model_dump()}
    d.update(extra)
    return d


async def restore():
    """Load persisted reports after seeding. New ids are timestamp-free counters, so move the counter past them."""
    for r in await report_store.load():
        if r.assessment_state == "pending":
            r.assessment_state = "failed"          # the server stopped before the assessment finished; it is not silently retried
        store.reports[r.id] = community.refresh(r, utcnow())
        if r.image_sha256:
            store.hash_index.setdefault(r.image_sha256, r.id)
    store.skip_ids(store.reports)


async def analyze(img: StoredImage):
    cached = store.hash_analysis.get(img.sha256)
    if cached is not None and not cached.is_fallback:
        return cached
    a = await vision.analyze_image(img.data, img.content_type)
    store.hash_analysis[img.sha256] = a
    return a


async def create_report(body: ReportCreate, image: Optional[StoredImage] = None) -> Report:
    analysis, url, sha = body.analysis, body.image_url, None
    if image is not None:
        analysis, url, sha = await analyze(image), image.url, image.sha256
    sev = body.severity or (analysis.severity if analysis else "medium")
    cat, obs = body.category, body.observation
    if obs == "passable":
        cat, sev = "other", "low"
    rid = store.next_report_id()
    rep = Report(id=rid, category=cat, severity=sev, latitude=body.latitude, longitude=body.longitude,
                 description=body.description, image_url=url, image_sha256=sha, duplicate_of=community.register_hash(sha, rid),
                 analysis=analysis, created_at=iso(now()), captured_at=body.captured_at, client_id=body.client_id,
                 location_source=body.location_source, source="community", observation=obs,
                 area=community.area_for(body.latitude, body.longitude))
    community.refresh(rep, now())
    verify = C.VERIFY_REPORTS and rep.source == "community"
    if verify:
        rep.assessment_state = "pending"
    store.reports[rep.id] = rep
    report_store.changed(rep)
    await manager.broadcast("report.created", _event_data(rep))
    if analysis and analysis.hazard_detected and obs == "hazard":
        await manager.broadcast("hazard.detected", {
            "image_url": url, "category": analysis.category, "severity": analysis.severity,
            "confidence": analysis.confidence, "is_fallback": analysis.is_fallback, "latitude": rep.latitude,
            "longitude": rep.longitude, "timestamp": iso(now()), "report": rep.model_dump()})
    spawn(journeys.reassess_for_report("report.created", rep))
    if verify:
        spawn(run_verification(rep.id, image or media.load_stored(url)))
    return rep


# Assessment statuses that change how a report counts toward route decisions; only these trigger a second reassessment.
_ROUTE_RELEVANT = {"COMMUNITY_CORROBORATED", "CONTRADICTED"}


async def _publish_assessment(rep: Report, previous: Optional[str]):
    """Tell only the people it concerns: located websocket clients inside their radius, and rooms of journeys passing near the
    report. Reassess those journeys only when the assessment changes how the report counts."""
    a = rep.assessment
    report_store.changed(rep)
    data = {"report_id": rep.id, "category": rep.category, "latitude": rep.latitude, "longitude": rep.longitude,
            "assessment_status": a.assessment_status, "previous_assessment_status": previous, "timestamp": iso(now()),
            "assessment": a.model_dump()}
    await manager.broadcast("report.assessed", data, only_located=True)
    near = [j for j, e in store.journeys.items() if journeys.near_report(e, rep.latitude, rep.longitude)]
    for jid in near:
        await manager.send_room(jid, "report.assessed", data)
    if a.assessment_status in _ROUTE_RELEVANT or previous in _ROUTE_RELEVANT:
        await journeys.reassess_for_report("report.assessed", rep)


async def run_verification(report_id: str, image=None):
    """Assess one report, save the assessment on it, then re-assess reports it may have corroborated or conflicted with.
    Never raises: a failed pipeline leaves the report unverified with assessment_state='failed'."""
    rep = store.reports.get(report_id)
    if rep is None:
        return
    try:
        prev = rep.assessment.assessment_status if rep.assessment else None
        rep.assessment = await verification.verify(rep, image, list(store.reports.values()), now())
        rep.assessment_state = "complete"
    except Exception as e:  # noqa
        log.exception("verification failed for %s: %s", report_id, e)
        rep.assessment_state = "failed"
        report_store.changed(rep)
        return
    await _publish_assessment(rep, prev)
    # reports near this one may now be corroborated (or contradicted) by it
    for other in list(store.reports.values()):
        if other.id == rep.id or other.assessment is None or other.source != "community":
            continue
        if haversine_m(rep.latitude, rep.longitude, other.latitude, other.longitude) > C.VERIFY_SIMILAR_RADIUS_M:
            continue
        before = other.assessment.assessment_status
        updated = verification.recompute(other, list(store.reports.values()), now())
        if updated is not None and (updated.assessment_status != before
                                    or updated.community_assessment.independent_contributors != other.assessment.community_assessment.independent_contributors):
            other.assessment = updated
            await _publish_assessment(other, before)


async def drain():
    """Wait for background pipelines (reassessment, verification). Used by tests and graceful shutdown."""
    while _bg:
        await asyncio.gather(*list(_bg), return_exceptions=True)


class VoteRefused(Exception):
    """The same person cannot corroborate or dispute a report twice, nor their own."""


async def vote(rep: Report, action: str, client_id: Optional[str] = None) -> Report:
    """One voice per person. A person may change their mind (the old vote is withdrawn). Calls without a client id
    stay anonymous and always count, which keeps the plain API usable but is not independent evidence."""
    if client_id:
        if client_id == rep.client_id:
            raise VoteRefused("You reported this, so you cannot confirm or dispute it yourself.")
        prev = rep.voters.get(client_id)
        if prev == action:
            raise VoteRefused("You have already confirmed this report." if action == "verify" else "You have already disputed this report.")
        if prev == "verify":
            rep.verify_count = max(0, rep.verify_count - 1)
        elif prev == "dispute":
            rep.dispute_count = max(0, rep.dispute_count - 1)
        rep.voters[client_id] = action
    if action == "verify":
        rep.verify_count += 1
    else:
        rep.dispute_count += 1
    community.refresh(rep, now())
    report_store.changed(rep)
    ev = "report.verified" if action == "verify" else "report.disputed"
    extra = {"status": rep.status, "verify_count": rep.verify_count, "dispute_count": rep.dispute_count}
    await manager.broadcast(ev, _event_data(rep, **extra))
    await manager.broadcast("report.updated", _event_data(rep, **extra))
    spawn(journeys.reassess_for_report(ev, rep))
    return rep


def spawn(coro):
    """Run reassessment after the HTTP response path: background task, strong ref kept until done."""
    t = asyncio.create_task(coro)
    _bg.add(t)
    t.add_done_callback(_bg.discard)
    return t


async def reset():
    """Fast: reseed + broadcast; journey re-assessment runs in a background task (capped to recent journeys)."""
    seed(reset=False)
    await report_store.clear()
    keep = list(store.journeys)[-C.MAX_REASSESS_JOURNEYS:]
    for jid in list(store.journeys):          # older journeys would otherwise keep stale assessments
        if jid not in keep:
            store.journeys.pop(jid, None)
    await manager.broadcast("state.reset", {})
    spawn(journeys.reassess_all("state.reset"))

"""AI-assisted report verification: three independent evidence sources, combined by rules (never averaged).

A. visual     the submitted photograph, analysed by the vision model (blind: it is not told the reported category)
B. weather    Open-Meteo precipitation around the report time; missing values stay missing
C. community  similar nearby reports: proximity, recency, category, contributor identity, duplicate images, conflicts

Pure functions (assess_visual, classify_weather, find_similar, combine) take plain data and are unit-tested without I/O.
`verify` is the only async function: it calls the vision model and Open-Meteo through module attributes that tests replace.

What this is NOT: it does not authenticate a photograph, its capture time or its GPS position, it does not prove that a
path is safe, and it is not human verification. Community votes (Report.status) stay a separate signal.
All thresholds live in app/config.py (VERIFY_*), overridable by environment variables.
"""
import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Iterable, Optional

from .. import config as C
from ..schemas import (CommunityAssessment, ImageAnalysis, Report, ReportAssessment, SimilarReport, VisualAssessment,
                       WeatherAssessment, LIMITATIONS)
from . import underpasses as ug_svc, vision, weather as wx
from .geo import haversine_m, iso, parse_dt, utcnow

log = logging.getLogger("rainroute.verification")

WATER = {"waterlogging", "flooding"}
WATER_RELEVANT = WATER | {"underpass_obstruction"}          # categories where rain is relevant context
OBSTRUCTIONS = {"blocked_pedestrian_path", "fallen_tree", "underpass_obstruction", "open_manhole", "damaged_footpath"}


# ====================================================================== A. visual
def _same_kind(reported: str, detected: str) -> Optional[bool]:
    """True/False when the two categories can be compared, None when the model said 'other' (cannot compare)."""
    if detected == "other" or reported == "other":
        return None
    if reported == detected:
        return True
    if reported in WATER and detected in WATER:
        return True
    if "underpass_obstruction" in (reported, detected) and (reported in WATER_RELEVANT | OBSTRUCTIONS) and (detected in WATER_RELEVANT | OBSTRUCTIONS):
        return True
    if reported in ("blocked_pedestrian_path", "fallen_tree") and detected in ("blocked_pedestrian_path", "fallen_tree"):
        return True
    return False


def assess_visual(rep: Report, analysis: Optional[ImageAnalysis], has_image: bool, sha: Optional[str] = None,
                  now: Optional[datetime] = None) -> VisualAssessment:
    base = dict(reported_category=rep.category, image_sha256=sha, analyzed_at=iso(now or utcnow()))
    if not has_image:
        return VisualAssessment(status="UNAVAILABLE", explanation="No photograph was submitted, so there is no image evidence.",
                                limitations=["Image evidence unavailable."], **base)
    if analysis is None or analysis.is_fallback:
        why = "no analysis was returned" if analysis is None else "the AI vision provider was unavailable, so the image was not examined"
        return VisualAssessment(status="UNAVAILABLE", provider=analysis.provider if analysis else None, is_fallback=True,
                                explanation=f"AI image analysis was not available: {why}. This says nothing about the report either way.",
                                limitations=["Image not examined."], **base)
    lim = list(analysis.limitations or LIMITATIONS)
    common = dict(provider=analysis.provider, confidence=analysis.confidence, water_accumulation_visible=analysis.water_accumulation_visible,
                  path_obstructed=analysis.path_obstructed, limitations=lim, **base)
    if analysis.inconclusive or analysis.confidence < C.VERIFY_VISION_MIN_CONFIDENCE:
        return VisualAssessment(status="INCONCLUSIVE", explanation="The image analysis was inconclusive: the photograph is ambiguous, or the "
                                f"model's own visual confidence ({analysis.confidence:.0%}) is below the {C.VERIFY_VISION_MIN_CONFIDENCE:.0%} minimum.", **common)
    strong = analysis.confidence >= C.VERIFY_VISION_STRONG_CONFIDENCE
    estimable = strong and analysis.hazard_detected
    sev = analysis.severity if estimable else None
    if rep.observation == "passable":
        # a passable observation is supported when no hazard is visible; never read as proof of safety
        if not analysis.hazard_detected:
            st, txt = ("SUPPORTS_REPORT" if strong else "INCONCLUSIVE",
                       "No hazard is visible in the image, consistent with a passable report. This is not a safety guarantee.")
        else:
            st, txt = ("DOES_NOT_SUPPORT_REPORT" if strong else "INCONCLUSIVE",
                       f"The image appears to show {analysis.category.replace('_', ' ')}, which conflicts with a passable report.")
        return VisualAssessment(status=st, detected_hazard=analysis.category if analysis.hazard_detected else None,
                                category_match=None, severity_estimate=sev, explanation=txt, **common)
    if not analysis.hazard_detected:
        st = "DOES_NOT_SUPPORT_REPORT" if strong else "INCONCLUSIVE"
        return VisualAssessment(status=st, detected_hazard=None, category_match=False,
                                explanation="No hazard is visible in the image" + (". The reported condition does not appear in the photograph "
                                "(it may have been taken elsewhere, earlier, or at a different angle)." if strong else ", but confidence is limited."), **common)
    match = _same_kind(rep.category, analysis.category)
    detected = analysis.category.replace("_", " ")
    water = (" Water accumulation is visible." if analysis.water_accumulation_visible is True else
             " No water accumulation is visible." if analysis.water_accumulation_visible is False else "")
    obstr = (" The path appears obstructed." if analysis.path_obstructed is True else
             " The path does not appear obstructed." if analysis.path_obstructed is False else "")
    if match is False:
        return VisualAssessment(status="DOES_NOT_SUPPORT_REPORT" if strong else "INCONCLUSIVE", detected_hazard=analysis.category, category_match=False,
                                severity_estimate=sev, explanation=f"The image appears to show {detected}, which does not match the reported "
                                f"{rep.category.replace('_', ' ')}.{water}{obstr}", **common)
    if rep.category in WATER and analysis.water_accumulation_visible is False and strong:
        return VisualAssessment(status="DOES_NOT_SUPPORT_REPORT", detected_hazard=analysis.category, category_match=match,
                                severity_estimate=sev, explanation="The image does not show water accumulation, although waterlogging or flooding was reported.", **common)
    note = "" if match else " The model could not name a specific category, so the match to the reported category is not established."
    return VisualAssessment(status="SUPPORTS_REPORT" if strong else "INCONCLUSIVE", detected_hazard=analysis.category, category_match=match,
                            severity_estimate=sev, explanation=f"The image appears to show {detected}.{water}{obstr}{note}"
                            + ("" if strong else " The model's visual confidence is too low to treat this as support."), **common)


# ====================================================================== B. weather
def observation_time(rep: Report) -> tuple[datetime, str]:
    """The time weather is judged at. A client-supplied capture time is used only if plausible; it is unverified either way."""
    created = parse_dt(rep.created_at)
    if rep.captured_at:
        try:
            cap = parse_dt(rep.captured_at)
            if created - timedelta(minutes=C.VERIFY_CAPTURED_AT_MAX_AGE_MIN) <= cap <= created + timedelta(minutes=5):
                return cap, "captured_at (client-supplied, unverified)"
            return created, "submission time (the supplied capture time was implausible or too old and was not used)"
        except ValueError:
            return created, "submission time (the supplied capture time could not be parsed)"
    return created, "submission time"


def _hour(t: str) -> datetime:
    return datetime.fromisoformat(t).replace(tzinfo=timezone.utc)


def classify_weather(rep: Report, wxdata: Optional["wx.ReportWeather"], error: Optional[str] = None,
                     now: Optional[datetime] = None) -> WeatherAssessment:
    """Open-Meteo stamps hour H with the precipitation of the preceding hour. Recent window = hours ending in
    (t - RECENT, t]; forecast window = hours ending in (t, t + FORECAST + 1 h] (the +1 h includes the hour that contains t).
    Null values are skipped and counted as missing, never treated as zero."""
    t, basis = observation_time(rep)
    rh, fh = C.VERIFY_WEATHER_RECENT_HOURS, C.VERIFY_WEATHER_FORECAST_HOURS
    relevant = rep.observation == "hazard" and rep.category in WATER_RELEVANT
    lim = ["Open-Meteo is a model on a grid of roughly 1-10 km: it describes the area, not this street.",
           "Past hours are model analysis, not rain-gauge observations.",
           "Rain does not prove flooding, and its absence does not invalidate a photograph of an obstruction."]
    base = dict(observed_at=iso(t), observed_at_basis=basis, recent_window_hours=rh, forecast_window_hours=fh,
                relevance="relevant" if relevant else "not_determining", limitations=lim)
    if wxdata is None:
        return WeatherAssessment(status="INSUFFICIENT_DATA", error=error, explanation="Weather data was unavailable"
                                 + (f" ({error})" if error else "") + "; nothing is assumed about rainfall.", **base)
    recent, fc, used = [], [], []
    for row in wxdata.hourly:
        try:
            h = _hour(row["time"])
        except (KeyError, ValueError):
            continue
        if t - timedelta(hours=rh) < h <= t:
            recent.append(row)
            used.append(h)
        elif t < h <= t + timedelta(hours=fh + 1):
            fc.append(row)
            used.append(h)
    rv = [r["precipitation"] for r in recent if r.get("precipitation") is not None]
    fv = [r["precipitation"] for r in fc if r.get("precipitation") is not None]
    fp = [r["precipitation_probability"] for r in fc if r.get("precipitation_probability") is not None]
    glat, glng, gel = (wxdata.grid + (None, None, None))[:3] if wxdata.grid else (None, None, None)
    dist = round(haversine_m(rep.latitude, rep.longitude, glat, glng), 0) if glat is not None and glng is not None else None
    base.update(recent_precipitation_mm=round(sum(rv), 2) if rv else None, recent_hours_with_data=len(rv),
                recent_hours_missing=max(0, rh - len(rv)), forecast_max_precipitation_mm=max(fv) if fv else None,
                forecast_max_probability_pct=max(fp) if fp else None,
                data_from=iso(min(used)) if used else None, data_to=iso(max(used)) if used else None,
                grid_latitude=glat, grid_longitude=glng, grid_elevation_m=gel, distance_to_grid_m=dist,
                source="open-meteo", fetched_at=wxdata.fetched_at)
    if not relevant:
        why = ("a passable observation is not judged against rainfall" if rep.observation == "passable" else
               "rain is not a determining factor for this category")
        return WeatherAssessment(status="INSUFFICIENT_DATA", explanation=f"Weather context is recorded but not used to judge this report: {why}.", **base)
    if not rv and not fv:
        return WeatherAssessment(status="INSUFFICIENT_DATA", explanation="Open-Meteo returned no precipitation values around the report time; "
                                 "nothing is assumed about rainfall.", **base)
    rsum = sum(rv)
    fmax = max(fv) if fv else None
    if rsum >= C.VERIFY_RAIN_SUPPORT_MM or (fmax is not None and fmax >= C.VERIFY_RAIN_SUPPORT_MM):
        bits = []
        if rv and rsum >= C.VERIFY_RAIN_SUPPORT_MM:
            bits.append(f"{rsum:.1f} mm in the {rh} h before the report")
        if fmax is not None and fmax >= C.VERIFY_RAIN_SUPPORT_MM:
            bits.append(f"up to {fmax:.1f} mm/h expected in the next {fh} h" + (f" ({max(fp):.0f}% probability)" if fp else ""))
        return WeatherAssessment(status="SUPPORTS_REPORT", explanation="Precipitation in the model data supports the context of a water report ("
                                 + "; ".join(bits) + "). Rain alone does not prove flooding here.", **base)
    complete = len(rv) == rh and bool(fv)
    if complete and rsum < C.VERIFY_NO_RAIN_MM and fmax < C.VERIFY_NO_RAIN_MM:
        return WeatherAssessment(status="DOES_NOT_SUPPORT_REPORT", explanation="No precipitation appears in the model data around the report time. "
                                 "This does not by itself disprove the report: standing water can remain after earlier rain, a burst main or blocked drain, "
                                 "and the model is area-level.", **base)
    why = ("only trace or light precipitation" if (rv or fv) and complete else "the precipitation data is incomplete")
    return WeatherAssessment(status="INSUFFICIENT_DATA", explanation=f"The weather context is inconclusive: {why} in the model data.", **base)


# ====================================================================== C. community
def _same_group(a: str, b: str) -> bool:
    return a == b or (a in WATER and b in WATER)


def _underpass_for(lat: float, lng: float, records) -> Optional[str]:
    best, bd = None, C.UNDERPASS_MATCH_M
    for u in records:
        d = haversine_m(lat, lng, u.latitude, u.longitude)
        if d <= bd:
            best, bd = u.id, d
    return best


def find_similar(rep: Report, others: Iterable[Report], now: datetime, ug_records=()) -> CommunityAssessment:
    """Search existing reports for the same observation. Two reports are 'similar' when they are within the radius (or at the same
    documented underpass), describe the same kind of hazard and were submitted within the window of each other.
    Not independent: reports sharing this report's image, repeats by the same contributor, and reports with no contributor id
    (unless VERIFY_COUNT_ANONYMOUS). Expired and out-of-window reports are listed but carry no weight; none are deleted."""
    radius, window = C.VERIFY_SIMILAR_RADIUS_M, C.VERIFY_SIMILAR_WINDOW_MIN
    t0 = parse_dt(rep.created_at)
    u_rep = _underpass_for(rep.latitude, rep.longitude, ug_records) if ug_records else None
    items: list[SimilarReport] = []
    seen_hash: set = {rep.image_sha256} if rep.image_sha256 else set()
    seen_contrib: set = set()
    counted: set = set()
    for o in sorted(others, key=lambda r: (r.created_at, r.id)):
        if o.id == rep.id or o.source != "community":
            continue
        d = haversine_m(rep.latitude, rep.longitude, o.latitude, o.longitude)
        u_o = _underpass_for(o.latitude, o.longitude, ug_records) if ug_records and u_rep else None
        via = u_rep if (u_rep and u_rep == u_o) else None
        if d > radius and not via:
            continue
        gap = abs((parse_dt(o.created_at) - t0).total_seconds()) / 60
        meta = dict(report_id=o.id, distance_m=round(d, 1), minutes_apart=round(gap, 1), category=o.category,
                    observation=o.observation, status=o.status, via_underpass_id=via)
        if o.observation != rep.observation:
            if gap <= window and o.status != "EXPIRED":
                items.append(SimilarReport(relation="conflicting", note=f"A nearby {o.observation} report says the opposite.", **meta))
            continue
        if not (_same_group(rep.category, o.category) or (via and {rep.category, o.category} <= WATER_RELEVANT)):
            continue
        dup_img = bool(o.image_sha256) and (o.image_sha256 == rep.image_sha256 or o.image_sha256 in seen_hash)
        dup_chain = o.duplicate_of in (rep.id, rep.duplicate_of) and o.duplicate_of is not None or rep.duplicate_of == o.id
        if dup_img or dup_chain:
            items.append(SimilarReport(relation="duplicate_image", note="Same image as this report; not independent evidence.", **meta))
            continue
        if o.status == "EXPIRED":
            items.append(SimilarReport(relation="expired", note="Expired; kept as a record, carries no weight.", **meta))
            continue
        if gap > window:
            items.append(SimilarReport(relation="older", note=f"More than {window:.0f} min apart.", **meta))
            continue
        if o.status == "DISPUTED":
            items.append(SimilarReport(relation="conflicting", note="Disputed by the community.", **meta))
            continue
        if rep.client_id and o.client_id == rep.client_id:
            items.append(SimilarReport(relation="same_contributor", note="Same contributor as this report; a repeat, not independent.", **meta))
            continue
        key = o.client_id
        if key is None and not C.VERIFY_COUNT_ANONYMOUS:
            items.append(SimilarReport(relation="unattributed", note="Contributor identity unknown; not counted as independent.", **meta))
            continue
        key = key or f"anon:{o.id}"
        if key in seen_contrib or (o.image_sha256 and o.image_sha256 in seen_hash):
            items.append(SimilarReport(relation="duplicate_image" if o.image_sha256 in seen_hash else "same_contributor",
                                       note="Repeat of another nearby report; counted once.", **meta))
            continue
        seen_contrib.add(key)
        if o.image_sha256:
            seen_hash.add(o.image_sha256)
        counted.add(o.id)
        items.append(SimilarReport(relation="corroborating", note="Independent, recent and nearby.", **meta))
    by = lambda rel: [i for i in items if i.relation == rel]
    corro = by("corroborating")
    same_kind_recent = len(corro) + len(by("duplicate_image")) + len(by("same_contributor")) + len(by("unattributed"))
    conflicts = len(by("conflicting"))
    need = C.VERIFY_MIN_INDEPENDENT_OTHERS
    status = ("CONFLICTING" if conflicts and conflicts >= len(corro) else
              "CORROBORATED" if len(corro) >= need else "NOT_CORROBORATED")
    verified = sum(1 for i in corro if i.status == "COMMUNITY_CORROBORATED")
    reuses_photo = rep.duplicate_of is not None            # this report's own photo was already submitted: it adds no independent observation
    if status == "CORROBORATED" and reuses_photo:
        status = "NOT_CORROBORATED"
    if status == "CORROBORATED":
        txt = (f"{len(corro)} independent contributor(s) submitted a similar report within {radius:.0f} m and {window:.0f} min"
               + (f"; {verified} of them also community-corroborated" if verified else "") + ".")
        if conflicts:
            txt += f" {conflicts} conflicting report(s) were also found."
    elif status == "CONFLICTING":
        txt = f"{conflicts} nearby report(s) conflict with this one and are not outweighed by independent corroboration."
    elif reuses_photo:
        txt = (f"This report's image is identical to earlier report {rep.duplicate_of}, so it is not independent evidence and cannot be "
               "corroborated by nearby reports.")
    else:
        txt = f"No independent similar report was found within {radius:.0f} m and {window:.0f} min."
    extra = [f"{len(by('duplicate_image'))} duplicate image(s) not counted" if by("duplicate_image") else "",
             f"{len(by('same_contributor'))} repeat(s) by the same contributor not counted" if by("same_contributor") else "",
             f"{len(by('unattributed'))} report(s) from unidentified contributors not counted" if by("unattributed") else "",
             f"{len(by('older'))} older and {len(by('expired'))} expired report(s) carry no weight" if by("older") or by("expired") else ""]
    txt += "".join(f" {e}." for e in extra if e)
    return CommunityAssessment(status=status, similar_reports=same_kind_recent, independent_contributors=len(corro),
                               duplicate_images=len(by("duplicate_image")), same_contributor_repeats=len(by("same_contributor")),
                               unattributed_reports=len(by("unattributed")), conflicting_reports=conflicts, older_reports=len(by("older")),
                               expired_reports=len(by("expired")), human_verified_similar=verified, radius_m=radius, window_minutes=window,
                               required_independent_contributors=need, underpass_id=u_rep, reports=items, explanation=txt)


# ====================================================================== combine
def combine(rep: Report, v: VisualAssessment, w: WeatherAssessment, c: CommunityAssessment,
            now: Optional[datetime] = None) -> ReportAssessment:
    """Rules, not an average. Order: disagreement between sources -> contradiction -> corroboration -> AI support -> inconclusive."""
    reasons = []
    vs, ws, cs = v.status, w.status, c.status
    water_report = rep.observation == "hazard" and rep.category in WATER_RELEVANT
    if vs == "DOES_NOT_SUPPORT_REPORT" and cs == "CORROBORATED":
        status = "NEEDS_REVIEW"
        reasons.append("The image does not appear to show the reported condition, but independent nearby reports describe it. The sources disagree.")
    elif cs == "CONFLICTING":
        status = "NEEDS_REVIEW"
        reasons.append("Nearby reports conflict and are not outweighed by independent corroboration.")
    elif vs == "DOES_NOT_SUPPORT_REPORT":
        status = "CONTRADICTED"
        reasons.append("The image does not appear to show the reported condition and no independent report corroborates it.")
    elif cs == "CORROBORATED":
        status = "COMMUNITY_CORROBORATED"
        reasons.append(f"{c.independent_contributors} independent contributor(s) describe a similar condition nearby, recently.")
        if vs == "SUPPORTS_REPORT":
            reasons.append("The image analysis is consistent with the report.")
    elif vs == "SUPPORTS_REPORT":
        if water_report and ws == "DOES_NOT_SUPPORT_REPORT":
            status = "NEEDS_REVIEW"
            reasons.append("The image appears to show the condition, but no rain appears in the model data and no one else has reported it: "
                           "standing water without recent rain needs a human look.")
        else:
            status = "AI_SUPPORTED"
            reasons.append("The image analysis is consistent with the report; no independent report corroborates it yet.")
    else:
        status = "INCONCLUSIVE"
        reasons.append("The available evidence neither supports nor contradicts the report.")
    sents = [v.explanation, w.explanation, c.explanation]
    verdict = {"AI_SUPPORTED": "Assessment: AI-supported. The image analysis supports the report; it is not independently corroborated or human-verified.",
               "COMMUNITY_CORROBORATED": "Assessment: community-corroborated by independent nearby reports. This is not an official or human verification.",
               "INCONCLUSIVE": "Assessment: inconclusive. The report stays unverified.",
               "CONTRADICTED": "Assessment: contradicted by the image analysis. The report is kept as a record and is not treated as credible.",
               "NEEDS_REVIEW": "Assessment: needs review. The evidence conflicts."}[status]
    return ReportAssessment(assessment_status=status, assessed_at=iso(now or utcnow()), visual_assessment=v, weather_assessment=w,
                            community_assessment=c, explanation=" ".join(s for s in sents if s) + " " + verdict, reasons=reasons)


def recompute(rep: Report, others: Iterable[Report], now: Optional[datetime] = None) -> Optional[ReportAssessment]:
    """Re-run only the community part and the combination, reusing the stored image and weather results.
    Used when a new report may corroborate (or conflict with) an already assessed one."""
    a = rep.assessment
    if a is None:
        return None
    now = now or utcnow()
    c = find_similar(rep, others, now, ug_svc.records())
    return combine(rep, a.visual_assessment, a.weather_assessment, c, now)


# ====================================================================== orchestration
async def _visual(rep: Report, image, now: datetime) -> VisualAssessment:
    """Server-side analysis only: an analysis object supplied by the client is never trusted for verification."""
    if image is None:
        return assess_visual(rep, None, False, now=now)
    try:
        from ..models import store
        a = store.hash_analysis.get(image.sha256)
        if a is None or a.is_fallback:
            a = await vision.analyze_image(image.data, image.content_type)
            store.hash_analysis[image.sha256] = a
    except Exception as e:  # noqa
        log.warning("vision stage failed for %s: %s", rep.id, e)
        return VisualAssessment(status="UNAVAILABLE", reported_category=rep.category, image_sha256=image.sha256, is_fallback=True,
                                explanation=f"AI image analysis failed ({type(e).__name__}); the image was not examined.",
                                limitations=["Image not examined."], analyzed_at=iso(now))
    return assess_visual(rep, a, True, image.sha256, now)


async def _weather(rep: Report, now: datetime) -> WeatherAssessment:
    try:
        data = await asyncio.wait_for(wx.fetch_report_weather(rep.latitude, rep.longitude), timeout=C.VERIFY_WEATHER_TIMEOUT_S + 2)
        return classify_weather(rep, data, None, now)
    except Exception as e:  # noqa
        log.warning("weather stage failed for %s: %s", rep.id, e)
        return classify_weather(rep, None, f"{type(e).__name__}" + (f": {e}" if str(e) else ""), now)


async def verify(rep: Report, image, others: Iterable[Report], now: Optional[datetime] = None) -> ReportAssessment:
    """Run all three stages (image and weather concurrently) and combine them. Each stage degrades to UNAVAILABLE /
    INSUFFICIENT_DATA on failure; the pipeline itself never raises for an external-service problem."""
    now = now or utcnow()
    v, w = await asyncio.gather(_visual(rep, image, now), _weather(rep, now))
    c = find_similar(rep, others, now, ug_svc.records())
    return combine(rep, v, w, c, now)

"""Segment decision engine + route aggregation + recommendation. Pure (no I/O); thresholds in app/config.py.

Per segment (precedence): BLOCKED > UNCERTAIN > CLEAR > UNKNOWN.
  BLOCKED   credible (COMMUNITY_CORROBORATED, or >=2 independent) fresh critical hazard report, not disputed/expired
  UNCERTAIN any fresh/aging hazard report, conflicting evidence, DISPUTED report, or a lone critical report
  CLEAR     fresh non-disputed passable observation within coverage radius and no hazard evidence
  UNKNOWN   everything else (weather and historical evidence never change status)

Route ELIGIBILITY (v6) is separate from status. UNKNOWN means "no recent ground evidence": it is neither BLOCKED nor CLEAR,
and the absence of reports is never read as proof of safety. A route is eligible unless it is BLOCKED or UNCERTAIN, so a route
with no community reports can still be recommended, with a limited-evidence disclosure and the evidence that is missing.
CLEAR (fresh passable observations) outranks UNKNOWN; within a tier routes are ranked by duration + distance + a configurable
weather/vulnerability ranking penalty (a heuristic cost, not a probability of flooding).
"""
from datetime import datetime
from typing import Optional

from .. import config as C
from ..schemas import Evidence, EvaluatedRoute, HistoricalLocation, Report, SegmentWeather
from . import evidence as ev
from .freshness import age_minutes, freshness_of, human_age
from .geo import near_bbox, point_to_polyline_m


def is_critical(category: str, severity: str) -> bool:
    return category in C.CRITICAL_CATEGORIES or (category == "waterlogging" and severity == C.CRITICAL_WATERLOGGING_SEVERITY)


def assessed(r: Report) -> Optional[str]:
    """AI-assisted assessment status of a report (independent corroboration / contradiction), if one has completed."""
    a = getattr(r, "assessment", None)
    return a.assessment_status if a is not None else None


def decide_segment(coords, reports: list[Report], historical: list[HistoricalLocation],
                   weather: Optional[SegmentWeather], now: datetime) -> tuple[str, str, list[Evidence]]:
    evidence: list[Evidence] = []
    matched = []
    for r in reports:
        if not near_bbox(r.latitude, r.longitude, coords, 0.0012):
            continue
        d = point_to_polyline_m(r.latitude, r.longitude, coords)
        limit = C.COVERAGE_RADIUS_M if r.observation == "passable" else C.REPORT_MATCH_M
        if d <= limit:
            matched.append((r, d))
    matched_ids = {r.id for r, _ in matched}

    hazards, passables, disputed = [], [], []      # (report, dist, age)
    ignored_stale = ignored_dup = 0
    for r, d in matched:
        age = age_minutes(r.created_at, now)
        fr = freshness_of(age)
        if fr == "stale" or r.status == "EXPIRED":
            ignored_stale += 1
            evidence.append(ev.report_evidence(r, d, age, "stale", "ignored_stale",
                                               f"Reported {human_age(age)}; older than {C.AGING_MAX_MIN // 60} h so it is ignored."))
            continue
        if r.duplicate_of and r.duplicate_of in matched_ids:
            ignored_dup += 1
            evidence.append(ev.report_evidence(r, d, age, fr, "ignored_duplicate",
                                               f"Image identical to earlier report {r.duplicate_of} on this segment; not counted as independent."))
            continue
        if r.status == "DISPUTED":
            disputed.append((r, d, age))
            evidence.append(ev.report_evidence(r, d, age, fr, "raises_concern",
                                               f"{ev.label(r).capitalize()} reported {human_age(age)} but disputed by the community; treated as conflicting evidence."))
            continue
        if r.observation == "passable":
            if r.duplicate_of:
                ignored_dup += 1
                evidence.append(ev.report_evidence(r, d, age, fr, "ignored_duplicate",
                                                   f"Image matches earlier report {r.duplicate_of}; not counted as an independent observation."))
            elif fr == "fresh":
                passables.append((r, d, age))
                evidence.append(ev.report_evidence(r, d, age, fr, "supports_clear",
                                                   f"Reported passable {human_age(age)}, {d:.0f} m from this segment."))
            else:
                evidence.append(ev.report_evidence(r, d, age, fr, "informational",
                                                   f"Passable report is {human_age(age)}; older than {C.FRESH_MAX_MIN // 60} h so it cannot confirm the segment is clear now."))
            continue
        hazards.append((r, d, age, fr))
        note = f" Image identical to earlier report {r.duplicate_of}; not independent evidence." if r.duplicate_of else ""
        evidence.append(ev.report_evidence(r, d, age, fr, "raises_concern",
                                           f"{ev.label(r).capitalize()} ({r.severity}, {r.status.replace('_', ' ').lower()}) reported {human_age(age)}, {d:.0f} m from this segment.{note}"))
        if r.analysis is not None:
            v = ev.vision_evidence(r, d, age, fr)
            if v:
                evidence.append(v)

    # --- credibility of fresh critical hazards ---
    crit_fresh = [(r, d, age) for r, d, age, fr in hazards if fr == "fresh" and is_critical(r.category, r.severity)]
    independent = {r.image_sha256 or r.id for r, _, _ in crit_fresh if not r.duplicate_of}
    multi = len(independent) >= C.INDEPENDENT_REPORTS_FOR_CREDIBLE
    credible = [(r, d, age) for r, d, age in crit_fresh
                if r.status == "COMMUNITY_CORROBORATED" or assessed(r) == "COMMUNITY_CORROBORATED"
                or (multi and not r.duplicate_of and assessed(r) != "CONTRADICTED")]
    credible_ids = {r.id for r, _, _ in credible}
    for e in evidence:
        if e.type == "ground_report" and e.ref_id in credible_ids and e.effect == "raises_concern":
            e.effect = "blocks"

    # --- historical (context only) ---
    hist_near = []
    rain = weather.exposure if weather else "unknown"
    for h in historical:
        if not near_bbox(h.latitude, h.longitude, coords, 0.0017):
            continue
        d = point_to_polyline_m(h.latitude, h.longitude, coords)
        if d <= C.HISTORICAL_MATCH_M:
            hist_near.append(h)
            evidence.append(ev.historical_evidence(h, d, "raises_concern" if rain in ("moderate", "heavy") else "informational"))
    if weather is not None and weather.exposure in ("light", "moderate", "heavy"):
        mid = coords[len(coords) // 2]
        evidence.append(ev.weather_evidence(weather, mid[0], mid[1]))

    # --- decision ---
    if credible:
        status = "BLOCKED"
        r, d, age = credible[0]
        why = ("community-corroborated" if r.status == "COMMUNITY_CORROBORATED" else
               "independently corroborated by nearby reports" if assessed(r) == "COMMUNITY_CORROBORATED" else
               f"{len(independent)} independent fresh critical reports")
        expl = (f"BLOCKED: credible critical hazard ({ev.label(r)}, {r.severity}), reported {human_age(age)}, {why}.")
    elif hazards or disputed:
        status = "UNCERTAIN"
        if disputed and not hazards:
            expl = "UNCERTAIN: a report on this segment is disputed by the community, so the evidence conflicts."
        elif passables:
            expl = "UNCERTAIN: conflicting evidence, a passable observation and a hazard report are both recent on this segment."
        elif crit_fresh:
            r, _, age = crit_fresh[0]
            expl = (f"UNCERTAIN: one fresh critical report ({ev.label(r)}, {r.severity}) reported {human_age(age)} is not yet credible "
                    f"(needs {C.NET_VERIFY_THRESHOLD} community verifications or {C.INDEPENDENT_REPORTS_FOR_CREDIBLE} independent reports).")
            if assessed(r) == "CONTRADICTED":
                expl += " The submitted image did not appear to show the reported condition, so it cannot make the segment blocked."
        else:
            r, _, age, fr = hazards[0]
            expl = (f"UNCERTAIN: a {fr} unverified-or-minor hazard report ({ev.label(r)}, {r.severity}) reported {human_age(age)} "
                    "is near this segment; it cannot be confirmed passable.")
        if disputed and hazards:
            expl += " Some reports are disputed."
    elif passables:
        status = "CLEAR"
        _, _, age = min(passables, key=lambda p: p[2])
        expl = (f"CLEAR: {len(passables)} fresh passable observation(s), newest {human_age(age)}; no hazard reports. "
                "This is ground evidence, not a safety guarantee.")
    else:
        status = "UNKNOWN"
        if ignored_stale and not hist_near:
            expl = "UNKNOWN: only stale reports (over 12 h) exist here; they are ignored."
        else:
            expl = "UNKNOWN: no recent ground observation covers this segment. Absence of reports does not mean it is safe, or that it is blocked."
        if hist_near:
            expl += (f" {len(hist_near)} historically flood-prone record(s) lie within {int(C.HISTORICAL_MATCH_M)} m; "
                     "historical risk alone does not block a route.")
        if rain == "heavy":
            expl += " Heavy rain is forecast; weather alone does not block a route."
    if status in ("CLEAR", "UNCERTAIN") and hist_near:
        expl += f" Note: {len(hist_near)} historical flood-prone record(s) nearby (context only)."
    if status != "UNKNOWN" and rain in ("moderate", "heavy"):
        expl += f" Rain exposure at ETA: {rain}."
    if ignored_dup:
        expl += f" {ignored_dup} duplicate-image report(s) not counted."
    return status, expl, evidence


def apply_underpass(status: str, expl: str, evidence: list, ru, u) -> tuple[str, str]:
    """Add underpass evidence to a segment; reported_obstructed => at least UNCERTAIN, verified_blocked => BLOCKED."""
    evidence.append(ev.underpass_evidence(u, ru))
    if u.current_status == "verified_blocked":
        return "BLOCKED", f"BLOCKED: underpass '{u.name}' has a credible recent obstruction. " + (expl if status == "BLOCKED" else "")
    if u.current_status == "reported_obstructed" and status in ("CLEAR", "UNKNOWN"):
        return "UNCERTAIN", f"UNCERTAIN: underpass '{u.name}' has a recent obstruction report that is not yet credible. " + expl
    return status, expl


def aggregate_route(segment_statuses: list[tuple[float, str]]) -> tuple[str, float]:
    """segment_statuses = [(length_m, status)]. Returns (route_status, covered_fraction)."""
    total = sum(l for l, _ in segment_statuses) or 1.0
    covered = sum(l for l, s in segment_statuses if s == "CLEAR") / total
    sts = {s for _, s in segment_statuses}
    if "BLOCKED" in sts:
        return "BLOCKED", covered
    if "UNCERTAIN" in sts:
        return "UNCERTAIN", covered
    if covered >= C.COVERAGE_CLEAR_FRACTION:
        return "CLEAR", covered
    return "UNKNOWN", covered


def route_reasons(status: str, covered: float, seg_info: list[tuple[int, float, float, str, str]],
                  hist_n: int, rain: str) -> list[str]:
    """seg_info = [(index, start_m, end_m, status, explanation)]."""
    pct = f"{covered * 100:.0f}%"
    out = []
    if status in ("BLOCKED", "UNCERTAIN"):
        bad = [s for s in seg_info if s[3] == status]
        out.append(f"{len(bad)} segment(s) {status}.")
        for i, a, b, _, ex in bad[:3]:
            out.append(f"Segment {i + 1} ({a / 1000:.1f}-{b / 1000:.1f} km): {ex}")
    elif status == "CLEAR":
        out.append(f"{pct} of the route length has fresh passable ground observations (policy: at least "
                   f"{int(C.COVERAGE_CLEAR_FRACTION * 100)}%).")
        if covered < 1:
            out.append("Segments without observations are unverified; this is not a safety guarantee.")
    else:
        out.append(f"Only {pct} of the route has recent ground observations (needs at least "
                   f"{int(C.COVERAGE_CLEAR_FRACTION * 100)}% to be CLEAR). Ground conditions are UNKNOWN: "
                   "not confirmed clear, and no critical obstruction is known.")
    if hist_n:
        out.append(f"Passes within {int(C.HISTORICAL_MATCH_M)} m of {hist_n} historical flood-prone record(s) (context only).")
    if rain in ("moderate", "heavy", "extreme"):
        out.append(f"{rain.capitalize()} rain exposure forecast along the route (weather never blocks a route by itself).")
    return out


# ---------------- eligibility, ranking, disclosure ----------------
def eligibility(r: EvaluatedRoute) -> tuple[bool, Optional[str]]:
    """Critical obstruction rules apply BEFORE ranking. UNKNOWN is eligible; BLOCKED and UNCERTAIN are not."""
    if r.status == "BLOCKED":
        return False, "A credible critical obstruction is on this route."
    if r.status == "UNCERTAIN":
        return False, "A hazard report on this route is not yet confirmed, so the route is not recommended."
    return True, None


def risk_penalty_s(r: EvaluatedRoute) -> float:
    """Ranking heuristic only: seconds added per segment by forecast exposure, more where the segment is historically vulnerable
    (historical flood record or documented underpass). Unknown weather adds nothing and is disclosed as missing."""
    total = 0.0
    for s in r.segments:
        lvl = s.weather.exposure if s.weather else "unknown"
        total += C.RANK_PENALTY_EXPOSED_S.get(lvl, 0.0)
        if any(e.type == "historical" for e in s.evidence):
            total += C.RANK_PENALTY_VULNERABLE_S.get(lvl, 0.0)
    return round(total, 1)


def missing_evidence(r: EvaluatedRoute) -> list[str]:
    """What is not known about this route. Absence is reported, never filled in."""
    out = []
    es = r.evidence_summary
    live_reports = es.newest_evidence_at is not None
    if not live_reports:
        out.append("No recent community reports were available along this route.")
    elif r.coverage.covered_fraction < 1:
        out.append(f"Recent ground observations cover only {r.coverage.covered_fraction * 100:.0f}% of the route length.")
    cov = r.evidence_coverage
    if r.route_weather.exposure.level == "unknown" or (cov is not None and cov.weather.fraction in (None, 0)):
        out.append("Rain forecast was unavailable for this route; weather exposure is unknown (not assumed dry).")
    elif cov is not None and cov.weather.fraction is not None and cov.weather.fraction < 1:
        out.append(f"Rain forecast is missing for {(1 - cov.weather.fraction) * 100:.0f}% of the weather samples along the route.")
    if es.corroborated_reports == 0 and es.unverified_reports and live_reports:
        out.append("Reports on or near this route have not been community-corroborated.")
    return out


def _plural(n: int, one: str, many: str) -> str:
    return one if n == 1 else many.format(n=n)


def route_warnings(r: EvaluatedRoute) -> list[str]:
    out = []
    for ru in r.underpasses:
        out.append(f"Passes through historically vulnerable underpass '{ru.name}' ({ru.current_status.replace('_', ' ')}). "
                   "Historical vulnerability does not mean it is flooded now.")
    return out


def _limited_summary(r: EvaluatedRoute) -> str:
    parts = [f"{r.label} recommended with limited live ground evidence."]
    if r.evidence_summary.newest_evidence_at is None:
        parts.append("No recent community reports were available.")
    lvl = r.route_weather.exposure.level
    parts.append({"none": "No rain is forecast along the route.",
                  "light": "Light rain is forecast along part of the route.",
                  "moderate": "Moderate rain is forecast along part of the route.",
                  "heavy": "Heavy rain is forecast along part of the route.",
                  "extreme": "Extreme rain is forecast along part of the route.",
                  "unknown": "Rain forecast is unavailable, so weather exposure is unknown."}.get(lvl, ""))
    n = len(r.underpasses)
    if n:
        parts.append(_plural(n, "One historically vulnerable underpass is present.", "{n} historically vulnerable underpasses are present."))
    h = r.evidence_summary.historical_hotspots
    if h:
        parts.append(_plural(h, "It passes near 1 historical flood-prone record.", "It passes near {n} historical flood-prone records."))
    parts.append("Ground conditions are unknown, not confirmed clear: this is not a safety guarantee.")
    return " ".join(p for p in parts if p)


def recommend(routes: list[EvaluatedRoute]) -> tuple[Optional[str], str]:
    """Mutates eligible/rank/recommended/score/warnings/missing_evidence. BLOCKED and UNCERTAIN routes are not eligible;
    CLEAR outranks UNKNOWN; ties within a tier go to the lower duration + distance + risk penalty. Returns (recommended_id, summary)."""
    for r in routes:
        r.recommended, r.rank = False, None
        r.eligible, r.ineligible_reason = eligibility(r)
        r.limited_evidence = r.status == "UNKNOWN"
        r.missing_evidence = missing_evidence(r)
        r.warnings = route_warnings(r)
        r.risk_penalty_s = risk_penalty_s(r)
        r.score = round(r.duration_s + C.SCORE_DISTANCE_WEIGHT * r.distance_m + r.risk_penalty_s, 1) if r.eligible else None
    ranked = sorted([r for r in routes if r.eligible], key=lambda r: (r.status != "CLEAR", r.score))
    for i, r in enumerate(ranked):
        r.rank, r.recommended = i + 1, i == 0
    if ranked:
        best = ranked[0]
        others = ", ".join(f"{r.label} {r.status}" for r in routes if r is not best)
        head = _limited_summary(best) if best.status == "UNKNOWN" else f"{best.label} is recommended: {best.reasons[0]}"
        return best.id, head + (f" Others: {others}." if others else "")
    if not routes:
        return None, "No safe recommendation: no walking route is available for this trip."
    per = " ".join(f"{r.label} {r.status}: {r.reasons[0] if r.reasons else ''}".rstrip() for r in routes)
    return None, ("No safe recommendation: no route is eligible (routes with a credible obstruction or an unconfirmed hazard report are not recommended). " + per +
                  " Consider waiting, another mode of transport, or reporting conditions on the ground.")


def recommendation_meta(routes: list[EvaluatedRoute], rec_id: Optional[str]) -> dict:
    best = next((r for r in routes if r.id == rec_id), None)
    if best is None:
        return {"recommendation_basis": None, "limited_evidence": False, "missing_evidence": []}
    return {"recommendation_basis": "limited_evidence" if best.limited_evidence else "ground_evidence",
            "limited_evidence": best.limited_evidence, "missing_evidence": list(best.missing_evidence)}

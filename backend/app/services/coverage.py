"""Evidence coverage per route (all numbers computed here; UI never invents them). Pure."""
from datetime import datetime
from typing import Optional

from .. import config as C
from ..schemas import (ConflictsCov, EvidenceCoverage, FreshnessCov, GroundCov, HistoricalCov, RouteWeather,
                       Segment, UnobservedCov, VerificationCov, WeatherCov)
from .geo import near_bbox, parse_iso, point_to_polyline_m

DEF_WEATHER = "Share of route weather samples that have a non-null forecast value at the expected arrival time."
DEF_HIST = ("Share of route length within 150 m of a historical or underpass record. This is historical EXPOSURE, "
            "not completeness of current evidence.")
DEF_GROUND = (f"Share of route length with a fresh (<= {C.FRESH_MAX_MIN // 60} h) passable ground observation "
              f"within {int(C.COVERAGE_RADIUS_M)} m. Equals the route coverage used for the CLEAR policy.")


def compute(segments: list[Segment], rw: RouteWeather, reports_by_id: dict, covered_fraction: float,
            hist_points: list[tuple], underpass_points: list[tuple], now: datetime) -> EvidenceCoverage:
    """hist_points / underpass_points = [(lat, lng)]."""
    total_len = sum(s.length_m for s in segments) or 1.0
    # weather
    n = len(rw.samples)
    with_data = sum(1 for s in rw.samples if s.expected.precipitation_mm is not None)
    fm = max(0.0, round((now - parse_iso(rw.fetched_at)).total_seconds() / 60, 1)) if rw.is_live else None
    weather = WeatherCov(fraction=round(with_data / n, 3) if n else None, samples_with_data=with_data, samples_total=n,
                         freshness_minutes=fm, definition=DEF_WEATHER)
    # historical exposure
    near_len = 0.0
    for s in segments:
        pts = hist_points + underpass_points
        if any(near_bbox(la, lo, s.coordinates, 0.0017) and point_to_polyline_m(la, lo, s.coordinates) <= C.HISTORICAL_MATCH_M for la, lo in pts):
            near_len += s.length_m
    all_coords = [c for s in segments for c in s.coordinates]
    rec_near = sum(1 for la, lo in hist_points if point_to_polyline_m(la, lo, all_coords) <= C.HISTORICAL_MATCH_M)
    up_near = sum(1 for la, lo in underpass_points if point_to_polyline_m(la, lo, all_coords) <= C.HISTORICAL_MATCH_M)
    hist = HistoricalCov(fraction=round(near_len / total_len, 3), records_nearby=rec_near, underpasses_nearby=up_near,
                         definition=DEF_HIST)
    # ground evidence (unique reports, non-ignored)
    seen: dict = {}
    for s in segments:
        for e in s.evidence:
            if e.type == "ground_report" and e.effect not in ("ignored_stale",):
                seen.setdefault(e.ref_id, e)
    stale = len({e.ref_id for s in segments for e in s.evidence if e.type == "ground_report" and e.effect == "ignored_stale"})
    fresh = [e for e in seen.values() if e.freshness == "fresh"]
    aging = [e for e in seen.values() if e.freshness == "aging"]
    ages = [e.age_minutes for e in seen.values() if e.age_minutes is not None]
    newest = min(ages) if ages else None
    ground = GroundCov(fraction=round(covered_fraction, 3), fresh_observation_count=len(fresh), definition=DEF_GROUND)
    from datetime import timedelta
    fr = FreshnessCov(newest_evidence_at=(now - timedelta(minutes=newest)).strftime("%Y-%m-%dT%H:%M:%SZ") if newest is not None else None,
                      newest_age_minutes=round(newest, 1) if newest is not None else None,
                      fresh_count=len(fresh), aging_count=len(aging), stale_count=stale)
    # verification
    ver = dict(corroborated=0, unverified=0, disputed=0, ai_analysed=0, fallback_analysed=0)
    for rid, e in seen.items():
        r = reports_by_id.get(rid)
        if e.status == "COMMUNITY_CORROBORATED":
            ver["corroborated"] += 1
        elif e.status == "DISPUTED":
            ver["disputed"] += 1
        elif e.status == "UNVERIFIED":
            ver["unverified"] += 1
        if r is not None and r.analysis is not None:
            ver["fallback_analysed" if r.analysis.is_fallback else "ai_analysed"] += 1
    # conflicts + unobserved
    conflicts, unobserved = [], []
    for s in segments:
        g = [e for e in s.evidence if e.type == "ground_report"]
        hazard = any(e.effect in ("raises_concern", "blocks") and e.status != "DISPUTED" for e in g)
        passable = any(e.effect == "supports_clear" for e in g)
        if (hazard and passable) or any(e.status == "DISPUTED" for e in g):
            conflicts.append(s.index)
        if not any(e.effect in ("supports_clear", "blocks", "raises_concern") for e in g):
            unobserved.append(s.index)
    ulen = sum(s.length_m for s in segments if s.index in unobserved)
    return EvidenceCoverage(weather=weather, historical=hist, ground_observation=ground, freshness=fr,
                            verification=VerificationCov(**ver),
                            conflicts=ConflictsCov(count=len(conflicts), segment_indices=conflicts),
                            unobserved=UnobservedCov(length_m=round(ulen, 1), fraction=round(ulen / total_len, 3),
                                                     segment_indices=unobserved))

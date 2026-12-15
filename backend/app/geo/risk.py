"""Road-level hazard model v1. Pure functions, no I/O.

A transparent heuristic: numbers are relative indices in 0..1 chosen by judgement, NOT calibrated flood probabilities.
    hazard = 1 - (1 - susceptibility * rain_factor) * (1 - report_weight)
None always means unknown; it is never turned into 0.
"""
import math
from typing import Optional

from ..services.decision import is_critical

MODEL_VERSION = "road-hazard-heuristic-1.0"
ROAD_BASE_SUSCEPTIBILITY = 0.03     # any road can pond in heavy rain; used when no site evidence exists (confidence stays low)
RAIN_SCALE_MM = 20.0                # effective rain at which the factor reaches 63%
DURATION_CAP_H = 6
HAZARD_NOTABLE = 0.15               # stretches at or above this add a routing penalty
STRETCH_FLOOR_M = 150.0             # a short flooded dip still costs at least this much exposure
SPEED_MS = {"foot": 1.25, "car": 7.0}
RISK_AVERSION = {"fastest": 0.0, "balanced": 4.0, "lower_risk": 15.0}
REPORT_MATCH_M = 40.0
SEV_W = {"low": 0.5, "medium": 0.75, "high": 1.0}

ASSUMPTIONS = [
    "Hazard is a relative index from a documented heuristic, not a probability of flooding and not a depth.",
    f"Rain factor = 1 - exp(-mm_per_h * sqrt(min(hours, {DURATION_CAP_H})) / {RAIN_SCALE_MM:.0f}). It scales site susceptibility; rain alone never closes a road.",
    f"Roads without any site evidence use a base susceptibility of {ROAD_BASE_SUSCEPTIBILITY} and low confidence.",
    f"Routing penalty = risk aversion (balanced {RISK_AVERSION['balanced']:.0f}, lower risk {RISK_AVERSION['lower_risk']:.0f}) x hazard x travel time of each stretch "
    f"with hazard >= {HAZARD_NOTABLE}, counting at least {STRETCH_FLOOR_M:.0f} m per stretch. It is not added to the travel time.",
]


def exposure_level(mm: Optional[float]) -> str:
    if mm is None:
        return "unknown"
    return "none" if mm <= 0 else "light" if mm < 2.5 else "moderate" if mm < 7.6 else "heavy" if mm <= 35 else "extreme"


def rain_factor(mm_per_h: Optional[float], hours: float = 1) -> Optional[float]:
    if mm_per_h is None:
        return None
    return 1 - math.exp(-max(0.0, mm_per_h) * math.sqrt(max(1.0, min(hours, DURATION_CAP_H))) / RAIN_SCALE_MM)


def combine(values) -> float:
    p = 1.0
    for v in values:
        p *= 1 - max(0.0, min(1.0, v))
    return 1 - p


def report_weight(r: dict) -> float:
    """r: {observation, status, severity, freshness}. Passable, stale and expired reports carry no hazard weight."""
    if r["observation"] != "hazard" or r["freshness"] == "stale" or r["status"] == "EXPIRED":
        return 0.0
    w = 0.9 if r["status"] == "COMMUNITY_CORROBORATED" else 0.15 if r["status"] == "DISPUTED" else 0.45 * SEV_W[r["severity"]]
    return round(w * (0.5 if r["freshness"] == "aging" else 1.0), 3)


def closes_road(r: dict) -> bool:
    """Same credibility rule as the walking decision engine: fresh, corroborated and critical."""
    return (r["observation"] == "hazard" and r["freshness"] == "fresh" and is_critical(r["category"], r["severity"])
            and (r["status"] == "COMMUNITY_CORROBORATED" or r.get("assessment_status") == "COMMUNITY_CORROBORATED"))


def assess(susc: Optional[float], components: list, rain_mm: Optional[float], hours: float, reports: list[dict],
           forced_hazard: float = 0.0, extra_codes: tuple = ()) -> dict:
    """Returns hazard, confidence, reason codes. `reports` already matched to the segment."""
    codes = list(extra_codes)
    comps = components or []
    factor = rain_factor(rain_mm, hours)
    base = susc if susc is not None else ROAD_BASE_SUSCEPTIBILITY
    weights = [report_weight(r) for r in reports]
    rw = max(weights, default=0.0)        # MAX, not sum: several reports of one puddle are correlated
    if factor is None:
        codes.append("RAIN_UNKNOWN")
    elif rain_mm <= 0:
        codes.append("NO_RAIN_EXPECTED")
    else:
        codes.append("RAIN_" + exposure_level(rain_mm).upper())
    codes += [c["kind"].upper() for c in comps] or ["NO_SITE_EVIDENCE"]
    hz = [r for r, w in zip(reports, weights) if w > 0]
    if hz:
        codes.append("CORROBORATED_REPORT" if any(r["status"] == "COMMUNITY_CORROBORATED" for r in hz) else "UNVERIFIED_REPORT")
    conflict = bool(hz) and any(r["observation"] == "passable" and r["freshness"] == "fresh" for r in reports)
    if conflict:
        codes.append("CONFLICTING_REPORTS")
    if factor is None and rw == 0 and forced_hazard == 0:
        hazard = None
    else:
        hazard = round(combine([base * (factor or 0.0), rw, forced_hazard]), 3)
    kinds = {c["kind"] for c in comps}
    if conflict or factor is None:
        conf = "low"
    elif "CORROBORATED_REPORT" in codes or "documented_underpass" in kinds:
        conf = "high" if "CORROBORATED_REPORT" in codes and "documented_underpass" in kinds else "medium"
    elif "flood_record_nearby" in kinds and len(kinds) > 1:
        conf = "medium"
    else:
        conf = "low"
    return {"hazard": hazard, "confidence": conf, "reason_codes": list(dict.fromkeys(codes)), "rain_factor": None if factor is None else round(factor, 3)}


def route_risk(edges: list[dict], profile: str, objective: str) -> tuple[dict, float]:
    """edges in travel order with {hazard, used_m}. Returns (risk_exposure, risk_penalty_s)."""
    known = [e for e in edges if e["hazard"] is not None]
    km = sum(e["used_m"] for e in known)
    stretches, cur = [], None
    for e in edges:
        if (e["hazard"] or 0) >= HAZARD_NOTABLE:
            if cur is None:
                cur = [0.0, 0.0]
                stretches.append(cur)
            cur[0] += e["used_m"]
            cur[1] = max(cur[1], e["hazard"])
        else:
            cur = None
    pen = sum(RISK_AVERSION[objective] * h * max(m, STRETCH_FLOOR_M) / SPEED_MS[profile] for m, h in stretches)
    return ({"max_hazard": max((e["hazard"] for e in known), default=None),
             "mean_hazard": round(sum(e["hazard"] * e["used_m"] for e in known) / km, 4) if km else None,
             "hazardous_m": round(sum(m for m, _ in stretches), 1), "unknown_m": round(sum(e["used_m"] for e in edges) - km, 1)}, round(pen, 1))

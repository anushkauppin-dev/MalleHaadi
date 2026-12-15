"""Evidence freshness helpers. Pure."""
from datetime import datetime
from typing import Optional

from .. import config as C
from .geo import parse_iso


def age_minutes(created_at: str, now: datetime) -> float:
    return max(0.0, (now - parse_iso(created_at)).total_seconds() / 60)


def freshness_of(age_min: float) -> str:
    if age_min <= C.FRESH_MAX_MIN:
        return "fresh"
    if age_min <= C.AGING_MAX_MIN:
        return "aging"
    return "stale"


def human_age(m: float) -> str:
    m = max(0, int(round(m)))
    if m < 1:
        return "just now"
    if m < 60:
        return f"{m} min ago"
    h = m / 60
    return f"{h:.0f} h ago" if h >= 10 else f"{h:.1f} h ago"


def freshness_text(newest_age_min: Optional[float]) -> str:
    return "No recent evidence" if newest_age_min is None else f"Newest evidence: {human_age(newest_age_min)}"

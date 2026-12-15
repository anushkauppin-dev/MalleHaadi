"""Community report engine: image-hash dedupe, status derivation, area lookup, filters, stats. Pure where possible."""
from collections import Counter
from datetime import datetime, timedelta
from typing import Optional

from .. import config as C
from ..models import store
from ..schemas import Report
from .freshness import age_minutes
from .geo import haversine_m, iso, nearest_area, parse_iso


def derive_status(r: Report, now: datetime) -> str:
    if age_minutes(r.created_at, now) > C.AGING_MAX_MIN:
        return "EXPIRED"
    net = r.verify_count - r.dispute_count
    if net <= -C.NET_VERIFY_THRESHOLD:
        return "DISPUTED"
    if net >= C.NET_VERIFY_THRESHOLD:
        return "COMMUNITY_CORROBORATED"
    if r.analysis is not None:
        return "AI_ANALYZED"
    return "UNVERIFIED"


def refresh(r: Report, now: datetime) -> Report:
    r.status = derive_status(r, now)
    return r


def refresh_all(now: datetime) -> list[Report]:
    return [refresh(r, now) for r in store.reports.values()]


def register_hash(sha: Optional[str], report_id: str) -> Optional[str]:
    """Returns the id of the earlier report with the same image hash (duplicate_of) or None."""
    if not sha:
        return None
    first = store.hash_index.get(sha)
    if first and first in store.reports:
        return first
    store.hash_index[sha] = report_id
    return None


def query(now: datetime, lat=None, lng=None, radius_km=None, limit=None, category=None, status=None, area=None, client_id=None):
    if category == "road_obstruction":
        category = "blocked_pedestrian_path"
    items = refresh_all(now)
    if lat is not None and lng is not None and radius_km is not None:
        items = [r for r in items if haversine_m(lat, lng, r.latitude, r.longitude) <= radius_km * 1000]
    if client_id:
        items = [r for r in items if r.client_id == client_id]
    if category:
        items = [r for r in items if r.category == category]
    if status:
        items = [r for r in items if r.status == status]
    if area:
        items = [r for r in items if (r.area or "").lower() == area.lower()]
    # newest first; same-second ties broken by insertion order (store.reports is insertion-ordered)
    order = {r.id: i for i, r in enumerate(store.reports.values())}
    items.sort(key=lambda r: (r.created_at, order.get(r.id, 0)), reverse=True)
    total = len(items)
    return (items[:limit] if limit else items), total


def stats(now: datetime) -> dict:
    items = refresh_all(now)
    cutoff = now - timedelta(hours=24)
    return {"total": len(items), "by_category": dict(Counter(r.category for r in items)),
            "by_status": dict(Counter(r.status for r in items)),
            "by_area": dict(Counter(r.area or "unknown" for r in items)),
            "last_24h": sum(1 for r in items if parse_iso(r.created_at) >= cutoff),
            "with_images": sum(1 for r in items if r.image_url), "generated_at": iso(now)}


def area_for(lat: float, lng: float) -> Optional[str]:
    return nearest_area(lat, lng, C.AREA_MATCH_M)

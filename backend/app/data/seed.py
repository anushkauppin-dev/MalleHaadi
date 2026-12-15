"""Deterministic demo seeds (labelled seed_demo). Fixed coordinates verified against the real OSRM foot geometry
for BMSIT (13.1337434,77.5681741) -> Yeshwanthpur (13.03006,77.54047); see PASSABLE_ROUTE_A below."""
from datetime import datetime, timedelta

from ..schemas import Report
from ..services.geo import iso
from .demo_points import PASSABLE_ROUTE_A, STALE_WATERLOGGING

# (id, category, severity, lat, lng, description, minutes_ago, observation)
SEEDS = [
    ("rep_seed_stale", "waterlogging", "high", STALE_WATERLOGGING[0], STALE_WATERLOGGING[1],
     "Heavy waterlogging reported yesterday evening. (Illustrative demo report, intentionally stale)", 15 * 60, "hazard"),
    ("rep_seed_bellandur", "waterlogging", "medium", 12.9304, 77.6784,
     "Water pooling near the lake road. (Illustrative demo report)", 50, "hazard"),
]


def build_seed_reports(now: datetime) -> list[Report]:
    rows = list(SEEDS)
    for i, (lat, lng) in enumerate(PASSABLE_ROUTE_A):
        rows.append((f"rep_seed_pass_{i + 1:02d}", "other", "low", lat, lng,
                     "Walked this stretch just now, path is walkable. (Illustrative demo observation)",
                     8 + (i * 7) % 40, "passable"))
    return [Report(id=rid, category=cat, severity=sev, latitude=lat, longitude=lng, description=desc,
                   created_at=iso(now - timedelta(minutes=mins)), source="seed_demo", observation=obs,
                   location_source="seed") for rid, cat, sev, lat, lng, desc, mins, obs in rows]

"""Historical flood intelligence: JSON dataset loader (hot-reloads on file change) + filters + summary."""
import json
import logging
from collections import Counter
from typing import Optional

from .. import config as C
from ..schemas import HistoricalLocation

log = logging.getLogger("rainroute.historical")
DISCLAIMER = ("Historical records show where flooding or waterlogging was reported in the past. They do not mean a "
              "location is flooded now, and coordinates are approximate.")
HAZARD_TYPES = ["lake_overflow", "road_waterlogging", "underpass_flooding", "stormwater_drain_overflow",
                "residential_inundation", "other"]
RISK_LEVELS = ["high", "medium", "low", "unclassified"]

_state = {"mtime": None, "locations": [], "last_updated": None}


def _load():
    path = C.HISTORICAL_FILE
    m = path.stat().st_mtime
    if _state["mtime"] == m:
        return
    raw = json.loads(path.read_text(encoding="utf-8"))
    items = raw if isinstance(raw, list) else raw.get("locations", [])
    last = None if isinstance(raw, list) else raw.get("last_updated")
    out = []
    for it in items:
        try:
            out.append(HistoricalLocation.model_validate(it))
        except Exception as e:  # noqa
            log.warning("Skipping invalid historical record %s: %s", it.get("id") or it.get("name"), e)
    _state.update(mtime=m, locations=out, last_updated=last or max((l.last_updated for l in out), default=None))


def all_locations() -> list[HistoricalLocation]:
    _load()
    return _state["locations"]


def last_updated() -> Optional[str]:
    _load()
    return _state["last_updated"]


def get(hid: str) -> Optional[HistoricalLocation]:
    return next((l for l in all_locations() if l.id == hid), None)


def filter_locations(area=None, hazard_type=None, risk_level=None) -> list[HistoricalLocation]:
    out = all_locations()
    if area:
        out = [l for l in out if (l.area or "").lower() == area.lower()]
    if hazard_type:
        out = [l for l in out if l.hazard_type == hazard_type]
    if risk_level:
        out = [l for l in out if l.risk_level == risk_level]
    return out


def summary() -> dict:
    locs = all_locations()
    return {"total": len(locs), "last_updated": last_updated(),
            "by_area": dict(Counter(l.area or "unknown" for l in locs)),
            "by_hazard_type": dict(Counter(l.hazard_type for l in locs)),
            "by_risk_level": dict(Counter(l.risk_level for l in locs)),
            "by_coordinate_quality": dict(Counter(l.coordinate_quality for l in locs)),
            "with_source_url": sum(1 for l in locs if l.source_url),
            "areas": sorted({l.area for l in locs if l.area}), "hazard_types": HAZARD_TYPES,
            "risk_levels": RISK_LEVELS, "disclaimer": DISCLAIMER}

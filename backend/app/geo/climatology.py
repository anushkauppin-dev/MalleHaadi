"""Real rain history per forecast-grid cell (built by `python -m geo.fetch_climatology` from Open-Meteo ERA5).

Used when the forecast is dry or unavailable: a typical heavy rain hour *for that place* (99th percentile of wet hours, 2020-2025)
is applied to the road susceptibility, which itself comes from terrain, drains and past flood records. No incident has to exist.
"""
import json
from functools import lru_cache

from .. import config as C
from . import rainfall

DESIGN_HOURS = 3        # how long the design rain is assumed to last


@lru_cache(maxsize=1)
def _load() -> dict | None:
    try:
        return json.loads(C.CLIMATOLOGY_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def available() -> bool:
    return _load() is not None


def meta() -> dict | None:
    d = _load()
    return None if d is None else {k: d[k] for k in ("source", "license", "period", "built_at", "note")}


def design_mm(lon: float, lat: float) -> float | None:
    """99th-percentile wet-hour rain (mm/h) for the cell containing the point; None outside the grid or without data."""
    d = _load()
    if d is None:
        return None
    c = d["cells"].get(f"{int((lon - rainfall.W) / rainfall.STEP)}-{int((lat - rainfall.S) / rainfall.STEP)}")
    return None if c is None else c["p99_mm_h"]

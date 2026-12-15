"""City rainfall forecast grid (Open-Meteo). Forecast cells, not sensors. Missing values stay None."""
import asyncio
import json
import logging
import time
from datetime import datetime, timedelta, timezone

from ..services import weather as wx
from ..services.geo import iso
from . import db

log = logging.getLogger("rainroute.rainfall")
W, S, E, N, STEP = 77.3, 12.7, 77.9, 13.3, 0.1
NX = NY = 6
TTL_S = 900
HOURS = 24
ATTRIBUTION = 'Weather data by <a href="https://open-meteo.com/">Open-Meteo.com</a> (CC BY 4.0)'
RESOLUTION = ("0.1 degree display cells (about 11 km), each filled with one Open-Meteo forecast for its centre. "
              "Neighbouring cells can share the same model grid value. These are forecasts, not rain gauges.")
_state = {"at": 0.0, "grid": None, "attempt": 0.0}
_lock = asyncio.Lock()


def _centres():
    return [(x, y, round(W + (x + .5) * STEP, 3), round(S + (y + .5) * STEP, 3)) for y in range(NY) for x in range(NX)]


async def grid() -> dict:
    """{data_mode, fetched_at: datetime|None, hours:[utc datetime], cells:{(x,y):{mm,prob}}}. Never raises."""
    async with _lock:
        now = time.time()
        g = _state["grid"]
        if g and now - _state["at"] < TTL_S:
            return g | {"data_mode": "cached" if g["data_mode"] == "live" else g["data_mode"]}
        if now - _state["attempt"] < 60 and _state["attempt"] > _state["at"]:
            return _stale(g)
        _state["attempt"] = now
        fr = await wx.fetch_points([(la, lo) for _, _, lo, la in _centres()], force=True)
        hour0 = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        cells, ok = {}, 0
        base = None
        for x, y, lo, la in _centres():
            pd = fr.points.get(wx.dedupe_key(la, lo))
            mm, pr = [None] * HOURS, [None] * HOURS
            if pd:
                # provider times are local to the point; IST has a :30 offset, so label each row by its own UTC instant
                rows = [(datetime.fromisoformat(r["time"]).replace(tzinfo=timezone.utc) - timedelta(seconds=pd.utc_offset), r) for r in pd.hourly]
                rows = [t for t in rows if t[0] > datetime.now(timezone.utc) - timedelta(hours=1)][:HOURS]
                if rows and base is None:
                    base = rows[0][0]
                for i, (_, r) in enumerate(rows):
                    mm[i], pr[i] = r.get("precipitation"), r.get("precipitation_probability")
            ok += any(v is not None for v in mm)
            cells[(x, y)] = {"mm": mm, "prob": pr}
        if ok == 0:
            return _stale(g)
        base = base or hour0
        g = {"data_mode": "live" if ok == len(cells) else "partial", "fetched_at": datetime.now(timezone.utc),
             "hours": [base + timedelta(hours=i) for i in range(HOURS)], "cells": cells, "error": fr.api_status.error}
        _state.update(at=now, grid=g)
        asyncio.create_task(_persist(g))
        return g


def _stale(g):
    if g is None:
        return {"data_mode": "unavailable", "fetched_at": None, "hours": [], "cells": {}, "error": "No forecast could be fetched."}
    # a stale grid is only usable for hours it actually covers
    return g | {"data_mode": "cached", "error": "Open-Meteo is not responding; showing the last successful forecast."}


async def _persist(g):
    try:
        rows = [{"c": f"{x}-{y}", "t": t.isoformat(), "mm": c["mm"][i], "p": c["prob"][i], "w": W + x * STEP, "s": S + y * STEP}
                for (x, y), c in g["cells"].items() for i, t in enumerate(g["hours"])]
        await db.execute("""INSERT INTO weather_cells SELECT 'open-meteo', r.c, r.t, %s, r.mm, r.p, %s, ST_MakeEnvelope(r.w, r.s, r.w+0.1, r.s+0.1, 4326)
            FROM json_to_recordset(%s) AS r(c text, t timestamptz, mm real, p real, w float8, s float8)
            ON CONFLICT (provider, cell_id, forecast_valid_at) DO UPDATE SET fetched_at=EXCLUDED.fetched_at, precipitation_mm=EXCLUDED.precipitation_mm,
              probability_pct=EXCLUDED.probability_pct""", (g["fetched_at"], RESOLUTION, json.dumps(rows)))
    except Exception as e:  # noqa: persistence is best effort
        log.warning("weather_cells persist failed: %s", e)


def value_at(g: dict, lon: float, lat: float, at: datetime) -> tuple[float | None, datetime | None]:
    """(mm in that hour, hour start) for the cell containing the point; (None, None) when not covered."""
    if not g["hours"]:
        return None, None
    i = int((at - g["hours"][0]).total_seconds() // 3600)
    cell = g["cells"].get((int((lon - W) / STEP), int((lat - S) / STEP)))
    if cell is None or not 0 <= i < len(g["hours"]):
        return None, None
    return cell["mm"][i], g["hours"][i]


async def geojson() -> dict:
    g = await grid()
    fa = g["fetched_at"]
    return {"data_kind": "forecast", "provider": "open-meteo", "data_mode": g["data_mode"], "fetched_at": iso(fa) if fa else None,
            "age_minutes": round((datetime.now(timezone.utc) - fa).total_seconds() / 60, 1) if fa else None, "resolution_note": RESOLUTION,
            "hours": [iso(h) for h in g["hours"]], "note": g.get("error"), "attribution": ATTRIBUTION,
            "cells": {"type": "FeatureCollection", "features": [
                {"type": "Feature", "id": y * NX + x, "properties": {"cell_id": f"{x}-{y}", **c},
                 "geometry": {"type": "Polygon", "coordinates": [[[round(a, 3), round(b, 3)] for a, b in (
                     (W + x * STEP, S + y * STEP), (W + (x + 1) * STEP, S + y * STEP), (W + (x + 1) * STEP, S + (y + 1) * STEP), (W + x * STEP, S + (y + 1) * STEP), (W + x * STEP, S + y * STEP))]]}}
                for (x, y), c in g["cells"].items()]}}

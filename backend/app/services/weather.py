"""Weather engine (Open-Meteo). Batched multi-coordinate calls, dedupe (0.01 deg), per-point 10 min cache,
requested vs returned coordinates, ETA-matched hourly forecast. Missing values are None, never 0."""
import logging
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx

from .. import config as C
from ..data import gazetteer
from ..schemas import (ApiStatus, CollectionApiStatus, CollectionCurrent, CollectionGridGroup, CollectionHourly,
                       CollectionPoint, CollectionSummary, Coord, DailyTotal, ExposureSummary, Grid, GridGroup,
                       HourlyPoint, Provenance, ReturnedCoord, RouteWeather, SegmentWeather, Weather, WeatherCollection,
                       WeatherCurrent, WeatherHistory, WeatherSample)
from .geo import iso

log = logging.getLogger("rainroute.weather")

CURRENT_VARS = "temperature_2m,precipitation,rain,weather_code,wind_speed_10m,relative_humidity_2m"
HOURLY_VARS = "temperature_2m,precipitation,rain,precipitation_probability,weather_code,wind_speed_10m,relative_humidity_2m"
BATCH = 50
LEVEL_ORDER = ["none", "light", "moderate", "heavy"]
WMO = {0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Fog",
       51: "Light drizzle", 53: "Drizzle", 55: "Dense drizzle", 61: "Light rain", 63: "Moderate rain",
       65: "Heavy rain", 80: "Rain showers", 81: "Moderate rain showers", 82: "Violent rain showers",
       95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Thunderstorm with heavy hail"}


# ---------- pure helpers ----------
def dedupe_key(lat: float, lng: float) -> tuple:
    d = C.WEATHER_DEDUPE_DECIMALS
    return (round(lat, d), round(lng, d))


def dedupe_points(points: list[tuple]) -> tuple[dict, list[tuple]]:
    """points = [(lat,lng)]. Returns (unique {key: first (lat,lng)}, per-input keys)."""
    unique: dict = {}
    keys = []
    for lat, lng in points:
        k = dedupe_key(lat, lng)
        unique.setdefault(k, (lat, lng))
        keys.append(k)
    return unique, keys


def grid_cell_key(lat: float, lng: float) -> str:
    return f"{lat:.4f},{lng:.4f}"


def exposure_level(mm: Optional[float]) -> str:
    if mm is None:
        return "unknown"
    if mm >= C.RAIN_HEAVY_MM:
        return "heavy"
    if mm >= C.RAIN_MODERATE_MM:
        return "moderate"
    if mm > 0:
        return "light"
    return "none"


def worst_level(levels: list[str]) -> str:
    known = [l for l in levels if l in LEVEL_ORDER]
    return max(known, key=LEVEL_ORDER.index) if known else "unknown"


@dataclass
class PointData:
    requested: tuple
    returned: Optional[tuple]          # (lat, lng, elevation)
    current: dict
    hourly: list                       # list of dict rows, local naive time strings
    utc_offset: int
    timezone: Optional[str]
    fetched_at: float = field(default_factory=time.time)


@dataclass
class FetchResult:
    points: dict                       # dedupe key -> PointData
    api_status: CollectionApiStatus
    units: dict
    cache_hit: bool


def hourly_row_at(pd: Optional[PointData], eta_utc: datetime) -> Optional[dict]:
    """Hourly row nearest to the ETA (compared in the point's local time)."""
    if pd is None:
        return None
    local = eta_utc + timedelta(seconds=pd.utc_offset)
    nearest = (local + timedelta(minutes=30)).replace(minute=0, second=0, microsecond=0)
    key = nearest.strftime("%Y-%m-%dT%H:%M")
    for row in pd.hourly:
        if row["time"] == key:
            return row
    return None


def segment_weather(sample_id: str, pd: Optional[PointData], eta_utc: datetime) -> SegmentWeather:
    row = hourly_row_at(pd, eta_utc)
    if row is None:
        return SegmentWeather(sample_id=sample_id)
    return SegmentWeather(sample_id=sample_id, expected_time=row["time"], precipitation_mm=row.get("precipitation"),
                          rain_mm=row.get("rain"), precipitation_probability_pct=row.get("precipitation_probability"),
                          temperature_c=row.get("temperature_2m"), weather_code=_int(row.get("weather_code")),
                          wind_kmh=row.get("wind_speed_10m"), humidity_pct=row.get("relative_humidity_2m"),
                          exposure=exposure_level(row.get("precipitation")))


def _int(v):
    return None if v is None else int(v)


# ---------- HTTP ----------
_cache: dict = {}


def _parse(item: dict, requested: tuple) -> PointData:
    cur = dict(item.get("current") or {})
    h = item.get("hourly") or {}
    times = h.get("time") or []
    rows = []
    for i, t in enumerate(times):
        row = {"time": t}
        for k in HOURLY_VARS.split(","):
            arr = h.get(k)
            row[k] = arr[i] if arr is not None and i < len(arr) else None
        rows.append(row)
    return PointData(requested=requested, returned=(item.get("latitude"), item.get("longitude"), item.get("elevation")),
                     current=cur, hourly=rows, utc_offset=int(item.get("utc_offset_seconds") or 0),
                     timezone=item.get("timezone"))


async def fetch_points(points: list[tuple], force: bool = False, allow_stale: bool = False) -> FetchResult:
    """Fetch (deduplicated, cached) weather for [(lat,lng)]. Never raises."""
    global _last_units
    unique, _ = dedupe_points(points)
    out, missing = {}, {}
    now = time.time()
    for k, ll in unique.items():
        hit = _cache.get(k)
        if hit and not force and (allow_stale or now - hit.fetched_at < C.WEATHER_CACHE_TTL_S):
            out[k] = hit
        else:
            missing[k] = ll
    status = CollectionApiStatus(ok=True, requested_points=len(points), deduplicated_points=len(unique), url=C.OPEN_METEO_URL)
    units: dict = {}
    if not missing:
        return FetchResult(out, status, _last_units, True)
    keys = list(missing)
    total_ms, errors, last_http = 0.0, [], None
    async with httpx.AsyncClient(timeout=C.HTTP_TIMEOUT_S, headers={"User-Agent": C.USER_AGENT}) as c:
        for i in range(0, len(keys), BATCH):
            chunk = keys[i:i + BATCH]
            params = {"latitude": ",".join(str(missing[k][0]) for k in chunk),
                      "longitude": ",".join(str(missing[k][1]) for k in chunk),
                      "current": CURRENT_VARS, "hourly": HOURLY_VARS, "forecast_days": 2,
                      "timezone": C.WEATHER_TZ}
            t0 = time.time()
            try:
                r = await c.get(C.OPEN_METEO_URL, params=params)
                total_ms += (time.time() - t0) * 1000
                last_http = r.status_code
                r.raise_for_status()
                data = r.json()
                items = data if isinstance(data, list) else [data]
                if len(items) != len(chunk):
                    raise RuntimeError(f"expected {len(chunk)} locations, got {len(items)}")
                for k, item in zip(chunk, items):
                    pd = _parse(item, missing[k])
                    _cache[k] = pd
                    out[k] = pd
                if items:
                    units = {"current": items[0].get("current_units", {}), "hourly": items[0].get("hourly_units", {})}
            except Exception as e:  # noqa
                total_ms += (time.time() - t0) * 1000
                errors.append(f"{type(e).__name__}: {e}"[:200])
                log.warning("Open-Meteo batch failed: %s", e)
    if units:
        _last_units = units
    status.http_status, status.latency_ms = last_http, round(total_ms, 1)
    status.ok = not errors
    status.error = "; ".join(errors) or None
    return FetchResult(out, status, units or _last_units, False)


_last_units: dict = {}


# ---------- /weather (single point, v1 shape + grid) ----------
def _local_now_key(pd: PointData) -> str:
    return (datetime.now(timezone.utc) + timedelta(seconds=pd.utc_offset)).replace(minute=0, second=0, microsecond=0).strftime("%Y-%m-%dT%H:%M")


def _next_hours(pd: PointData, n: int) -> list:
    start = _local_now_key(pd)
    idx = next((i for i, r in enumerate(pd.hourly) if r["time"] >= start), len(pd.hourly))   # past the data: nothing, never old hours
    return pd.hourly[idx: idx + n]


def point_rain_level(pd: PointData) -> str:
    vals = [pd.current.get("precipitation")] + [r.get("precipitation") for r in _next_hours(pd, 3)]
    known = [v for v in vals if v is not None]
    return exposure_level(max(known)) if known else "unknown"


def fallback_weather(lat, lng, reason: str) -> Weather:
    return Weather(source="demo-fallback", is_live=False, fetched_at=iso(datetime.now(timezone.utc)),
                   latitude=lat, longitude=lng,
                   current=WeatherCurrent(summary="Weather unavailable (demo fallback, not live)"),
                   forecast_hourly=[], rain_level="unknown",
                   note=f"Live weather unavailable ({reason}). No weather values are shown; nothing is assumed.")


def weather_from_point(lat, lng, pd: Optional[PointData], fr: Optional[FetchResult] = None) -> Weather:
    if pd is None:
        return fallback_weather(lat, lng, (fr.api_status.error if fr else None) or "no data")
    cur = pd.current
    code = _int(cur.get("weather_code"))
    ret = ReturnedCoord(lat=pd.returned[0], lng=pd.returned[1], elevation_m=pd.returned[2])
    return Weather(
        source="open-meteo", is_live=True, fetched_at=iso(datetime.fromtimestamp(pd.fetched_at, timezone.utc)),
        latitude=lat, longitude=lng,
        current=WeatherCurrent(precipitation_mm=cur.get("precipitation"), rain_mm=cur.get("rain"),
                               temperature_c=cur.get("temperature_2m"), humidity_pct=cur.get("relative_humidity_2m"),
                               wind_kmh=cur.get("wind_speed_10m"), weather_code=code,
                               summary=WMO.get(code, "Weather data from Open-Meteo") if code is not None else "Weather data from Open-Meteo"),
        forecast_hourly=[HourlyPoint(time=r["time"], precipitation_mm=r.get("precipitation"),
                                     precipitation_probability_pct=r.get("precipitation_probability"))
                         for r in _next_hours(pd, 12)],
        rain_level=point_rain_level(pd), note=None,
        grid=Grid(requested=Coord(lat=pd.requested[0], lng=pd.requested[1]), returned=ret,
                  grid_cell_key=grid_cell_key(ret.lat, ret.lng)),
        units=(fr.units if fr else _last_units), timezone=pd.timezone, utc_offset_seconds=pd.utc_offset)


async def get_weather(lat: float, lng: float) -> Weather:
    fr = await fetch_points([(lat, lng)])
    return weather_from_point(lat, lng, fr.points.get(dedupe_key(lat, lng)), fr)


# ---------- route sampling ----------
def build_route_weather(route_id: str, samples_spec: list, fr: FetchResult) -> tuple[RouteWeather, list[SegmentWeather]]:
    """samples_spec = [(distance_along_m, eta_utc, lat, lng)]. Returns (RouteWeather, per-sample expected weather)."""
    samples, groups = [], {}
    for i, (dist, eta, lat, lng) in enumerate(samples_spec):
        sid = f"{route_id}_s{i}"
        pd = fr.points.get(dedupe_key(lat, lng))
        exp = segment_weather(sid, pd, eta)
        if pd is not None:
            req = Coord(lat=pd.requested[0], lng=pd.requested[1])
            ret = ReturnedCoord(lat=pd.returned[0], lng=pd.returned[1], elevation_m=pd.returned[2])
            key = grid_cell_key(ret.lat, ret.lng)
            groups.setdefault(key, GridGroup(grid_cell_key=key, returned=Coord(lat=ret.lat, lng=ret.lng), sample_ids=[])).sample_ids.append(sid)
            cur = {k: pd.current.get(k) for k in ("time", *CURRENT_VARS.split(","))}
        else:
            req, ret, key, cur = Coord(lat=lat, lng=lng), None, None, {}
        samples.append(WeatherSample(id=sid, index=i, distance_along_m=round(dist, 1), eta=iso(eta),
                                     point=Coord(lat=lat, lng=lng), requested=req, returned=ret, grid_cell_key=key,
                                     current=cur, expected=exp))
    mms = [(s.expected.precipitation_mm, s.id) for s in samples if s.expected.precipitation_mm is not None]
    probs = [s.expected.precipitation_probability_pct for s in samples if s.expected.precipitation_probability_pct is not None]
    wettest = max(mms)[1] if mms and max(mms)[0] > 0 else None
    exposure = ExposureSummary(level=worst_level([s.expected.exposure for s in samples]),
                               max_precipitation_mm=max((m for m, _ in mms), default=None),
                               max_probability_pct=max(probs, default=None), wettest_sample_id=wettest)
    live = bool(fr.api_status.ok and any(s.returned for s in samples))
    fetched = max((p.fetched_at for p in fr.points.values()), default=time.time())
    rw = RouteWeather(is_live=live, fetched_at=iso(datetime.fromtimestamp(fetched, timezone.utc)), samples=samples,
                      grid_groups=list(groups.values()), exposure=exposure,
                      api_status=ApiStatus(**fr.api_status.model_dump(exclude={"url"})))
    return rw, [s.expected for s in samples]


# ---------- collection ----------
STALE_MAX_S = 6 * 3600      # after a provider failure an earlier fetch may be shown this long, labelled cached


def _usable(p: CollectionPoint) -> bool:
    return p.current.precipitation is not None and any(h.precipitation is not None for h in p.hourly)


def provenance(pts: list, status: CollectionApiStatus, cache_hit: bool, collected: Optional[float]) -> Provenance:
    """live = fetched now; cached = earlier fetch; partial = some places have no usable data; fallback = none has."""
    failed = [p.id for p in pts if not _usable(p)]
    n_ok = len(pts) - len(failed)
    mode = "fallback" if not n_ok else "partial" if failed else "cached" if cache_hit or not status.ok else "live"
    at = iso(datetime.fromtimestamp(collected, timezone.utc)) if collected else None
    note = {"fallback": "No forecast available. Nothing is assumed.", "partial": f"No usable data for {len(failed)} of {len(pts)} places.",
            "live": None, "cached": None if status.ok else "The weather provider failed. Showing the last successful forecast."}[mode]
    return Provenance(data_mode=mode, collected_at=at or iso(datetime.now(timezone.utc)), last_successful_update=at,
                      freshness_minutes=round((time.time() - collected) / 60, 1) if collected else None,
                      cache_ttl_s=C.WEATHER_CACHE_TTL_S, cache_hit=cache_hit, locations_total=len(pts), locations_ok=n_ok,
                      api_status=status.model_copy(update={"useful_data": n_ok > 0}), locations_failed=failed, note=note)


_collection: Optional[tuple] = None   # (time, WeatherCollection)


def locations() -> list[dict]:
    out = []
    for n in gazetteer.WEATHER_LOCATION_NAMES:
        p = next(p for p in gazetteer.PLACES if p["name"] == n)
        out.append({"id": p["id"], "name": n, "area": p["area"], "latitude": p["latitude"],
                    "longitude": p["longitude"], "is_default_origin": n == "BMSIT"})
    return out


def _collection_point(loc: dict, pd: Optional[PointData]) -> CollectionPoint:
    if pd is None:
        return CollectionPoint(id=loc["id"], name=loc["name"], area=loc["area"],
                               requested=Coord(lat=loc["latitude"], lng=loc["longitude"]), current=CollectionCurrent(),
                               hourly=[], rain_level="unknown")
    cur = pd.current
    code = _int(cur.get("weather_code"))
    ret = ReturnedCoord(lat=pd.returned[0], lng=pd.returned[1], elevation_m=pd.returned[2])
    return CollectionPoint(
        id=loc["id"], name=loc["name"], area=loc["area"], requested=Coord(lat=pd.requested[0], lng=pd.requested[1]),
        returned=ret, grid_cell_key=grid_cell_key(ret.lat, ret.lng),
        current=CollectionCurrent(time=cur.get("time"), temperature_2m=cur.get("temperature_2m"),
                                  precipitation=cur.get("precipitation"), rain=cur.get("rain"), weather_code=code,
                                  wind_speed_10m=cur.get("wind_speed_10m"),
                                  relative_humidity_2m=cur.get("relative_humidity_2m"),
                                  summary=WMO.get(code, "Weather data from Open-Meteo") if code is not None else "Weather code not provided"),
        hourly=[CollectionHourly(time=r["time"], temperature_2m=r.get("temperature_2m"), precipitation=r.get("precipitation"),
                                 rain=r.get("rain"), precipitation_probability=r.get("precipitation_probability"),
                                 weather_code=_int(r.get("weather_code")), wind_speed_10m=r.get("wind_speed_10m"),
                                 relative_humidity_2m=r.get("relative_humidity_2m")) for r in _next_hours(pd, 24)],
        rain_level=point_rain_level(pd))


async def get_collection(refresh: bool = False) -> WeatherCollection:
    global _collection
    if not refresh and _collection and time.time() - _collection[0] < C.WEATHER_CACHE_TTL_S:
        c = _collection[1].model_copy(deep=True)
        c.cache_hit = True
        c.freshness_minutes = round((time.time() - _collection[0]) / 60, 1)
        c.provenance = provenance(c.points, c.api_status, True, _collection[0])
        return c
    locs = locations()
    fr = await fetch_points([(l["latitude"], l["longitude"]) for l in locs], force=refresh)
    if not fr.api_status.ok:
        for l in locs:
            k = dedupe_key(l["latitude"], l["longitude"])
            old = _cache.get(k)
            if k not in fr.points and old and time.time() - old.fetched_at < STALE_MAX_S:
                fr.points[k] = old
    pts = [_collection_point(l, fr.points.get(dedupe_key(l["latitude"], l["longitude"]))) for l in locs]
    groups: dict = {}
    for p in pts:
        if p.grid_cell_key:
            g = groups.setdefault(p.grid_cell_key, CollectionGridGroup(grid_cell_key=p.grid_cell_key,
                                                                        returned=Coord(lat=p.returned.lat, lng=p.returned.lng),
                                                                        point_ids=[], point_names=[]))
            g.point_ids.append(p.id)
            g.point_names.append(p.name)
    temps = [p.current.temperature_2m for p in pts if p.current.temperature_2m is not None]
    maxes = []
    for p in pts:
        vals = [h.precipitation for h in p.hourly if h.precipitation is not None]
        if p.current.precipitation is not None:
            vals.append(p.current.precipitation)
        maxes.append((max(vals) if vals else None, p.id))
    known = [m for m in maxes if m[0] is not None]
    probs = [h.precipitation_probability for p in pts for h in p.hourly if h.precipitation_probability is not None]
    wettest = max(known)[1] if known and max(known)[0] > 0 else None
    summary = CollectionSummary(avg_temperature_c=round(sum(temps) / len(temps), 1) if temps else None,
                                max_precipitation_mm=max((m for m, _ in known), default=None),
                                max_probability_pct=max(probs, default=None), wettest_point_id=wettest,
                                points_with_rain=sum(1 for p in pts if p.rain_level in ("light", "moderate", "heavy")))
    ok = fr.api_status.ok and any(p.returned for p in pts)
    tz = next((pd.timezone for pd in fr.points.values() if pd.timezone), None)
    newest = max((pd.fetched_at for pd in fr.points.values()), default=None)
    collected = newest or time.time()
    col = WeatherCollection(collected_at=iso(datetime.fromtimestamp(collected, timezone.utc)), is_live=ok, timezone=tz,
                            units=fr.units, api_status=fr.api_status, freshness_minutes=round((time.time() - collected) / 60, 1),
                            cache_hit=fr.cache_hit, points=pts, grid_groups=list(groups.values()), summary=summary,
                            provenance=provenance(pts, fr.api_status, fr.cache_hit, newest))
    if ok:
        _collection = (collected, col.model_copy(deep=True))
    return col


# ---------- archive ----------
_hist_cache: dict = {}


async def get_history(lat: float, lng: float, start_date: str, end_date: str) -> WeatherHistory:
    key = (round(lat, 2), round(lng, 2), start_date, end_date)
    hit = _hist_cache.get(key)
    if hit and time.time() - hit[0] < C.WEATHER_CACHE_TTL_S:
        return hit[1]
    params = {"latitude": lat, "longitude": lng, "start_date": start_date, "end_date": end_date,
              "hourly": "temperature_2m,precipitation,rain,relative_humidity_2m,wind_speed_10m",
              "daily": "precipitation_sum", "timezone": C.WEATHER_TZ}
    status = ApiStatus(ok=False, requested_points=1, deduplicated_points=1)
    base = dict(requested=Coord(lat=lat, lng=lng), start_date=start_date, end_date=end_date)
    t0 = time.time()
    try:
        async with httpx.AsyncClient(timeout=C.HTTP_TIMEOUT_S + 8, headers={"User-Agent": C.USER_AGENT}) as c:
            r = await c.get(C.OPEN_METEO_ARCHIVE_URL, params=params)
        status.http_status, status.latency_ms = r.status_code, round((time.time() - t0) * 1000, 1)
        r.raise_for_status()
        d = r.json()
        h = d.get("hourly") or {}
        times = h.get("time") or []
        rows = [{"time": t, **{k: (v[i] if i < len(v) else None) for k, v in h.items() if k != "time"}} for i, t in enumerate(times)]
        dd = d.get("daily") or {}
        daily = [DailyTotal(date=t, precipitation_sum_mm=(dd.get("precipitation_sum") or [None] * len(dd.get("time", [])))[i])
                 for i, t in enumerate(dd.get("time") or [])]
        status.ok = True
        res = WeatherHistory(**base, returned=ReturnedCoord(lat=d["latitude"], lng=d["longitude"], elevation_m=d.get("elevation")),
                             timezone=d.get("timezone"), units={"hourly": d.get("hourly_units", {}), "daily": d.get("daily_units", {})},
                             hourly=rows, daily_totals=daily, api_status=status)
        _hist_cache[key] = (time.time(), res)
        return res
    except Exception as e:  # noqa
        status.latency_ms = status.latency_ms or round((time.time() - t0) * 1000, 1)
        status.error = f"{type(e).__name__}: {e}"[:300]
        log.warning("archive failed: %s", e)
        return WeatherHistory(**base, hourly=[], daily_totals=[], api_status=status)


def hourly_rows(pd: Optional[PointData]) -> list:
    return pd.hourly if pd else []


def local_now_key(pd: PointData) -> str:
    return _local_now_key(pd)


def apply_rain_override(rw: RouteWeather, expected: list, mm: float, prob: Optional[float]) -> None:
    """Simulation only: force precipitation at every sample (weather exposure only; never a ground observation)."""
    for e in expected + [s.expected for s in rw.samples]:
        e.precipitation_mm, e.rain_mm = mm, mm
        if prob is not None:
            e.precipitation_probability_pct = prob
        e.exposure = exposure_level(mm)
    rw.exposure = ExposureSummary(level=exposure_level(mm), max_precipitation_mm=mm,
                                  max_probability_pct=prob if prob is not None else rw.exposure.max_probability_pct,
                                  wettest_sample_id=rw.samples[0].id if rw.samples and mm > 0 else None)
    rw.note = rw.note + " SIMULATED rain override applied."


# ---------- report verification context (v6) ----------
class WeatherUnavailable(RuntimeError):
    """Open-Meteo could not provide the report-time weather. Callers must treat it as missing data, never as zero rain."""


@dataclass
class ReportWeather:
    hourly: list                    # [{"time": "YYYY-MM-DDTHH:MM" (UTC), "precipitation", "rain", "precipitation_probability"}]; values may be None
    grid: Optional[tuple]           # (lat, lng, elevation_m) returned by Open-Meteo
    fetched_at: str
    source_url: str


async def fetch_report_weather(lat: float, lng: float) -> ReportWeather:
    """Past 24 h + next 24 h of hourly precipitation for one point, in UTC. Raises WeatherUnavailable; never invents values.
    Past-hour values from the forecast API are model analysis, not rain-gauge observations."""
    params = {"latitude": lat, "longitude": lng, "hourly": "precipitation,rain,precipitation_probability",
              "past_days": 1, "forecast_days": 1, "timezone": "GMT"}
    try:
        async with httpx.AsyncClient(timeout=C.VERIFY_WEATHER_TIMEOUT_S, headers={"User-Agent": C.USER_AGENT}) as c:
            r = await c.get(C.OPEN_METEO_URL, params=params)
            r.raise_for_status()
            d = r.json()
    except Exception as e:  # noqa
        raise WeatherUnavailable(f"{type(e).__name__}: {e}"[:200]) from e
    h = d.get("hourly") or {}
    times = h.get("time") or []
    if not times:
        raise WeatherUnavailable("Open-Meteo returned no hourly data.")
    rows = []
    for i, t in enumerate(times):
        row = {"time": t}
        for k in ("precipitation", "rain", "precipitation_probability"):
            arr = h.get(k)
            row[k] = arr[i] if arr is not None and i < len(arr) else None
        rows.append(row)
    grid = (d.get("latitude"), d.get("longitude"), d.get("elevation")) if d.get("latitude") is not None else None
    return ReportWeather(rows, grid, datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), C.OPEN_METEO_URL)

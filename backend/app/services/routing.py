import hashlib
import logging
import math
import time

import httpx

from .. import config
from ..schemas import RouteGeometry
from . import steps as stp
from .geo import haversine_m, point_to_polyline_m

log = logging.getLogger("rainroute.routing")
_cache: dict = {}
CACHE_TTL_S = 300
WALK_SPEED_MS = 1.25


def in_bbox(lat, lng) -> bool:
    b = config.BBOX
    return b["lat_min"] <= lat <= b["lat_max"] and b["lng_min"] <= lng <= b["lng_max"]


def configured_provider() -> str:
    return "graphhopper" if config.ROUTING_PROVIDER == "graphhopper" else "ors" if config.ORS_API_KEY else "osrm"


def route_id(coords) -> str:
    key = ";".join(f"{c[0]:.5f},{c[1]:.5f}" for c in coords)
    return "route_" + hashlib.sha1(key.encode()).hexdigest()[:8]


async def _osrm(client, pts, alternatives):
    path = ";".join(f"{lng},{lat}" for lat, lng in pts)
    url = f"{config.OSRM_BASE}/{path}"
    r = await client.get(url, params={"alternatives": "true" if alternatives else "false",
                                      "overview": "full", "geometries": "geojson",
                                      "steps": "true"})
    r.raise_for_status()
    d = r.json()
    if d.get("code") != "Ok":
        raise RuntimeError(f"OSRM code {d.get('code')}")
    out = []
    for rt in d.get("routes", []):
        coords = [[p[1], p[0]] for p in rt["geometry"]["coordinates"]]
        # OSRM foot demo server reports odd durations; derive from distance for consistency
        out.append((coords, float(rt["distance"]), float(rt["distance"]) / WALK_SPEED_MS, stp.osrm_steps(rt)))
    return out


async def _graphhopper(start, end):
    from ..geo import graphhopper as gh
    out = []
    for p in await gh.route(start, end, "foot", 3):
        coords = [[c[1], c[0]] for c in p["points"]["coordinates"]]
        out.append((coords, float(p["distance"]), p["time"] / 1000, stp.graphhopper_steps(p)))
    return out


async def _ors(client, start, end):
    r = await client.post(config.ORS_URL, headers={"Authorization": config.ORS_API_KEY},
                          json={"coordinates": [[start[1], start[0]], [end[1], end[0]]],
                                "alternative_routes": {"target_count": 3, "share_factor": 0.6, "weight_factor": 1.6},
                                "instructions": True, "language": "en"})
    r.raise_for_status()
    out = []
    for f in r.json().get("features", []):
        sm = f["properties"]["summary"]
        coords = [[p[1], p[0]] for p in f["geometry"]["coordinates"]]
        out.append((coords, float(sm["distance"]), float(sm["duration"]), stp.ors_steps(f, coords)))
    if not out:
        raise RuntimeError("ORS returned no routes")
    return out


def _too_similar(a, b) -> bool:
    step = max(1, len(a) // 25)
    samples = a[::step]
    close = sum(1 for p in samples if point_to_polyline_m(p[0], p[1], b) < 40)
    return close / len(samples) > 0.8


def _straight(start, end, via):
    pts = [start, via, end]
    coords = []
    for (a, b) in zip(pts, pts[1:]):
        for i in range(10):
            t = i / 10
            coords.append([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    coords.append(list(end))
    dist = sum(haversine_m(*coords[i], *coords[i + 1]) for i in range(len(coords) - 1))
    return coords, dist * 1.25, dist * 1.25 / WALK_SPEED_MS, []


async def fetch_routes(start, end):
    """start/end = (lat,lng). Returns (list[RouteGeometry], provider, note)."""
    key = tuple(round(v, 5) for v in (*start, *end))
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < CACHE_TTL_S:
        return hit[1]
    cands = []  # (coords, dist, dur, source)
    note = None
    primary = "osrm"
    async with httpx.AsyncClient(timeout=config.HTTP_TIMEOUT_S, headers={"User-Agent": config.USER_AGENT}) as client:
        if config.ROUTING_PROVIDER == "graphhopper":
            try:
                for c in await _graphhopper(start, end):
                    cands.append((*c[:3], "graphhopper", c[3], "graphhopper"))
                primary = "graphhopper"
            except Exception as e:  # noqa
                log.warning("GraphHopper failed, falling back to public routing: %s", e)
                note = f"Self-hosted GraphHopper routing failed ({type(e).__name__}); fell back to a public routing service."
        if not cands and config.ORS_API_KEY:
            try:
                for c in await _ors(client, start, end):
                    cands.append((*c[:3], "ors", c[3], "ors" if c[3] else "none"))
                primary = "ors"
            except Exception as e:  # noqa
                log.warning("ORS failed, falling back to OSRM: %s", e)
                note = f"OpenRouteService failed ({type(e).__name__}); fell back to OSRM."
        if not cands:
            try:
                for c in await _osrm(client, [start, end], True):
                    cands.append((*c[:3], "osrm", c[3], "osrm" if c[3] else "none"))
            except Exception as e:  # noqa
                log.warning("OSRM primary failed: %s", e)
                note = "OSRM routing unavailable; routes are synthetic demo fallbacks, not real walking paths."
                primary = "demo-fallback"
        if len(cands) < 2 and primary != "graphhopper":     # GraphHopper's own alternatives are real; never pad them with synthetic detours
            mlat, mlng = (start[0] + end[0]) / 2, (start[1] + end[1]) / 2
            dlat, dlng = end[0] - start[0], end[1] - start[1]
            # perpendicular offset (~22% of trip length) in metric-ish space
            norm = math.hypot(dlat, dlng * math.cos(math.radians(mlat))) or 1e-6
            plat = -dlng * math.cos(math.radians(mlat)) / norm
            plng = dlat / norm / math.cos(math.radians(mlat))
            base_d = min([c[1] for c in cands] or [haversine_m(*start, *end) * 1.3])
            for scale in (0.2, 0.32, 0.12):
                for sign in (1, -1):
                    if len(cands) >= 3:
                        break
                    span = norm * scale
                    via = (mlat + sign * plat * span, mlng + sign * plng * span)
                    try:
                        got = await _osrm(client, [start, via, end], False)
                        alt = (*got[0][:3], "demo-fallback", got[0][3], "osrm" if got[0][3] else "none")
                    except Exception as e:  # noqa
                        log.warning("OSRM via failed: %s", e)
                        alt = (*_straight(start, end, via)[:3], "demo-fallback", [], "none")
                        note = "OSRM routing unavailable; routes are synthetic demo fallbacks, not real walking paths."
                    if alt[1] > base_d * 1.6 or alt[1] < base_d * 0.9:
                        continue
                    if all(not _too_similar(alt[0], c[0]) and not _too_similar(c[0], alt[0]) for c in cands):
                        cands.append(alt)
            if primary != "demo-fallback" and any(c[3] == "demo-fallback" for c in cands):
                note = ((note + " " if note else "") + f"Only one real walking route was returned by {primary.upper()}; additional "
                        "alternatives are synthetic via-point detours (source=demo-fallback).")
    routes = []
    for i, (coords, dist, dur, src, st, st_src) in enumerate(cands[:4]):
        if st_src == "none":
            sn = "No turn-by-turn available: this route is a straight-line fallback and no provider supplied maneuvers."
        elif src == "demo-fallback":
            sn = "Steps come from an OSRM request routed through a synthetic via-point (derived alternative, not a provider-ranked alternative)."
        elif st_src == "graphhopper":
            sn = None
        elif st_src == "osrm":
            sn = "Instructions composed from OSRM maneuver data; step durations are rescaled to walking speed."
        else:
            sn = None
        routes.append(RouteGeometry(id=route_id(coords), label=f"Route {chr(65 + i)}", distance_m=round(dist, 1),
                                    duration_s=round(dur, 1), coordinates=coords, source=src, steps=st,
                                    steps_source=st_src, steps_note=sn))
    provider = primary if any(r.source == primary for r in routes) else "demo-fallback"
    res = (routes, provider, note)
    if provider != "demo-fallback":
        _cache[key] = (time.time(), res)
    return res

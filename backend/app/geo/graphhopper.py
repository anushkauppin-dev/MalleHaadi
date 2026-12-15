"""GraphHopper 11.1 adapter: routing, snapping, alternatives, exact edge closures and edge penalties.

Closure mechanism: GraphHopper has no "block edge" request parameter. A PostGIS segment is identified by its OSM way id
(GraphHopper encoded value `osm_way_id`) AND a tiny polygon around the segment midpoint. Only edges matching both get
priority 0, so neighbouring roads, flyovers above an underpass and the rest of the same way stay open.
The result is never trusted blindly: callers re-check the returned path against the closed segment ids (see edges.match).
"""
import math
import os

import httpx

from .db import GeoUnavailable

GH_URL = os.getenv("GRAPHHOPPER_URL", "http://127.0.0.1:8989")
PROFILES = ("foot", "car")
DETAILS = ["osm_way_id", "edge_key", "time", "road_class"]


class NoRoute(RuntimeError):
    """GraphHopper answered, and there is no route under these constraints."""


def _box(lon: float, lat: float, r_m: float) -> list:
    dy = r_m / 110574.0
    dx = r_m / (111320.0 * math.cos(math.radians(lat)))
    return [[round(x, 7), round(y, 7)] for x, y in
            ((lon - dx, lat - dy), (lon + dx, lat - dy), (lon + dx, lat + dy), (lon - dx, lat + dy), (lon - dx, lat - dy))]


def custom_model(closed: list[dict], penalised: list[dict] = (), distance_influence: int | None = None) -> dict:
    """closed / penalised rows: {osm_way_id, mid_lon, mid_lat, length_m[, factor]}. factor in (0,1) lowers priority."""
    feats, prio = [], []
    for i, e in enumerate([*closed, *penalised]):
        aid = f"e{i}"
        r = max(0.5, min(4.0, e["length_m"] / 4))
        feats.append({"type": "Feature", "id": aid, "properties": {},
                      "geometry": {"type": "Polygon", "coordinates": [_box(e["mid_lon"], e["mid_lat"], r)]}})
        factor = "0" if i < len(closed) else f"{max(0.05, min(1.0, e['factor'])):.2f}"
        prio.append({"if": f"osm_way_id == {int(e['osm_way_id'])} && in_{aid}", "multiply_by": factor})
    cm = {"priority": prio, "areas": {"type": "FeatureCollection", "features": feats}}
    if distance_influence is not None:
        cm["distance_influence"] = distance_influence
    return cm


async def route(start: tuple, end: tuple, profile: str = "foot", alternatives: int = 1, model: dict | None = None) -> list[dict]:
    """start/end = (lat, lng). Returns GraphHopper paths (GeoJSON points, [lon,lat])."""
    body = {"profile": profile, "points": [[start[1], start[0]], [end[1], end[0]]], "points_encoded": False, "instructions": True,
            "details": DETAILS, "way_point_max_distance": 0, "locale": "en"}
    if model and (model.get("priority") or "distance_influence" in model):
        body["custom_model"] = model
    if alternatives > 1:
        body |= {"algorithm": "alternative_route", "alternative_route.max_paths": alternatives,
                 "alternative_route.max_weight_factor": 1.6, "alternative_route.max_share_factor": 0.7}
    try:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.post(f"{GH_URL}/route", json=body)
    except httpx.HTTPError as e:
        raise GeoUnavailable(f"GraphHopper unavailable: {type(e).__name__}") from e
    d = r.json()
    if r.status_code == 200:
        return d["paths"]
    msg = d.get("message", "")
    if "Connection between locations not found" in msg or "Cannot find point" in msg or "PointNotFound" in str(d) or "ConnectionNotFound" in str(d):
        raise NoRoute(msg)
    raise RuntimeError(f"GraphHopper {r.status_code}: {msg[:400]}")


async def info() -> dict:
    try:
        async with httpx.AsyncClient(timeout=4) as c:
            return (await c.get(f"{GH_URL}/info")).raise_for_status().json()
    except httpx.HTTPError as e:
        raise GeoUnavailable(f"GraphHopper unavailable: {type(e).__name__}") from e

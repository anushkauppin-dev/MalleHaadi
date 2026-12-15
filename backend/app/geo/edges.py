"""Map a GraphHopper path back to exact PostGIS road segments (shared identity: OSM way id + geometry)."""
import math

from shapely import wkb
from shapely.geometry import LineString

from . import db

TOL_M = 0.6


def _projector(lat0: float):
    kx, ky = 111320.0 * math.cos(math.radians(lat0)), 110574.0
    return lambda c: (c[0] * kx, c[1] * ky)


async def match(path: dict) -> tuple[list[dict], dict]:
    """Returns (ordered directed edges, quality). Each edge: segment_id, edge_id (':f'/':b'), offset_m, used_m + road attributes."""
    coords = path["points"]["coordinates"]
    ways = sorted({int(v) for _, _, v in path["details"]["osm_way_id"]})
    lons, lats = [c[0] for c in coords], [c[1] for c in coords]
    pad = 0.0005
    segs = await db.rows(
        """SELECT r.segment_id, r.osm_way_id, r.name, r.ref, r.road_class, r.length_m, r.is_tunnel, r.is_bridge, r.layer,
                  r.elevation_m, r.relative_elevation_m, ST_AsBinary(r.geometry) AS g,
                  ST_X(ST_LineInterpolatePoint(r.geometry,0.5)) AS mid_lon, ST_Y(ST_LineInterpolatePoint(r.geometry,0.5)) AS mid_lat,
                  s.score AS susceptibility, s.components, s.reason_codes
           FROM road_segments r LEFT JOIN road_susceptibility s USING (segment_id)
           WHERE r.osm_way_id = ANY(%s) AND r.geometry && ST_MakeEnvelope(%s,%s,%s,%s,4326)""",
        (ways, min(lons) - pad, min(lats) - pad, max(lons) + pad, max(lats) + pad))
    by_way: dict[int, list] = {}
    for s in segs:
        by_way.setdefault(s["osm_way_id"], []).append(s)
    proj = _projector(sum(lats) / len(lats))
    xy = [proj(c) for c in coords]
    cum = [0.0]
    for a, b in zip(xy, xy[1:]):
        cum.append(cum[-1] + math.dist(a, b))
    out, matched = [], 0.0
    for i, j, way in path["details"]["osm_way_id"]:
        if cum[j] - cum[i] < 0.01:
            continue
        line = LineString(xy[i:j + 1])
        corridor = line.buffer(TOL_M, cap_style="flat")
        hits = []
        for s in by_way.get(int(way), ()):
            geo = wkb.loads(bytes(s["g"]))
            g = LineString([proj(c) for c in geo.coords])
            used = g.intersection(corridor).length
            if used < min(1.5, g.length * 0.5):
                continue
            a, b = g.interpolate(0.25, normalized=True), g.interpolate(0.75, normalized=True)
            if used < g.length * 0.75:      # only the first/last edge of a trip is partially used
                part = g.intersection(corridor)
                part = max(part.geoms, key=lambda p: p.length) if hasattr(part, "geoms") else part
                a, b = part.interpolate(0.25, normalized=True), part.interpolate(0.75, normalized=True)
            pa, pb = line.project(a), line.project(b)
            hits.append((min(pa, pb), {k: v for k, v in s.items() if k != "g"} | {
                "edge_id": s["segment_id"] + (":f" if pa <= pb else ":b"), "used_m": round(used, 2),
                "coordinates": [[round(c[0], 7), round(c[1], 7)] for c in (geo.coords if pa <= pb else list(geo.coords)[::-1])]}))
            matched += used
        for off, e in sorted(hits, key=lambda h: h[0]):
            out.append(e | {"offset_m": round(cum[i] + off, 1)})
    total = cum[-1]
    return out, {"matched_fraction": round(min(1.0, matched / total), 4) if total else 1.0, "path_m": round(total, 1), "edges": len(out)}


SEG_COLS = """segment_id, osm_way_id, name, ref, road_class, length_m, is_tunnel, layer,
  ST_X(ST_LineInterpolatePoint(geometry,0.5)) AS mid_lon, ST_Y(ST_LineInterpolatePoint(geometry,0.5)) AS mid_lat"""


async def by_ids(ids: list[str]) -> list[dict]:
    return await db.rows(f"SELECT {SEG_COLS} FROM road_segments WHERE segment_id = ANY(%s) ORDER BY segment_id", (list(ids),))

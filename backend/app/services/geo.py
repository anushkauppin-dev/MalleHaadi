import math
from datetime import datetime, timezone

R = 6371000.0


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def haversine_m(lat1, lng1, lat2, lng2) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = p2 - p1
    dl = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def point_to_polyline_m(lat, lng, coords) -> float:
    """Min distance (m) from a point to a polyline of [lat,lng]; local equirectangular projection."""
    if not coords:
        return float("inf")
    kx = math.cos(math.radians(lat)) * math.pi / 180 * R
    ky = math.pi / 180 * R

    def proj(c):
        return ((c[1] - lng) * kx, (c[0] - lat) * ky)

    best = float("inf")
    if len(coords) == 1:
        x, y = proj(coords[0])
        return math.hypot(x, y)
    px, py = proj(coords[0])
    for c in coords[1:]:
        qx, qy = proj(c)
        dx, dy = qx - px, qy - py
        L2 = dx * dx + dy * dy
        t = 0.0 if L2 == 0 else max(0.0, min(1.0, -(px * dx + py * dy) / L2))
        d = math.hypot(px + t * dx, py + t * dy)
        if d < best:
            best = d
        px, py = qx, qy
    return best


def polyline_length_m(coords) -> float:
    return sum(haversine_m(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1])
               for i in range(len(coords) - 1))


def nearest_area(lat, lng, max_m: float = 3000.0):
    """Nearest known Bengaluru area name within max_m, else None."""
    from ..data.gazetteer import AREAS
    best, bd = None, float("inf")
    for name, la, lo in AREAS:
        d = haversine_m(lat, lng, la, lo)
        if d < bd:
            best, bd = name, d
    return best if bd <= max_m else None


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def parse_dt(s: str) -> datetime:
    """Parse an ISO-8601 string; naive values are treated as UTC."""
    d = parse_iso(s)
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def locate_on_polyline(lat, lng, coords):
    """Returns (distance_to_polyline_m, distance_along_polyline_m) for the nearest point on the polyline."""
    if len(coords) < 2:
        return float("inf"), 0.0
    kx = math.cos(math.radians(lat)) * math.pi / 180 * R
    ky = math.pi / 180 * R
    best, best_along, acc = float("inf"), 0.0, 0.0
    for i in range(len(coords) - 1):
        px, py = (coords[i][1] - lng) * kx, (coords[i][0] - lat) * ky
        qx, qy = (coords[i + 1][1] - lng) * kx, (coords[i + 1][0] - lat) * ky
        dx, dy = qx - px, qy - py
        L2 = dx * dx + dy * dy
        t = 0.0 if L2 == 0 else max(0.0, min(1.0, -(px * dx + py * dy) / L2))
        d = math.hypot(px + t * dx, py + t * dy)
        seg = math.sqrt(L2)
        if d < best:
            best, best_along = d, acc + t * seg
        acc += seg
    return best, best_along


def near_bbox(lat, lng, coords, pad_deg: float) -> bool:
    """Cheap reject: is the point inside the polyline's bounding box expanded by pad_deg?"""
    la = [c[0] for c in coords]
    lo = [c[1] for c in coords]
    return min(la) - pad_deg <= lat <= max(la) + pad_deg and min(lo) - pad_deg <= lng <= max(lo) + pad_deg

"""Route segmentation: split a [lat,lng] polyline into ~500 m segments with ETA. Pure functions."""
from dataclasses import dataclass
from datetime import datetime, timedelta

from .. import config as C
from .geo import haversine_m, polyline_length_m


@dataclass
class SegGeom:
    index: int
    start_m: float
    end_m: float
    coords: list
    eta: datetime

    @property
    def length_m(self) -> float:
        return self.end_m - self.start_m


def _interp(a, b, t):
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]


def point_at(coords, dist_m):
    """Point [lat,lng] at cumulative distance along the polyline (clamped)."""
    acc = 0.0
    for i in range(len(coords) - 1):
        d = haversine_m(*coords[i], *coords[i + 1])
        if acc + d >= dist_m and d > 0:
            return _interp(coords[i], coords[i + 1], (dist_m - acc) / d)
        acc += d
    return list(coords[-1])


def split_polyline(coords, target_m: float = C.SEGMENT_LENGTH_M, min_tail_m: float = C.MIN_TAIL_SEGMENT_M):
    """Returns list of (start_m, end_m, sub_coords). Last segment is shorter; a tail < min_tail_m is merged."""
    if len(coords) < 2:
        return []
    total = polyline_length_m(coords)
    if total <= 0:
        return []
    cuts = []
    k = 1
    while k * target_m < total - 1e-6:
        cuts.append(k * target_m)
        k += 1
    if cuts and total - cuts[-1] < min_tail_m:
        cuts.pop()
    bounds = [0.0] + cuts + [total]
    out = []
    for s, e in zip(bounds, bounds[1:]):
        sub = [point_at(coords, s)]
        acc = 0.0
        for i in range(len(coords) - 1):
            acc += haversine_m(*coords[i], *coords[i + 1])
            if s + 1e-6 < acc < e - 1e-6:
                sub.append(list(coords[i + 1]))
        sub.append(point_at(coords, e))
        out.append((s, e, sub))
    return out


def build_segments(coords, duration_s: float, departure: datetime, parts=None) -> list[SegGeom]:
    """ETA at segment start = departure + duration * (cumulative distance / total geometry length).
    `parts` may be a cached split_polyline(coords) result (geometry-only, independent of departure)."""
    parts = parts if parts is not None else split_polyline(coords)
    total = parts[-1][1] if parts else 0.0
    return [SegGeom(i, s, e, sub, departure + timedelta(seconds=duration_s * (s / total if total else 0)))
            for i, (s, e, sub) in enumerate(parts)]

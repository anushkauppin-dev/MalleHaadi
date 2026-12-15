"""Builds app/data/rain_climatology.json: real hourly rain history (Open-Meteo archive, ERA5 reanalysis) per forecast-grid cell.

Used when no rain is forecast: routes can still be ranked under a typical heavy-rain hour *for that place*, taken from what
actually fell there. Run: python -m geo.fetch_climatology   (about a minute; needs internet; safe to repeat)

ERA5 is a ~25 km reanalysis: it smooths short cloudbursts, so these are conservative, not worst-case, values.
"""
import json
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

W, S, STEP, NX, NY = 77.3, 12.7, 0.1, 6, 6      # must match app/geo/rainfall.py
START, END = "2020-01-01", "2025-12-31"
URL = "https://archive-api.open-meteo.com/v1/archive"
OUT = Path(__file__).resolve().parents[1] / "app" / "data" / "rain_climatology.json"
WET_MM = 0.1


def pct(sorted_vals: list[float], q: float) -> float:
    return sorted_vals[min(len(sorted_vals) - 1, int(q * len(sorted_vals)))]


def fetch(lat: float, lon: float) -> list:
    q = f"{URL}?latitude={lat}&longitude={lon}&start_date={START}&end_date={END}&hourly=precipitation&timezone=UTC"
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(q, headers={"User-Agent": "mallehaadi-build"}), timeout=90) as r:
                return json.load(r)["hourly"]["precipitation"]
        except Exception as e:                       # rate limit or network: back off and retry
            wait = 15 * (attempt + 1)
            print(f"  retry in {wait}s ({e})", file=sys.stderr)
            time.sleep(wait)
    raise SystemExit(f"Open-Meteo archive did not answer for {lat},{lon}")


def main():
    cells = {}
    for y in range(NY):
        for x in range(NX):
            lon, lat = round(W + (x + .5) * STEP, 3), round(S + (y + .5) * STEP, 3)
            vals = [v for v in fetch(lat, lon) if v is not None]
            wet = sorted(v for v in vals if v >= WET_MM)
            if len(wet) < 100:
                raise SystemExit(f"cell {x}-{y}: only {len(wet)} wet hours, refusing to publish a thin climatology")
            cells[f"{x}-{y}"] = {"lat": lat, "lng": lon, "hours": len(vals), "wet_hours": len(wet),
                                 "p90_mm_h": round(pct(wet, .90), 2), "p99_mm_h": round(pct(wet, .99), 2), "max_mm_h": round(wet[-1], 2)}
            print(f"cell {x}-{y} p99={cells[f'{x}-{y}']['p99_mm_h']} max={cells[f'{x}-{y}']['max_mm_h']}")
            time.sleep(1.5)
    OUT.write_text(json.dumps({
        "source": "Open-Meteo Historical Weather API (ERA5 reanalysis, hourly precipitation)",
        "license": "CC BY 4.0, https://open-meteo.com/en/license",
        "period": [START, END], "wet_hour_threshold_mm": WET_MM,
        "note": "p99_mm_h is the 99th percentile of wet hours (>= 0.1 mm) over the period. ERA5 smooths cloudbursts, so real peaks are higher.",
        "built_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "cells": cells}, indent=1))
    print("wrote", OUT)


if __name__ == "__main__":
    main()

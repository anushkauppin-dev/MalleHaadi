"""Geocoding: Open-Meteo -> Nominatim (1 req/s) -> built-in gazetteer. Bengaluru bbox only. Cached."""
import asyncio
import difflib
import logging
import time

import httpx

from .. import config as C
from ..data import gazetteer
from .geo import haversine_m, nearest_area

log = logging.getLogger("rainroute.geocode")
_cache: dict = {}
CACHE_TTL_S = 3600
_nom_lock = asyncio.Lock()
_nom_last = 0.0

# Default origin (BMSIT). Confirmed against the geocoder at startup; otherwise the constant is flagged approximate.
default_origin = {"id": "bmsit", "name": "BMSIT", "latitude": gazetteer.BMSIT_FALLBACK[0],
                  "longitude": gazetteer.BMSIT_FALLBACK[1], "area": "Yelahanka", "is_approximate": False,
                  "confirmed_by": "research (Nominatim)"}


def in_bbox(lat, lng) -> bool:
    b = C.BBOX
    return b["lat_min"] <= lat <= b["lat_max"] and b["lng_min"] <= lng <= b["lng_max"]


async def _open_meteo(q: str, limit: int) -> list[dict]:
    async with httpx.AsyncClient(timeout=C.HTTP_TIMEOUT_S, headers={"User-Agent": C.USER_AGENT}) as c:
        r = await c.get(C.OPEN_METEO_GEOCODE_URL, params={"name": q, "count": max(10, limit * 3), "language": "en",
                                                         "format": "json", "countryCode": "IN"})
        r.raise_for_status()
    out = []
    for it in r.json().get("results") or []:
        if not in_bbox(it["latitude"], it["longitude"]):
            continue
        parts = [it["name"]] + [it.get(k) for k in ("admin3", "admin2", "admin1") if it.get(k)]
        out.append({"id": f"om_{it['id']}", "name": it["name"], "display_name": ", ".join(dict.fromkeys(parts)),
                    "latitude": it["latitude"], "longitude": it["longitude"], "source": "open-meteo",
                    "is_approximate": False})
    return out[:limit]


async def _nominatim(q: str, limit: int) -> list[dict]:
    global _nom_last
    async with _nom_lock:   # 1 request per second policy
        wait = 1.05 - (time.time() - _nom_last)
        if wait > 0:
            await asyncio.sleep(wait)
        try:
            async with httpx.AsyncClient(timeout=C.HTTP_TIMEOUT_S, headers={"User-Agent": C.USER_AGENT}) as c:
                r = await c.get(C.NOMINATIM_URL, params={"q": q, "format": "jsonv2", "limit": limit, "countrycodes": "in",
                                                         "viewbox": "77.3,13.3,77.9,12.7", "bounded": 1})
        finally:
            _nom_last = time.time()
        r.raise_for_status()
    out = []
    for it in r.json():
        la, lo = float(it["lat"]), float(it["lon"])
        if in_bbox(la, lo):
            out.append({"id": f"nom_{it['place_id']}", "name": it.get("name") or it["display_name"].split(",")[0],
                        "display_name": it["display_name"], "latitude": la, "longitude": lo, "source": "nominatim",
                        "is_approximate": False})
    return out[:limit]


def _gazetteer(q: str, limit: int) -> list[dict]:
    ql = q.lower().strip()
    scored = []
    for p in gazetteer.PLACES:
        n = p["name"].lower()
        if ql in n or n in ql or ql in p["display_name"].lower():
            score = 1.0 if n == ql else 0.9
        else:
            score = difflib.SequenceMatcher(None, ql, n).ratio()
            if score < 0.7:
                continue
        scored.append((score, p))
    scored.sort(key=lambda t: -t[0])
    return [{"id": f"gaz_{p['id']}", "name": p["name"], "display_name": p["display_name"], "latitude": p["latitude"],
             "longitude": p["longitude"], "source": "gazetteer", "is_approximate": True} for _, p in scored[:limit]]


async def geocode(q: str, limit: int = 6) -> dict:
    key = (q.strip().lower(), limit)
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < CACHE_TTL_S:
        return hit[1]
    errors, results, provider = [], [], "gazetteer"
    for name, fn in (("open-meteo", _open_meteo), ("nominatim", _nominatim)):
        try:
            results = await fn(q, limit)
        except Exception as e:  # noqa
            errors.append(f"{name}: {type(e).__name__}: {e}"[:200])
            log.warning("geocoder %s failed: %s", name, e)
            continue
        if results:
            provider = name
            break
    if not results:
        results = _gazetteer(q, limit)
    for r in results:
        r["area"] = nearest_area(r["latitude"], r["longitude"], C.AREA_MATCH_M)
    res = {"query": q, "results": results,
           "provider_status": {"provider": provider, "ok": provider != "gazetteer" or not errors,
                               "error": "; ".join(errors) or None}}
    if provider != "gazetteer" or not errors:   # do not cache outages
        _cache[key] = (time.time(), res)
    return res


async def confirm_default_origin():
    """Startup: confirm BMSIT through the geocoder; accept only a result within 3 km of the known constant."""
    for q in ("BMS Institute of Technology and Management", "BMSIT Yelahanka", "BMS Institute of Technology"):
        try:
            res = await geocode(q, 5)
        except Exception:  # noqa
            continue
        if res["provider_status"]["provider"] == "gazetteer":
            continue
        for r in res["results"]:
            if haversine_m(r["latitude"], r["longitude"], *gazetteer.BMSIT_FALLBACK) <= 3000:
                default_origin.update(latitude=r["latitude"], longitude=r["longitude"], is_approximate=False,
                                      confirmed_by=r["source"])
                log.info("BMSIT confirmed via %s at %s,%s", r["source"], r["latitude"], r["longitude"])
                return
    log.info("BMSIT not confirmed by geocoder; using gazetteer coordinates")


def popular() -> dict:
    o = {k: default_origin[k] for k in ("id", "name", "latitude", "longitude", "area", "is_approximate")}
    places = [o] + [{k: p[k] for k in ("id", "name", "latitude", "longitude", "area", "is_approximate")}
                    for p in gazetteer.PLACES if p["id"] != "bmsit"]
    return {"origin_default": o, "places": places}

"""Evidence normalisation: turn reports / historical records / weather into the common Evidence structure."""
from typing import Optional

from ..schemas import Evidence, HistoricalLocation, Report, SegmentWeather
from .freshness import human_age


def label(r: Report) -> str:
    return r.category.replace("_", " ")


def location_quality(r: Report) -> str:
    if r.source == "seed_demo":
        return "fixed demo coordinates (seed_demo)"
    if r.source == "simulation":
        return "simulated location (not real evidence)"
    return f"user-selected via {r.location_source} (unverified; photo EXIF/GPS is not checked)"


def report_evidence(r: Report, dist_m: float, age_min: float, freshness: str, effect: str, detail: str) -> Evidence:
    title = ("Passable: " if r.observation == "passable" else "") + label(r).capitalize()
    if r.source == "seed_demo":
        title += " (demo report)"
    elif r.source == "simulation":
        title += " (SIMULATED)"
    return Evidence(type="ground_report", ref_id=r.id, title=title, kind="current_report", effect=effect,
                    severity=r.severity, status=r.status, distance_to_segment_m=round(dist_m, 1),
                    age_minutes=round(age_min, 1), freshness=freshness, source=r.source,
                    location_quality=location_quality(r), latitude=r.latitude, longitude=r.longitude, detail=detail)


def vision_evidence(r: Report, dist_m: float, age_min: float, freshness: str) -> Optional[Evidence]:
    a = r.analysis
    if a is None:
        return None
    mode = "labelled DEMO FALLBACK (image not examined)" if a.is_fallback else f"AI analysis ({a.provider})"
    ve = "; ".join(a.visible_evidence) if a.visible_evidence else a.description
    return Evidence(type="vision", ref_id=r.id, title=f"Photo analysis: {label(r)}", kind="current_report",
                    effect="informational", severity=a.severity, status=r.status,
                    distance_to_segment_m=round(dist_m, 1), age_minutes=round(age_min, 1), freshness=freshness,
                    source=a.provider, location_quality=location_quality(r), latitude=r.latitude,
                    longitude=r.longitude,
                    detail=f"{mode}: {ve} Not proof of authenticity or location; no depth estimate; cannot declare a path safe.")


def historical_evidence(h: HistoricalLocation, dist_m: float, effect: str) -> Evidence:
    extra = " Illustrative / unverified record." if h.is_illustrative else ""
    return Evidence(type="historical", ref_id=h.id, title=f"{h.name} (historical)", kind="historical",
                    effect=effect, severity=None, status=None, distance_to_segment_m=round(dist_m, 1),
                    age_minutes=None, freshness="historical", source=h.source_name,
                    location_quality=h.coordinate_quality.replace("_", " "), latitude=h.latitude,
                    longitude=h.longitude,
                    detail=f"Historical {h.hazard_type.replace('_', ' ')} ({h.historical_period}). "
                           f"This does not mean it is flooded now.{extra}")


def weather_evidence(w: SegmentWeather, lat: float, lng: float) -> Evidence:
    p = "n/a" if w.precipitation_mm is None else f"{w.precipitation_mm} mm"
    pr = "n/a" if w.precipitation_probability_pct is None else f"{w.precipitation_probability_pct:.0f}%"
    return Evidence(type="weather", ref_id=w.sample_id, title=f"Forecast rain exposure: {w.exposure}",
                    kind="weather", effect="informational", freshness="forecast", source="open-meteo",
                    location_quality="model grid cell (~km scale)", latitude=lat, longitude=lng,
                    detail=f"Expected {p} precipitation (probability {pr}) at ETA. Weather is exposure, not a "
                           "ground observation; it never blocks a route by itself.")


def underpass_evidence(u, ru) -> Evidence:
    """u = Underpass (built), ru = RouteUnderpass."""
    effect = {"verified_blocked": "blocks", "reported_obstructed": "raises_concern",
              "possible_waterlogging": "raises_concern", "recent_clear_observation": "supports_clear"}.get(u.current_status, "informational")
    if effect == "supports_clear":
        effect = "informational"    # an underpass observation never counts toward route coverage by itself
    return Evidence(type="historical", ref_id=u.id, title=f"Underpass: {u.name}", kind="historical", effect=effect,
                    freshness="historical", distance_to_segment_m=ru.distance_to_route_m, source=u.historical.source_name,
                    location_quality=u.coordinate_quality.replace("_", " "), latitude=u.latitude, longitude=u.longitude,
                    detail=f"{ru.effect_explanation} Historical: {ru.historical_summary}")

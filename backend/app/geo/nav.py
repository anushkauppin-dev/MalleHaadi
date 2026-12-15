"""Hazard-aware routing: GraphHopper proposes road routes, MalleHaadi scores the exact edges and picks by objective.

Not a routing engine: the chosen route is the best of the candidates GraphHopper returns (plain alternatives plus re-queries
that discourage the hazardous edges found so far), not a proven global optimum for the hazard cost.
"""
import asyncio
import hashlib
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from ..services import community
from ..services.freshness import age_minutes, freshness_of
from ..services.geo import iso, point_to_polyline_m, utcnow
from . import climatology, db, edges as em, graphhopper as gh, rainfall, risk

ENGINE = "11.1"
MAX_REQUERIES = 3
LABELS = "ABCDEF"


def report_dict(r, now) -> dict:
    return {"id": r.id, "category": r.category, "severity": r.severity, "status": r.status, "observation": r.observation, "source": r.source,
            "observed_at": r.created_at, "lat": r.latitude, "lng": r.longitude, "freshness": freshness_of(age_minutes(r.created_at, now)),
            "duplicate_of": r.duplicate_of, "assessment_status": r.assessment.assessment_status if r.assessment else None}


def live_reports(now) -> list[dict]:
    """Hazard-relevant real reports. Image duplicates are dropped: they are not independent evidence."""
    return [d for d in (report_dict(r, now) for r in community.refresh_all(now)) if d["freshness"] != "stale" and not d["duplicate_of"]]


@dataclass
class Conditions:
    """Everything the assessment depends on. The simulator builds a second, separate instance; nothing here is shared or stored."""
    grid: dict
    at: datetime
    reports: list[dict]
    rain_events: list[dict] = field(default_factory=list)       # {mm, hours, lat, lng, radius_m|None, index}
    edge_hazard: dict = field(default_factory=dict)             # segment_id -> (hazard, code)
    drain_events: list[dict] = field(default_factory=list)      # {lat, lng, radius_m, index}
    closed: dict = field(default_factory=dict)                  # segment_id -> reason code
    off: frozenset = frozenset()                                # unavailable sources: weather|reports|historical
    use_history_rain: bool = False                              # apply the real heavy-rain hour for the place when it exceeds the forecast

    def rain(self, lon, lat) -> tuple:
        """(mm/h, hours, valid_at, simulated). Simulated rain never lowers the forecast."""
        mm, valid = (None, None) if "weather" in self.off else rainfall.value_at(self.grid, lon, lat, self.at)
        hours, sim = 1, False
        for e in self.rain_events:
            if e["radius_m"] is None or _dist(lon, lat, e["lng"], e["lat"]) <= e["radius_m"]:
                if mm is None or risk.rain_factor(e["mm"], e["hours"]) > risk.rain_factor(mm, hours):
                    mm, hours, sim = e["mm"], e["hours"], True
        return mm, hours, valid, sim


def _dist(lon1, lat1, lon2, lat2) -> float:
    from ..services.geo import haversine_m
    return haversine_m(lat1, lon1, lat2, lon2)


def assess_edge(e: dict, c: Conditions) -> dict:
    """e needs: segment_id, mid_lon, mid_lat, susceptibility, components, coordinates ([lon,lat])."""
    comps, susc = e.get("components") or [], e.get("susceptibility")
    if "historical" in c.off and comps:
        comps = [x for x in comps if x["kind"] not in ("documented_underpass", "flood_record_nearby")]
        susc = round(risk.combine(x["value"] for x in comps), 3) if comps else None
    codes = []
    for d in c.drain_events:
        if _dist(e["mid_lon"], e["mid_lat"], d["lng"], d["lat"]) <= d["radius_m"] and any(x["kind"] in ("near_drainage", "flood_record_nearby", "local_low_point", "documented_underpass", "below_grade_road") for x in comps):
            susc = min(0.95, round((susc or 0) * 2, 3))
            codes.append("SIM_DRAINAGE_FAILURE")
            break
    reps = []
    if "reports" not in c.off:
        poly = None
        for r in c.reports:
            if abs(r["lat"] - e["mid_lat"]) > 0.02 or abs(r["lng"] - e["mid_lon"]) > 0.02:
                continue
            poly = poly or [[p[1], p[0]] for p in e["coordinates"]]
            d = point_to_polyline_m(r["lat"], r["lng"], poly)
            if d <= risk.REPORT_MATCH_M:
                reps.append(r | {"distance_m": round(d, 1)})
    mm, hours, valid, sim = c.rain(e["mid_lon"], e["mid_lat"])
    if c.use_history_rain:
        d = climatology.design_mm(e["mid_lon"], e["mid_lat"])
        if d is not None and (mm is None or risk.rain_factor(d, climatology.DESIGN_HOURS) > risk.rain_factor(mm, hours)):
            mm, hours = d, climatology.DESIGN_HOURS
            codes.append("HISTORICAL_HEAVY_RAIN")
    forced = c.edge_hazard.get(e["segment_id"])
    if forced:
        codes.append(forced[1])
    if e["segment_id"] in c.closed:
        codes.insert(0, c.closed[e["segment_id"]])
    a = risk.assess(susc, comps, mm, hours, reps, forced[0] if forced else 0.0, tuple(codes))
    return a | {"susceptibility": None if susc is None else round(susc, 3), "components": comps, "reports": reps, "rain_mm": mm, "rain_hours": hours, "rain_valid": valid, "rain_simulated": sim}


async def real_conditions(at: datetime | None = None, now: datetime | None = None) -> Conditions:
    now = now or utcnow()
    c = Conditions(grid=await rainfall.grid(), at=at or now, reports=live_reports(now))
    for r in c.reports:
        if risk.closes_road(r):
            s = await nearest(r["lat"], r["lng"], None, 25)
            if s:
                c.closed[s["segment_id"]] = "CREDIBLE_OBSTRUCTION_REPORT"
    return c


async def nearest(lat, lng, profile: str | None, max_m: float) -> dict | None:
    flag = {"foot": "AND (foot_forward OR foot_backward)", "car": "AND (car_forward OR car_backward)", None: ""}[profile]
    return await db.one(f"""SELECT {em.SEG_COLS}, ST_Distance(geometry::geography, p) AS dist
        FROM road_segments, (SELECT ST_SetSRID(ST_MakePoint(%s,%s),4326)::geography p) q
        WHERE ST_DWithin(geometry::geography, p, %s) {flag} ORDER BY ST_Distance(geometry::geography, p), segment_id LIMIT 1""", (lng, lat, max_m))


async def underpasses_for(segment_ids) -> dict[str, list[str]]:
    out: dict = {}
    for r in await db.rows("SELECT segment_id, underpass_id FROM underpass_edges WHERE segment_id = ANY(%s) ORDER BY underpass_id", (list(segment_ids),)):
        out.setdefault(r["segment_id"], []).append(r["underpass_id"])
    return out


async def evaluate(path: dict, c: Conditions, profile: str, objective: str) -> dict:
    es, q = await em.match(path)
    ups = await underpasses_for(e["segment_id"] for e in es)
    out = []
    for e in es:
        a = assess_edge(e, c)
        out.append({"segment_id": e["segment_id"], "edge_id": e["edge_id"], "name": e["name"], "road_class": e["road_class"], "offset_m": e["offset_m"], "used_m": e["used_m"],
                    "hazard": a["hazard"], "susceptibility": a["susceptibility"], "reason_codes": a["reason_codes"],
                    "geometry": {"type": "LineString", "coordinates": e["coordinates"]},
                    "_row": {k: e[k] for k in ("segment_id", "osm_way_id", "mid_lon", "mid_lat", "length_m")}})
    exp, pen = risk.route_risk(out, profile, objective)
    dur = round(path["time"] / 1000, 1)
    blocked = sorted({e["segment_id"] for e in out if e["segment_id"] in c.closed})
    gid = hashlib.sha1("|".join(e["edge_id"] for e in out).encode()).hexdigest()[:10]
    cum = 0.0
    steps = []
    for s in path.get("instructions", []):
        steps.append({"text": s["text"], "distance_m": round(s["distance"], 1), "duration_s": round(s["time"] / 1000, 1), "street": s.get("street_name") or "", "sign": s["sign"],
                      "location": path["points"]["coordinates"][s["interval"][0]][:2], "start_distance_m": round(cum, 1)})
        cum += s["distance"]
    return {"id": f"rt_{gid}", "label": "", "geometry": {"type": "LineString", "coordinates": path["points"]["coordinates"]}, "distance_m": round(path["distance"], 1),
            "duration_s": dur, "risk_penalty_s": pen, "generalized_cost": round(dur + pen, 1), "risk_exposure": exp, "blocked": bool(blocked), "blocked_edge_ids": blocked, "edges": out,
            "underpass_ids": list(dict.fromkeys(u for e in out for u in ups.get(e["segment_id"], []))), "steps": steps, "match_quality": q,
            "_snapped": path["snapped_waypoints"]["coordinates"], "_path": path}


def public(r: dict | None) -> dict | None:
    if r is None:
        return None
    return {k: v for k, v in r.items() if not k.startswith("_")} | {"edges": [{k: v for k, v in e.items() if k != "_row"} for e in r["edges"]]}


async def plan(start: tuple, end: tuple, profile: str, objective: str, c: Conditions, alternatives: int = 3,
               seeds: list[dict] = ()) -> tuple[list[dict], list[str]]:
    """Ranked candidate routes under the given conditions (best first). Closed edges are excluded AND re-verified by id.
    `seeds` are GraphHopper paths from an earlier plan that must also be considered."""
    notes: list[str] = []
    closed_rows = await em.by_ids(list(c.closed)) if c.closed else []
    # only closures near the trip matter to the engine; all of them are still verified afterwards
    pad = 0.06
    lo, hi = min(start[1], end[1]) - pad, max(start[1], end[1]) + pad
    la, ha = min(start[0], end[0]) - pad, max(start[0], end[0]) + pad
    closed_rows = [r for r in closed_rows if lo <= r["mid_lon"] <= hi and la <= r["mid_lat"] <= ha]
    cands: dict[str, dict] = {}
    rejected = 0

    async def add(paths):
        nonlocal rejected, closed_rows
        for p in paths:
            r = await evaluate(p, c, profile, objective)
            if r["blocked"]:                      # engine slipped through a closure: never show it
                rejected += 1
                known = {x["segment_id"] for x in closed_rows}
                closed_rows += [e["_row"] for e in r["edges"] if e["segment_id"] in r["blocked_edge_ids"] and e["segment_id"] not in known]
                continue
            cands.setdefault(r["id"], r)

    await add(await gh.route(start, end, profile, max(alternatives, 2), gh.custom_model(closed_rows)))
    for p in seeds:
        r = await evaluate(p, c, profile, objective)
        if not r["blocked"]:
            cands.setdefault(r["id"], r)
    if not cands and rejected:
        await add(await gh.route(start, end, profile, 1, gh.custom_model(closed_rows)))
    penalised: dict[str, dict] = {}
    for _ in range(MAX_REQUERIES if objective != "fastest" else 0):
        if not cands:
            break
        best = min(cands.values(), key=lambda r: (r["generalized_cost"], r["id"]))
        hot = [e for e in best["edges"] if (e["hazard"] or 0) >= risk.HAZARD_NOTABLE and e["segment_id"] not in penalised]
        if not hot:
            break
        for e in sorted(hot, key=lambda e: (-e["hazard"], e["segment_id"]))[:150]:
            penalised[e["segment_id"]] = e["_row"] | {"factor": 0.15 if objective == "lower_risk" else 0.4}
        try:
            await add(await gh.route(start, end, profile, 1, gh.custom_model(closed_rows, [penalised[k] for k in sorted(penalised)])))
        except gh.NoRoute:
            break
    if rejected:
        notes.append(f"{rejected} candidate route(s) were discarded because they used a closed road edge.")
    key = (lambda r: (r["duration_s"], r["id"])) if objective == "fastest" else (lambda r: (r["generalized_cost"], r["id"]))
    ranked = sorted(cands.values(), key=key)[:max(1, alternatives)]
    if not ranked:
        raise gh.NoRoute("Every route found uses a closed road edge.")
    for i, r in enumerate(ranked):
        r["label"] = f"Route {LABELS[i]}"
    if min(r["match_quality"]["matched_fraction"] for r in ranked) < 0.98:
        notes.append("Part of a route could not be matched to known road edges; its risk is incomplete.")
    if any(r["risk_exposure"]["unknown_m"] > 0 for r in ranked):
        notes.append("Rain forecast is missing for part of the route, so its hazard is unknown there (not zero).")
    return ranked, notes


async def baseline_version() -> str:
    r = await db.one("SELECT checksum, snapshot_at FROM data_sources WHERE source_id='osm'")
    m = await db.one("SELECT model_version v FROM road_susceptibility LIMIT 1")
    if not r:
        raise db.GeoUnavailable("Road data has not been imported yet.")
    return f"osm-{r['snapshot_at']:%Y%m%d}-{(r['checksum'] or '')[:8]}+{m['v'] if m else 'no-susceptibility'}"


def explain(ranked: list[dict], objective: str) -> dict:
    """Only computed facts."""
    best = ranked[0]
    pts = []
    mins = lambda s: f"{s / 60:.0f} min"
    if len(ranked) > 1:
        fast = min(ranked, key=lambda r: r["duration_s"])
        if fast["id"] != best["id"]:
            pts.append({"code": "TRADE_TIME_FOR_RISK", "text": f"{best['label']} takes {mins(best['duration_s'] - fast['duration_s'])} longer than {fast['label']} but has less hazard exposure "
                        f"({best['risk_exposure']['hazardous_m']:.0f} m against {fast['risk_exposure']['hazardous_m']:.0f} m at hazard {risk.HAZARD_NOTABLE} or more).", "refs": [best["id"], fast["id"]]})
        else:
            pts.append({"code": "FASTEST_IS_BEST", "text": f"{best['label']} is the fastest option found and no slower option scored better for '{objective.replace('_', ' ')}'.", "refs": [best["id"]]})
    mh = best["risk_exposure"]["max_hazard"]
    if mh is None:
        pts.append({"code": "HAZARD_UNKNOWN", "text": "Hazard is unknown because no rain forecast or report covers this route.", "refs": []})
    else:
        top = max((e for e in best["edges"] if e["hazard"] is not None), key=lambda e: (e["hazard"], e["segment_id"]))
        if mh >= risk.HAZARD_NOTABLE:
            pts.append({"code": "HIGHEST_HAZARD", "text": f"Highest hazard index {mh:.2f} at {top['name'] or 'an unnamed road'}: {', '.join(x.lower().replace('_', ' ') for x in top['reason_codes'])}.", "refs": [top["segment_id"]]})
        else:
            pts.append({"code": "NO_NOTABLE_HAZARD", "text": f"No stretch reaches hazard {risk.HAZARD_NOTABLE}. The highest is {mh:.2f}. This is model output, not an observation that the road is dry.", "refs": []})
    if best["underpass_ids"]:
        pts.append({"code": "USES_UNDERPASS", "text": f"Passes through {len(best['underpass_ids'])} below-grade road(s).", "refs": best["underpass_ids"]})
    return {"summary": f"{best['label']}: {best['distance_m'] / 1000:.1f} km, {mins(best['duration_s'])}.", "points": pts}


def forecast_is_dry(c: Conditions, hours: int = 12) -> bool:
    """True when no cell in the next hours expects measurable rain, or no forecast exists at all."""
    vals = [v for cell in c.grid["cells"].values() for v in cell["mm"][:hours] if v is not None]
    return not vals or max(vals) < 0.5


async def navigate(start: tuple, end: tuple, profile: str, objective: str, at: datetime, alternatives: int, rain_basis: str = "auto") -> dict:
    """rain_basis: forecast = live forecast only; historical = rank under the real heavy-rain hour of each place;
    auto = forecast, plus a heavy-rain outlook from history when the forecast is dry or missing."""
    c = await real_conditions(at)
    dry = forecast_is_dry(c)
    hist = climatology.available()
    c.use_history_rain = rain_basis == "historical" and hist
    ranked, notes = await plan(start, end, profile, objective, c, alternatives)
    outlook = None
    if rain_basis == "historical" and not hist:
        notes.append("Rain history is not installed (python -m geo.fetch_climatology), so the forecast was used.")
    if rain_basis == "auto" and dry and hist:
        ch = await real_conditions(at)
        ch.use_history_rain = True
        wet, _ = await plan(start, end, profile, objective, ch, alternatives, seeds=[r["_path"] for r in ranked])
        mm = climatology.design_mm(*start[::-1])
        outlook = {"basis": "historical_heavy_rain", "data_kind": "historical", "mm_per_h": mm, "hours": climatology.DESIGN_HOURS,
                   "history": climatology.meta(), "recommended_id": wet[0]["id"], "differs_from_forecast_route": wet[0]["id"] != ranked[0]["id"],
                   "routes": [public(r) for r in wet], "explanation": explain(wet, objective),
                   "summary": ("No rain is forecast, so this is a heavy-rain outlook: the real 99th-percentile rain hour for this area "
                               f"({mm} mm/h for {climatology.DESIGN_HOURS} h, 2020-2025) applied to roads that are low, near drains, in underpasses or near past flood records. "
                               "It is a precaution, not a prediction.")}
    sn = ranked[0]["_snapped"]
    if c.grid["data_mode"] == "unavailable":
        notes.append("No rain forecast is available right now" + ("; rain history was used instead." if c.use_history_rain else "."))
    hv = rainfall.value_at(c.grid, start[1], start[0], at)[1]
    return {"profile": profile, "objective": objective, "rain_basis": "historical" if c.use_history_rain else "forecast",
            "data_kind": "historical" if c.use_history_rain else "forecast" if c.grid["hours"] else "mapped", "baseline_version": await baseline_version(),
            "engine": {"name": "graphhopper", "version": ENGINE}, "requested": {"start": {"lat": start[0], "lng": start[1]}, "end": {"lat": end[0], "lng": end[1]}},
            "snapped": {k: {"lat": p[1], "lng": p[0], "distance_m": round(_dist(p[0], p[1], o[1], o[0]), 1)} for k, p, o in (("start", sn[0], start), ("end", sn[1], end))},
            "recommended_id": ranked[0]["id"], "routes": [public(r) for r in ranked], "explanation": explain(ranked, objective), "data_quality_notes": notes,
            "outlook": outlook,
            "weather": {"data_mode": c.grid["data_mode"], "fetched_at": iso(c.grid["fetched_at"]) if c.grid["fetched_at"] else None, "valid_at": iso(hv) if hv else None}}

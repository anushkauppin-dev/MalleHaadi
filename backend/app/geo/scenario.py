"""Deterministic what-if engine. Builds a separate Conditions object; never writes to reports, incidents, weather or roads.

Baseline and scenario use the same planner, the same candidate pool and the same scoring, so a different result can only
come from the scenario's changed edge conditions.
"""
import asyncio
import copy
import hashlib
import json
from datetime import datetime

from shapely import wkb

from ..models import store
from ..services.geo import iso, utcnow
from . import db, edges as em, graphhopper as gh, nav, rainfall, risk

ENGINE_VERSION = "scenario-engine-1.0"
CHANGE_MIN = 0.05            # smallest hazard change counted as "affected"
MAX_RETURNED = 3000
MAX_SCAN = 20000
EVENT_TYPES = [
    ("heavy_rainfall", "Heavy rainfall", "Replaces the forecast where the simulated rain is heavier. Raises hazard on susceptible roads; never closes a road."),
    ("underpass_blocked", "Underpass blocked", "Closes the exact road edges linked to an underpass."),
    ("road_waterlogging", "Road waterlogging", "Closes, or raises the hazard of, selected road edges."),
    ("drainage_failure", "Drainage failure", "Doubles susceptibility of low-lying and drain-side roads inside a radius."),
    ("community_report", "Community report", "Adds a hypothetical report. It closes a road only if corroborated and critical."),
    ("conflicting_reports", "Conflicting reports", "Adds a hazard report and a passable report at the same place."),
    ("data_source_unavailable", "Data source unavailable", "Removes a source. What it covered becomes unknown, not safe."),
]
LABEL = {t: l for t, l, _ in EVENT_TYPES}
PRESETS = [
    {"id": "heavy_rainfall", "label": "Heavy rain, 3 hours", "description": "25 mm/h for 3 hours across the city.", "events": [{"type": "heavy_rainfall", "mm_per_h": 25, "duration_h": 3}]},
    {"id": "extreme_rainfall", "label": "Cloudburst", "description": "70 mm/h for 2 hours across the city.", "events": [{"type": "heavy_rainfall", "mm_per_h": 70, "duration_h": 2}]},
    {"id": "underpass_blocked", "label": "Underpass on my route closes", "description": "Closes the first closable underpass on the current best route.", "events": [{"type": "underpass_blocked", "underpass_id": "auto"}]},
    {"id": "road_flooded", "label": "Road floods halfway", "description": "Closes the road edge halfway along the route.", "events": [{"type": "road_waterlogging", "fraction_on_route": 0.5, "closes": True}]},
    {"id": "drainage_failure", "label": "Drains fail in heavy rain", "description": "25 mm/h plus drainage failure around the middle of the route.",
     "events": [{"type": "heavy_rainfall", "mm_per_h": 25, "duration_h": 3}, {"type": "drainage_failure", "on_route": True, "radius_m": 1500}]},
    {"id": "conflicting_reports", "label": "Reports disagree", "description": "One hazard report and one passable report at the same spot.", "events": [{"type": "conflicting_reports", "fraction_on_route": 0.5}]},
    {"id": "data_source_unavailable", "label": "Weather feed down", "description": "The rain forecast becomes unavailable.", "events": [{"type": "data_source_unavailable", "sources": ["weather"]}]},
]


def _h(o) -> str:
    return hashlib.sha256(json.dumps(o, sort_keys=True, default=str).encode()).hexdigest()


async def state_hash() -> dict:
    """Hash of REAL state. Reads only. Integer sums on purpose: parallel float sums depend on row order."""
    rep = _h([r.model_dump() for r in sorted(store.reports.values(), key=lambda r: r.id)])
    q = await db.one("""SELECT (SELECT md5(string_agg(t::text,'|' ORDER BY underpass_id)) FROM underpasses t) AS underpasses,
        (SELECT md5(string_agg(t::text,'|' ORDER BY incident_id)) FROM flood_incidents t) AS incidents,
        (SELECT checksum||':'||coalesce(ingested_at::text,'') FROM data_sources WHERE source_id='osm')
          ||(SELECT ':'||count(*)||':'||sum(round(length_m*1000)::bigint) FROM road_segments)||(SELECT ':'||count(*)||':'||coalesce(sum(round(score*100000)::bigint),0) FROM road_susceptibility) AS road_graph""")
    comp = {"reports": rep[:16], "underpasses": (q["underpasses"] or "")[:16], "incidents": (q["incidents"] or "")[:16], "road_graph": _h(q["road_graph"])[:16]}
    return {"hash": _h(comp)[:24], "components": comp}


def _diff(v: float, unit: str) -> str:
    a = abs(v)
    if a < 1:
        return "the same length" if unit == "m" else "the same travel time"
    word = ("longer" if v > 0 else "shorter") if unit == "m" else ("slower" if v > 0 else "faster")
    big = a >= (1000 if unit == "m" else 60)
    return (f"{a / 1000:.1f} km" if big else f"{a:.0f} m") + f" {word}" if unit == "m" else (f"{a / 60:.1f} min" if big else f"{a:.0f} s") + f" {word}"


def _at_fraction(route: dict, f: float) -> tuple[dict, list]:
    """(edge, [lon,lat]) at a fraction of the route length."""
    es = route["edges"]
    target = f * es[-1]["offset_m"] + f * es[-1]["used_m"]
    e = next((x for x in es if x["offset_m"] + x["used_m"] >= target), es[-1])
    return e, [e["_row"]["mid_lon"], e["_row"]["mid_lat"]]


def _circle(lng, lat, r):
    import math
    pts = [[round(lng + r / (111320 * math.cos(math.radians(lat))) * math.cos(a), 6), round(lat + r / 110574 * math.sin(a), 6)] for a in (i * math.pi / 24 for i in range(48))]
    return {"type": "Polygon", "coordinates": [pts + pts[:1]]}


async def resolve(events: list[dict], base: dict, real: nav.Conditions) -> tuple[nav.Conditions, list[dict], list[dict]]:
    """Turn events into changed edge conditions on a COPY of the real conditions."""
    c = copy.copy(real)
    c.reports, c.closed = [dict(r) for r in real.reports], dict(real.closed)
    c.rain_events, c.edge_hazard, c.drain_events = [], {}, []
    off, resolved, areas = set(), [], []

    def place(ev):
        if ev.get("fraction_on_route") is not None:
            e, p = _at_fraction(base, ev["fraction_on_route"])
            return p[1], p[0], e["segment_id"]
        return ev["lat"], ev["lng"], None

    for i, ev in enumerate(events):
        t = ev["type"]
        r = {"index": i, "type": t, "label": LABEL[t], "status": "applied", "detail": "", "edges_affected": 0}
        if t == "heavy_rainfall":
            a = ev.get("area")
            c.rain_events.append({"mm": ev["mm_per_h"], "hours": ev["duration_h"], "lat": a and a["lat"], "lng": a and a["lng"], "radius_m": a and a["radius_m"], "index": i})
            r["detail"] = f"{ev['mm_per_h']:g} mm/h for {ev['duration_h']} h " + (f"within {a['radius_m']:.0f} m of the chosen point." if a else "across the service area.")
            if a:
                areas.append({"type": "Feature", "properties": {"event_index": i, "type": t, "label": r["label"]}, "geometry": _circle(a["lng"], a["lat"], a["radius_m"])})
        elif t == "underpass_blocked":
            uid = ev["underpass_id"]
            if uid == "auto":
                uid = next(iter(base["underpass_ids"]), None)
                if uid is None:
                    r |= {"status": "no_effect", "detail": "The baseline route does not use any mapped underpass, so there was nothing to close."}
                    resolved.append(r)
                    continue
            u = await db.one("SELECT name, link_status, link_note FROM underpasses WHERE underpass_id=%s", (uid,))
            segs = [x["segment_id"] for x in await db.rows("SELECT segment_id FROM underpass_edges WHERE underpass_id=%s ORDER BY segment_id", (uid,))]
            if u is None:
                r |= {"status": "rejected", "detail": f"Unknown underpass '{uid}'."}
            elif not segs:
                r |= {"status": "rejected", "detail": f"{u['name']} is not linked to a road edge, so closing it would be a guess. {u['link_note'] or ''}".strip()}
            else:
                for s in segs:
                    c.closed[s] = "SIM_UNDERPASS_BLOCKED"
                r |= {"detail": f"Closed {len(segs)} road edge(s) of {u['name']} ({u['link_status']} link).", "segment_ids": segs, "edges_affected": len(segs), "underpass_id": uid, "underpass_name": u["name"]}
        elif t == "road_waterlogging":
            segs = list(ev.get("segment_ids") or [])
            if not segs:
                segs = [_at_fraction(base, ev["fraction_on_route"])[0]["segment_id"]]
            rows = await em.by_ids(segs)
            if not rows:
                r |= {"status": "rejected", "detail": "None of the selected road edges exist in the current road data."}
            else:
                names = ", ".join(sorted({x["name"] or "unnamed road" for x in rows}))
                for x in rows:
                    if ev["closes"]:
                        c.closed[x["segment_id"]] = "SIM_WATERLOGGING_CLOSED"
                    else:
                        c.edge_hazard[x["segment_id"]] = (ev["hazard"], "SIM_WATERLOGGING")
                r |= {"detail": f"{'Closed' if ev['closes'] else 'Set waterlogging hazard ' + format(ev['hazard'], '.2f') + ' on'} {len(rows)} edge(s): {names}.", "segment_ids": [x["segment_id"] for x in rows], "edges_affected": len(rows)}
        elif t == "drainage_failure":
            if ev.get("on_route"):
                _, p = _at_fraction(base, 0.5)
                la, lo = p[1], p[0]
            else:
                la, lo = ev["lat"], ev["lng"]
            c.drain_events.append({"lat": la, "lng": lo, "radius_m": ev["radius_m"], "index": i})
            areas.append({"type": "Feature", "properties": {"event_index": i, "type": t, "label": r["label"]}, "geometry": _circle(lo, la, ev["radius_m"])})
            r["detail"] = f"Doubled susceptibility of roads with drainage, low-point or flood evidence within {ev['radius_m']:.0f} m. This matters only when rain is also present."
        elif t in ("community_report", "conflicting_reports"):
            la, lo, seg = place(ev)
            mk = lambda n, obs, cat, sev, st: {"id": f"sim-{i}-{n}", "category": cat, "severity": sev, "status": st, "observation": obs, "source": "simulation", "observed_at": None,
                                               "lat": la, "lng": lo, "freshness": "fresh", "duplicate_of": None, "index": i}
            if t == "conflicting_reports":
                c.reports += [mk(1, "hazard", "waterlogging", "medium", "UNVERIFIED"), mk(2, "passable", "other", "low", "UNVERIFIED")]
                r["detail"] = "Added one hazard and one passable report. They disagree, so the road stays open with low confidence."
            else:
                rep = mk(1, "hazard", ev["category"], ev["severity"], "COMMUNITY_CORROBORATED" if ev["corroborated"] else "UNVERIFIED")
                c.reports.append(rep)
                if risk.closes_road(rep):
                    near = {"segment_id": seg} if seg else await nav.nearest(la, lo, None, 25)
                    if near:
                        c.closed[near["segment_id"]] = "SIM_CREDIBLE_REPORT"
                        r |= {"detail": "A corroborated critical report closes the nearest road edge.", "segment_ids": [near["segment_id"]]}
                    else:
                        r["detail"] = "The report is corroborated, but no road edge lies within 25 m, so nothing was closed."
                else:
                    r["detail"] = "An unverified or minor report raises hazard within 40 m but does not close the road."
            areas.append({"type": "Feature", "properties": {"event_index": i, "type": t, "label": r["label"]}, "geometry": _circle(lo, la, risk.REPORT_MATCH_M)})
        elif t == "data_source_unavailable":
            off |= set(ev["sources"])
            r["detail"] = f"Removed: {', '.join(sorted(ev['sources']))}. What they covered is now unknown."
        resolved.append(r)
    c.off = frozenset(off)
    return c, resolved, areas


def _causes(e: dict, sid: str, c: nav.Conditions, real: nav.Conditions, b: dict, s: dict, resolved: list[dict]) -> list[dict]:
    out = []
    for r in resolved:
        i, t = r["index"], r["type"]
        if sid in r.get("segment_ids", ()):
            out.append({"event_index": i, "code": c.closed.get(sid) or "SIM_WATERLOGGING", "text": f"{r['label']}: {'edge closed' if sid in c.closed else 'hazard raised'}."})
        elif t == "heavy_rainfall" and s["rain_simulated"] and b["hazard"] != s["hazard"]:
            out.append({"event_index": i, "code": "SIM_RAIN", "text": f"Simulated rain {s['rain_mm']:g} mm/h on a road with susceptibility {(s['susceptibility'] or risk.ROAD_BASE_SUSCEPTIBILITY):.2f}."})
        elif t == "drainage_failure" and "SIM_DRAINAGE_FAILURE" in s["reason_codes"]:
            out.append({"event_index": i, "code": "SIM_DRAINAGE_FAILURE", "text": "Drainage failure doubled this road's susceptibility."})
        elif t in ("community_report", "conflicting_reports") and any(x.get("index") == i for x in s["reports"]):
            out.append({"event_index": i, "code": "SIM_REPORT", "text": f"{r['label']} within {risk.REPORT_MATCH_M:.0f} m."})
        elif t == "data_source_unavailable" and b["hazard"] != s["hazard"]:
            out.append({"event_index": i, "code": "SIM_SOURCE_OFF", "text": "Hazard changed because a source was removed."})
    return out


async def _affected(c: nav.Conditions, real: nav.Conditions, routes: list[dict], resolved: list[dict], base: dict, sim: dict | None) -> tuple[list[dict], dict]:
    xs = [p for r in routes for p in r["geometry"]["coordinates"]]
    pad = 0.012
    box = (min(p[0] for p in xs) - pad, min(p[1] for p in xs) - pad, max(p[0] for p in xs) + pad, max(p[1] for p in xs) + pad)
    must = {e["segment_id"] for r in routes for e in r["edges"]} | {s for r in resolved for s in r.get("segment_ids", ())}
    wide = bool(c.rain_events or c.drain_events or c.off)
    rep = [r for r in c.reports if "index" in r]
    for r in rep:
        must |= {x["segment_id"] for x in await db.rows("SELECT segment_id FROM road_segments WHERE ST_DWithin(geometry::geography, ST_SetSRID(ST_MakePoint(%s,%s),4326)::geography, %s)", (r["lng"], r["lat"], risk.REPORT_MATCH_M))}
    rows = await db.rows(f"""SELECT r.segment_id, r.name, r.road_class, r.length_m, ST_AsBinary(r.geometry) g, s.score AS susceptibility, s.components,
            ST_X(ST_LineInterpolatePoint(r.geometry,0.5)) AS mid_lon, ST_Y(ST_LineInterpolatePoint(r.geometry,0.5)) AS mid_lat
        FROM road_segments r LEFT JOIN road_susceptibility s USING (segment_id)
        WHERE r.segment_id = ANY(%s) {"OR (s.score >= %s AND r.geometry && ST_MakeEnvelope(%s,%s,%s,%s,4326))" if wide else ""}
        ORDER BY (r.segment_id = ANY(%s)) DESC, s.score DESC NULLS LAST, r.segment_id LIMIT {MAX_SCAN}""",
                         (list(must), *((CHANGE_MIN, *box) if wide else ()), list(must)))
    on_b, on_s = {e["segment_id"] for e in base["edges"]}, {e["segment_id"] for e in sim["edges"]} if sim else set()

    def work():
        out = []
        for r in rows:
            r["coordinates"] = [[round(x, 6), round(y, 6)] for x, y in wkb.loads(bytes(r["g"])).coords]
            b, s = nav.assess_edge(r, real), nav.assess_edge(r, c)
            sid = r["segment_id"]
            blocked = sid in c.closed and sid not in real.closed
            if b["hazard"] is not None and s["hazard"] is not None:
                changed = abs(s["hazard"] - b["hazard"]) >= CHANGE_MIN
            else:
                changed = b["hazard"] != s["hazard"] and (sid in on_b or (s["hazard"] or 0) >= CHANGE_MIN)
            if not (blocked or changed):
                continue
            out.append({"type": "Feature", "properties": {"segment_id": sid, "name": r["name"], "road_class": r["road_class"], "baseline_hazard": b["hazard"], "scenario_hazard": s["hazard"], "blocked": blocked,
                                                          "causes": _causes(r, sid, c, real, b, s, resolved), "on_baseline": sid in on_b, "on_simulated": sid in on_s},
                        "geometry": {"type": "LineString", "coordinates": r["coordinates"]}})
        out.sort(key=lambda f: (not f["properties"]["blocked"], not f["properties"]["on_baseline"], not f["properties"]["on_simulated"], -(f["properties"]["scenario_hazard"] or 0), f["properties"]["segment_id"]))
        return out
    feats = await asyncio.to_thread(work)
    return feats, {"total": len(feats), "blocked": sum(f["properties"]["blocked"] for f in feats), "returned": min(len(feats), MAX_RETURNED), "on_baseline": sum(f["properties"]["on_baseline"] for f in feats),
                   "scope": "Counted inside the trip area only.", "scan_limited": len(rows) >= MAX_SCAN}


def _rescore(base: dict, c: nav.Conditions, real: nav.Conditions, evaluated: dict) -> dict:
    blocked = [s for s in evaluated["blocked_edge_ids"]]
    return {"duration_s": None if blocked else evaluated["duration_s"], "risk_exposure": evaluated["risk_exposure"], "risk_penalty_s": evaluated["risk_penalty_s"], "blocked": bool(blocked), "blocked_edge_ids": blocked}


async def run(start: tuple, end: tuple, profile: str, objective: str, events: list[dict], now: datetime | None = None, at: datetime | None = None) -> dict:
    now = now or utcnow()
    before = await state_hash()
    version = await nav.baseline_version()
    real = await nav.real_conditions(at or now, now)
    # pin to the start of the forecast hour (IST hours start at :30 UTC) so runs within one hour are identical
    real.at = at = rainfall.value_at(real.grid, start[1], start[0], real.at)[1] or real.at.replace(minute=0, second=0, microsecond=0)
    b_ranked, notes = await nav.plan(start, end, profile, objective, real, 3)
    for _ in range(2):
        base = b_ranked[0]
        c, resolved, areas = await resolve(events, base, real)
        try:
            s_ranked, s_notes = await nav.plan(start, end, profile, objective, c, 3, [r["_path"] for r in b_ranked])
            fail = None
        except gh.NoRoute as e:
            s_ranked, s_notes, fail = [], [], str(e)
            break
        # If the scenario search stumbled on a route that also beats the baseline in REAL conditions, the baseline was not the best:
        # adopt it and redo, so a "reroute" is always caused by the scenario.
        new = [r["_path"] for r in s_ranked if r["id"] not in {x["id"] for x in b_ranked}]
        again, _n = await nav.plan(start, end, profile, objective, real, 3, [r["_path"] for r in b_ranked] + new)
        if again[0]["id"] == base["id"]:
            break
        b_ranked = again
    sim = s_ranked[0] if s_ranked else None
    under = await nav.evaluate(base["_path"], c, profile, objective)
    changed = sim is None or sim["id"] != base["id"]
    higher = (under["risk_penalty_s"], under["risk_exposure"]["max_hazard"] or 0) > (base["risk_penalty_s"], base["risk_exposure"]["max_hazard"] or 0)
    decision = "no_feasible_route" if sim is None else "rerouted" if changed else "unchanged_higher_risk" if higher else "unchanged"
    feats, summary = await _affected(c, real, b_ranked + s_ranked, resolved, base, sim)
    for r in resolved:
        n = sum(any(k["event_index"] == r["index"] for k in f["properties"]["causes"]) for f in feats)
        r["edges_affected"] = max(n, r["edges_affected"])
        if r["status"] == "applied" and r["edges_affected"] == 0:
            r["status"] = "no_effect"
    blocked_ids = sorted(set(c.closed) - set(real.closed))
    on_route = [s for s in under["blocked_edge_ids"]]
    codes, pts = [], []

    def add(code, text, refs=()):
        codes.append(code)
        pts.append({"code": code, "text": text, "refs": list(refs)})

    rejected = [r for r in resolved if r["status"] == "rejected"]
    for r in rejected:
        add("EVENT_REJECTED", r["detail"])
    if on_route:
        nm = sorted({next((e["name"] for e in base["edges"] if e["segment_id"] == s), None) or "an unnamed road" for s in on_route})
        add("BASELINE_BLOCKED", f"The original route uses {len(on_route)} closed edge(s) on {', '.join(nm)}.", on_route)
    if higher and not on_route:
        add("BASELINE_RISK_UP", f"Highest hazard on the original route goes from {base['risk_exposure']['max_hazard'] or 0:.2f} to {under['risk_exposure']['max_hazard'] or 0:.2f}; "
            f"{under['risk_exposure']['hazardous_m']:.0f} m is now at {risk.HAZARD_NOTABLE} or more (was {base['risk_exposure']['hazardous_m']:.0f} m).")
    if decision == "rerouted":
        dd, dt = sim["distance_m"] - base["distance_m"], sim["duration_s"] - base["duration_s"]
        only = [e["segment_id"] for e in sim["edges"] if e["segment_id"] not in {x["segment_id"] for x in base["edges"]}]
        add("ROUTE_CHANGED", f"The new route avoids this by using {len(only)} other road edges: {_diff(dd, 'm')} and {_diff(dt, 's')}.", only[:50])
    elif decision == "no_feasible_route":
        add("NO_ROUTE", "No open road route connects the two points under this scenario.", on_route)
    elif decision == "unchanged_higher_risk":
        add("NO_BETTER_ALTERNATIVE", "The same route is still best: every alternative found costs more once its own time and hazard are counted.")
    else:
        why = []
        if blocked_ids and not on_route:
            why.append("the closed road edges are not on this route")
        if c.rain_events and not higher:
            why.append(f"the rain does not push any stretch of this route to a higher routing penalty (highest hazard {under['risk_exposure']['max_hazard'] or 0:.2f})")
        if any(r["status"] == "no_effect" for r in resolved):
            why.append("; ".join(r["detail"][0].lower() + r["detail"][1:].rstrip(".") for r in resolved if r["status"] == "no_effect" and r["detail"]) or "an event touched no road edge")
        if c.off:
            why.append("removing a data source makes hazard less certain but does not close or penalise roads")
        if rejected and not why:
            why.append("the event could not be applied")
        add("NO_CHANGE", "The route did not change because " + (", and ".join(why) or "the affected roads are not on it or add too little hazard to matter") + ".")
    trace = [("snapshot", "Took a snapshot of real conditions", f"Road data {version}; {len(real.reports)} usable report(s); forecast {real.grid['data_mode']} for {iso(at)}.", []),
             ("baseline", "Planned the baseline route", f"{base['distance_m'] / 1000:.2f} km, {base['duration_s'] / 60:.1f} min, {len(base['edges'])} road edges.", [base["id"]])]
    trace += [("event", f"{r['label']}: {r['status'].replace('_', ' ')}", r["detail"], r.get("segment_ids", [])) for r in resolved]
    trace += [("reassessed", "Recalculated road hazard", f"{summary['total']} road edges changed in the trip area, {summary['blocked']} closed, {summary['on_baseline']} on the original route.", []),
              ("rerouted", "Asked the routing engine again", (f"Best route now: {sim['distance_m'] / 1000:.2f} km, {sim['duration_s'] / 60:.1f} min." if sim else fail or "No route."), [sim["id"]] if sim else []),
              ("verified", "Checked the new route edge by edge", f"0 of {len(sim['edges'])} edges are closed." if sim else "No route to check.", [])]
    notes = list(dict.fromkeys(notes + s_notes))
    if real.grid["data_mode"] != "live":
        notes.append({"cached": "The rain forecast came from the cache.", "partial": "The rain forecast is missing for some cells.", "unavailable": "No rain forecast was available; baseline hazard from rain is unknown."}[real.grid["data_mode"]])
    ids = {r.get("underpass_id") for r in resolved}
    if any("(inferred link)" in r["detail"] for r in resolved if r.get("underpass_id") in ids):
        notes.append("This underpass is linked to its road by inference, not by an exact name match.")
    if summary["scan_limited"]:
        notes.append(f"Only the {MAX_SCAN} most susceptible roads in the trip area were checked for changes.")
    head = {"unchanged": "Route unchanged", "rerouted": "Route changed", "no_feasible_route": "No route left", "unchanged_higher_risk": "Same route, higher hazard"}[decision]
    inputs = {"start": {"lat": start[0], "lng": start[1]}, "end": {"lat": end[0], "lng": end[1]}, "profile": profile, "objective": objective, "events": events}
    evidence = _h([before["hash"], [(x["id"], x["status"], x["freshness"]) for x in real.reports], iso(at),
                   [(f"{k}", rainfall.value_at(real.grid, rainfall.W + (k[0] + .5) * .1, rainfall.S + (k[1] + .5) * .1, at)[0]) for k in sorted(real.grid["cells"])]])
    run_id = "SIM-" + _h([inputs, version, ENGINE_VERSION, risk.MODEL_VERSION, nav.ENGINE, evidence])[:12]
    result = {"simulated": True, "data_kind": "simulated", "run_id": run_id, "baseline_version": version, "engine_version": ENGINE_VERSION, "model_version": risk.MODEL_VERSION, "routing_engine": f"graphhopper {nav.ENGINE}",
              "evidence_hash": evidence[:24], "conditions_at": iso(at), "created_at": iso(now), "scenario_inputs": inputs, "decision": decision, "route_changed": changed,
              "affected_edge_ids": [f["properties"]["segment_id"] for f in feats[:MAX_RETURNED]], "blocked_edge_ids": blocked_ids, "baseline": nav.public(base), "baseline_under_scenario": _rescore(base, c, real, under),
              "simulated_route": None, "alternatives": [nav.public(r) for r in s_ranked[1:]],
              "delta": {k: round(sim[k] - base[k], 1) if sim else None for k in ("duration_s", "distance_m", "risk_penalty_s")},
              "affected_edges": {"type": "FeatureCollection", "features": feats[:MAX_RETURNED]}, "affected_summary": summary, "event_areas": {"type": "FeatureCollection", "features": areas},
              "resolved_events": resolved, "reason_codes": list(dict.fromkeys(codes)), "explanation": {"summary": head + ". " + (next((p["text"] for p in pts if p["code"] in ("ROUTE_CHANGED", "NO_ROUTE", "NO_BETTER_ALTERNATIVE", "NO_CHANGE")), "")), "points": pts},
              "explanation_events": [{"step": i + 1, "kind": k, "title": t, "detail": d, "refs": refs[:50]} for i, (k, t, d, refs) in enumerate(trace)],
              "assumptions": risk.ASSUMPTIONS + ["Travel times come from road classes and speed limits, not live traffic.", "The chosen route is the best candidate found, not a proven optimum."], "data_quality_notes": notes,
              "state_hash_before": before["hash"], "state_hash_after": None}
    # contract: "simulated" is the route object; the boolean marker is data_kind + simulated_flag
    result["simulated_flag"] = True
    result["simulated"] = nav.public(sim)
    result.pop("simulated_route")
    result["state_hash_after"] = (await state_hash())["hash"]
    await db.execute("INSERT INTO simulation_runs(run_id,baseline_version,scenario_inputs,result,engine_version,created_at) VALUES (%s,%s,%s,%s,%s,%s) ON CONFLICT (run_id) DO NOTHING",
                     (run_id, version, json.dumps(inputs), json.dumps(result), ENGINE_VERSION, now))
    return result

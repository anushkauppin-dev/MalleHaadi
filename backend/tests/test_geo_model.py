"""Pure tests for the road hazard model and the rainfall grid semantics. No services needed."""
import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace as NS

from app.geo import nav, rainfall, risk
from app.services import weather as wx

NOW = datetime(2026, 7, 1, 10, 0, tzinfo=timezone.utc)
COMP = [{"kind": "flood_record_nearby", "value": 0.4, "ref": "x", "distance_m": 10, "note": "n"}]


def rep(**k):
    return {"id": "r", "category": "waterlogging", "severity": "high", "status": "UNVERIFIED", "observation": "hazard", "freshness": "fresh", "lat": 12.97, "lng": 77.59} | k


def test_missing_rain_is_unknown_not_zero():
    a = risk.assess(0.4, COMP, None, 1, [])
    assert a["hazard"] is None and "RAIN_UNKNOWN" in a["reason_codes"] and a["confidence"] == "low"
    z = risk.assess(0.4, COMP, 0.0, 1, [])
    assert z["hazard"] == 0.0 and "NO_RAIN_EXPECTED" in z["reason_codes"]


def test_rain_monotonic_and_scaled_by_susceptibility():
    h = [risk.assess(0.4, COMP, mm, 1, [])["hazard"] for mm in (0, 2, 10, 50, 200)]
    assert h == sorted(h) and h[-1] <= 0.4
    assert risk.assess(None, [], 50, 3, [])["hazard"] <= risk.ROAD_BASE_SUSCEPTIBILITY
    assert "NO_SITE_EVIDENCE" in risk.assess(None, [], 50, 3, [])["reason_codes"]


def test_same_puddle_not_double_counted():
    one = risk.assess(None, [], 0, 1, [rep()])["hazard"]
    assert risk.assess(None, [], 0, 1, [rep(id="a"), rep(id="b"), rep(id="c")])["hazard"] == one


def test_conflict_lowers_confidence_and_does_not_pick_worst_as_fact():
    a = risk.assess(0.5, COMP, 5, 1, [rep(), rep(observation="passable")])
    assert "CONFLICTING_REPORTS" in a["reason_codes"] and a["confidence"] == "low"


def test_only_credible_critical_reports_close():
    assert not risk.closes_road(rep(category="flooding"))
    assert risk.closes_road(rep(category="flooding", status="COMMUNITY_CORROBORATED"))
    assert not risk.closes_road(rep(category="flooding", status="COMMUNITY_CORROBORATED", freshness="aging"))
    assert risk.report_weight(rep(freshness="stale")) == 0


def test_penalty_is_separate_and_needs_notable_hazard():
    es = [{"hazard": 0.1, "used_m": 1000}, {"hazard": 0.5, "used_m": 30}, {"hazard": None, "used_m": 200}]
    exp, pen = risk.route_risk(es, "car", "balanced")
    assert exp["hazardous_m"] == 30 and exp["unknown_m"] == 200 and exp["max_hazard"] == 0.5
    assert pen == round(4 * 0.5 * 150 / 7, 1)
    assert risk.route_risk(es, "car", "fastest")[1] == 0
    assert risk.route_risk([{"hazard": None, "used_m": 5}], "car", "balanced")[0]["mean_hazard"] is None


def grid(mm):
    return {"data_mode": "live", "fetched_at": NOW, "hours": [NOW + timedelta(hours=i) for i in range(24)],
            "cells": {(x, y): {"mm": [mm if (x, y) == (2, 2) else 0.0] * 24, "prob": [None] * 24} for x in range(6) for y in range(6)}}


def edge(lon=77.55, lat=12.95):
    return {"segment_id": "s", "mid_lon": lon, "mid_lat": lat, "susceptibility": 0.4, "components": COMP, "coordinates": [[lon, lat], [lon + 0.001, lat]]}


def test_rain_is_spatially_and_temporally_local():
    c = nav.Conditions(grid=grid(40.0), at=NOW, reports=[])
    assert nav.assess_edge(edge(), c)["hazard"] > 0.3
    assert nav.assess_edge(edge(77.75, 13.15), c)["hazard"] == 0
    c.at = NOW + timedelta(hours=40)
    assert nav.assess_edge(edge(), c)["hazard"] is None          # outside the forecast window = unknown


def test_simulated_rain_area_and_source_removal():
    c = nav.Conditions(grid=grid(0.0), at=NOW, reports=[], rain_events=[{"mm": 60, "hours": 2, "lat": 12.95, "lng": 77.55, "radius_m": 1000, "index": 0}])
    assert nav.assess_edge(edge(), c)["hazard"] > 0.3 and nav.assess_edge(edge(77.58, 12.95), c)["hazard"] == 0
    off = nav.Conditions(grid=grid(40.0), at=NOW, reports=[], off=frozenset({"weather"}))
    assert nav.assess_edge(edge(), off)["hazard"] is None
    hist = nav.Conditions(grid=grid(40.0), at=NOW, reports=[], off=frozenset({"historical"}))
    assert nav.assess_edge(edge(), hist)["susceptibility"] is None


def _fetch(monkeypatch, make):
    rainfall._state.update(at=0.0, grid=None, attempt=0.0)

    async def persist(g):
        pass

    async def fake(points, force=False, allow_stale=False):
        return NS(points=make(points), api_status=NS(error=None))
    monkeypatch.setattr(rainfall, "_persist", persist)
    monkeypatch.setattr(wx, "fetch_points", fake)
    return asyncio.run(rainfall.grid())


def _pd(mm):
    h0 = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0, tzinfo=None)
    return NS(utc_offset=0, hourly=[{"time": (h0 + timedelta(hours=i)).isoformat(), "precipitation": mm, "precipitation_probability": 5} for i in range(30)])


def test_weather_modes_are_distinct(monkeypatch):
    zero = _fetch(monkeypatch, lambda ps: {wx.dedupe_key(*p): _pd(0.0) for p in ps})
    assert zero["data_mode"] == "live" and zero["cells"][(0, 0)]["mm"][0] == 0.0
    partial = _fetch(monkeypatch, lambda ps: {wx.dedupe_key(*p): _pd(1.0) for p in ps[:30]})
    assert partial["data_mode"] == "partial" and partial["cells"][(5, 5)]["mm"][0] is None
    nulls = _fetch(monkeypatch, lambda ps: {wx.dedupe_key(*p): _pd(None) for p in ps})
    assert nulls["data_mode"] == "unavailable"                     # HTTP success with empty values is not data
    assert _fetch(monkeypatch, lambda ps: {})["data_mode"] == "unavailable"


def test_outage_keeps_last_forecast_marked_cached(monkeypatch):
    _fetch(monkeypatch, lambda ps: {wx.dedupe_key(*p): _pd(3.0) for p in ps})
    rainfall._state.update(at=0.0, attempt=0.0)

    async def down(points, force=False, allow_stale=False):
        return NS(points={}, api_status=NS(error="down"))
    monkeypatch.setattr(wx, "fetch_points", down)
    g = asyncio.run(rainfall.grid())
    assert g["data_mode"] == "cached" and "not responding" in g["error"]
    rainfall._state.update(at=0.0, grid=None, attempt=0.0)

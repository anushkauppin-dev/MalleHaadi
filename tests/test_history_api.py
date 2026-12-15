"""Rain history and real-data guarantees. Works against an API in either mode (DEMO_MODE=0 or 1); assertions adapt.
Run: RAINROUTE_API=http://localhost:8030 backend/.venv/bin/python -m pytest tests/test_history_api.py"""
import os

import httpx
import pytest

BASE = os.environ.get("RAINROUTE_API", "http://localhost:8020")
API = BASE + "/api/v1"
H = httpx.Client(timeout=120)
# Sahakar Nagar -> Kodigehalli: crosses a documented flooded underpass
TRIP = {"start": {"lat": 13.0725, "lng": 77.58}, "end": {"lat": 13.062, "lng": 77.593}, "profile": "car"}


def nav(**k):
    return H.post(f"{API}/nav/route", json=TRIP | k)


def test_health_reports_demo_mode_and_matches_seed_state():
    h = H.get(f"{API}/health").json()
    assert isinstance(h["demo_mode"], bool)
    body = H.get(f"{API}/reports", params={"limit": 200}).json()
    srcs = {r["source"] for r in (body if isinstance(body, list) else body["reports"])}
    if not h["demo_mode"]:
        assert "seed_demo" not in srcs, "demo reports must not exist outside DEMO_MODE"


def test_demo_reset_is_blocked_unless_demo_mode():
    if H.get(f"{API}/health").json()["demo_mode"]:
        pytest.skip("API runs in DEMO_MODE")
    r = H.post(f"{API}/demo/reset")
    assert r.status_code == 403 and "DEMO_MODE" in r.json()["detail"]


def test_rain_basis_is_validated():
    assert nav(rain_basis="sunny").status_code == 422


def test_historical_basis_uses_real_rain_history_with_no_reports():
    d = nav(rain_basis="historical").json()
    assert d["rain_basis"] == "historical" and d["data_kind"] == "historical"
    exposures = [r["risk_exposure"] for r in d["routes"]]
    assert any((e["max_hazard"] or 0) > 0 for e in exposures), "documented underpass on the corridor must score under real heavy rain"
    codes = {c for r in d["routes"] for e in r["edges"] for c in e["reason_codes"]}
    assert "HISTORICAL_HEAVY_RAIN" in codes


def test_forecast_basis_never_applies_history():
    d = nav(rain_basis="forecast").json()
    assert d["rain_basis"] == "forecast" and d["outlook"] is None
    assert all("HISTORICAL_HEAVY_RAIN" not in e["reason_codes"] for r in d["routes"] for e in r["edges"])


def test_auto_adds_outlook_when_forecast_is_dry():
    d = nav().json()
    assert d["rain_basis"] == "forecast"
    wet = max((e["max_hazard"] or 0) for r in d["routes"] for e in [r["risk_exposure"]]) > 0
    if wet:                                   # it is actually raining in the forecast: history is not needed
        assert d["outlook"] is None
        return
    o = d["outlook"]
    assert o and o["data_kind"] == "historical" and o["recommended_id"] in {r["id"] for r in o["routes"]}
    assert "ERA5" in o["history"]["source"] and 1 < o["mm_per_h"] < 30 and "not a prediction" in o["summary"]
    assert max(r["risk_exposure"]["max_hazard"] or 0 for r in o["routes"]) > 0.15


def test_outside_service_area_is_rejected_not_guessed():
    assert nav(start={"lat": 28.6, "lng": 77.2}).status_code == 422

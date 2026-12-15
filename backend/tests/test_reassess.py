"""Report POST must not wait for reassessment; only nearby journeys are reassessed."""
import asyncio
import time
from datetime import datetime, timezone

from app.models import store
from app.schemas import LatLng, ReportCreate
from app.services import journeys, reports as rs
from app.services.geo import iso
from tests.test_v3 import _resp, _route


def _entry(lat, lng):
    r = _route("r", "Route A", "CLEAR", True)
    r.coordinates = [[lat, lng], [lat, lng + 0.01]]
    resp = _resp([r], "r")
    return {"start": LatLng(lat=lat, lng=lng), "end": LatLng(lat=lat, lng=lng + 0.01), "start_name": None, "end_name": None,
            "departure": datetime.now(timezone.utc), "routes": [r], "provider": "osrm", "note": None, "response": resp,
            "fp": {"r": journeys.fingerprint(r)}}


def test_post_returns_fast_and_only_nearby_journeys_reassessed(monkeypatch):
    calls = []

    async def fake_assess(routes, provider, note, jid, *a, **k):
        calls.append(jid)
        await asyncio.sleep(0.2)                 # simulate slow evaluation
        return _resp([routes[0]], "r").model_copy(update={"journey_id": jid})

    monkeypatch.setattr(journeys, "assess", fake_assess)
    store.reports.clear(); store.journeys.clear()
    for i in range(29):                          # 29 far-away journeys (different part of the city)
        store.journeys[f"far{i}"] = _entry(12.80 + i * 0.001, 77.40)
    store.journeys["near"] = _entry(13.0, 77.58)

    async def go():
        body = ReportCreate(category="waterlogging", latitude=13.0003, longitude=77.585, severity="high")
        t0 = time.perf_counter()
        rep = await rs.create_report(body)
        dt = time.perf_counter() - t0
        assert dt < 0.3, dt                      # response does not wait for the 0.2 s reassessment
        await asyncio.gather(*list(rs._bg))
        return rep

    asyncio.run(go())
    assert calls == ["near"]
    store.reports.clear(); store.journeys.clear()


def test_near_report_prefilter():
    e = _entry(13.0, 77.58)
    assert journeys.near_report(e, 13.001, 77.585)
    assert not journeys.near_report(e, 13.01, 77.585)       # ~1.1 km north
    assert not journeys.near_report(e, 13.0, 77.60)

"""Weather provenance: live, cached, partial and fallback must never be confused, and old hours are never 'next' hours."""
import asyncio
import time
from datetime import datetime, timedelta, timezone

import pytest

from app.schemas import CollectionApiStatus
from app.services import weather as wx


def point(start_h=0, hours=30, age_s=0.0):
    t0 = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) + timedelta(hours=start_h)
    rows = [{"time": (t0 + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M"), "precipitation": 1.0} for i in range(hours)]
    return wx.PointData((13, 77), (13, 77, 900), {"precipitation": 0.0}, rows, 0, "UTC", time.time() - age_s)


@pytest.fixture
def fetch(monkeypatch):
    monkeypatch.setattr(wx, "_collection", None)
    monkeypatch.setattr(wx, "_cache", {})
    keys = [wx.dedupe_key(l["latitude"], l["longitude"]) for l in wx.locations()]

    def use(points, ok=True, cache_hit=False):
        async def fake(*_a, **_k):
            return wx.FetchResult(dict(points), CollectionApiStatus(ok=ok, error=None if ok else "down"), {}, cache_hit)
        monkeypatch.setattr(wx, "fetch_points", fake)
        return asyncio.run(wx.get_collection())
    return use, keys


def test_live_then_cached(fetch):
    use, keys = fetch
    assert use({k: point() for k in keys}).provenance.data_mode == "live"
    again = use({}, ok=False)                         # served from the collection cache, provider not asked
    assert again.provenance.data_mode == "cached" and again.provenance.cache_hit


def test_partial_names_the_missing_places(fetch):
    use, keys = fetch
    p = use({k: point() for k in keys[1:]}).provenance
    assert p.data_mode == "partial" and wx.locations()[0]["id"] in p.locations_failed
    assert p.locations_ok + len(p.locations_failed) == p.locations_total


def test_failure_shows_last_forecast_as_cached(fetch):
    use, keys = fetch
    wx._cache.update({k: point(start_h=-2, age_s=7200) for k in keys})
    c = use({}, ok=False)
    assert c.provenance.data_mode == "cached" and not c.is_live and c.provenance.freshness_minutes == pytest.approx(120, abs=1)
    assert "failed" in c.provenance.note


def test_failure_without_history_is_fallback_and_null(fetch):
    use, _ = fetch
    c = use({}, ok=False)
    assert c.provenance.data_mode == "fallback" and c.provenance.last_successful_update is None
    assert all(p.current.precipitation is None and not p.hourly for p in c.points)


def test_hours_past_the_forecast_are_empty_not_old():
    assert wx._next_hours(point(start_h=-40, hours=30), 24) == []

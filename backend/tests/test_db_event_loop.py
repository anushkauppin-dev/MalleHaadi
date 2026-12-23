"""PostGIS access on an event loop psycopg cannot use (uvicorn's default on Windows) fails fast with GeoUnavailable."""
import asyncio
import logging
import sys

import pytest

from app.geo import db


@pytest.fixture
def no_pool(monkeypatch):
    monkeypatch.setattr(db, "_pool", None)


def test_unsupported_loop_disables_pool_with_hint(monkeypatch, no_pool, caplog):
    monkeypatch.setattr(db, "_unsupported_loop", lambda: True)
    with caplog.at_level(logging.WARNING, logger="rainroute.db"):
        asyncio.run(db.open_pool())
    assert db._pool is None
    assert "--loop asyncio:SelectorEventLoop" in caplog.text


@pytest.mark.parametrize("call", [db.rows, db.one, db.execute])
def test_unsupported_loop_queries_raise_geo_unavailable(monkeypatch, no_pool, call):
    monkeypatch.setattr(db, "_unsupported_loop", lambda: True)
    with pytest.raises(db.GeoUnavailable, match="unsupported event loop"):
        asyncio.run(call("SELECT 1"))
    assert db._pool is None


def test_selector_loop_is_supported():
    async def check():
        return db._unsupported_loop()

    assert asyncio.run(check(), loop_factory=asyncio.SelectorEventLoop) is False


@pytest.mark.skipif(sys.platform != "win32", reason="ProactorEventLoop exists only on Windows")
def test_proactor_loop_is_detected_on_windows():
    async def check():
        return db._unsupported_loop()

    assert asyncio.run(check(), loop_factory=asyncio.ProactorEventLoop) is True

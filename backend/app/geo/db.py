"""Async PostGIS pool. Every caller must handle GeoUnavailable: the rest of the app works without the geo stack."""
import asyncio
import logging
import os
import sys

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://rainroute:rainroute-dev@127.0.0.1:55432/rainroute")
_pool: AsyncConnectionPool | None = None
log = logging.getLogger("rainroute.db")


class GeoUnavailable(RuntimeError):
    """PostGIS or GraphHopper cannot be reached. Never replaced with invented data."""


def _unsupported_loop() -> bool:
    """psycopg's async mode cannot run on the ProactorEventLoop, which uvicorn uses on Windows by default."""
    return sys.platform == "win32" and isinstance(asyncio.get_running_loop(), asyncio.ProactorEventLoop)


async def _connection_pool() -> AsyncConnectionPool:
    if _unsupported_loop():
        raise GeoUnavailable("PostGIS unavailable: unsupported event loop on Windows (see the startup log)")
    if _pool is None:
        await open_pool()
    return _pool


async def open_pool():
    global _pool
    if _unsupported_loop():
        log.warning("PostGIS disabled: psycopg cannot use the Windows ProactorEventLoop. "
                    "Start the API with: uvicorn app.main:app --loop asyncio:SelectorEventLoop")
        return
    _pool = AsyncConnectionPool(DATABASE_URL, min_size=1, max_size=10, open=False, timeout=5,
                                kwargs={"row_factory": dict_row, "autocommit": True})
    await _pool.open(wait=False)


async def close_pool():
    global _pool
    if _pool:
        await _pool.close()
    _pool = None


async def rows(sql: str, params=None) -> list[dict]:
    pool = await _connection_pool()
    try:
        async with pool.connection() as c:
            return await (await c.execute(sql, params)).fetchall()
    except Exception as e:
        if type(e).__name__ in ("PoolTimeout", "OperationalError", "PoolClosed"):
            raise GeoUnavailable(f"PostGIS unavailable: {type(e).__name__}") from e
        raise


async def one(sql: str, params=None) -> dict | None:
    r = await rows(sql, params)
    return r[0] if r else None


async def execute(sql: str, params=None) -> None:
    pool = await _connection_pool()
    try:
        async with pool.connection() as c:
            await c.execute(sql, params)
    except Exception as e:
        if type(e).__name__ in ("PoolTimeout", "OperationalError", "PoolClosed"):
            raise GeoUnavailable(f"PostGIS unavailable: {type(e).__name__}") from e
        raise

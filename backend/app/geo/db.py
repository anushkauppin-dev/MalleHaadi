"""Async PostGIS pool. Every caller must handle GeoUnavailable: the rest of the app works without the geo stack."""
import os

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://rainroute:rainroute-dev@127.0.0.1:55432/rainroute")
_pool: AsyncConnectionPool | None = None


class GeoUnavailable(RuntimeError):
    """PostGIS or GraphHopper cannot be reached. Never replaced with invented data."""


async def open_pool():
    global _pool
    _pool = AsyncConnectionPool(DATABASE_URL, min_size=1, max_size=10, open=False, timeout=5,
                                kwargs={"row_factory": dict_row, "autocommit": True})
    await _pool.open(wait=False)


async def close_pool():
    global _pool
    if _pool:
        await _pool.close()
    _pool = None


async def rows(sql: str, params=None) -> list[dict]:
    if _pool is None:
        await open_pool()
    try:
        async with _pool.connection() as c:
            return await (await c.execute(sql, params)).fetchall()
    except Exception as e:
        if type(e).__name__ in ("PoolTimeout", "OperationalError", "PoolClosed"):
            raise GeoUnavailable(f"PostGIS unavailable: {type(e).__name__}") from e
        raise


async def one(sql: str, params=None) -> dict | None:
    r = await rows(sql, params)
    return r[0] if r else None


async def execute(sql: str, params=None) -> None:
    if _pool is None:
        await open_pool()
    try:
        async with _pool.connection() as c:
            await c.execute(sql, params)
    except Exception as e:
        if type(e).__name__ in ("PoolTimeout", "OperationalError", "PoolClosed"):
            raise GeoUnavailable(f"PostGIS unavailable: {type(e).__name__}") from e
        raise

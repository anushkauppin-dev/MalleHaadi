"""Community reports in PostGIS. Memory stays the working copy; only real (non-seed) reports are persisted.
Best effort: a database outage never blocks someone from submitting a report."""
import asyncio
import logging
from datetime import timedelta

from .. import config as C
from ..schemas import Report
from ..services.geo import parse_dt
from . import db, events

log = logging.getLogger("rainroute.report_store")
_tasks: set = set()


def _spawn(coro):
    t = asyncio.create_task(coro)
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


_LEGACY_SQL = """INSERT INTO community_reports(report_id,category,severity,observation,status,source,observed_at,expires_at,payload,geometry)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,ST_SetSRID(ST_MakePoint(%s,%s),4326))
            ON CONFLICT (report_id) DO UPDATE SET status=EXCLUDED.status, payload=EXCLUDED.payload"""
_SQL = """INSERT INTO community_reports(report_id,category,severity,observation,status,source,observed_at,expires_at,payload,geometry,
                                        assessment_status,assessment,assessed_at)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,ST_SetSRID(ST_MakePoint(%s,%s),4326),%s,%s::jsonb,%s)
            ON CONFLICT (report_id) DO UPDATE SET status=EXCLUDED.status, payload=EXCLUDED.payload,
              assessment_status=EXCLUDED.assessment_status, assessment=EXCLUDED.assessment, assessed_at=EXCLUDED.assessed_at"""


async def _upsert(r: Report):
    """Reports are never deleted when they expire: expires_at only stops them being loaded as live evidence."""
    at = parse_dt(r.created_at)
    base = (r.id, r.category, r.severity, r.observation, r.status, r.source, at, at + timedelta(minutes=C.AGING_MAX_MIN),
            r.model_dump_json(), r.longitude, r.latitude)
    a = r.assessment
    try:
        try:
            await db.execute(_SQL, base + (a.assessment_status if a else None, a.model_dump_json() if a else None,
                                           parse_dt(a.assessed_at) if a else None))
        except Exception as e:  # noqa
            if "assessment" not in str(e):
                raise
            log.warning("community_reports has no assessment columns (run python -m geo.db); saving the report without them")
            await db.execute(_LEGACY_SQL, base)
    except Exception as e:  # noqa
        log.warning("report %s not persisted: %s", r.id, e)


def changed(r: Report):
    """Persist (if enabled) and tell open maps which feature changed."""
    if C.PERSIST_REPORTS and r.source == "community":
        _spawn(_upsert(r))
    events.publish("feature.changed", {"layer": "reports", "ids": [r.id], "op": "upsert"})
    events.publish("feature.changed", {"layer": "underpasses", "ids": [], "op": "upsert"})


async def load() -> list[Report]:
    """Unexpired persisted reports, oldest first. client_id is not stored, so ownership does not survive a restart."""
    if not C.PERSIST_REPORTS:
        return []
    try:
        return [Report.model_validate(r["payload"]) for r in await db.rows("SELECT payload FROM community_reports WHERE expires_at > now() ORDER BY observed_at, report_id")]
    except Exception as e:  # noqa
        log.warning("persisted reports not loaded: %s", e)
        return []


async def clear():
    if C.PERSIST_REPORTS:
        try:
            await db.execute("DELETE FROM community_reports")
        except Exception as e:  # noqa
            log.warning("persisted reports not cleared: %s", e)
    events.publish("feature.changed", {"layer": "reports", "ids": [], "op": "reset"})

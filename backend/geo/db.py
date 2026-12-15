"""Sync DB helpers for the offline geo pipeline (migrations + imports)."""
import os
from pathlib import Path

import psycopg

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://rainroute:rainroute-dev@127.0.0.1:55432/rainroute")
MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"
ROOT = Path(__file__).resolve().parents[2]


def connect(**kw):
    return psycopg.connect(DATABASE_URL, **kw)


def migrate(conn) -> list[str]:
    """Apply migrations/NNN_*.sql in order, once each, each in its own transaction."""
    applied = []
    with conn.transaction():
        conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz DEFAULT now())")
    done = {r[0] for r in conn.execute("SELECT version FROM schema_migrations")}
    for f in sorted(MIGRATIONS.glob("*.sql")):
        if f.stem in done:
            continue
        with conn.transaction():
            conn.execute(f.read_text())
            conn.execute("INSERT INTO schema_migrations(version) VALUES (%s)", (f.stem,))
        applied.append(f.stem)
    return applied


if __name__ == "__main__":
    with connect(autocommit=True) as c:
        print("applied:", migrate(c) or "nothing to do")

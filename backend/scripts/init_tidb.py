"""Bootstrap & verify TiDB Cloud database connectivity for Sports Venue backend.

Usage (from backend/):
    python scripts/init_tidb.py
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import certifi  # noqa: E402
import pymysql  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.config import (  # noqa: E402
    DB_HOST,
    DB_NAME,
    DB_PASSWORD,
    DB_PORT,
    DB_SSL,
    DB_SSL_CA,
    DB_USER,
)


def _validate_identifier(name: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9_]+", name):
        raise ValueError(f"Invalid database/table identifier: {name!r}")
    return name


def ensure_database(*, reset: bool = False) -> None:
    if not DB_HOST or not DB_USER:
        raise RuntimeError(
            "DB_HOST and DB_USER must be configured in backend/.env or environment variables."
        )

    db_name = _validate_identifier(DB_NAME)
    ssl_config = {"ca": DB_SSL_CA or certifi.where()} if DB_SSL else None

    conn = pymysql.connect(
        host=DB_HOST,
        port=DB_PORT,
        user=DB_USER,
        password=DB_PASSWORD,
        charset="utf8mb4",
        ssl=ssl_config,
        connect_timeout=15,
    )
    try:
        with conn.cursor() as cursor:
            if reset:
                cursor.execute(f"DROP DATABASE IF EXISTS `{db_name}`")
                print(f"[tidb] Dropped existing database `{db_name}` (--reset)")
            cursor.execute(
                f"CREATE DATABASE IF NOT EXISTS `{db_name}` "
                "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
            )
        conn.commit()
        print(f"[tidb] Ensured database `{db_name}` exists on {DB_HOST}:{DB_PORT}")
    finally:
        conn.close()


def init_schema_and_seed() -> bool:
    from app.db import SessionLocal, engine
    from app.models import Base
    from app.seed import backfill_facility_staffs, seed_database

    Base.metadata.create_all(bind=engine)
    print("[tidb] Schema synchronized via Base.metadata.create_all()")

    db = SessionLocal()
    try:
        seeded = seed_database(db, demo_history=True)
        backfilled = backfill_facility_staffs(db)
        if backfilled > 0:
            db.commit()
            print(f"[tidb] Backfilled {backfilled} missing facility_staffs rows.")
        else:
            print("[tidb] facility_staffs already in sync (0 rows backfilled).")
    finally:
        db.close()

    if seeded:
        print("[tidb] Seed status: seeded initial demo data.")
    else:
        print("[tidb] Seed status: already populated (skipped).")
    return seeded


def verify_connection() -> None:
    from app.db import engine

    with engine.connect() as conn:
        version, current_db = conn.execute(text("SELECT VERSION(), DATABASE()")).one()
        print(f"[tidb] Version : {version}")
        print(f"[tidb] Database: {current_db}")

        tables = [row[0] for row in conn.execute(text("SHOW TABLES")).fetchall()]
        print(f"[tidb] Tables ({len(tables)}):")
        for table in tables:
            safe_table = _validate_identifier(table)
            count = conn.execute(text(f"SELECT COUNT(*) FROM `{safe_table}`")).scalar_one()
            print(f"  - {table}: {count} rows")


def main() -> None:
    parser = argparse.ArgumentParser(description="Initialize and verify TiDB Cloud database")
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Drop and recreate the target database before creating ORM tables and seeding",
    )
    args = parser.parse_args()

    ensure_database(reset=args.reset)
    init_schema_and_seed()
    verify_connection()


if __name__ == "__main__":
    main()

"""Kết nối CSDL (TiDB Cloud/MySQL hoặc SQLite), session factory và khóa ghi tuần tự."""

from __future__ import annotations

import threading
from contextlib import contextmanager
from typing import Any, Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from .config import DB_SSL, DB_SSL_CA, DB_URL
from .models import Base

# Khóa tiến trình đảm bảo kiểm tra-trùng và ghi là nguyên tử trong cùng một API instance.
WRITE_LOCK = threading.RLock()

_engine_kwargs: dict[str, Any] = {"future": True}

if DB_URL.startswith("sqlite"):
    _engine_kwargs["connect_args"] = {"check_same_thread": False, "timeout": 30}
elif DB_URL.startswith("mysql"):
    _connect_args: dict[str, Any] = {}
    if DB_SSL:
        _connect_args["ssl"] = {"ca": DB_SSL_CA} if DB_SSL_CA else {}
    _engine_kwargs["connect_args"] = _connect_args
    _engine_kwargs["pool_pre_ping"] = True
    _engine_kwargs["pool_recycle"] = 300

engine = create_engine(DB_URL, **_engine_kwargs)

if DB_URL.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_connection, _connection_record):  # pragma: no cover - hạ tầng
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=30000")
        cursor.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, future=True)


def init_db() -> None:
    Base.metadata.create_all(bind=engine)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@contextmanager
def serialized_write() -> Iterator[None]:
    """Bọc các thao tác kiểm tra trùng + ghi để chỉ 1 request đi qua tại một thời điểm."""
    with WRITE_LOCK:
        yield

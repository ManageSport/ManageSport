"""Kết nối SQLite, session factory và khóa ghi tuần tự (chống race condition)."""

from __future__ import annotations

import threading
from contextlib import contextmanager
from typing import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from .config import DB_URL
from .models import Base

# SQLite chỉ cho phép 1 writer; khóa tiến trình đảm bảo kiểm tra-trùng và ghi là nguyên tử
# trong cùng một API instance. Khi scale nhiều instance cần chuyển sang PostgreSQL + row lock
# hoặc Redis distributed lock theo key court_id:date:slot (đã ghi rõ trong tài liệu).
WRITE_LOCK = threading.RLock()

engine = create_engine(
    DB_URL,
    connect_args={"check_same_thread": False, "timeout": 30},
    future=True,
)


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

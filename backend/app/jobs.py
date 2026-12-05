"""Background jobs: giải phóng giữ chỗ quá hạn + đánh dấu NO_SHOW."""

from __future__ import annotations

import asyncio
import os
from contextlib import suppress

from .db import SessionLocal, init_db
from .services import booking_service
from .timeutil import now_vn


def run_hold_expiry_once() -> list[int]:
    db = SessionLocal()
    try:
        expired = booking_service.expire_stale_holds(db)
        db.commit()
        return expired
    finally:
        db.close()


def run_no_show_once() -> list[int]:
    db = SessionLocal()
    try:
        marked = booking_service.mark_no_shows(db)
        db.commit()
        return marked
    finally:
        db.close()


async def hold_expiry_loop(stop_event: asyncio.Event, interval_seconds: int = 60) -> None:
    while not stop_event.is_set():
        try:
            expired = await asyncio.to_thread(run_hold_expiry_once)
            if expired:
                print(f"[job] {now_vn().isoformat(timespec='seconds')} giải phóng {len(expired)} đơn HOLDING quá hạn")
        except Exception as exc:  # pragma: no cover - job không được làm chết app
            print(f"[job] lỗi hold-expiry: {exc}")
        with suppress(asyncio.TimeoutError):
            await asyncio.wait_for(stop_event.wait(), timeout=interval_seconds)


async def no_show_loop(stop_event: asyncio.Event, interval_seconds: int = 900) -> None:
    while not stop_event.is_set():
        try:
            marked = await asyncio.to_thread(run_no_show_once)
            if marked:
                print(f"[job] {now_vn().isoformat(timespec='seconds')} đánh dấu {len(marked)} đơn NO_SHOW")
        except Exception as exc:  # pragma: no cover
            print(f"[job] lỗi no-show: {exc}")
        with suppress(asyncio.TimeoutError):
            await asyncio.wait_for(stop_event.wait(), timeout=interval_seconds)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Chạy background job một lần")
    parser.add_argument("job", choices=["expire-holds", "no-show"])
    args = parser.parse_args()
    init_db()
    if args.job == "expire-holds":
        print({"expired_booking_ids": run_hold_expiry_once()})
    else:
        print({"no_show_booking_ids": run_no_show_once()})

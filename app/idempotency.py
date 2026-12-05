"""Idempotency-Key: lưu và phát lại kết quả cho POST /bookings, /bookings/recurring, /payments."""

from __future__ import annotations

import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from .errors import ApiError
from .models import IdempotencyRecord


def find_replay(db: Session, key: str, request_hash: str) -> tuple[dict, int] | None:
    record = db.scalar(select(IdempotencyRecord).where(IdempotencyRecord.key == key))
    if record is None:
        return None
    if record.request_hash != request_hash:
        raise ApiError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "Idempotency-Key đã được dùng cho một payload khác.",
            [{"idempotency_key": key}],
        )
    return json.loads(record.response_json), record.status_code


def save_replay(
    db: Session,
    *,
    key: str,
    scope: str,
    request_hash: str,
    data: dict,
    status_code: int = 201,
    booking_id: int | None = None,
) -> None:
    db.add(
        IdempotencyRecord(
            key=key,
            scope=scope,
            request_hash=request_hash,
            response_json=json.dumps(data, ensure_ascii=False, default=str),
            status_code=status_code,
            booking_id=booking_id,
        )
    )

"""Helper dùng chung cho test API Nhóm 4-7."""

from __future__ import annotations

import hashlib
import hmac
import json
import uuid
from datetime import date, datetime, timedelta

from app.config import VN_TZ, WEBHOOK_SECRET


def next_weekday(min_days: int = 2) -> date:
    value = date.today() + timedelta(days=min_days)
    while value.weekday() >= 5:
        value += timedelta(days=1)
    return value


def next_weekend(min_days: int = 2) -> date:
    value = date.today() + timedelta(days=min_days)
    while value.weekday() < 5:
        value += timedelta(days=1)
    return value


def booking_body(
    court_id: int,
    on_date: date,
    start: str = "18:00",
    end: str = "19:00",
    *,
    facility_id: int = 1,
    source: str = "ONLINE",
    voucher_code: str | None = None,
    note: str | None = None,
    initial_status: str | None = None,
    customer_id: int | None = None,
):
    item = {
        "court_id": court_id,
        "date": on_date.isoformat(),
        "start_time": start,
        "end_time": end,
    }
    body = {"facility_id": facility_id, "source": source, "items": [item]}
    if voucher_code:
        body["voucher_code"] = voucher_code
    if note:
        body["note"] = note
    if initial_status:
        body["initial_status"] = initial_status
    if customer_id:
        body["customer_id"] = customer_id
    return body


def create_booking(client, headers: dict, body: dict, key: str | None = None):
    key = key or str(uuid.uuid4())
    return client.post(
        "/api/v1/bookings",
        json=body,
        headers={**headers, "Idempotency-Key": key},
    )


def pay(client, headers: dict, booking_id: int, *, provider="CASH", transaction_type="DEPOSIT", amount=None, key=None):
    key = key or str(uuid.uuid4())
    body = {"provider": provider, "transaction_type": transaction_type}
    if amount:
        body["amount"] = amount
    return client.post(
        f"/api/v1/bookings/{booking_id}/payments",
        json=body,
        headers={**headers, "Idempotency-Key": key},
    )


def sign(ts: str, raw_body: bytes) -> str:
    message = ts.encode() + b"." + raw_body
    return hmac.new(WEBHOOK_SECRET.encode(), message, hashlib.sha256).hexdigest()


def send_webhook(client, payload: dict, *, provider: str = "vietqr", ts: str | None = None, signature: str | None = None):
    raw = json.dumps(payload).encode()
    timestamp = ts or str(int(datetime.now(tz=VN_TZ).timestamp()))
    return client.post(
        f"/api/v1/webhooks/payment/{provider}",
        content=raw,
        headers={
            "Content-Type": "application/json",
            "X-Signature": signature if signature is not None else sign(timestamp, raw),
            "X-Timestamp": timestamp,
        },
    )


def slot_for_hours(hours: int) -> tuple[date, str, str] | None:
    """Tạo slot cách hiện tại xấp xỉ N giờ, nằm trong giờ mở cửa 06:00-23:00."""
    now = datetime.now(tz=VN_TZ)
    target = (now + timedelta(hours=hours)).replace(second=0, microsecond=0)
    minute = target.minute
    if minute % 30:
        target += timedelta(minutes=30 - minute % 30)
    if target.hour < 6:
        target = target.replace(hour=6, minute=0)
    if target.hour >= 23:
        target = (target + timedelta(days=1)).replace(hour=6, minute=0)
    start_minutes = target.hour * 60 + target.minute
    if start_minutes > 22 * 60:
        return None
    end = target + timedelta(hours=1)
    if end.hour > 23 or (end.hour == 23 and end.minute > 0):
        end = target + timedelta(minutes=30)
    return target.date(), target.strftime("%H:%M"), end.strftime("%H:%M")

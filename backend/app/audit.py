"""Ghi nhật ký kiểm toán cho các thao tác nhạy cảm."""

from __future__ import annotations

import json
from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from .models import AuditLog


def _dump(value: Any) -> str | None:
    if value is None:
        return None
    return json.dumps(value, ensure_ascii=False, default=str)


def _resolve_facility_id(db: Session, entity_type: str, entity_id: int) -> int | None:
    """Tự suy ra facility_id từ entity để Manager chỉ xem được log thuộc cơ sở mình."""
    from .models import Booking, Payment, PosProduct

    if entity_type == "BOOKING":
        booking = db.get(Booking, entity_id)
        return booking.facility_id if booking else None
    if entity_type == "PAYMENT":
        payment = db.get(Payment, entity_id)
        return payment.booking.facility_id if payment and payment.booking else None
    if entity_type == "POS_PRODUCT":
        product = db.get(PosProduct, entity_id)
        return product.facility_id if product else None
    return None


def write_audit(
    db: Session,
    *,
    actor_id: int | None,
    actor_role: str | None,
    action: str,
    entity_type: str,
    entity_id: int | None,
    facility_id: int | None = None,
    before: Any = None,
    after: Any = None,
    request: Request | None = None,
    ip_address: str | None = None,
) -> AuditLog:
    if ip_address is None and request is not None:
        ip_address = request.client.host if request.client else None
    if facility_id is None and entity_id is not None:
        facility_id = _resolve_facility_id(db, entity_type, entity_id)
    log = AuditLog(
        actor_id=actor_id,
        actor_role=actor_role,
        facility_id=facility_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        before_json=_dump(before),
        after_json=_dump(after),
        ip_address=ip_address,
    )
    db.add(log)
    return log

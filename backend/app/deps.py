"""Dependency dùng chung cho router."""

from __future__ import annotations

from fastapi import Depends, Query, Request
from sqlalchemy.orm import Session

from .db import get_db
from .errors import ApiError
from .models import Booking, Facility, User
from .security import CurrentUser, decode_token


def get_trace_id(request: Request) -> str:
    return getattr(request.state, "trace_id", "req_unknown")


def get_facility_or_404(db: Session, facility_id: int) -> Facility:
    facility = db.get(Facility, facility_id)
    if facility is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy cơ sở id={facility_id}.")
    return facility


def get_booking_or_404(db: Session, booking_id: int) -> Booking:
    booking = db.get(Booking, booking_id)
    if booking is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy đơn đặt sân id={booking_id}.")
    return booking


def pagination_params(
    page: int = Query(default=1, ge=1, description="Trang bắt đầu từ 1"),
    limit: int = Query(default=20, ge=1, le=100, description="Số bản ghi mỗi trang (tối đa 100)"),
) -> tuple[int, int]:
    return page, limit


def get_optional_user(request: Request, db: Session = Depends(get_db)) -> CurrentUser | None:
    """Auth tùy chọn cho endpoint public: có token hợp lệ thì trả user, không thì None."""
    header = request.headers.get("Authorization", "")
    if not header.lower().startswith("bearer "):
        return None
    token = header[7:].strip()
    if not token:
        return None
    try:
        payload = decode_token(token)
    except ApiError:
        return None
    user = db.get(User, int(payload.get("sub", 0)))
    if user is None or user.status != "ACTIVE":
        return None
    return CurrentUser(
        id=user.id,
        role=user.role,
        facility_id=user.facility_id,
        full_name=user.full_name,
        phone=user.phone,
        membership_tier=user.membership_tier,
    )

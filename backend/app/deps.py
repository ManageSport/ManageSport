"""Dependency dùng chung cho router."""

from __future__ import annotations

from fastapi import Depends, Query, Request
from sqlalchemy.orm import Session

from .db import get_db
from .errors import ApiError
from .models import Booking, Facility, FacilityStaff, User
from .security import (
    CurrentUser,
    MANAGER_ROLES,
    STAFF_ROLES,
    SUPER_ADMIN_ROLES,
    build_current_user,
    decode_token,
    get_current_active_user,
    get_current_user,
    require_roles,
    verify_facility_access,
)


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


def get_current_user_optional(request: Request, db: Session = Depends(get_db)) -> CurrentUser | None:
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
    if payload.get("type") != "access":
        return None
    user = db.get(User, int(payload.get("sub", 0)))
    if user is None or user.status != "ACTIVE":
        return None
    return build_current_user(db, user)


get_optional_user = get_current_user_optional


def require_super_admin(user: CurrentUser = Depends(get_current_active_user)) -> CurrentUser:
    """Cho phép SUPER_ADMIN / ADMIN; các vai trò khác trả 403 INSUFFICIENT_PERMISSION.

    Có thể dùng trực tiếp `require_super_admin(user)` hoặc làm FastAPI dependency
    `Depends(require_super_admin)`.
    """
    if user.role not in SUPER_ADMIN_ROLES:
        raise ApiError(
            403,
            "INSUFFICIENT_PERMISSION",
            f"Vai trò {user.role} không có quyền quản trị hệ thống.",
            [{"required_roles": ["SUPER_ADMIN", "ADMIN"]}],
        )
    return user


def require_facility_access(
    user: CurrentUser,
    facility_id: int,
    *,
    allow_staff: bool = False,
    db: Session | None = None,
) -> None:
    """Kiểm tra quyền quản lý trên cơ sở (Layer 1 role + Layer 2 facility_staffs):
    - SUPER_ADMIN / ADMIN: mọi cơ sở.
    - BRANCH_MANAGER / MANAGER: chỉ khi được gán trên cơ sở đó (403 FACILITY_ACCESS_DENIED).
    - STAFF (nếu allow_staff=True): chỉ khi được gán trên cơ sở đó (403 FACILITY_ACCESS_DENIED).
    - Role không được phép (ví dụ CUSTOMER hoặc STAFF khi allow_staff=False): 403 INSUFFICIENT_PERMISSION.
    """
    verify_facility_access(db, user, facility_id, allow_staff=allow_staff)


ensure_facility_scope = require_facility_access

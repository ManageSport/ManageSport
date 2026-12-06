"""Nhóm 7 · Báo cáo, thống kê & Audit Log (4 endpoint)."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ..config import API_PREFIX
from ..db import get_db
from ..deps import get_facility_or_404, get_trace_id, pagination_params
from ..errors import ApiError, paginated, success
from ..security import CurrentUser, require_roles, verify_facility_access
from ..services import report_service
from ..timeutil import now_vn, paginate, today_vn

router = APIRouter(prefix=f"{API_PREFIX}", tags=["Nhóm 7 · Báo cáo & Audit"])


def _resolve_period(date_from: date | None, date_to: date | None) -> tuple[date, date]:
    today = today_vn()
    start = date_from or today.replace(day=1)
    end = date_to or today
    if end < start:
        raise ApiError(422, "INVALID_TIME_RANGE", "date_to phải >= date_from.")
    if (end - start).days > 366:
        raise ApiError(422, "INVALID_TIME_RANGE", "Khoảng thời gian báo cáo tối đa 366 ngày.")
    return start, end


@router.get("/reports/revenue", summary="Doanh thu theo ngày/tháng: tiền sân, POS, cọc, hoàn, phương thức")
def revenue_report(
    request: Request,
    facility_id: int | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    group_by: Literal["day", "month"] = Query(default="day"),
    user: CurrentUser = Depends(require_roles("MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    start, end = _resolve_period(date_from, date_to)
    if facility_id:
        get_facility_or_404(db, facility_id)
        verify_facility_access(db, user, facility_id, allow_staff=False)
    data = report_service.revenue_report(
        db, user, facility_id=facility_id, date_from=start, date_to=end, group_by=group_by
    )
    return success(data, get_trace_id(request))


@router.get("/reports/occupancy", summary="Tỷ lệ lấp đầy theo sân và khung giờ (giờ thường vs giờ vàng)")
def occupancy_report(
    request: Request,
    facility_id: int | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    user: CurrentUser = Depends(require_roles("MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    start, end = _resolve_period(date_from, date_to)
    if facility_id:
        get_facility_or_404(db, facility_id)
        verify_facility_access(db, user, facility_id, allow_staff=False)
    data = report_service.occupancy_report(
        db, user, facility_id=facility_id, date_from=start, date_to=end
    )
    return success(data, get_trace_id(request))


@router.get("/reports/customers/debts", summary="Công nợ khách đặt cố định / đơn chưa tất toán")
def debts_report(
    request: Request,
    facility_id: int | None = Query(default=None),
    only_recurring: bool = Query(default=False),
    user: CurrentUser = Depends(require_roles("MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    if facility_id:
        get_facility_or_404(db, facility_id)
        verify_facility_access(db, user, facility_id, allow_staff=False)
    data = report_service.debts_report(
        db, user, facility_id=facility_id, only_recurring=only_recurring
    )
    return success(data, get_trace_id(request))


@router.get("/audit-logs", summary="Tra cứu nhật ký thao tác nhạy cảm")
def audit_logs(
    request: Request,
    actor_id: int | None = Query(default=None),
    action: str | None = Query(default=None),
    entity_type: str | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    pagination: tuple[int, int] = Depends(pagination_params),
    user: CurrentUser = Depends(require_roles("MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    page, limit = pagination
    items, total = report_service.audit_log_report(
        db,
        user,
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        date_from=date_from,
        date_to=date_to,
        page=page,
        limit=limit,
    )
    return paginated(
        items,
        paginate(page, limit, total),
        get_trace_id(request),
    )

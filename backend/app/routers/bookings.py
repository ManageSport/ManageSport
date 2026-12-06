"""Nhóm 4 · Tra cứu & quản lý đặt sân (10 endpoint)."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Body, Depends, Query, Request
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..availability import build_availability
from ..config import API_PREFIX
from ..db import get_db, serialized_write
from ..deps import (
    get_booking_or_404,
    get_facility_or_404,
    get_trace_id,
    pagination_params,
)
from ..errors import ApiError, paginated, success
from ..idempotency import find_replay, save_replay
from ..models import Booking, BookingSlot
from ..pricing import compute_price
from ..schemas import (
    BookingCreateRequest,
    CancelRequest,
    CheckOutRequest,
    PreviewPriceRequest,
    RecurringBookingRequest,
    RescheduleRequest,
)
from ..security import (
    CurrentUser,
    MANAGER_ROLES,
    STAFF_ROLES,
    enforce_booking_access,
    get_current_user,
    get_user_facility_ids,
    hash_request_payload,
    idempotency_key_header,
    require_roles,
    verify_facility_access,
)
from ..serializers import booking_detail, booking_summary
from ..services import booking_service
from ..timeutil import iso, paginate

router = APIRouter(prefix=f"{API_PREFIX}", tags=["Nhóm 4 · Đặt sân"])


# --------------------------------------------------------------------------- 2. preview-price
@router.post(
    "/bookings/preview-price",
    summary="Tính giá chi tiết từng đoạn giờ, phụ phí đèn, voucher và tiền cọc",
)
def preview_price(
    payload: PreviewPriceRequest,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    facility = get_facility_or_404(db, payload.facility_id)
    price = compute_price(
        db,
        facility,
        payload.items,
        voucher_code=payload.voucher_code,
        deposit_rate=payload.deposit_rate,
    )
    return success(
        {
            "currency": "VND",
            "facility_id": facility.id,
            "breakdown": price.segments,
            "items": price.item_totals,
            "court_subtotal": price.court_subtotal,
            "discount_amount": price.discount_amount,
            "grand_total": price.grand_total,
            "voucher_code": price.voucher_code,
            "deposit_rate": price.deposit_rate,
            "deposit_required": price.deposit_required,
        },
        get_trace_id(request),
    )


# --------------------------------------------------------------------------- 3. create booking
@router.post("/bookings", status_code=201, summary="Tạo đơn đặt sân (HOLDING TTL 10' hoặc walk-in)")
def create_booking(
    payload: BookingCreateRequest,
    request: Request,
    idempotency_key: str = Depends(idempotency_key_header),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    trace_id = get_trace_id(request)
    request_hash = hash_request_payload(
        {"scope": "POST /bookings", "body": payload.model_dump(mode="json")}
    )
    with serialized_write():
        replay = find_replay(db, idempotency_key, request_hash)
        if replay is not None:
            data, _ = replay
            return JSONResponse(
                status_code=200,
                content=success(data, trace_id),
                headers={"Idempotency-Replayed": "true"},
            )
        booking = booking_service.create_online_or_walkin(db, user, payload, request)
        data = booking_summary(db, booking)
        save_replay(
            db,
            key=idempotency_key,
            scope="POST /bookings",
            request_hash=request_hash,
            data=data,
            status_code=201,
            booking_id=booking.id,
        )
        db.commit()
        return JSONResponse(status_code=201, content=success(data, trace_id))


# --------------------------------------------------------------------------- 4. recurring
@router.post("/bookings/recurring", status_code=201, summary="Tạo chuỗi đặt sân định kỳ")
def create_recurring_booking(
    payload: RecurringBookingRequest,
    request: Request,
    idempotency_key: str = Depends(idempotency_key_header),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    trace_id = get_trace_id(request)
    request_hash = hash_request_payload(
        {"scope": "POST /bookings/recurring", "body": payload.model_dump(mode="json")}
    )
    with serialized_write():
        replay = find_replay(db, idempotency_key, request_hash)
        if replay is not None:
            data, _ = replay
            return JSONResponse(
                status_code=200,
                content=success(data, trace_id),
                headers={"Idempotency-Replayed": "true"},
            )
        group_id, created, skipped = booking_service.create_recurring(db, user, payload, request)
        data = {
            "recurring_group_id": group_id,
            "conflict_strategy": payload.conflict_strategy,
            "created_count": len(created),
            "skipped_count": len(skipped),
            "skipped_dates": skipped,
            "bookings": [booking_summary(db, booking) for booking in created],
        }
        save_replay(
            db,
            key=idempotency_key,
            scope="POST /bookings/recurring",
            request_hash=request_hash,
            data=data,
            status_code=201,
            booking_id=created[0].id if created else None,
        )
        db.commit()
        return JSONResponse(status_code=201, content=success(data, trace_id))


# --------------------------------------------------------------------------- 5. list
@router.get("/bookings", summary="Danh sách đơn đặt sân theo quyền và bộ lọc")
def list_bookings(
    request: Request,
    facility_id: int | None = Query(default=None),
    customer_id: int | None = Query(default=None),
    status: str | None = Query(default=None, description="HOLDING/CONFIRMED/CHECKED_IN/COMPLETED/..."),
    payment_status: str | None = Query(default=None),
    source: str | None = Query(default=None, description="ONLINE/WALK_IN"),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    pagination: tuple[int, int] = Depends(pagination_params),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    page, limit = pagination
    query = select(Booking)

    if user.role == "CUSTOMER":
        query = query.where(Booking.customer_id == user.id)
    elif user.role in (STAFF_ROLES | MANAGER_ROLES):
        if facility_id is not None:
            verify_facility_access(db, user, facility_id, allow_staff=True)
            query = query.where(Booking.facility_id == facility_id)
        else:
            allowed_ids = get_user_facility_ids(db, user)
            query = query.where(Booking.facility_id.in_(allowed_ids or (-1,)))
    elif facility_id:
        query = query.where(Booking.facility_id == facility_id)

    if customer_id and user.role != "CUSTOMER":
        query = query.where(Booking.customer_id == customer_id)
    if status:
        query = query.where(Booking.booking_status == status.upper())
    if payment_status:
        query = query.where(Booking.payment_status == payment_status.upper())
    if source:
        query = query.where(Booking.source == source.upper())
    if date_from or date_to:
        slot_query = select(BookingSlot.booking_id)
        if date_from:
            slot_query = slot_query.where(BookingSlot.booking_date >= date_from)
        if date_to:
            slot_query = slot_query.where(BookingSlot.booking_date <= date_to)
        query = query.where(Booking.id.in_(slot_query))

    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    bookings = db.scalars(
        query.order_by(Booking.created_at.desc(), Booking.id.desc())
        .offset((page - 1) * limit)
        .limit(limit)
    ).all()
    data = [booking_summary(db, booking) for booking in bookings]
    return paginated(data, paginate(page, limit, total), get_trace_id(request))


# --------------------------------------------------------------------------- 6. detail
@router.get("/bookings/{booking_id}", summary="Chi tiết đơn: slot, thanh toán, dịch vụ POS")
def booking_detail_endpoint(
    booking_id: int,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    booking = get_booking_or_404(db, booking_id)
    enforce_booking_access(user, booking, db=db)
    if booking_service.lazy_expire(db, booking):
        db.commit()
    return success(booking_detail(db, booking), get_trace_id(request))


# --------------------------------------------------------------------------- 7. reschedule
@router.post("/bookings/{booking_id}/reschedule", summary="Đổi ngày/giờ/sân theo chính sách")
def reschedule_booking(
    booking_id: int,
    payload: RescheduleRequest,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    with serialized_write():
        booking = get_booking_or_404(db, booking_id)
        enforce_booking_access(user, booking, db=db)
        booking_service.reschedule(db, user, booking, payload, request)
        data = booking_detail(db, booking)
        db.commit()
    return success(data, get_trace_id(request))


# --------------------------------------------------------------------------- 8. cancel
@router.post("/bookings/{booking_id}/cancel", summary="Hủy đơn + tính tiền hoàn cọc theo mốc giờ")
def cancel_booking(
    booking_id: int,
    payload: CancelRequest,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    with serialized_write():
        booking = get_booking_or_404(db, booking_id)
        enforce_booking_access(user, booking, db=db)
        data = booking_service.cancel(db, user, booking, payload, request)
        db.commit()
    return success(data, get_trace_id(request))


# --------------------------------------------------------------------------- 9. check-in
@router.post("/bookings/{booking_id}/check-in", summary="Check-in khách đến nhận sân")
def check_in(
    booking_id: int,
    request: Request,
    user: CurrentUser = Depends(require_roles("STAFF", "MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    with serialized_write():
        booking = get_booking_or_404(db, booking_id)
        verify_facility_access(db, user, booking.facility_id, allow_staff=True)
        booking_service.check_in(db, user, booking, request)
        data = booking_summary(db, booking)
        db.commit()
    return success(data, get_trace_id(request))


# --------------------------------------------------------------------------- 10. check-out
@router.post("/bookings/{booking_id}/check-out", summary="Chốt hóa đơn, thu phần còn lại và hoàn tất đơn")
def check_out(
    booking_id: int,
    payload: CheckOutRequest,
    request: Request,
    user: CurrentUser = Depends(require_roles("STAFF", "MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    with serialized_write():
        booking = get_booking_or_404(db, booking_id)
        verify_facility_access(db, user, booking.facility_id, allow_staff=True)
        booking_service.check_out(db, user, booking, payload, request)
        data = booking_detail(db, booking)
        db.commit()
    return success(data, get_trace_id(request))


# --------------------------------------------------------------------------- 11. no-show
@router.post("/bookings/{booking_id}/no-show", summary="Đánh dấu khách không đến (No-show, giữ cọc)")
def mark_no_show_endpoint(
    booking_id: int,
    request: Request,
    payload: CancelRequest | None = Body(default=None),
    user: CurrentUser = Depends(require_roles("STAFF", "MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    with serialized_write():
        booking = get_booking_or_404(db, booking_id)
        verify_facility_access(db, user, booking.facility_id, allow_staff=True)
        booking_service.mark_no_show(
            db,
            user,
            booking,
            reason=payload.reason if payload else None,
            request=request,
        )
        data = booking_summary(db, booking)
        db.commit()
    return success(data, get_trace_id(request))

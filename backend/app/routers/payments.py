"""Nhóm 5 · Thanh toán, webhook, hoàn cọc và đối soát dòng tiền (5 endpoint)."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import API_PREFIX
from ..db import get_db, serialized_write
from ..deps import get_booking_or_404, get_trace_id, pagination_params
from ..errors import ApiError, paginated, success
from ..idempotency import find_replay, save_replay
from ..models import Booking, Payment
from ..schemas import PaymentCreateRequest, RefundRequest
from ..security import (
    CurrentUser,
    SUPER_ADMIN_ROLES,
    enforce_booking_access,
    get_current_user,
    get_user_facility_ids,
    hash_request_payload,
    idempotency_key_header,
    require_roles,
    verify_facility_access,
)
from ..serializers import booking_summary, payment_payload
from ..services import payment_service
from ..timeutil import paginate

router = APIRouter(prefix=f"{API_PREFIX}", tags=["Nhóm 5 · Thanh toán"])


# --------------------------------------------------------------------------- 1. tạo giao dịch
@router.post("/bookings/{booking_id}/payments", status_code=201, summary="Khởi tạo giao dịch thanh toán/ghi nhận tiền mặt")
def create_payment(
    booking_id: int,
    payload: PaymentCreateRequest,
    request: Request,
    idempotency_key: str = Depends(idempotency_key_header),
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    trace_id = get_trace_id(request)
    request_hash = hash_request_payload(
        {"scope": f"POST /bookings/{booking_id}/payments", "body": payload.model_dump(mode="json")}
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
        booking = get_booking_or_404(db, booking_id)
        enforce_booking_access(user, booking, db=db)
        payment, extra = payment_service.create_payment(db, user, booking, payload, request)
        data = {
            "payment": payment_payload(payment),
            "booking": booking_summary(db, booking),
            **extra,
        }
        save_replay(
            db,
            key=idempotency_key,
            scope="POST /payments",
            request_hash=request_hash,
            data=data,
            status_code=201,
            booking_id=booking.id,
        )
        db.commit()
        return JSONResponse(status_code=201, content=success(data, trace_id))


# --------------------------------------------------------------------------- 2. trạng thái giao dịch
@router.get("/payments/{payment_id}", summary="Kiểm tra trạng thái giao dịch (polling QR)")
def get_payment(
    payment_id: int,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    payment = db.get(Payment, payment_id)
    if payment is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy giao dịch id={payment_id}.")
    enforce_booking_access(user, payment.booking, db=db)
    return success(payment_payload(payment), get_trace_id(request))


# --------------------------------------------------------------------------- 3. webhook
@router.post("/webhooks/payment/{provider}", summary="Webhook xác nhận thanh toán (HMAC-SHA256, chống trùng)")
async def payment_webhook(provider: str, request: Request, db: Session = Depends(get_db)):
    raw_body = await request.body()
    signature = request.headers.get("X-Signature")
    timestamp = request.headers.get("X-Timestamp")
    with serialized_write():
        result = payment_service.handle_webhook(db, provider, raw_body, signature, timestamp)
        db.commit()
    return success(result, get_trace_id(request))


# --------------------------------------------------------------------------- 4. refund
@router.post("/bookings/{booking_id}/refunds", summary="Khởi tạo/xác nhận hoàn cọc (Manager/Admin)")
def create_refund(
    booking_id: int,
    payload: RefundRequest,
    request: Request,
    user: CurrentUser = Depends(require_roles("MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    with serialized_write():
        booking = get_booking_or_404(db, booking_id)
        verify_facility_access(db, user, booking.facility_id, allow_staff=False)
        data = payment_service.create_refund(db, user, booking, payload, request)
        db.commit()
    return success(data, get_trace_id(request))


# --------------------------------------------------------------------------- 5. đối soát
@router.get("/payments", summary="Tra cứu lịch sử dòng tiền / đối soát theo ca và phương thức")
def list_payments(
    request: Request,
    facility_id: int | None = Query(default=None),
    booking_id: int | None = Query(default=None),
    provider: str | None = Query(default=None, description="VIETQR/VNPAY/MOMO/CASH"),
    status: str | None = Query(default=None, description="PENDING/SUCCESS/FAILED"),
    transaction_type: str | None = Query(default=None, description="DEPOSIT/FINAL/REFUND"),
    date_from: date | None = Query(default=None, description="Lọc theo paid_at"),
    date_to: date | None = Query(default=None),
    pagination: tuple[int, int] = Depends(pagination_params),
    user: CurrentUser = Depends(require_roles("MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    page, limit = pagination
    query = select(Payment).join(Booking, Booking.id == Payment.booking_id)
    if user.role not in SUPER_ADMIN_ROLES:
        if facility_id is not None:
            verify_facility_access(db, user, facility_id, allow_staff=False)
            query = query.where(Booking.facility_id == facility_id)
        else:
            allowed_ids = get_user_facility_ids(db, user)
            query = query.where(Booking.facility_id.in_(allowed_ids or (-1,)))
    elif facility_id:
        query = query.where(Booking.facility_id == facility_id)
    if booking_id:
        query = query.where(Payment.booking_id == booking_id)
    if provider:
        query = query.where(Payment.provider == provider.upper())
    if status:
        query = query.where(Payment.status == status.upper())
    if transaction_type:
        query = query.where(Payment.transaction_type == transaction_type.upper())
    if date_from:
        query = query.where(Payment.paid_at.is_not(None), func.date(Payment.paid_at) >= date_from.isoformat())
    if date_to:
        query = query.where(Payment.paid_at.is_not(None), func.date(Payment.paid_at) <= date_to.isoformat())

    all_payments = db.scalars(query.order_by(Payment.id.desc())).all()
    total = len(all_payments)
    payments = all_payments[(page - 1) * limit : page * limit]

    collected = sum(
        payment.amount
        for payment in all_payments
        if payment.status == "SUCCESS" and payment.transaction_type != "REFUND"
    )
    refunded = sum(
        payment.amount
        for payment in all_payments
        if payment.status == "SUCCESS" and payment.transaction_type == "REFUND"
    )
    data = []
    for payment in payments:
        item = payment_payload(payment)
        item["booking_code"] = payment.booking.booking_code
        item["facility_id"] = payment.booking.facility_id
        data.append(item)
    return paginated(
        data,
        {**paginate(page, limit, total), "collected_total": collected or 0, "refunded_total": refunded or 0},
        get_trace_id(request),
    )

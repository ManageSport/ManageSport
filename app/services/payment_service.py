"""Nghiệp vụ thanh toán: tạo giao dịch, webhook xác thực HMAC, hoàn tiền."""

from __future__ import annotations

import hashlib
import hmac
import json
import uuid
from datetime import datetime, timedelta

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..audit import write_audit
from ..config import WEBHOOK_SECRET, WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS
from ..errors import ApiError
from ..models import Booking, Payment
from ..schemas import PaymentCreateRequest, RefundRequest, WebhookPayload
from ..security import CurrentUser
from ..timeutil import combine, hhmm_to_minutes, iso, now_naive, now_vn, parse_iso
from .booking_service import ensure_hold_alive, sync_payment_status
from ..availability import collect_conflicts
from ..schemas import BookingItemIn


def _provider_payload(payment: Payment, booking: Booking) -> dict:
    amount = payment.amount
    if payment.provider == "VIETQR":
        qr_content = (
            f"https://img.vietqr.io/image/970422-0123456789-compact2.png"
            f"?amount={amount}&addInfo={booking.booking_code}&accountName=SPORTS%20VENUE"
        )
        return {"qr_content": qr_content, "bank": "Vietcombank", "account_no": "0123456789", "transfer_note": booking.booking_code}
    if payment.provider == "VNPAY":
        return {"payment_url": f"https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?txn_ref={booking.booking_code}&amount={amount}"}
    if payment.provider == "MOMO":
        return {"payment_url": f"https://test-payment.momo.vn/v2/gateway/api/create?orderId={booking.booking_code}&amount={amount}"}
    return {}


def create_payment(
    db: Session,
    actor: CurrentUser,
    booking: Booking,
    payload: PaymentCreateRequest,
    request: Request | None = None,
) -> tuple[Payment, dict]:
    if booking.booking_status in ("CANCELLED", "EXPIRED", "NO_SHOW", "COMPLETED"):
        raise ApiError(
            409,
            "INVALID_BOOKING_STATUS",
            "Không thể tạo thanh toán cho đơn đã hủy/hết hạn/hoàn tất.",
            [{"booking_status": booking.booking_status}],
        )
    ensure_hold_alive(booking)

    remaining = max(0, booking.grand_total - booking.paid_amount)
    if payload.transaction_type == "DEPOSIT":
        default_amount = max(0, booking.deposit_required - booking.paid_amount)
        amount = payload.amount or default_amount
        if amount <= 0:
            raise ApiError(409, "NOTHING_TO_PAY", "Đơn đã thu đủ tiền cọc.")
        if booking.paid_amount + amount > booking.grand_total:
            raise ApiError(422, "AMOUNT_EXCEEDED", "Số tiền vượt quá giá trị đơn hàng.", [{"max_amount": remaining}])
    else:
        if remaining <= 0:
            raise ApiError(409, "NOTHING_TO_PAY", "Đơn không còn khoản nào cần thanh toán.")
        amount = payload.amount or remaining
        if amount > remaining:
            raise ApiError(422, "AMOUNT_EXCEEDED", "Số tiền vượt quá phần còn lại của đơn.", [{"max_amount": remaining}])

    payment = Payment(
        booking_id=booking.id,
        provider=payload.provider,
        transaction_type=payload.transaction_type,
        amount=amount,
        status="PENDING",
        created_by=actor.id,
        note=payload.note,
    )
    db.add(payment)
    db.flush()

    if payload.provider == "CASH":
        payment.status = "SUCCESS"
        payment.paid_at = now_naive()
        booking.paid_amount += amount
        if booking.booking_status == "HOLDING":
            booking.booking_status = "CONFIRMED"
            booking.hold_expires_at = None
        sync_payment_status(booking)

    db.flush()
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="PAYMENT_CREATED",
        entity_type="PAYMENT",
        entity_id=payment.id,
        after={
            "booking_id": booking.id,
            "provider": payment.provider,
            "transaction_type": payment.transaction_type,
            "amount": payment.amount,
            "status": payment.status,
        },
        request=request,
    )
    extra = _provider_payload(payment, booking)
    if payment.status == "PENDING":
        extra["expires_at"] = iso(now_naive() + timedelta(minutes=10))
    return payment, extra


def _verify_signature(raw_body: bytes, signature: str | None, timestamp: str | None) -> None:
    if not signature or not timestamp:
        raise ApiError(401, "INVALID_SIGNATURE", "Thiếu header X-Signature/X-Timestamp.")
    try:
        ts = int(timestamp)
    except ValueError:
        raise ApiError(401, "INVALID_SIGNATURE", "X-Timestamp không hợp lệ.")
    now_ts = int(now_vn().timestamp())
    if abs(now_ts - ts) > WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS:
        raise ApiError(401, "INVALID_SIGNATURE", "X-Timestamp nằm ngoài cửa sổ 5 phút (chống replay).")
    message = timestamp.encode("utf-8") + b"." + raw_body
    expected = hmac.new(WEBHOOK_SECRET.encode("utf-8"), message, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature.strip()):
        raise ApiError(401, "INVALID_SIGNATURE", "Chữ ký HMAC-SHA256 không hợp lệ.")


def _ensure_slot_still_free(db: Session, booking: Booking) -> bool:
    items = [
        BookingItemIn(
            court_id=slot.court_id,
            date=slot.booking_date,
            start_time=slot.start_time,
            end_time=slot.end_time,
        )
        for slot in booking.slots
    ]
    conflicts = collect_conflicts(db, items, exclude_booking_id=booking.id)
    return not conflicts


def handle_webhook(
    db: Session,
    provider: str,
    raw_body: bytes,
    signature: str | None,
    timestamp: str | None,
) -> dict:
    provider = provider.upper()
    if provider not in ("VIETQR", "VNPAY", "MOMO"):
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Provider {provider} không được hỗ trợ.")
    _verify_signature(raw_body, signature, timestamp)
    try:
        body = json.loads(raw_body)
        payload = WebhookPayload.model_validate(body)
    except Exception:
        raise ApiError(422, "INVALID_WEBHOOK_PAYLOAD", "Payload webhook không đúng định dạng.")

    existing = db.scalar(select(Payment).where(Payment.provider_tx_id == payload.provider_tx_id))
    if existing:
        return {
            "duplicated": True,
            "message": "provider_tx_id đã được xử lý trước đó, bỏ qua để tránh cộng tiền 2 lần.",
            "payment_id": existing.id,
            "booking_id": existing.booking_id,
            "paid_amount": existing.booking.paid_amount,
            "payment_status": existing.booking.payment_status,
        }

    booking = db.scalar(select(Booking).where(Booking.booking_code == payload.booking_code))
    if booking is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy đơn {payload.booking_code}.")

    payment = Payment(
        booking_id=booking.id,
        provider=provider,
        transaction_type="FINAL" if booking.paid_amount >= booking.deposit_required else "DEPOSIT",
        amount=payload.amount,
        status="SUCCESS" if payload.status == "SUCCESS" else "FAILED",
        provider_tx_id=payload.provider_tx_id,
        raw_webhook_payload=raw_body.decode("utf-8", errors="replace"),
        paid_at=parse_iso(payload.paid_at.isoformat()) if payload.paid_at else now_naive(),
    )
    db.add(payment)
    db.flush()

    if payload.status != "SUCCESS":
        payment.status = "FAILED"
        write_audit(
            db,
            actor_id=None,
            actor_role="PAYMENT_GATEWAY",
            action="PAYMENT_FAILED",
            entity_type="PAYMENT",
            entity_id=payment.id,
            after={"booking_id": booking.id, "provider_tx_id": payload.provider_tx_id},
        )
        return {
            "duplicated": False,
            "resolution": "PAYMENT_FAILED",
            "booking_id": booking.id,
            "payment_id": payment.id,
            "paid_amount": booking.paid_amount,
            "payment_status": booking.payment_status,
        }

    if payload.amount < booking.deposit_required:
        raise ApiError(
            422,
            "AMOUNT_MISMATCH",
            "Số tiền chuyển khoản nhỏ hơn tiền cọc yêu cầu.",
            [{"amount": payload.amount, "deposit_required": booking.deposit_required}],
        )

    resolution = "PAYMENT_CONFIRMED"
    if booking.booking_status == "EXPIRED":
        if _ensure_slot_still_free(db, booking):
            booking.booking_status = "CONFIRMED"
            booking.hold_expires_at = None
            booking.paid_amount += payload.amount
            sync_payment_status(booking)
            payment.transaction_type = "DEPOSIT"
            resolution = "LATE_PAYMENT_RECOVERED"
            write_audit(
                db,
                actor_id=None,
                actor_role="PAYMENT_GATEWAY",
                action="LATE_PAYMENT_RECOVERED",
                entity_type="BOOKING",
                entity_id=booking.id,
                after={"provider_tx_id": payload.provider_tx_id, "paid_amount": booking.paid_amount},
            )
        else:
            booking.paid_amount += payload.amount
            booking.payment_status = "REFUND_PENDING"
            payment.transaction_type = "DEPOSIT"
            resolution = "LATE_PAYMENT_REFUND_PENDING"
            write_audit(
                db,
                actor_id=None,
                actor_role="PAYMENT_GATEWAY",
                action="LATE_PAYMENT_UNRECOVERABLE",
                entity_type="BOOKING",
                entity_id=booking.id,
                after={
                    "provider_tx_id": payload.provider_tx_id,
                    "paid_amount": booking.paid_amount,
                    "reason": "SLOT_TAKEN_BY_ANOTHER_BOOKING",
                    "action_required": "MANAGER_REFUND",
                },
            )
    elif booking.booking_status in ("CANCELLED", "NO_SHOW"):
        booking.paid_amount += payload.amount
        booking.payment_status = "REFUND_PENDING"
        resolution = "PAYMENT_ON_CANCELLED_BOOKING_REFUND_PENDING"
        write_audit(
            db,
            actor_id=None,
            actor_role="PAYMENT_GATEWAY",
            action="PAYMENT_ON_CANCELLED_BOOKING",
            entity_type="BOOKING",
            entity_id=booking.id,
            after={"provider_tx_id": payload.provider_tx_id, "action_required": "MANAGER_REFUND"},
        )
    else:
        booking.paid_amount += payload.amount
        if booking.booking_status == "HOLDING":
            booking.booking_status = "CONFIRMED"
            booking.hold_expires_at = None
        sync_payment_status(booking)
        write_audit(
            db,
            actor_id=None,
            actor_role="PAYMENT_GATEWAY",
            action="PAYMENT_SUCCEEDED",
            entity_type="PAYMENT",
            entity_id=payment.id,
            after={
                "booking_id": booking.id,
                "provider_tx_id": payload.provider_tx_id,
                "amount": payload.amount,
                "paid_amount": booking.paid_amount,
                "booking_status": booking.booking_status,
            },
        )

    db.flush()
    return {
        "duplicated": False,
        "resolution": resolution,
        "booking_id": booking.id,
        "booking_code": booking.booking_code,
        "booking_status": booking.booking_status,
        "payment_id": payment.id,
        "paid_amount": booking.paid_amount,
        "payment_status": booking.payment_status,
        "amount": payload.amount,
    }


def create_refund(
    db: Session,
    actor: CurrentUser,
    booking: Booking,
    payload: RefundRequest,
    request: Request | None = None,
) -> dict:
    refundable = max(0, booking.paid_amount - booking.refunded_amount)
    if refundable <= 0:
        raise ApiError(409, "NOTHING_TO_REFUND", "Đơn không còn khoản tiền nào có thể hoàn.")
    pending_refunds = [p for p in booking.payments if p.transaction_type == "REFUND" and p.status == "PENDING"]
    amount = payload.amount or (pending_refunds[0].amount if pending_refunds else refundable)
    if amount > refundable:
        raise ApiError(
            422,
            "REFUND_AMOUNT_EXCEEDED",
            "Số tiền hoàn vượt quá số đã thu chưa hoàn.",
            [{"refundable_amount": refundable}],
        )

    if pending_refunds:
        refund = pending_refunds[0]
        refund.amount = amount
        refund.status = "SUCCESS"
        refund.paid_at = now_naive()
        refund.provider = payload.provider
        refund.note = payload.reason or refund.note
    else:
        refund = Payment(
            booking_id=booking.id,
            provider=payload.provider,
            transaction_type="REFUND",
            amount=amount,
            status="SUCCESS",
            paid_at=now_naive(),
            created_by=actor.id,
            note=payload.reason or "Hoàn tiền theo phê duyệt của quản lý",
        )
        db.add(refund)
    booking.refunded_amount += amount
    if booking.refunded_amount >= booking.paid_amount:
        booking.payment_status = "REFUNDED"
    else:
        booking.payment_status = "REFUND_PENDING"
    db.flush()
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="REFUND_PROCESSED",
        entity_type="PAYMENT",
        entity_id=refund.id,
        before={"payment_status": "REFUND_PENDING"},
        after={
            "booking_id": booking.id,
            "amount": amount,
            "provider": payload.provider,
            "payment_status": booking.payment_status,
        },
        request=request,
    )
    return {
        "refund_payment_id": refund.id,
        "booking_id": booking.id,
        "amount": amount,
        "provider": payload.provider,
        "status": refund.status,
        "refunded_amount": booking.refunded_amount,
        "payment_status": booking.payment_status,
        "processed_at": iso(refund.paid_at),
    }

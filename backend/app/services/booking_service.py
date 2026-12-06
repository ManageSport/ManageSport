"""Nghiệp vụ đặt sân: tạo đơn, đặt định kỳ, đổi lịch, hủy, check-in/out."""

from __future__ import annotations

import json
import uuid
from datetime import date, datetime, timedelta

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..audit import write_audit
from ..availability import raise_if_conflicts
from ..config import (
    CANCEL_FULL_REFUND_HOURS,
    CANCEL_RESCHEDULE_WINDOW_HOURS,
    HOLD_TTL_MINUTES,
    MAX_ACTIVE_HOLDS_PER_CUSTOMER,
    RECURRING_MAX_SESSIONS,
    RESCHEDULE_LIMIT_IN_WINDOW,
    RESCHEDULE_MAX_DAYS_AHEAD,
)
from ..errors import ApiError
from ..models import Booking, BookingSlot, CourtBlock, Payment, User
from ..pricing import compute_price
from ..schemas import (
    BookingCreateRequest,
    BookingItemIn,
    CancelRequest,
    CheckOutRequest,
    RecurringBookingRequest,
    RescheduleRequest,
)
from ..security import CurrentUser, enforce_facility_scope
from ..timeutil import combine, hhmm_to_minutes, iso, now_naive

ACTIVE_STATUSES = ("HOLDING", "CONFIRMED", "CHECKED_IN")


# --------------------------------------------------------------------------- tiện ích
def _first_slot(booking: Booking) -> BookingSlot | None:
    return min(booking.slots, key=lambda s: (s.booking_date, s.start_time), default=None)


def booking_start(booking: Booking) -> datetime | None:
    slot = _first_slot(booking)
    if slot is None:
        return None
    return combine(slot.booking_date, hhmm_to_minutes(slot.start_time))


def _hours_until_start(booking: Booking, now: datetime) -> float:
    start = booking_start(booking)
    if start is None:
        return 10_000.0
    return (start - now).total_seconds() / 3600


def sync_payment_status(booking: Booking) -> None:
    if booking.payment_status in ("REFUND_PENDING", "REFUNDED"):
        return
    if booking.booking_status in ("CANCELLED", "EXPIRED", "NO_SHOW"):
        return
    if booking.paid_amount >= booking.grand_total and booking.grand_total > 0:
        booking.payment_status = "PAID"
    elif booking.paid_amount > 0:
        booking.payment_status = "PARTIALLY_PAID"
    else:
        booking.payment_status = "UNPAID"


def refresh_totals(booking: Booking) -> None:
    booking.service_subtotal = sum(service.line_total for service in booking.services)
    booking.grand_total = booking.court_subtotal + booking.service_subtotal - booking.discount_amount
    sync_payment_status(booking)


def ensure_hold_alive(booking: Booking) -> None:
    """Đơn HOLDING quá TTL thì chặn thanh toán; job nền/đọc chi tiết sẽ chuyển EXPIRED."""
    if booking.booking_status == "HOLDING" and booking.hold_expires_at and booking.hold_expires_at <= now_naive():
        raise ApiError(
            409,
            "BOOKING_HOLD_EXPIRED",
            "Đơn giữ chỗ đã quá 10 phút và bị giải phóng. Vui lòng đặt lại đơn mới.",
            [{"booking_id": booking.id, "hold_expires_at": iso(booking.hold_expires_at)}],
        )


def lazy_expire(db: Session, booking: Booking) -> bool:
    """Chuyển HOLDING quá hạn sang EXPIRED khi đọc dữ liệu (job chạy nền vẫn là chính)."""
    if booking.booking_status == "HOLDING" and booking.hold_expires_at and booking.hold_expires_at <= now_naive():
        booking.booking_status = "EXPIRED"
        write_audit(
            db,
            actor_id=None,
            actor_role="SYSTEM",
            action="BOOKING_EXPIRED",
            entity_type="BOOKING",
            entity_id=booking.id,
            after={"booking_status": "EXPIRED", "reason": "HOLD_TTL_EXCEEDED_ON_READ"},
        )
        return True
    return False


def _validate_customer(db: Session, customer_id: int | None) -> User | None:
    if customer_id is None:
        return None
    customer = db.get(User, customer_id)
    if customer is None or customer.role != "CUSTOMER":
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy khách hàng id={customer_id}.")
    return customer


def _check_anti_abuse(db: Session, customer_id: int) -> None:
    active_holds = db.scalar(
        select(func.count(Booking.id)).where(
            Booking.customer_id == customer_id,
            Booking.booking_status == "HOLDING",
            Booking.hold_expires_at > now_naive(),
        )
    )
    if (active_holds or 0) >= MAX_ACTIVE_HOLDS_PER_CUSTOMER:
        raise ApiError(
            429,
            "MAX_ACTIVE_HOLDS_EXCEEDED",
            f"Tài khoản đang có {active_holds} đơn giữ chỗ chưa thanh toán (tối đa {MAX_ACTIVE_HOLDS_PER_CUSTOMER}).",
            [{"active_holds": active_holds, "max_active_holds": MAX_ACTIVE_HOLDS_PER_CUSTOMER}],
        )


def _assign_slots(booking: Booking, items: list[BookingItemIn], price) -> int:
    """Ghi snapshot giá cho từng slot, trả về tổng tiền sân."""
    per_item_total = 0
    for item in items:
        start_min = hhmm_to_minutes(item.start_time)
        end_min = hhmm_to_minutes(item.end_time)
        segments = [
            seg
            for seg in price.segments
            if seg["court_id"] == item.court_id
            and seg["date"] == item.date.isoformat()
            and start_min <= hhmm_to_minutes(seg["start_time"])
            and hhmm_to_minutes(seg["end_time"]) <= end_min
        ]
        slot_total = sum(seg["subtotal"] for seg in segments)
        slot = BookingSlot(
            booking_id=booking.id,
            court_id=item.court_id,
            booking_date=item.date,
            start_time=item.start_time,
            end_time=item.end_time,
            price_breakdown_json=json.dumps(segments, ensure_ascii=False),
            slot_total=slot_total,
        )
        booking.slots.append(slot)
        per_item_total += slot_total
    return per_item_total


def create_online_or_walkin(
    db: Session,
    actor: CurrentUser,
    payload: BookingCreateRequest,
    request: Request | None = None,
) -> Booking:
    from ..models import Facility, Voucher  # tránh import vòng

    facility = db.get(Facility, payload.facility_id)
    if facility is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy cơ sở id={payload.facility_id}.")

    if payload.source == "WALK_IN":
        if actor.role not in ("STAFF", "MANAGER", "ADMIN"):
            raise ApiError(403, "INSUFFICIENT_PERMISSION", "Chỉ nhân viên mới được tạo đơn khách vãng lai.")
        enforce_facility_scope(actor, facility.id, db=db)
        customer_id = payload.customer_id
    else:
        if actor.role == "CUSTOMER":
            customer_id = actor.id
        else:
            if payload.customer_id is None:
                raise ApiError(422, "CUSTOMER_REQUIRED", "Staff tạo đơn online phải truyền customer_id.")
            enforce_facility_scope(actor, facility.id, db=db)
            customer_id = payload.customer_id
    _validate_customer(db, customer_id)
    if customer_id is None and payload.source == "ONLINE":
        raise ApiError(422, "CUSTOMER_REQUIRED", "Đơn online phải gắn với khách hàng.")

    now = now_naive()
    for item in payload.items:
        if item.date < now.date():
            raise ApiError(422, "INVALID_TIME_RANGE", "Không thể đặt sân cho ngày trong quá khứ.", [item.model_dump()])
        if item.date == now.date() and hhmm_to_minutes(item.end_time) <= now.hour * 60 + now.minute:
            raise ApiError(422, "INVALID_TIME_RANGE", "Khung giờ đã trôi qua trong ngày hôm nay.", [item.model_dump()])

    price = compute_price(
        db,
        facility,
        payload.items,
        voucher_code=payload.voucher_code,
        deposit_rate=payload.deposit_rate,
    )
    raise_if_conflicts(db, payload.items)

    if payload.source == "ONLINE" and customer_id is not None:
        _check_anti_abuse(db, customer_id)

    status = "HOLDING"
    payment_status = "UNPAID"
    hold_expires_at = None
    checked_in_at = None
    if payload.source == "WALK_IN":
        status = payload.initial_status or "CONFIRMED"
        if status == "CHECKED_IN":
            checked_in_at = now
    else:
        hold_expires_at = now + timedelta(minutes=HOLD_TTL_MINUTES)

    booking = Booking(
        booking_code=f"TMP-{uuid.uuid4().hex[:12]}",
        facility_id=facility.id,
        customer_id=customer_id,
        created_by=actor.id,
        booking_status=status,
        payment_status=payment_status,
        source=payload.source,
        court_subtotal=price.court_subtotal,
        service_subtotal=0,
        discount_amount=price.discount_amount,
        grand_total=price.grand_total,
        deposit_required=price.deposit_required,
        hold_expires_at=hold_expires_at,
        note=payload.note,
        voucher_code=price.voucher_code,
        checked_in_at=checked_in_at,
    )
    db.add(booking)
    db.flush()
    booking.booking_code = f"BK-{payload.items[0].date.strftime('%Y%m%d')}-{booking.id}"
    _assign_slots(booking, payload.items, price)
    db.flush()

    if price.voucher_code:
        voucher = db.scalar(select(Voucher).where(Voucher.code == price.voucher_code))
        if voucher:
            voucher.used_count += 1

    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="BOOKING_CREATED",
        entity_type="BOOKING",
        entity_id=booking.id,
        after={
            "booking_code": booking.booking_code,
            "source": booking.source,
            "booking_status": booking.booking_status,
            "grand_total": booking.grand_total,
            "deposit_required": booking.deposit_required,
        },
        request=request,
    )
    return booking


def create_recurring(
    db: Session,
    actor: CurrentUser,
    payload: RecurringBookingRequest,
    request: Request | None = None,
) -> tuple[str, list[Booking], list[dict]]:
    from ..models import Facility

    facility = db.get(Facility, payload.facility_id)
    if facility is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy cơ sở id={payload.facility_id}.")
    if payload.source == "WALK_IN":
        if actor.role not in ("STAFF", "MANAGER", "ADMIN"):
            raise ApiError(403, "INSUFFICIENT_PERMISSION", "Chỉ nhân viên mới được tạo đơn khách vãng lai.")
        enforce_facility_scope(actor, facility.id, db=db)
        customer_id = None
    else:
        customer_id = actor.id if actor.role == "CUSTOMER" else None
        if customer_id is None:
            raise ApiError(422, "CUSTOMER_REQUIRED", "Staff tạo lịch định kỳ phải thao tác qua đơn có customer_id.")
        if actor.role != "CUSTOMER":
            enforce_facility_scope(actor, facility.id, db=db)

    today = now_naive().date()
    if payload.start_date < today:
        raise ApiError(422, "INVALID_TIME_RANGE", "Ngày bắt đầu không được ở quá khứ.")

    dates: list[date] = []
    cursor = payload.start_date
    while cursor <= payload.end_date:
        if cursor.weekday() in payload.days_of_week:
            dates.append(cursor)
        cursor += timedelta(days=1)
    if not dates:
        raise ApiError(422, "INVALID_TIME_RANGE", "Khoảng ngày không chứa thứ nào trong days_of_week.")
    if len(dates) > RECURRING_MAX_SESSIONS:
        raise ApiError(
            422,
            "INVALID_TIME_RANGE",
            f"Chuỗi đặt lịch vượt quá {RECURRING_MAX_SESSIONS} buổi, vui lòng chia nhỏ.",
        )

    group_id = f"RG-{uuid.uuid4().hex[:12].upper()}"
    planned: list[tuple[date, list[BookingItemIn]]] = []
    skipped: list[dict] = []
    for on_date in dates:
        items = [
            BookingItemIn(
                court_id=court_id,
                date=on_date,
                start_time=payload.start_time,
                end_time=payload.end_time,
            )
            for court_id in payload.court_ids
        ]
        conflicts = []
        for item in items:
            from ..availability import collect_conflicts

            conflicts.extend(collect_conflicts(db, [item]))
        if conflicts:
            skipped.append(
                {
                    "date": on_date.isoformat(),
                    "reason": "SLOT_CONFLICT",
                    "conflicts": conflicts,
                }
            )
            continue
        planned.append((on_date, items))

    if skipped and payload.conflict_strategy == "ALL_OR_NOTHING":
        raise ApiError(
            409,
            "RECURRING_CONFLICT",
            "Một số buổi trong chuỗi bị trùng lịch. Chưa có đơn nào được tạo (ALL_OR_NOTHING).",
            skipped,
        )
    if not planned:
        raise ApiError(409, "RECURRING_CONFLICT", "Toàn bộ buổi trong chuỗi đều bị trùng lịch.", skipped)

    status = "CONFIRMED"
    payment_status = "UNPAID"
    hold_expires_at = None
    created: list[Booking] = []
    for on_date, items in planned:
        price = compute_price(
            db,
            facility,
            items,
            voucher_code=payload.voucher_code,
            deposit_rate=payload.deposit_rate,
        )
        booking = Booking(
            booking_code=f"TMP-{uuid.uuid4().hex[:12]}",
            facility_id=facility.id,
            customer_id=customer_id,
            created_by=actor.id,
            recurring_group_id=group_id,
            booking_status=status,
            payment_status=payment_status,
            source=payload.source,
            court_subtotal=price.court_subtotal,
            service_subtotal=0,
            discount_amount=price.discount_amount,
            grand_total=price.grand_total,
            deposit_required=price.deposit_required,
            hold_expires_at=hold_expires_at,
            note=payload.note,
            voucher_code=price.voucher_code,
        )
        db.add(booking)
        db.flush()
        booking.booking_code = f"BK-{on_date.strftime('%Y%m%d')}-{booking.id}"
        _assign_slots(booking, items, price)
        created.append(booking)

    db.flush()
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="RECURRING_BOOKING_CREATED",
        entity_type="RECURRING_GROUP",
        entity_id=None,
        facility_id=facility.id,
        after={
            "recurring_group_id": group_id,
            "created_count": len(created),
            "skipped_count": len(skipped),
            "conflict_strategy": payload.conflict_strategy,
        },
        request=request,
    )
    return group_id, created, skipped


def reschedule(
    db: Session,
    actor: CurrentUser,
    booking: Booking,
    payload: RescheduleRequest,
    request: Request | None = None,
) -> Booking:
    from ..models import Facility

    allowed_statuses = ("CONFIRMED", "CHECKED_IN") if actor.is_staff else ("CONFIRMED",)
    if booking.booking_status not in allowed_statuses:
        raise ApiError(
            409,
            "INVALID_BOOKING_STATUS",
            (
                "Chỉ đổi lịch/đổi sân được cho đơn đang CONFIRMED hoặc CHECKED_IN."
                if actor.is_staff
                else "Chỉ đổi lịch được cho đơn đang CONFIRMED."
            ),
            [{"booking_status": booking.booking_status}],
        )
    now = now_naive()
    if actor.is_customer:
        hours = _hours_until_start(booking, now)
        if hours < CANCEL_RESCHEDULE_WINDOW_HOURS:
            raise ApiError(
                422,
                "CANCELLATION_WINDOW_EXPIRED",
                "Đã quá mốc 6 giờ trước giờ chơi, không thể tự đổi lịch. Vui lòng liên hệ cơ sở.",
                [{"hours_until_start": round(hours, 2)}],
            )
        if hours < CANCEL_FULL_REFUND_HOURS:
            if booking.reschedule_count >= RESCHEDULE_LIMIT_IN_WINDOW:
                raise ApiError(
                    422,
                    "RESCHEDULE_LIMIT_REACHED",
                    "Trong khung 6-24 giờ chỉ được đổi lịch 1 lần.",
                    [{"reschedule_count": booking.reschedule_count}],
                )
            for item in payload.items:
                if item.date > now.date() + timedelta(days=RESCHEDULE_MAX_DAYS_AHEAD):
                    raise ApiError(
                        422,
                        "RESCHEDULE_WINDOW_INVALID",
                        f"Chỉ được đổi sang ngày trong vòng {RESCHEDULE_MAX_DAYS_AHEAD} ngày.",
                        [item.model_dump()],
                    )

    facility = db.get(Facility, booking.facility_id)
    price = compute_price(db, facility, payload.items, voucher_code=booking.voucher_code)
    raise_if_conflicts(db, payload.items, exclude_booking_id=booking.id)

    before = {
        "slots": [
            {"court_id": s.court_id, "date": s.booking_date.isoformat(), "start": s.start_time, "end": s.end_time}
            for s in booking.slots
        ],
        "court_subtotal": booking.court_subtotal,
        "grand_total": booking.grand_total,
    }
    booking.slots.clear()
    db.flush()
    _assign_slots(booking, payload.items, price)
    booking.court_subtotal = price.court_subtotal
    booking.discount_amount = price.discount_amount
    booking.reschedule_count += 1
    if payload.reason:
        booking.note = (booking.note + " | " if booking.note else "") + f"Đổi lịch: {payload.reason}"
    refresh_totals(booking)
    db.flush()
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="BOOKING_RESCHEDULED",
        entity_type="BOOKING",
        entity_id=booking.id,
        before=before,
        after={
            "slots": [
                {"court_id": s.court_id, "date": s.booking_date.isoformat(), "start": s.start_time, "end": s.end_time}
                for s in booking.slots
            ],
            "court_subtotal": booking.court_subtotal,
            "grand_total": booking.grand_total,
            "reschedule_count": booking.reschedule_count,
        },
        request=request,
    )
    return booking


def cancel(
    db: Session,
    actor: CurrentUser,
    booking: Booking,
    payload: CancelRequest,
    request: Request | None = None,
) -> dict:
    if booking.booking_status not in ("HOLDING", "CONFIRMED"):
        raise ApiError(
            409,
            "INVALID_BOOKING_STATUS",
            "Chỉ hủy được đơn đang HOLDING hoặc CONFIRMED.",
            [{"booking_status": booking.booking_status}],
        )
    now = now_naive()
    hours = _hours_until_start(booking, now)
    was_holding = booking.booking_status == "HOLDING"
    before = {"booking_status": booking.booking_status, "paid_amount": booking.paid_amount}

    refund_amount = 0
    policy = ""
    reschedule_allowed = False
    if was_holding or booking.paid_amount == 0:
        policy = "Hủy đơn chưa thanh toán, không phát sinh hoàn tiền."
    elif hours >= CANCEL_FULL_REFUND_HOURS:
        refund_amount = booking.paid_amount
        policy = "Hủy trước 24 giờ: hoàn 100% tiền cọc."
    elif hours >= CANCEL_RESCHEDULE_WINDOW_HOURS:
        policy = "Hủy trong khung 6-24 giờ: không hoàn tiền mặt, được đổi lịch 1 lần trong 7 ngày."
        reschedule_allowed = booking.reschedule_count < RESCHEDULE_LIMIT_IN_WINDOW
    else:
        policy = "Hủy dưới 6 giờ hoặc không đến: mất 100% tiền cọc."

    booking.booking_status = "CANCELLED"
    if payload.reason:
        booking.note = (booking.note + " | " if booking.note else "") + f"Hủy: {payload.reason}"

    refund_payment = None
    if refund_amount > 0:
        booking.payment_status = "REFUND_PENDING"
        refund_payment = Payment(
            booking_id=booking.id,
            provider="VIETQR",
            transaction_type="REFUND",
            amount=refund_amount,
            status="PENDING",
            created_by=actor.id,
            note=f"Hoàn cọc tự động theo chính sách: {policy}",
        )
        db.add(refund_payment)
    elif booking.paid_amount > 0:
        booking.payment_status = "PAID"

    db.flush()
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="BOOKING_CANCELLED",
        entity_type="BOOKING",
        entity_id=booking.id,
        before=before,
        after={
            "booking_status": booking.booking_status,
            "payment_status": booking.payment_status,
            "refund_amount": refund_amount,
            "policy": policy,
            "reason": payload.reason,
        },
        request=request,
    )
    return {
        "booking_id": booking.id,
        "booking_code": booking.booking_code,
        "booking_status": booking.booking_status,
        "payment_status": booking.payment_status,
        "hours_until_start": round(hours, 2),
        "refund_amount": refund_amount,
        "refund_payment_id": refund_payment.id if refund_payment else None,
        "refund_policy": policy,
        "reschedule_allowed": reschedule_allowed,
        "cancelled_at": iso(now),
    }


def check_in(db: Session, actor: CurrentUser, booking: Booking, request: Request | None = None) -> Booking:
    if booking.booking_status != "CONFIRMED":
        raise ApiError(
            409,
            "INVALID_BOOKING_STATUS",
            "Chỉ check-in cho đơn CONFIRMED.",
            [{"booking_status": booking.booking_status}],
        )
    now = now_naive()
    booking.booking_status = "CHECKED_IN"
    booking.checked_in_at = now
    db.flush()
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="BOOKING_CHECKED_IN",
        entity_type="BOOKING",
        entity_id=booking.id,
        after={"booking_status": booking.booking_status, "checked_in_at": iso(now)},
        request=request,
    )
    return booking


def check_out(
    db: Session,
    actor: CurrentUser,
    booking: Booking,
    payload: CheckOutRequest,
    request: Request | None = None,
) -> Booking:
    if booking.booking_status != "CHECKED_IN":
        raise ApiError(
            409,
            "INVALID_BOOKING_STATUS",
            "Chỉ check-out cho đơn CHECKED_IN.",
            [{"booking_status": booking.booking_status}],
        )
    remaining = max(0, booking.grand_total - booking.paid_amount)
    settled_payment = None
    if remaining > 0:
        if not payload.settle_remaining:
            raise ApiError(
                409,
                "PAYMENT_INCOMPLETE",
                "Đơn còn số tiền chưa thu. Gọi check-out với settle_remaining=true để thu nốt tại quầy.",
                [{"remaining_amount": remaining, "payment_status": booking.payment_status}],
            )
        settled_payment = Payment(
            booking_id=booking.id,
            provider=payload.provider,
            transaction_type="FINAL",
            amount=remaining,
            status="SUCCESS",
            paid_at=now_naive(),
            created_by=actor.id,
            note=payload.note or "Thu phần còn lại khi check-out",
        )
        db.add(settled_payment)
        booking.paid_amount += remaining
        booking.payment_status = "PAID"

    booking.booking_status = "COMPLETED"
    booking.checked_out_at = now_naive()
    sync_payment_status(booking)
    db.flush()
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="BOOKING_CHECKED_OUT",
        entity_type="BOOKING",
        entity_id=booking.id,
        after={
            "booking_status": booking.booking_status,
            "paid_amount": booking.paid_amount,
            "grand_total": booking.grand_total,
            "settled_payment_id": settled_payment.id if settled_payment else None,
        },
        request=request,
    )
    return booking


def mark_no_show(
    db: Session,
    actor: CurrentUser,
    booking: Booking,
    reason: str | None = None,
    request: Request | None = None,
) -> Booking:
    if booking.booking_status != "CONFIRMED":
        raise ApiError(
            409,
            "INVALID_BOOKING_STATUS",
            "Chỉ đánh dấu No-show cho đơn đang CONFIRMED.",
            [{"booking_status": booking.booking_status}],
        )
    before = {
        "booking_status": booking.booking_status,
        "payment_status": booking.payment_status,
        "paid_amount": booking.paid_amount,
    }
    booking.booking_status = "NO_SHOW"
    booking.payment_status = "PAID" if booking.paid_amount > 0 else "UNPAID"
    if reason:
        booking.note = (booking.note + " | " if booking.note else "") + f"No-show: {reason}"
    db.flush()
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="BOOKING_NO_SHOW",
        entity_type="BOOKING",
        entity_id=booking.id,
        facility_id=booking.facility_id,
        before=before,
        after={
            "booking_status": booking.booking_status,
            "payment_status": booking.payment_status,
            "forfeited_deposit": booking.paid_amount,
            "reason": reason,
        },
        request=request,
    )
    return booking


def expire_stale_holds(db: Session) -> list[int]:
    """Background job: HOLDING quá hold_expires_at -> EXPIRED và nhả sân."""
    now = now_naive()
    stale = db.scalars(
        select(Booking).where(
            Booking.booking_status == "HOLDING",
            Booking.hold_expires_at.is_not(None),
            Booking.hold_expires_at <= now,
        )
    ).all()
    expired_ids = []
    for booking in stale:
        booking.booking_status = "EXPIRED"
        booking.hold_expires_at = now
        expired_ids.append(booking.id)
        write_audit(
            db,
            actor_id=None,
            actor_role="SYSTEM",
            action="BOOKING_EXPIRED",
            entity_type="BOOKING",
            entity_id=booking.id,
            after={"booking_status": "EXPIRED", "reason": "HOLD_TTL_EXCEEDED"},
        )
    if expired_ids:
        db.flush()
    return expired_ids


def mark_no_shows(db: Session, grace_minutes: int = 30) -> list[int]:
    """Background job: CONFIRMED quá 30 phút sau giờ bắt đầu chưa check-in -> NO_SHOW."""
    now = now_naive()
    candidates = db.scalars(select(Booking).where(Booking.booking_status == "CONFIRMED")).all()
    marked: list[int] = []
    for booking in candidates:
        start = booking_start(booking)
        if start is None:
            continue
        if now >= start + timedelta(minutes=grace_minutes):
            booking.booking_status = "NO_SHOW"
            booking.payment_status = "PAID" if booking.paid_amount > 0 else "UNPAID"
            marked.append(booking.id)
            write_audit(
                db,
                actor_id=None,
                actor_role="SYSTEM",
                action="BOOKING_NO_SHOW",
                entity_type="BOOKING",
                entity_id=booking.id,
                after={"booking_status": "NO_SHOW", "grace_minutes": grace_minutes},
            )
    if marked:
        db.flush()
    return marked

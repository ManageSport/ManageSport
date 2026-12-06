"""Báo cáo doanh thu, tỷ lệ lấp đầy, công nợ và tra cứu audit log."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AuditLog, Booking, BookingSlot, Court, CourtBlock, Payment, User
from ..security import SUPER_ADMIN_ROLES, get_user_facility_ids
from ..timeutil import combine, hhmm_to_minutes, iso, now_naive, now_vn

PEAK_START_MIN = 17 * 60
PEAK_END_MIN = 21 * 60
REVENUE_STATUSES = ("CONFIRMED", "CHECKED_IN", "COMPLETED")


def _percent(part: int, total: int) -> float:
    if total <= 0:
        return 0.0
    return round(part * 100 / total, 2)


def _scope_facility_ids(db: Session, user, facility_id: int | None) -> list[int] | None:
    """None = toàn hệ thống (chỉ SUPER_ADMIN / ADMIN)."""
    if user.role in SUPER_ADMIN_ROLES:
        return [facility_id] if facility_id else None
    allowed_ids = get_user_facility_ids(db, user)
    if not allowed_ids:
        return []
    if facility_id:
        return [facility_id] if facility_id in allowed_ids else []
    return list(allowed_ids)


def revenue_report(
    db: Session,
    user,
    *,
    facility_id: int | None,
    date_from: date,
    date_to: date,
    group_by: str = "day",
) -> dict:
    facility_ids = _scope_facility_ids(db, user, facility_id)
    query = select(Booking).where(Booking.booking_status.in_(REVENUE_STATUSES))
    if facility_ids is not None:
        query = query.where(Booking.facility_id.in_(facility_ids))
    bookings = db.scalars(query).all()

    court_by_date: dict[str, int] = defaultdict(int)
    pos_by_date: dict[str, int] = defaultdict(int)
    discount_by_date: dict[str, int] = defaultdict(int)
    counted_bookings: set[int] = set()
    booking_count = 0
    completed_count = 0

    for booking in bookings:
        dates = [
            slot.booking_date
            for slot in booking.slots
            if date_from <= slot.booking_date <= date_to
        ]
        if not dates:
            continue
        business_date = min(dates)
        bucket = business_date.isoformat() if group_by == "day" else business_date.strftime("%Y-%m")
        for slot in booking.slots:
            if date_from <= slot.booking_date <= date_to:
                key = slot.booking_date.isoformat() if group_by == "day" else slot.booking_date.strftime("%Y-%m")
                court_by_date[key] += slot.slot_total
        pos_by_date[bucket] += booking.service_subtotal
        discount_by_date[bucket] += booking.discount_amount
        if booking.id not in counted_bookings:
            counted_bookings.add(booking.id)
            booking_count += 1
            if booking.booking_status == "COMPLETED":
                completed_count += 1

    payment_query = select(Payment).where(
        Payment.status == "SUCCESS",
        Payment.paid_at.is_not(None),
    )
    if facility_ids is not None:
        payment_query = payment_query.join(Booking, Booking.id == Payment.booking_id).where(
            Booking.facility_id.in_(facility_ids)
        )
    payments = db.scalars(payment_query).all()

    collected_by_bucket: dict[str, int] = defaultdict(int)
    refund_by_bucket: dict[str, int] = defaultdict(int)
    provider_totals: dict[str, dict[str, int]] = defaultdict(lambda: {"collected": 0, "refunded": 0, "count": 0})
    deposits_collected = 0
    refunds = 0
    for payment in payments:
        paid_date = payment.paid_at.date()
        if not (date_from <= paid_date <= date_to):
            continue
        bucket = paid_date.isoformat() if group_by == "day" else paid_date.strftime("%Y-%m")
        if payment.transaction_type == "REFUND":
            refund_by_bucket[bucket] += payment.amount
            provider_totals[payment.provider]["refunded"] += payment.amount
            refunds += payment.amount
        else:
            collected_by_bucket[bucket] += payment.amount
            provider_totals[payment.provider]["collected"] += payment.amount
            provider_totals[payment.provider]["count"] += 1
            if payment.transaction_type == "DEPOSIT":
                deposits_collected += payment.amount

    buckets = sorted(set(court_by_date) | set(pos_by_date) | set(collected_by_bucket) | set(refund_by_bucket))
    series = []
    for bucket in buckets:
        court_revenue = court_by_date.get(bucket, 0)
        pos_revenue = pos_by_date.get(bucket, 0)
        discount = discount_by_date.get(bucket, 0)
        net_revenue = court_revenue + pos_revenue - discount
        series.append(
            {
                "period": bucket,
                "court_revenue": court_revenue,
                "pos_revenue": pos_revenue,
                "discount_amount": discount,
                "net_revenue": net_revenue,
                "collected": collected_by_bucket.get(bucket, 0),
                "refunded": refund_by_bucket.get(bucket, 0),
                "net_collected": collected_by_bucket.get(bucket, 0) - refund_by_bucket.get(bucket, 0),
            }
        )

    court_revenue_total = sum(court_by_date.values())
    pos_revenue_total = sum(pos_by_date.values())
    discount_total = sum(discount_by_date.values())
    collected_total = sum(collected_by_bucket.values())
    return {
        "facility_id": facility_id,
        "period": {"date_from": date_from.isoformat(), "date_to": date_to.isoformat(), "group_by": group_by},
        "currency": "VND",
        "summary": {
            "court_revenue": court_revenue_total,
            "pos_revenue": pos_revenue_total,
            "discount_amount": discount_total,
            "net_revenue": court_revenue_total + pos_revenue_total - discount_total,
            "deposits_collected": deposits_collected,
            "refunds": refunds,
            "collected": collected_total,
            "net_collected": collected_total - refunds,
            "booking_count": booking_count,
            "completed_count": completed_count,
        },
        "by_provider": [
            {
                "provider": provider,
                "collected": values["collected"],
                "refunded": values["refunded"],
                "net": values["collected"] - values["refunded"],
                "transaction_count": values["count"],
            }
            for provider, values in sorted(provider_totals.items())
        ],
        "series": series,
    }


def _overlap_minutes(start: int, end: int, other_start: int, other_end: int) -> int:
    return max(0, min(end, other_end) - max(start, other_start))


def occupancy_report(
    db: Session,
    user,
    *,
    facility_id: int | None,
    date_from: date,
    date_to: date,
) -> dict:
    facility_ids = _scope_facility_ids(db, user, facility_id)
    court_query = select(Court)
    if facility_ids is not None:
        court_query = court_query.where(Court.facility_id.in_(facility_ids))
    courts = db.scalars(court_query.order_by(Court.facility_id, Court.id)).all()
    court_ids = [court.id for court in courts]
    days = (date_to - date_from).days + 1

    facilities = {}
    for court in courts:
        if court.facility_id not in facilities:
            facilities[court.facility_id] = court.facility

    bookings = db.scalars(
        select(Booking).where(
            Booking.booking_status.in_(REVENUE_STATUSES),
            Booking.facility_id.in_(facilities.keys() or [0]),
        )
    ).all()
    slots_by_court: dict[int, list[BookingSlot]] = defaultdict(list)
    for booking in bookings:
        for slot in booking.slots:
            if date_from <= slot.booking_date <= date_to and slot.court_id in court_ids:
                slots_by_court[slot.court_id].append(slot)

    blocks = db.scalars(
        select(CourtBlock).where(CourtBlock.court_id.in_(court_ids or [0]))
    ).all()

    court_rows = []
    hour_booked: dict[int, int] = defaultdict(int)
    total_available = 0
    total_booked = 0
    total_peak_booked = 0
    total_peak_available = 0
    for court in courts:
        facility = facilities[court.facility_id]
        open_min = hhmm_to_minutes(facility.open_time)
        close_min = hhmm_to_minutes(facility.close_time)
        daily_open = max(0, close_min - open_min)
        peak_daily = _overlap_minutes(open_min, close_min, PEAK_START_MIN, PEAK_END_MIN)
        available = daily_open * days
        peak_available = peak_daily * days
        for block in blocks:
            if block.court_id != court.id:
                continue
            block_start = block.start_at.replace(tzinfo=None) if block.start_at.tzinfo else block.start_at
            block_end = block.end_at.replace(tzinfo=None) if block.end_at.tzinfo else block.end_at
            for offset in range(days):
                day = date_from + timedelta(days=offset)
                day_open = combine(day, open_min)
                day_close = combine(day, close_min)
                clipped_start = max(day_open, block_start)
                clipped_end = min(day_close, block_end)
                if clipped_end <= clipped_start:
                    continue
                available = max(0, available - int((clipped_end - clipped_start).total_seconds() // 60))
                start_min = int((clipped_start - combine(day, 0)).total_seconds() // 60)
                end_min = int((clipped_end - combine(day, 0)).total_seconds() // 60)
                peak_available = max(
                    0, peak_available - _overlap_minutes(start_min, end_min, PEAK_START_MIN, PEAK_END_MIN)
                )

        booked = 0
        peak_booked = 0
        for slot in slots_by_court.get(court.id, []):
            start = hhmm_to_minutes(slot.start_time)
            end = hhmm_to_minutes(slot.end_time)
            minutes = max(0, end - start)
            booked += minutes
            peak_booked += _overlap_minutes(start, end, PEAK_START_MIN, PEAK_END_MIN)
            for hour in range(start // 60, (end + 59) // 60):
                hour_booked[hour] += _overlap_minutes(start, end, hour * 60, hour * 60 + 60)

        total_available += available
        total_booked += booked
        total_peak_available += peak_available
        total_peak_booked += peak_booked
        court_rows.append(
            {
                "court_id": court.id,
                "court_name": court.name,
                "facility_id": court.facility_id,
                "sport_type": court.sport_type,
                "available_minutes": available,
                "booked_minutes": booked,
                "occupancy_rate": _percent(booked, available),
                "peak": {
                    "available_minutes": peak_available,
                    "booked_minutes": peak_booked,
                    "occupancy_rate": _percent(peak_booked, peak_available),
                },
                "off_peak": {
                    "available_minutes": available - peak_available,
                    "booked_minutes": booked - peak_booked,
                    "occupancy_rate": _percent(booked - peak_booked, available - peak_available),
                },
            }
        )

    by_hour = []
    for hour in range(24):
        available_minutes = 0
        for court in courts:
            facility = facilities[court.facility_id]
            open_min = hhmm_to_minutes(facility.open_time)
            close_min = hhmm_to_minutes(facility.close_time)
            per_day = _overlap_minutes(open_min, close_min, hour * 60, hour * 60 + 60)
            available_minutes += per_day * days
        by_hour.append(
            {
                "hour": f"{hour:02d}:00",
                "booked_minutes": hour_booked.get(hour, 0),
                "available_minutes": available_minutes,
                "occupancy_rate": _percent(hour_booked.get(hour, 0), available_minutes),
            }
        )

    return {
        "facility_id": facility_id,
        "period": {"date_from": date_from.isoformat(), "date_to": date_to.isoformat()},
        "summary": {
            "available_minutes": total_available,
            "booked_minutes": total_booked,
            "occupancy_rate": _percent(total_booked, total_available),
            "peak_occupancy_rate": _percent(total_peak_booked, total_peak_available),
            "off_peak_occupancy_rate": _percent(
                total_booked - total_peak_booked, total_available - total_peak_available
            ),
        },
        "courts": court_rows,
        "by_hour": by_hour,
    }


def debts_report(
    db: Session,
    user,
    *,
    facility_id: int | None,
    only_recurring: bool = False,
) -> dict:
    facility_ids = _scope_facility_ids(db, user, facility_id)
    query = select(Booking).where(Booking.booking_status.in_(("CONFIRMED", "CHECKED_IN")))
    if facility_ids is not None:
        query = query.where(Booking.facility_id.in_(facility_ids))
    if only_recurring:
        query = query.where(Booking.recurring_group_id.is_not(None))
    bookings = db.scalars(query.order_by(Booking.created_at)).all()

    grouped: dict[int, dict] = {}
    for booking in bookings:
        remaining = max(0, booking.grand_total - booking.paid_amount)
        if remaining <= 0:
            continue
        key = booking.customer_id or 0
        if key not in grouped:
            customer = db.get(User, booking.customer_id) if booking.customer_id else None
            grouped[key] = {
                "customer_id": booking.customer_id,
                "customer_name": customer.full_name if customer else "Khách vãng lai",
                "phone": customer.phone if customer else None,
                "membership_tier": customer.membership_tier if customer else None,
                "total_debt": 0,
                "recurring_debt": 0,
                "booking_count": 0,
                "bookings": [],
            }
        entry = grouped[key]
        entry["total_debt"] += remaining
        if booking.recurring_group_id:
            entry["recurring_debt"] += remaining
        entry["booking_count"] += 1
        entry["bookings"].append(
            {
                "booking_id": booking.id,
                "booking_code": booking.booking_code,
                "facility_id": booking.facility_id,
                "booking_status": booking.booking_status,
                "payment_status": booking.payment_status,
                "grand_total": booking.grand_total,
                "paid_amount": booking.paid_amount,
                "remaining_amount": remaining,
                "recurring_group_id": booking.recurring_group_id,
                "created_at": iso(booking.created_at),
            }
        )

    items = sorted(grouped.values(), key=lambda item: item["total_debt"], reverse=True)
    return {
        "generated_at": iso(now_naive()),
        "total_debt": sum(item["total_debt"] for item in items),
        "customer_count": len(items),
        "customers": items,
    }


def audit_log_report(
    db: Session,
    user,
    *,
    actor_id: int | None,
    action: str | None,
    entity_type: str | None,
    date_from: date | None,
    date_to: date | None,
    page: int,
    limit: int,
) -> tuple[list[dict], int]:
    query = select(AuditLog)
    if user.role not in SUPER_ADMIN_ROLES:
        allowed_ids = get_user_facility_ids(db, user)
        query = query.where(AuditLog.facility_id.in_(allowed_ids or (-1,)))
    if actor_id:
        query = query.where(AuditLog.actor_id == actor_id)
    if action:
        query = query.where(AuditLog.action == action.upper())
    if entity_type:
        query = query.where(AuditLog.entity_type == entity_type.upper())
    if date_from:
        query = query.where(AuditLog.created_at >= datetime.combine(date_from, datetime.min.time()))
    if date_to:
        query = query.where(AuditLog.created_at < datetime.combine(date_to + timedelta(days=1), datetime.min.time()))

    all_logs = db.scalars(query.order_by(AuditLog.id.desc())).all()
    total = len(all_logs)
    page_logs = all_logs[(page - 1) * limit : page * limit]
    items = [
        {
            "audit_id": log.id,
            "actor_id": log.actor_id,
            "actor_role": log.actor_role,
            "facility_id": log.facility_id,
            "action": log.action,
            "entity_type": log.entity_type,
            "entity_id": log.entity_id,
            "before": log.before_json,
            "after": log.after_json,
            "ip_address": log.ip_address,
            "created_at": iso(log.created_at),
        }
        for log in page_logs
    ]
    return items, total

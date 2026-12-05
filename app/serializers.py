"""Chuyển ORM object sang JSON response (snake_case, tiền VND số nguyên)."""

from __future__ import annotations

import json

from sqlalchemy.orm import Session

from .models import Booking, BookingService, Court, Payment, PosProduct
from .timeutil import iso


def court_name(db: Session, court_id: int, cache: dict[int, str] | None = None) -> str:
    if cache is not None and court_id in cache:
        return cache[court_id]
    court = db.get(Court, court_id)
    name = court.name if court else f"Court #{court_id}"
    if cache is not None:
        cache[court_id] = name
    return name


def booking_summary(db: Session, booking: Booking, cache: dict[int, str] | None = None) -> dict:
    slots = sorted(booking.slots, key=lambda s: (s.booking_date, s.start_time))
    first = slots[0] if slots else None
    return {
        "booking_id": booking.id,
        "booking_code": booking.booking_code,
        "facility_id": booking.facility_id,
        "customer_id": booking.customer_id,
        "created_by": booking.created_by,
        "source": booking.source,
        "booking_status": booking.booking_status,
        "payment_status": booking.payment_status,
        "recurring_group_id": booking.recurring_group_id,
        "court_subtotal": booking.court_subtotal,
        "service_subtotal": booking.service_subtotal,
        "discount_amount": booking.discount_amount,
        "grand_total": booking.grand_total,
        "deposit_required": booking.deposit_required,
        "paid_amount": booking.paid_amount,
        "refunded_amount": booking.refunded_amount,
        "remaining_amount": (
            0
            if booking.booking_status in ("CANCELLED", "EXPIRED", "NO_SHOW")
            else max(0, booking.grand_total - booking.paid_amount)
        ),
        "hold_expires_at": iso(booking.hold_expires_at),
        "note": booking.note,
        "voucher_code": booking.voucher_code,
        "slot_count": len(slots),
        "first_slot": (
            {
                "court_id": first.court_id,
                "court_name": court_name(db, first.court_id, cache),
                "date": first.booking_date.isoformat(),
                "start_time": first.start_time,
                "end_time": first.end_time,
            }
            if first
            else None
        ),
        "checked_in_at": iso(booking.checked_in_at),
        "checked_out_at": iso(booking.checked_out_at),
        "created_at": iso(booking.created_at),
        "updated_at": iso(booking.updated_at),
    }


def booking_detail(db: Session, booking: Booking) -> dict:
    cache: dict[int, str] = {}
    data = booking_summary(db, booking, cache)
    slots = []
    for slot in sorted(booking.slots, key=lambda s: (s.booking_date, s.start_time, s.court_id)):
        try:
            breakdown = json.loads(slot.price_breakdown_json or "[]")
        except json.JSONDecodeError:
            breakdown = []
        slots.append(
            {
                "slot_id": slot.id,
                "court_id": slot.court_id,
                "court_name": court_name(db, slot.court_id, cache),
                "date": slot.booking_date.isoformat(),
                "start_time": slot.start_time,
                "end_time": slot.end_time,
                "slot_total": slot.slot_total,
                "price_breakdown": breakdown,
            }
        )
    data["slots"] = slots
    data["services"] = [service_payload(service, cache) for service in booking.services]
    data["payments"] = [payment_payload(payment) for payment in booking.payments]
    return data


def service_payload(service: BookingService, cache: dict[int, str] | None = None) -> dict:
    return {
        "item_id": service.id,
        "product_id": service.product_id,
        "name": service.product_name_snapshot,
        "unit_price": service.unit_price_snapshot,
        "quantity": service.quantity,
        "line_total": service.line_total,
        "created_by": service.created_by,
        "created_at": iso(service.created_at),
    }


def payment_payload(payment: Payment) -> dict:
    return {
        "payment_id": payment.id,
        "booking_id": payment.booking_id,
        "provider": payment.provider,
        "transaction_type": payment.transaction_type,
        "amount": payment.amount,
        "status": payment.status,
        "provider_tx_id": payment.provider_tx_id,
        "paid_at": iso(payment.paid_at),
        "created_at": iso(payment.created_at),
        "note": payment.note,
    }


def product_payload(product: PosProduct) -> dict:
    return {
        "product_id": product.id,
        "facility_id": product.facility_id,
        "name": product.name,
        "category": product.category,
        "unit": product.unit,
        "unit_price": product.unit_price,
        "stock_quantity": product.stock_quantity,
        "is_active": product.is_active,
    }


def invoice_payload(db: Session, booking: Booking, cache: dict[int, str] | None = None) -> dict:
    cache = cache or {}
    lines = []
    for slot in sorted(booking.slots, key=lambda s: (s.booking_date, s.start_time, s.court_id)):
        lines.append(
            {
                "line_type": "COURT",
                "court_id": slot.court_id,
                "description": f"Tiền sân {court_name(db, slot.court_id, cache)} {slot.booking_date.isoformat()} "
                f"{slot.start_time}-{slot.end_time}",
                "quantity": 1,
                "unit_price": slot.slot_total,
                "line_total": slot.slot_total,
            }
        )
    for service in booking.services:
        lines.append(
            {
                "line_type": "POS",
                "item_id": service.id,
                "description": service.product_name_snapshot,
                "quantity": service.quantity,
                "unit_price": service.unit_price_snapshot,
                "line_total": service.line_total,
            }
        )
    return {
        "invoice_no": f"INV-{booking.booking_code}",
        "booking_id": booking.id,
        "booking_code": booking.booking_code,
        "booking_status": booking.booking_status,
        "payment_status": booking.payment_status,
        "issued_at": iso(booking.updated_at),
        "customer": {"customer_id": booking.customer_id},
        "lines": lines,
        "summary": {
            "court_subtotal": booking.court_subtotal,
            "service_subtotal": booking.service_subtotal,
            "subtotal": booking.court_subtotal + booking.service_subtotal,
            "discount_amount": booking.discount_amount,
            "grand_total": booking.grand_total,
            "deposit_required": booking.deposit_required,
            "paid_amount": booking.paid_amount,
            "refunded_amount": booking.refunded_amount,
            "remaining_amount": (
                0
                if booking.booking_status in ("CANCELLED", "EXPIRED", "NO_SHOW")
                else max(0, booking.grand_total - booking.paid_amount)
            ),
            "currency": "VND",
        },
        "payments": [payment_payload(payment) for payment in booking.payments],
    }

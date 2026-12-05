"""Nhóm 5: thanh toán, webhook HMAC, chống trùng, webhook đến trễ, hoàn cọc, đối soát."""

from __future__ import annotations

from datetime import timedelta

from app.db import SessionLocal
from app.models import Booking
from app.timeutil import now_naive
from tests.utils import booking_body, create_booking, next_weekday, pay, send_webhook


def court_id_by_name(courts: dict, keyword: str) -> int:
    for cid, court in courts.items():
        if keyword in court["name"]:
            return cid
    raise AssertionError(keyword)


def force_expire(booking_id: int) -> None:
    db = SessionLocal()
    try:
        booking = db.get(Booking, booking_id)
        booking.booking_status = "EXPIRED"
        booking.hold_expires_at = now_naive() - timedelta(seconds=1)
        db.commit()
    finally:
        db.close()


def test_payment_qr_then_webhook_and_duplicate(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    on_date = next_weekday(3)
    created = create_booking(client, auth["customer1"], booking_body(court_5a, on_date, "16:30", "18:30"))
    assert created.status_code == 201, created.text
    booking = created.json()["data"]
    booking_id = booking["booking_id"]
    assert booking["deposit_required"] == 247_500

    payment_response = pay(client, auth["customer1"], booking_id, provider="VIETQR")
    assert payment_response.status_code == 201, payment_response.text
    payment = payment_response.json()["data"]["payment"]
    assert payment["status"] == "PENDING"
    assert payment_response.json()["data"]["qr_content"].startswith("https://img.vietqr.io/")
    pending = client.get(f"/api/v1/bookings/{booking_id}", headers=auth["customer1"]).json()["data"]
    assert pending["booking_status"] == "HOLDING"
    assert pending["paid_amount"] == 0

    payload = {
        "provider_tx_id": "FT263398120934",
        "booking_code": booking["booking_code"],
        "amount": 247_500,
        "status": "SUCCESS",
        "paid_at": "2026-12-05T12:08:12+07:00",
    }
    webhook = send_webhook(client, payload)
    assert webhook.status_code == 200, webhook.text
    result = webhook.json()["data"]
    assert result["duplicated"] is False
    assert result["resolution"] == "PAYMENT_CONFIRMED"
    assert result["booking_status"] == "CONFIRMED"
    assert result["paid_amount"] == 247_500
    assert result["payment_status"] == "PARTIALLY_PAID"

    duplicate = send_webhook(client, payload)
    assert duplicate.status_code == 200
    assert duplicate.json()["data"]["duplicated"] is True
    detail = client.get(f"/api/v1/bookings/{booking_id}", headers=auth["customer1"]).json()["data"]
    assert detail["paid_amount"] == 247_500


def test_webhook_rejects_bad_signature_and_stale_timestamp(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    created = create_booking(client, auth["customer1"], booking_body(court_5a, next_weekday(3), "18:00", "19:00"))
    payload = {
        "provider_tx_id": "BAD-SIGN-1",
        "booking_code": created.json()["data"]["booking_code"],
        "amount": 135_000,
        "status": "SUCCESS",
    }
    bad_signature = send_webhook(client, payload, signature="deadbeef")
    assert bad_signature.status_code == 401
    assert bad_signature.json()["error"]["code"] == "INVALID_SIGNATURE"

    stale_timestamp = send_webhook(client, payload, ts="1700000000")
    assert stale_timestamp.status_code == 401


def test_late_webhook_keeps_new_booking_and_marks_refund_pending(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    on_date = next_weekday(5)
    old = create_booking(client, auth["customer1"], booking_body(court_5a, on_date, "18:00", "19:00"))
    assert old.status_code == 201, old.text
    old_booking = old.json()["data"]
    force_expire(old_booking["booking_id"])

    new = create_booking(client, auth["customer2"], booking_body(court_5a, on_date, "18:00", "19:00"))
    assert new.status_code == 201, new.text
    new_booking_id = new.json()["data"]["booking_id"]

    payload = {
        "provider_tx_id": "LATE-TX-001",
        "booking_code": old_booking["booking_code"],
        "amount": 135_000,
        "status": "SUCCESS",
    }
    response = send_webhook(client, payload)
    assert response.status_code == 200, response.text
    result = response.json()["data"]
    assert result["resolution"] == "LATE_PAYMENT_REFUND_PENDING"
    assert result["booking_status"] == "EXPIRED"
    assert result["payment_status"] == "REFUND_PENDING"
    assert result["paid_amount"] == 135_000

    old_detail = client.get(f"/api/v1/bookings/{old_booking['booking_id']}", headers=auth["customer1"]).json()["data"]
    assert old_detail["booking_status"] == "EXPIRED"
    assert old_detail["payment_status"] == "REFUND_PENDING"

    new_detail = client.get(f"/api/v1/bookings/{new_booking_id}", headers=auth["customer2"]).json()["data"]
    assert new_detail["booking_status"] == "HOLDING"
    assert new_detail["paid_amount"] == 0

    refund = client.post(
        f"/api/v1/bookings/{old_booking['booking_id']}/refunds",
        json={"reason": "Webhook đến trễ, hoàn tiền"},
        headers=auth["manager1"],
    )
    assert refund.status_code == 200, refund.text
    assert refund.json()["data"]["payment_status"] == "REFUNDED"


def test_payment_polling_and_scope(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    created = create_booking(client, auth["customer1"], booking_body(court_5a, next_weekday(3), "19:00", "20:00"))
    booking_id = created.json()["data"]["booking_id"]
    payment_response = pay(client, auth["customer1"], booking_id, provider="MOMO")
    payment_id = payment_response.json()["data"]["payment"]["payment_id"]

    owner = client.get(f"/api/v1/payments/{payment_id}", headers=auth["customer1"])
    assert owner.status_code == 200
    other = client.get(f"/api/v1/payments/{payment_id}", headers=auth["customer2"])
    assert other.status_code == 403
    staff = client.get(f"/api/v1/payments/{payment_id}", headers=auth["staff1"])
    assert staff.status_code == 200


def test_payments_list_scoping(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    created = create_booking(client, auth["customer1"], booking_body(court_5a, next_weekday(3), "18:00", "19:00"))
    pay(client, auth["customer1"], created.json()["data"]["booking_id"], provider="CASH")

    manager = client.get("/api/v1/payments", params={"facility_id": 1}, headers=auth["manager1"])
    assert manager.status_code == 200, manager.text
    assert manager.json()["pagination"]["total"] >= 1
    assert manager.json()["pagination"]["collected_total"] > 0

    cross_facility = client.get("/api/v1/payments", params={"facility_id": 1}, headers=auth["manager2"])
    assert cross_facility.status_code == 403

    customer = client.get("/api/v1/payments", headers=auth["customer1"])
    assert customer.status_code == 403

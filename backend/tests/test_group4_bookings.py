"""Nhóm 4: availability, preview-price, booking, recurring, reschedule, cancel, check-in/out."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import pytest

from app.db import SessionLocal
from app.models import PricingRule
from tests.utils import (
    booking_body,
    create_booking,
    next_weekday,
    pay,
    slot_for_hours,
)
from sqlalchemy import select


def court_id_by_name(courts: dict, keyword: str) -> int:
    for cid, court in courts.items():
        if keyword in court["name"]:
            return cid
    raise AssertionError(f"Không tìm thấy sân chứa '{keyword}'")


def test_availability_and_composite_two_way(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    court_7ab = court_id_by_name(courts, "7AB")
    on_date = next_weekday(3)

    response = client.get(
        "/api/v1/facilities/1/availability",
        params={"date": on_date.isoformat(), "sport_type": "FOOTBALL"},
    )
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["slot_step_minutes"] == 30
    composite = next(c for c in data["courts"] if c["court_id"] == court_7ab)
    assert composite["is_composite"] is True
    assert sorted(composite["child_court_ids"]) == sorted(
        [court_5a, court_id_by_name(courts, "5B")]
    )

    first = create_booking(client, auth["customer1"], booking_body(court_5a, on_date, "18:00", "19:00"))
    assert first.status_code == 201, first.text

    # Đặt sân con -> sân ghép cha phải bị chặn
    blocked = create_booking(client, auth["customer2"], booking_body(court_7ab, on_date, "18:00", "19:00"))
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "COMPOSITE_COURT_CONFLICT"

    availability = client.get(
        "/api/v1/facilities/1/availability",
        params={"date": on_date.isoformat(), "sport_type": "FOOTBALL"},
    ).json()["data"]
    composite = next(c for c in availability["courts"] if c["court_id"] == court_7ab)
    slot = next(s for s in composite["slots"] if s["start_time"] == "18:00" and s["end_time"] == "18:30")
    assert slot["status"] == "UNAVAILABLE"
    assert slot["reason"] in ("CHILD_COURT_BOOKED", "CHILD_COURT_HOLDING")

    # Hủy sân con -> sân ghép mở lại
    cancelled = client.post(
        f"/api/v1/bookings/{first.json()['data']['booking_id']}/cancel",
        json={"reason": "Test hủy"},
        headers=auth["customer1"],
    )
    assert cancelled.status_code == 200, cancelled.text
    reopened = create_booking(client, auth["customer2"], booking_body(court_7ab, on_date, "18:00", "19:00"))
    assert reopened.status_code == 201, reopened.text

    # Đặt sân cha -> sân con cũng bị chặn
    child_blocked = create_booking(client, auth["customer1"], booking_body(court_5a, on_date, "18:00", "19:00"))
    assert child_blocked.status_code == 409
    assert child_blocked.json()["error"]["code"] == "COMPOSITE_COURT_CONFLICT"


def test_preview_price_cross_segment_and_voucher(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    on_date = next_weekday(3)
    response = client.post(
        "/api/v1/bookings/preview-price",
        json={
            "facility_id": 1,
            "items": [
                {
                    "court_id": court_5a,
                    "date": on_date.isoformat(),
                    "start_time": "16:30",
                    "end_time": "18:30",
                }
            ],
            "voucher_code": "CHAOBANMOI",
        },
        headers=auth["customer1"],
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["court_subtotal"] == 825_000
    assert data["discount_amount"] == 50_000
    assert data["grand_total"] == 775_000
    assert data["deposit_rate"] == 0.3
    assert data["deposit_required"] == 232_500
    assert len(data["breakdown"]) == 2
    assert data["breakdown"][0]["subtotal"] == 150_000
    assert data["breakdown"][1]["subtotal"] == 675_000


def test_price_snapshot_immutable(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    on_date = next_weekday(3)
    created = create_booking(client, auth["customer1"], booking_body(court_5a, on_date, "16:30", "18:30"))
    assert created.status_code == 201, created.text
    booking_id = created.json()["data"]["booking_id"]
    before = client.get(f"/api/v1/bookings/{booking_id}", headers=auth["customer1"]).json()["data"]
    assert before["court_subtotal"] == 825_000

    db = SessionLocal()
    try:
        rules = db.scalars(
            select(PricingRule).where(
                PricingRule.facility_id == 1,
                PricingRule.sport_type == "FOOTBALL",
                PricingRule.day_type == "WEEKDAY",
                PricingRule.start_time == "17:00",
                PricingRule.court_id.is_(None),
            )
        ).all()
        for rule in rules:
            rule.price_per_hour = 999_000
        db.commit()
    finally:
        db.close()

    after = client.get(f"/api/v1/bookings/{booking_id}", headers=auth["customer1"]).json()["data"]
    assert after["court_subtotal"] == 825_000
    assert after["slots"][0]["slot_total"] == 825_000
    assert after["slots"][0]["price_breakdown"][1]["unit_price_per_hour"] == 400_000


def test_idempotency_same_key_creates_one_booking(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    on_date = next_weekday(4)
    body = booking_body(court_5a, on_date, "18:00", "19:00")
    key = "11111111-1111-4111-8111-111111111111"
    responses = [create_booking(client, auth["customer1"], body, key=key) for _ in range(3)]
    assert [r.status_code for r in responses] == [201, 200, 200]
    booking_ids = {r.json()["data"]["booking_id"] for r in responses}
    assert len(booking_ids) == 1
    assert responses[1].headers.get("Idempotency-Replayed") == "true"

    db = SessionLocal()
    try:
        from app.models import Booking

        count = len(
            db.scalars(select(Booking).where(Booking.idempotency_key == key)).all()
        )
        # booking.idempotency_key không bắt buộc lưu; kiểm tra qua IdempotencyRecord
        from app.models import IdempotencyRecord

        records = db.scalars(select(IdempotencyRecord).where(IdempotencyRecord.key == key)).all()
        assert len(records) == 1
    finally:
        db.close()


def test_race_condition_only_one_booking(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    on_date = next_weekday(5)
    body = booking_body(court_5a, on_date, "20:00", "21:00")
    keys = [f"22222222-2222-4222-8222-{index:012d}" for index in range(10)]

    def attempt(key: str):
        return create_booking(client, auth["customer2"], body, key=key)

    with ThreadPoolExecutor(max_workers=10) as executor:
        responses = list(executor.map(attempt, keys))
    statuses = [r.status_code for r in responses]
    assert statuses.count(201) == 1, statuses
    assert statuses.count(409) == 9, statuses
    assert all(r.json()["error"]["code"] == "SLOT_ALREADY_BOOKED" for r in responses if r.status_code == 409)


def test_anti_abuse_max_two_holds(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    on_date = next_weekday(6)
    first = create_booking(client, auth["customer1"], booking_body(court_5a, on_date, "18:00", "19:00"))
    second = create_booking(client, auth["customer1"], booking_body(court_5a, on_date, "19:00", "20:00"))
    third = create_booking(client, auth["customer1"], booking_body(court_5a, on_date, "20:00", "21:00"))
    assert first.status_code == 201
    assert second.status_code == 201
    assert third.status_code == 429
    assert third.json()["error"]["code"] == "MAX_ACTIVE_HOLDS_EXCEEDED"


def test_cancel_full_refund_and_manager_approval(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    on_date = next_weekday(3)
    created = create_booking(client, auth["customer1"], booking_body(court_5a, on_date, "18:00", "19:00"))
    booking_id = created.json()["data"]["booking_id"]
    paid = pay(client, auth["customer1"], booking_id, provider="CASH")
    assert paid.status_code == 201, paid.text
    assert paid.json()["data"]["booking"]["booking_status"] == "CONFIRMED"

    cancelled = client.post(
        f"/api/v1/bookings/{booking_id}/cancel",
        json={"reason": "Bận việc"},
        headers=auth["customer1"],
    )
    assert cancelled.status_code == 200, cancelled.text
    data = cancelled.json()["data"]
    assert data["hours_until_start"] >= 24
    assert data["refund_amount"] == paid.json()["data"]["payment"]["amount"]
    assert data["refund_payment_id"] is not None

    forbidden = client.post(
        f"/api/v1/bookings/{booking_id}/refunds",
        json={"reason": "Tự hoàn"},
        headers=auth["customer1"],
    )
    assert forbidden.status_code == 403

    refund = client.post(
        f"/api/v1/bookings/{booking_id}/refunds",
        json={"reason": "Duyệt hoàn cọc"},
        headers=auth["manager1"],
    )
    assert refund.status_code == 200, refund.text
    assert refund.json()["data"]["payment_status"] == "REFUNDED"

    detail = client.get(f"/api/v1/bookings/{booking_id}", headers=auth["customer1"]).json()["data"]
    assert detail["booking_status"] == "CANCELLED"
    assert detail["payment_status"] == "REFUNDED"


def test_cancel_within_6h_forfeits_deposit(client, auth, courts):
    slot = slot_for_hours(2)
    if slot is None:
        pytest.skip("Không tạo được slot < 6 giờ trong giờ mở cửa")
    on_date, start, end = slot
    court_5a = court_id_by_name(courts, "5A")
    created = create_booking(client, auth["customer1"], booking_body(court_5a, on_date, start, end))
    assert created.status_code == 201, created.text
    booking_id = created.json()["data"]["booking_id"]
    pay(client, auth["customer1"], booking_id, provider="CASH")
    cancelled = client.post(
        f"/api/v1/bookings/{booking_id}/cancel", json={}, headers=auth["customer1"]
    )
    assert cancelled.status_code == 200, cancelled.text
    data = cancelled.json()["data"]
    if data["hours_until_start"] >= 6:
        pytest.skip("Thời điểm chạy test rơi ngoài khung < 6 giờ")
    assert data["refund_amount"] == 0
    assert "mất 100%" in data["refund_policy"].lower()


def test_reschedule_moves_slots_and_counts(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    original_date = next_weekday(3)
    new_date = next_weekday(4)
    created = create_booking(client, auth["customer1"], booking_body(court_5a, original_date, "18:00", "19:00"))
    booking_id = created.json()["data"]["booking_id"]
    paid = pay(client, auth["customer1"], booking_id, provider="CASH")
    assert paid.status_code == 201, paid.text

    response = client.post(
        f"/api/v1/bookings/{booking_id}/reschedule",
        json={
            "items": [
                {
                    "court_id": court_5a,
                    "date": new_date.isoformat(),
                    "start_time": "19:00",
                    "end_time": "20:00",
                }
            ],
            "reason": "Đổi lịch gia đình",
        },
        headers=auth["customer1"],
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["slots"][0]["date"] == new_date.isoformat()
    assert data["slots"][0]["start_time"] == "19:00"
    assert data["court_subtotal"] == 450_000  # 400k/h + 50k đèn

    old_slot = client.get(
        "/api/v1/facilities/1/availability",
        params={"date": original_date.isoformat(), "sport_type": "FOOTBALL"},
    ).json()["data"]
    court = next(c for c in old_slot["courts"] if c["court_id"] == court_5a)
    slot = next(s for s in court["slots"] if s["start_time"] == "18:00")
    assert slot["status"] == "AVAILABLE"


def test_walkin_checkin_pos_checkout(client, auth, courts, products):
    court_5a = court_id_by_name(courts, "5A")
    on_date = next_weekday(2)
    created = create_booking(
        client,
        auth["staff1"],
        booking_body(
            court_5a,
            on_date,
            "09:00",
            "10:00",
            source="WALK_IN",
            initial_status="CHECKED_IN",
        ),
    )
    assert created.status_code == 201, created.text
    booking_id = created.json()["data"]["booking_id"]
    assert created.json()["data"]["booking_status"] == "CHECKED_IN"

    added = client.post(
        f"/api/v1/bookings/{booking_id}/services",
        json={"items": [{"product_id": next(iter(products.values()))["product_id"], "quantity": 2}]},
        headers=auth["staff1"],
    )
    assert added.status_code == 200, added.text
    remaining = added.json()["data"]["remaining_amount"]
    assert remaining > 0

    invoice = client.get(f"/api/v1/bookings/{booking_id}/invoice", headers=auth["staff1"])
    assert invoice.status_code == 200
    assert invoice.json()["data"]["summary"]["remaining_amount"] == remaining

    incomplete = client.post(
        f"/api/v1/bookings/{booking_id}/check-out", json={}, headers=auth["staff1"]
    )
    assert incomplete.status_code == 409
    assert incomplete.json()["error"]["code"] == "PAYMENT_INCOMPLETE"

    completed = client.post(
        f"/api/v1/bookings/{booking_id}/check-out",
        json={"settle_remaining": True, "provider": "CASH"},
        headers=auth["staff1"],
    )
    assert completed.status_code == 200, completed.text
    data = completed.json()["data"]
    assert data["booking_status"] == "COMPLETED"
    assert data["payment_status"] == "PAID"
    assert data["remaining_amount"] == 0


def test_customer_cannot_check_in_or_create_walkin(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    on_date = next_weekday(2)
    created = create_booking(client, auth["customer1"], booking_body(court_5a, on_date, "18:00", "19:00"))
    booking_id = created.json()["data"]["booking_id"]
    response = client.post(f"/api/v1/bookings/{booking_id}/check-in", headers=auth["customer1"])
    assert response.status_code == 403

    walkin = create_booking(
        client,
        auth["customer1"],
        booking_body(court_5a, on_date, "19:00", "20:00", source="WALK_IN", initial_status="CONFIRMED"),
    )
    assert walkin.status_code == 403

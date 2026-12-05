"""Nhóm 7: doanh thu, tỷ lệ lấp đầy, công nợ, audit log."""

from __future__ import annotations

import uuid
from datetime import timedelta

from app.timeutil import today_vn
from tests.utils import booking_body, create_booking, next_weekday


def court_id_by_name(courts: dict, keyword: str) -> int:
    for cid, court in courts.items():
        if keyword in court["name"]:
            return cid
    raise AssertionError(keyword)


def completed_booking_with_pos(client, auth, courts, products):
    court_5a = court_id_by_name(courts, "5A")
    on_date = next_weekday(2)
    created = create_booking(
        client,
        auth["staff1"],
        booking_body(court_5a, on_date, "09:00", "10:00", source="WALK_IN", initial_status="CHECKED_IN"),
    )
    assert created.status_code == 201, created.text
    booking_id = created.json()["data"]["booking_id"]
    revive = products["Nước khoáng Revive"]
    added = client.post(
        f"/api/v1/bookings/{booking_id}/services",
        json={"items": [{"product_id": revive["product_id"], "quantity": 3}]},
        headers=auth["staff1"],
    )
    assert added.status_code == 200, added.text
    checkout = client.post(
        f"/api/v1/bookings/{booking_id}/check-out",
        json={"settle_remaining": True, "provider": "CASH"},
        headers=auth["staff1"],
    )
    assert checkout.status_code == 200, checkout.text
    return booking_id, created.json()["data"]["court_subtotal"], 3 * revive["unit_price"]


def test_revenue_report_and_scoping(client, auth, courts, products):
    booking_id, court_total, pos_total = completed_booking_with_pos(client, auth, courts, products)
    today = today_vn()
    response = client.get(
        "/api/v1/reports/revenue",
        params={
            "facility_id": 1,
            "date_from": today.isoformat(),
            "date_to": (today + timedelta(days=10)).isoformat(),
            "group_by": "day",
        },
        headers=auth["manager1"],
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    summary = data["summary"]
    assert summary["court_revenue"] >= court_total
    assert summary["pos_revenue"] >= pos_total
    assert summary["collected"] > 0
    assert summary["booking_count"] >= 1
    assert data["by_provider"][0]["provider"] in ("CASH", "VIETQR", "MOMO", "VNPAY")

    cross = client.get(
        "/api/v1/reports/revenue",
        params={"facility_id": 1, "date_from": today.isoformat(), "date_to": today.isoformat()},
        headers=auth["manager2"],
    )
    assert cross.status_code == 403

    customer = client.get("/api/v1/reports/revenue", headers=auth["customer1"])
    assert customer.status_code == 403


def test_occupancy_report(client, auth, courts, products):
    completed_booking_with_pos(client, auth, courts, products)
    today = today_vn()
    response = client.get(
        "/api/v1/reports/occupancy",
        params={
            "facility_id": 1,
            "date_from": today.isoformat(),
            "date_to": (today + timedelta(days=10)).isoformat(),
        },
        headers=auth["manager1"],
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["summary"]["available_minutes"] > 0
    assert data["summary"]["booked_minutes"] > 0
    assert data["summary"]["occupancy_rate"] > 0
    assert data["courts"]
    assert data["by_hour"]
    assert data["courts"][0]["peak"]["occupancy_rate"] >= 0


def test_debts_report_for_recurring_bookings(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    start = next_weekday(7)
    end = start + timedelta(days=14)
    response = client.post(
        "/api/v1/bookings/recurring",
        json={
            "facility_id": 1,
            "court_ids": [court_5a],
            "start_date": start.isoformat(),
            "end_date": end.isoformat(),
            "days_of_week": [start.weekday()],
            "start_time": "18:00",
            "end_time": "19:00",
            "conflict_strategy": "ALL_OR_NOTHING",
        },
        headers={**auth["customer1"], "Idempotency-Key": str(uuid.uuid4())},
    )
    assert response.status_code == 201, response.text
    data = response.json()["data"]
    assert data["created_count"] == 3
    assert data["skipped_count"] == 0

    debts = client.get(
        "/api/v1/reports/customers/debts",
        params={"facility_id": 1, "only_recurring": "true"},
        headers=auth["manager1"],
    )
    assert debts.status_code == 200, debts.text
    report = debts.json()["data"]
    assert report["total_debt"] > 0
    customer = next(item for item in report["customers"] if item["customer_id"] == 4)
    assert customer["recurring_debt"] == customer["total_debt"]
    assert customer["booking_count"] == 3
    assert all(booking["recurring_group_id"] for booking in customer["bookings"])


def test_recurring_conflict_strategies(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    start = next_weekday(8)
    conflict_date = start
    existing = create_booking(
        client, auth["customer2"], booking_body(court_5a, conflict_date, "18:00", "19:00")
    )
    assert existing.status_code == 201, existing.text

    body = {
        "facility_id": 1,
        "court_ids": [court_5a],
        "start_date": start.isoformat(),
        "end_date": (start + timedelta(days=7)).isoformat(),
        "days_of_week": [start.weekday()],
        "start_time": "18:00",
        "end_time": "19:00",
        "conflict_strategy": "ALL_OR_NOTHING",
    }
    all_or_nothing = client.post(
        "/api/v1/bookings/recurring",
        json=body,
        headers={**auth["customer1"], "Idempotency-Key": str(uuid.uuid4())},
    )
    assert all_or_nothing.status_code == 409
    assert all_or_nothing.json()["error"]["code"] == "RECURRING_CONFLICT"

    body["conflict_strategy"] = "SKIP_CONFLICTS"
    skip = client.post(
        "/api/v1/bookings/recurring",
        json=body,
        headers={**auth["customer1"], "Idempotency-Key": str(uuid.uuid4())},
    )
    assert skip.status_code == 201, skip.text
    assert skip.json()["data"]["created_count"] == 0 or skip.json()["data"]["skipped_count"] >= 1


def test_audit_logs_and_permissions(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    created = create_booking(client, auth["customer1"], booking_body(court_5a, next_weekday(3), "18:00", "19:00"))
    assert created.status_code == 201
    client.post(
        f"/api/v1/bookings/{created.json()['data']['booking_id']}/cancel",
        json={"reason": "test audit"},
        headers=auth["customer1"],
    )

    logs = client.get("/api/v1/audit-logs", headers=auth["manager1"])
    assert logs.status_code == 200, logs.text
    body = logs.json()
    assert body["pagination"]["total"] >= 2
    actions = {item["action"] for item in body["data"]}
    assert "BOOKING_CREATED" in actions
    assert "BOOKING_CANCELLED" in actions

    filtered = client.get(
        "/api/v1/audit-logs", params={"action": "BOOKING_CREATED"}, headers=auth["manager1"]
    )
    assert filtered.status_code == 200
    assert all(item["action"] == "BOOKING_CREATED" for item in filtered.json()["data"])

    forbidden = client.get("/api/v1/audit-logs", headers=auth["customer1"])
    assert forbidden.status_code == 403

    other_manager = client.get("/api/v1/audit-logs", headers=auth["manager2"])
    assert other_manager.status_code == 200
    assert other_manager.json()["pagination"]["total"] == 0

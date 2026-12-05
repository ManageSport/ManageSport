"""Tests cho Nhóm 2: Facilities, Courts, Composite Courts & Court Blocks."""

from __future__ import annotations

import json
import uuid
from datetime import date, timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.main import app
from app.models import AuditLog, CourtComposition
from app.routers import group2_facilities


def _ensure_group2_router_mounted() -> None:
    """Mount group2_facilities.router if main.py has not registered it yet."""
    has_post_facilities = any(
        getattr(route, "path", None) == "/api/v1/facilities"
        and "POST" in getattr(route, "methods", set())
        for route in app.routes
    )
    if not has_post_facilities:
        app.include_router(group2_facilities.router)


_ensure_group2_router_mounted()


def _tomorrow() -> date:
    return date.today() + timedelta(days=1)


def _latest_audit(action: str, entity_type: str, entity_id: int | None = None) -> AuditLog | None:
    db = SessionLocal()
    try:
        stmt = select(AuditLog).where(
            AuditLog.action == action,
            AuditLog.entity_type == entity_type,
        )
        if entity_id is not None:
            stmt = stmt.where(AuditLog.entity_id == entity_id)
        stmt = stmt.order_by(AuditLog.id.desc())
        return db.scalars(stmt).first()
    finally:
        db.close()


def test_create_facility_rbac_and_audit(client, auth):
    payload = {
        "name": "Cụm sân Thủ Đức",
        "address": "123 Võ Văn Ngân, TP. Thủ Đức",
        "open_time": "05:30",
        "close_time": "22:30",
        "slot_step_minutes": 30,
        "deposit_rate": 0.25,
        "amenities": ["Bãi xe", "Wifi", "Căng tin"],
    }

    # Non-super-admin roles must be rejected with 403 INSUFFICIENT_PERMISSION
    for role_key in ("manager1", "staff1", "customer1"):
        denied = client.post("/api/v1/facilities", json=payload, headers=auth[role_key])
        assert denied.status_code == 403, denied.text
        assert denied.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"

    # ADMIN / SUPER_ADMIN succeeds with 201
    res = client.post("/api/v1/facilities", json=payload, headers=auth["admin"])
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["success"] is True
    assert "meta" in body and "trace_id" in body["meta"]
    data = body["data"]
    assert data["name"] == "Cụm sân Thủ Đức"
    assert data["deposit_rate"] == 0.25
    assert data["deposit_rate_bps"] == 2500
    assert data["amenities"] == "Bãi xe, Wifi, Căng tin"

    log = _latest_audit("CREATE_FACILITY", "FACILITY", data["facility_id"])
    assert log is not None
    assert log.before_json is None
    assert log.after_json is not None
    assert json.loads(log.after_json)["name"] == "Cụm sân Thủ Đức"
    assert log.facility_id == data["facility_id"]


def test_update_facility_scoping_and_audit(client, auth):
    # Own BRANCH_MANAGER / MANAGER succeeds
    res = client.patch(
        "/api/v1/facilities/1",
        json={"name": "Sân bóng Phú Thọ Pro", "deposit_rate": 0.4},
        headers=auth["manager1"],
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["success"] is True
    assert body["data"]["name"] == "Sân bóng Phú Thọ Pro"
    assert body["data"]["deposit_rate"] == 0.4

    log = _latest_audit("UPDATE_FACILITY", "FACILITY", 1)
    assert log is not None
    assert log.before_json is not None and log.after_json is not None
    assert json.loads(log.before_json)["name"] == "Sân bóng Mini Phú Thọ"
    assert json.loads(log.after_json)["name"] == "Sân bóng Phú Thọ Pro"

    # Other-branch manager gets 403 INSUFFICIENT_PERMISSION
    denied = client.patch(
        "/api/v1/facilities/1",
        json={"name": "Hack Name"},
        headers=auth["manager2"],
    )
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"

    # Nonexistent facility -> 404
    not_found = client.patch(
        "/api/v1/facilities/9999",
        json={"name": "Ghost"},
        headers=auth["admin"],
    )
    assert not_found.status_code == 404
    assert not_found.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_create_court_composite_and_cross_facility_validation(client, auth, courts):
    # Create standard court on facility 1
    res_std = client.post(
        "/api/v1/facilities/1/courts",
        json={"name": "Sân 5C", "sport_type": "FOOTBALL", "is_composite": False},
        headers=auth["manager1"],
    )
    assert res_std.status_code == 201, res_std.text
    c5c_id = res_std.json()["data"]["court_id"]
    assert _latest_audit("CREATE_COURT", "COURT", c5c_id) is not None

    # Create composite court using child courts in facility 1 (Sân 5B=2 + Sân 5C)
    res_comp = client.post(
        "/api/v1/facilities/1/courts",
        json={
            "name": "Sân 7BC (Ghép 5B + 5C)",
            "sport_type": "FOOTBALL",
            "is_composite": True,
            "child_court_ids": [2, c5c_id],
        },
        headers=auth["manager1"],
    )
    assert res_comp.status_code == 201, res_comp.text
    comp_data = res_comp.json()["data"]
    assert comp_data["is_composite"] is True
    assert comp_data["child_court_ids"] == sorted([2, c5c_id])

    db = SessionLocal()
    try:
        rows = db.scalars(
            select(CourtComposition.child_court_id).where(
                CourtComposition.parent_court_id == comp_data["court_id"]
            )
        ).all()
        assert sorted(rows) == sorted([2, c5c_id])
    finally:
        db.close()

    # Cross-facility child court (court 6 belongs to facility 2) -> 422
    cross_res = client.post(
        "/api/v1/facilities/1/courts",
        json={
            "name": "Sân ghép lỗi chi nhánh",
            "sport_type": "FOOTBALL",
            "is_composite": True,
            "child_court_ids": [1, 6],
        },
        headers=auth["manager1"],
    )
    assert cross_res.status_code == 422, cross_res.text
    assert cross_res.json()["error"]["code"] == "VALIDATION_ERROR"

    # Nonexistent child court -> 422
    missing_res = client.post(
        "/api/v1/facilities/1/courts",
        json={
            "name": "Sân ghép lỗi tồn tại",
            "sport_type": "FOOTBALL",
            "is_composite": True,
            "child_court_ids": [1, 99999],
        },
        headers=auth["manager1"],
    )
    assert missing_res.status_code == 422

    # Other-branch manager rejected -> 403
    denied = client.post(
        "/api/v1/facilities/1/courts",
        json={"name": "Unauthorized Court", "sport_type": "FOOTBALL"},
        headers=auth["manager2"],
    )
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"


def test_update_court_status_and_audit(client, auth):
    # Update court 4 (Sân Cầu lông 1) to MAINTENANCE
    res = client.patch(
        "/api/v1/courts/4",
        json={"name": "Sân Cầu lông 1 (Bảo trì)", "status": "MAINTENANCE"},
        headers=auth["manager1"],
    )
    assert res.status_code == 200, res.text
    data = res.json()["data"]
    assert data["status"] == "MAINTENANCE"
    assert data["name"] == "Sân Cầu lông 1 (Bảo trì)"

    log = _latest_audit("UPDATE_COURT", "COURT", 4)
    assert log is not None
    assert json.loads(log.before_json)["status"] == "ACTIVE"
    assert json.loads(log.after_json)["status"] == "MAINTENANCE"

    # Self-reference in composite update -> 422
    self_ref = client.patch(
        "/api/v1/courts/3",
        json={"is_composite": True, "child_court_ids": [1, 3]},
        headers=auth["manager1"],
    )
    assert self_ref.status_code == 422

    # Other-branch manager -> 403
    denied = client.patch(
        "/api/v1/courts/4",
        json={"status": "ACTIVE"},
        headers=auth["manager2"],
    )
    assert denied.status_code == 403
    assert denied.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"


def test_court_block_conflicts_and_delete(client, auth):
    target_date = _tomorrow().isoformat()

    # 1. Book child court 5A (id=1) from 18:00 to 19:00
    b_child = client.post(
        "/api/v1/bookings",
        json={
            "facility_id": 1,
            "items": [
                {
                    "court_id": 1,
                    "date": target_date,
                    "start_time": "18:00",
                    "end_time": "19:00",
                }
            ],
        },
        headers={**auth["customer1"], "Idempotency-Key": str(uuid.uuid4())},
    )
    assert b_child.status_code == 201, b_child.text

    # Direct overlap on 5A -> 409 BOOKING_CONFLICT
    direct_conflict = client.post(
        "/api/v1/courts/1/blocks",
        json={
            "start_at": f"{target_date}T18:30:00+07:00",
            "end_at": f"{target_date}T19:30:00+07:00",
            "reason": "Bảo trì lưới",
        },
        headers=auth["manager1"],
    )
    assert direct_conflict.status_code == 409, direct_conflict.text
    assert direct_conflict.json()["error"]["code"] == "BOOKING_CONFLICT"

    # Parent composite court 7AB (id=3) overlaps child booking on 5A -> 409 BOOKING_CONFLICT
    parent_conflict = client.post(
        "/api/v1/courts/3/blocks",
        json={
            "start_at": f"{target_date}T18:00:00+07:00",
            "end_at": f"{target_date}T19:00:00+07:00",
            "reason": "Giải đấu sân 7",
        },
        headers=auth["manager1"],
    )
    assert parent_conflict.status_code == 409, parent_conflict.text
    assert parent_conflict.json()["error"]["code"] == "BOOKING_CONFLICT"
    assert parent_conflict.json()["error"]["details"][0]["relation"] == "CHILD_COURT"

    # 2. Book parent composite court 7AB (id=3) from 20:00 to 21:00
    b_parent = client.post(
        "/api/v1/bookings",
        json={
            "facility_id": 1,
            "items": [
                {
                    "court_id": 3,
                    "date": target_date,
                    "start_time": "20:00",
                    "end_time": "21:00",
                }
            ],
        },
        headers={**auth["customer1"], "Idempotency-Key": str(uuid.uuid4())},
    )
    assert b_parent.status_code == 201, b_parent.text

    # Child court 5B (id=2) overlaps parent booking on 7AB -> 409 BOOKING_CONFLICT
    child_conflict = client.post(
        "/api/v1/courts/2/blocks",
        json={
            "start_at": f"{target_date}T20:00:00+07:00",
            "end_at": f"{target_date}T21:00:00+07:00",
            "reason": "Sửa đèn 5B",
        },
        headers=auth["manager1"],
    )
    assert child_conflict.status_code == 409, child_conflict.text
    assert child_conflict.json()["error"]["code"] == "BOOKING_CONFLICT"
    assert child_conflict.json()["error"]["details"][0]["relation"] == "PARENT_COURT"

    # 3. Free slot on 5A (08:00 - 09:00) -> 201 Created + audit log
    ok_block = client.post(
        "/api/v1/courts/1/blocks",
        json={
            "start_at": f"{target_date}T08:00:00+07:00",
            "end_at": f"{target_date}T09:00:00+07:00",
            "reason": "Cắt cỏ định kỳ",
        },
        headers=auth["manager1"],
    )
    assert ok_block.status_code == 201, ok_block.text
    block_id = ok_block.json()["data"]["block_id"]
    assert _latest_audit("CREATE_COURT_BLOCK", "COURT_BLOCK", block_id) is not None

    # Confirm slot is blocked in availability
    avail_blocked = client.get(f"/api/v1/facilities/1/availability?date={target_date}")
    assert avail_blocked.status_code == 200
    court_5a_slots = next(
        c["slots"] for c in avail_blocked.json()["data"]["courts"] if c["court_id"] == 1
    )
    slot_08 = next(s for s in court_5a_slots if s["start_time"] == "08:00")
    assert slot_08["status"] == "MAINTENANCE"

    # Other-branch manager cannot delete block -> 403
    del_denied = client.delete(f"/api/v1/court-blocks/{block_id}", headers=auth["manager2"])
    assert del_denied.status_code == 403
    assert del_denied.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"

    # Own manager deletes block -> 200 + audit log + slot freed
    del_ok = client.delete(f"/api/v1/court-blocks/{block_id}", headers=auth["manager1"])
    assert del_ok.status_code == 200, del_ok.text
    assert del_ok.json()["data"] == {"block_id": block_id, "deleted": True}

    del_log = _latest_audit("DELETE_COURT_BLOCK", "COURT_BLOCK", block_id)
    assert del_log is not None
    assert del_log.before_json is not None
    assert json.loads(del_log.before_json)["reason"] == "Cắt cỏ định kỳ"

    # Confirm slot is available again
    avail_freed = client.get(f"/api/v1/facilities/1/availability?date={target_date}")
    assert avail_freed.status_code == 200
    court_5a_slots_after = next(
        c["slots"] for c in avail_freed.json()["data"]["courts"] if c["court_id"] == 1
    )
    slot_08_after = next(s for s in court_5a_slots_after if s["start_time"] == "08:00")
    assert slot_08_after["status"] == "AVAILABLE"

    # Deleting already deleted block -> 404
    del_again = client.delete(f"/api/v1/court-blocks/{block_id}", headers=auth["manager1"])
    assert del_again.status_code == 404
    assert del_again.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

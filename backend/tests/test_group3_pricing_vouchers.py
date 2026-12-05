"""Tests cho Nhóm 3: Pricing Rules & Vouchers."""

from __future__ import annotations

import json
from datetime import date, timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.main import app
from app.models import AuditLog, PricingRule, Voucher
from app.routers import group3_pricing_vouchers
from app.timeutil import now_naive, today_vn

# Ensure router is mounted when running standalone before main.py wires it in
if not any(getattr(r, "path", None) == "/api/v1/vouchers/validate" for r in app.routes):
    app.include_router(group3_pricing_vouchers.router)


def _get_audit_logs(action: str, entity_type: str, entity_id: int | None = None) -> list[AuditLog]:
    db = SessionLocal()
    try:
        stmt = select(AuditLog).where(
            AuditLog.action == action,
            AuditLog.entity_type == entity_type,
        )
        if entity_id is not None:
            stmt = stmt.where(AuditLog.entity_id == entity_id)
        return list(db.scalars(stmt.order_by(AuditLog.id)).all())
    finally:
        db.close()


def test_create_pricing_rule_success_overlap_forbidden_and_audit(client, auth):
    # 1. Manager of facility 1 creates a HOLIDAY rule (no seeded HOLIDAY rules -> no overlap)
    payload = {
        "name": "Bóng đá ngày lễ giờ vàng",
        "sport_type": "FOOTBALL",
        "day_type": "HOLIDAY",
        "start_time": "17:00",
        "end_time": "21:00",
        "price_per_hour": 500_000,
        "lighting_fee_per_hour": 60_000,
        "priority": 0,
    }
    res = client.post("/api/v1/facilities/1/pricing-rules", json=payload, headers=auth["manager1"])
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["success"] is True
    assert "meta" in body and body["meta"]["trace_id"]
    rule_data = body["data"]
    assert rule_data["facility_id"] == 1
    assert rule_data["name"] == "Bóng đá ngày lễ giờ vàng"
    assert rule_data["price_per_hour"] == 500_000
    assert rule_data["lighting_fee_per_hour"] == 60_000
    assert rule_data["is_active"] is True
    rule_id = rule_data["rule_id"]

    # Audit log recorded
    logs = _get_audit_logs("CREATE_PRICING_RULE", "PRICING_RULE", rule_id)
    assert len(logs) == 1
    assert logs[0].facility_id == 1
    assert logs[0].before_json is None
    assert json.loads(logs[0].after_json)["rule_id"] == rule_id

    # 2. Overlapping active rule on same (facility_id, sport_type, day_type, court_id, priority) -> 409
    overlap_payload = {
        "name": "Trùng giờ vàng ngày lễ",
        "sport_type": "FOOTBALL",
        "day_type": "HOLIDAY",
        "start_time": "19:00",
        "end_time": "22:00",
        "price_per_hour": 520_000,
        "lighting_fee_per_hour": 60_000,
        "priority": 0,
    }
    overlap_res = client.post(
        "/api/v1/facilities/1/pricing-rules",
        json=overlap_payload,
        headers=auth["manager1"],
    )
    assert overlap_res.status_code == 409, overlap_res.text
    assert overlap_res.json()["error"]["code"] == "PRICING_RULE_OVERLAP"

    # 3. Same time range with higher priority is allowed
    higher_prio = dict(overlap_payload, name="Ưu tiên cao hơn", priority=5)
    prio_res = client.post(
        "/api/v1/facilities/1/pricing-rules",
        json=higher_prio,
        headers=auth["admin"],
    )
    assert prio_res.status_code == 201, prio_res.text

    # 4. Manager of another branch (manager2 -> facility 2) is rejected with 403
    other_branch_res = client.post(
        "/api/v1/facilities/1/pricing-rules",
        json=dict(payload, start_time="06:00", end_time="10:00", name="Khác chi nhánh"),
        headers=auth["manager2"],
    )
    assert other_branch_res.status_code == 403
    assert other_branch_res.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"

    # 5. Customer / staff cannot create pricing rules -> 403
    staff_res = client.post(
        "/api/v1/facilities/1/pricing-rules",
        json=dict(payload, start_time="06:00", end_time="10:00"),
        headers=auth["staff1"],
    )
    assert staff_res.status_code == 403
    assert staff_res.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"


def test_patch_and_soft_delete_pricing_rule_with_audit(client, auth):
    # Create a rule first
    create_res = client.post(
        "/api/v1/facilities/1/pricing-rules",
        json={
            "name": "Pickleball ngày lễ",
            "sport_type": "PICKLEBALL",
            "day_type": "HOLIDAY",
            "start_time": "08:00",
            "end_time": "12:00",
            "price_per_hour": 160_000,
            "lighting_fee_per_hour": 0,
            "priority": 0,
        },
        headers=auth["manager1"],
    )
    assert create_res.status_code == 201
    rule_id = create_res.json()["data"]["rule_id"]

    # Other branch manager cannot PATCH or DELETE -> 403
    patch_forbidden = client.patch(
        f"/api/v1/pricing-rules/{rule_id}",
        json={"price_per_hour": 190_000},
        headers=auth["manager2"],
    )
    assert patch_forbidden.status_code == 403
    assert patch_forbidden.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"

    delete_forbidden = client.delete(
        f"/api/v1/pricing-rules/{rule_id}",
        headers=auth["manager2"],
    )
    assert delete_forbidden.status_code == 403
    assert delete_forbidden.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"

    # PATCH by manager1 -> 200 + audit log before/after
    patch_res = client.patch(
        f"/api/v1/pricing-rules/{rule_id}",
        json={"price_per_hour": 210_000, "lighting_fee_per_hour": 25_000},
        headers=auth["manager1"],
    )
    assert patch_res.status_code == 200, patch_res.text
    updated = patch_res.json()["data"]
    assert updated["price_per_hour"] == 210_000
    assert updated["lighting_fee_per_hour"] == 25_000

    upd_logs = _get_audit_logs("UPDATE_PRICING_RULE", "PRICING_RULE", rule_id)
    assert len(upd_logs) == 1
    assert json.loads(upd_logs[0].before_json)["price_per_hour"] == 160_000
    assert json.loads(upd_logs[0].after_json)["price_per_hour"] == 210_000

    # DELETE soft-disables (is_active = False) + audit log before/after
    del_res = client.delete(f"/api/v1/pricing-rules/{rule_id}", headers=auth["manager1"])
    assert del_res.status_code == 200, del_res.text
    assert del_res.json()["data"]["is_active"] is False

    db = SessionLocal()
    try:
        rule_in_db = db.get(PricingRule, rule_id)
        assert rule_in_db is not None
        assert rule_in_db.is_active is False
    finally:
        db.close()

    del_logs = _get_audit_logs("DISABLE_PRICING_RULE", "PRICING_RULE", rule_id)
    assert len(del_logs) == 1
    assert json.loads(del_logs[0].before_json)["is_active"] is True
    assert json.loads(del_logs[0].after_json)["is_active"] is False

    # Non-existent rule -> 404
    not_found = client.patch("/api/v1/pricing-rules/999999", json={"price_per_hour": 100_000}, headers=auth["admin"])
    assert not_found.status_code == 404
    assert not_found.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_create_voucher_scoping_duplicates_and_audit(client, auth):
    # 1. Branch manager creates branch-scoped voucher -> 201 + uppercase normalization + audit log
    branch_res = client.post(
        "/api/v1/vouchers",
        json={
            "code": "branch20",
            "facility_id": 1,
            "name": "Ưu đãi cơ sở 1",
            "discount_type": "PERCENT",
            "discount_value": 20,
            "max_discount": 80_000,
            "min_order_value": 200_000,
            "usage_limit": 50,
        },
        headers=auth["manager1"],
    )
    assert branch_res.status_code == 201, branch_res.text
    v_data = branch_res.json()["data"]
    assert v_data["code"] == "BRANCH20"
    assert v_data["facility_id"] == 1
    assert v_data["discount_type"] == "PERCENT"
    assert v_data["discount_value"] == 20

    v_logs = _get_audit_logs("CREATE_VOUCHER", "VOUCHER", v_data["voucher_id"])
    assert len(v_logs) == 1
    assert v_logs[0].facility_id == 1
    assert json.loads(v_logs[0].after_json)["code"] == "BRANCH20"

    # 2. Branch manager cannot create global voucher (facility_id=None) -> 403
    global_denied = client.post(
        "/api/v1/vouchers",
        json={
            "code": "GLOBAL10",
            "facility_id": None,
            "name": "Toàn hệ thống",
            "discount_type": "PERCENT",
            "discount_value": 10,
        },
        headers=auth["manager1"],
    )
    assert global_denied.status_code == 403
    assert global_denied.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"

    # 3. Branch manager cannot create voucher for another facility -> 403
    other_fac_denied = client.post(
        "/api/v1/vouchers",
        json={
            "code": "OTHERFAC",
            "facility_id": 2,
            "name": "Khác cơ sở",
            "discount_type": "FIXED",
            "discount_value": 30_000,
        },
        headers=auth["manager1"],
    )
    assert other_fac_denied.status_code == 403
    assert other_fac_denied.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"

    # 4. Super admin creates global voucher -> 201 + audit log
    global_ok = client.post(
        "/api/v1/vouchers",
        json={
            "code": "GLOBAL10",
            "facility_id": None,
            "name": "Toàn hệ thống 10%",
            "discount_type": "PERCENT",
            "discount_value": 10,
            "max_discount": 100_000,
        },
        headers=auth["admin"],
    )
    assert global_ok.status_code == 201, global_ok.text
    g_data = global_ok.json()["data"]
    assert g_data["code"] == "GLOBAL10"
    assert g_data["facility_id"] is None

    g_logs = _get_audit_logs("CREATE_VOUCHER", "VOUCHER", g_data["voucher_id"])
    assert len(g_logs) == 1
    assert g_logs[0].facility_id is None

    # 5. Duplicate code (case-insensitive) -> 409
    dup_res = client.post(
        "/api/v1/vouchers",
        json={
            "code": "global10",
            "facility_id": None,
            "name": "Trùng mã",
            "discount_type": "FIXED",
            "discount_value": 50_000,
        },
        headers=auth["admin"],
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["error"]["code"] == "VOUCHER_CODE_EXISTS"


def test_validate_voucher_percent_fixed_and_rejection_reasons(client, auth):
    # 1. Valid FIXED voucher (seeded CHAOBANMOI: facility 1, FIXED 50_000, min 300_000)
    fixed_res = client.post(
        "/api/v1/vouchers/validate",
        json={"code": "chaobanmoi", "facility_id": 1, "subtotal": 400_000},
        headers=auth["customer1"],
    )
    assert fixed_res.status_code == 200, fixed_res.text
    f_data = fixed_res.json()["data"]
    assert f_data["valid"] is True
    assert f_data["code"] == "CHAOBANMOI"
    assert f_data["discount_type"] == "FIXED"
    assert f_data["discount_value"] == 50_000
    assert f_data["discount_amount"] == 50_000
    assert f_data["final_amount"] == 350_000

    # 2. Valid PERCENT voucher (seeded WEEKEND10: facility 1, PERCENT 10%, max 100_000, min 500_000)
    pct_res = client.post(
        "/api/v1/vouchers/validate",
        json={"code": "WEEKEND10", "facility_id": 1, "subtotal": 600_000},
        headers=auth["customer1"],
    )
    assert pct_res.status_code == 200, pct_res.text
    p_data = pct_res.json()["data"]
    assert p_data["valid"] is True
    assert p_data["discount_type"] == "PERCENT"
    assert p_data["discount_value"] == 10
    assert p_data["discount_amount"] == 60_000
    assert p_data["final_amount"] == 540_000

    # PERCENT voucher capped at max_discount (10% of 1_500_000 = 150_000 -> capped at 100_000)
    pct_cap_res = client.post(
        "/api/v1/vouchers/validate",
        json={"code": "WEEKEND10", "facility_id": 1, "subtotal": 1_500_000},
        headers=auth["customer1"],
    )
    assert pct_cap_res.status_code == 200, pct_cap_res.text
    assert pct_cap_res.json()["data"]["discount_amount"] == 100_000
    assert pct_cap_res.json()["data"]["final_amount"] == 1_400_000

    # 3. Validate using items instead of subtotal
    tomorrow = today_vn() + timedelta(days=1)
    items_res = client.post(
        "/api/v1/vouchers/validate",
        json={
            "code": "CHAOBANMOI",
            "facility_id": 1,
            "items": [
                {
                    "court_id": 1,
                    "date": tomorrow.isoformat(),
                    "start_time": "17:00",
                    "end_time": "18:00",
                }
            ],
        },
        headers=auth["customer1"],
    )
    assert items_res.status_code == 200, items_res.text
    assert items_res.json()["data"]["valid"] is True
    assert items_res.json()["data"]["discount_amount"] == 50_000

    # 4. Expired voucher -> 422 VOUCHER_NOT_APPLICABLE
    expired_res = client.post(
        "/api/v1/vouchers/validate",
        json={"code": "HETHAN", "facility_id": 1, "subtotal": 500_000},
        headers=auth["customer1"],
    )
    assert expired_res.status_code == 422
    assert expired_res.json()["error"]["code"] == "VOUCHER_NOT_APPLICABLE"

    # 5. Below min_order_value -> 422 VOUCHER_NOT_APPLICABLE
    min_err = client.post(
        "/api/v1/vouchers/validate",
        json={"code": "CHAOBANMOI", "facility_id": 1, "subtotal": 200_000},
        headers=auth["customer1"],
    )
    assert min_err.status_code == 422
    assert min_err.json()["error"]["code"] == "VOUCHER_NOT_APPLICABLE"

    # 6. Wrong facility (facility 1 voucher used on facility 2) -> 422 VOUCHER_NOT_APPLICABLE
    wrong_fac = client.post(
        "/api/v1/vouchers/validate",
        json={"code": "CHAOBANMOI", "facility_id": 2, "subtotal": 500_000},
        headers=auth["customer1"],
    )
    assert wrong_fac.status_code == 422
    assert wrong_fac.json()["error"]["code"] == "VOUCHER_NOT_APPLICABLE"

    # 7. Unknown voucher -> 422 VOUCHER_NOT_APPLICABLE
    unknown_res = client.post(
        "/api/v1/vouchers/validate",
        json={"code": "KHONGTONTAI", "facility_id": 1, "subtotal": 500_000},
        headers=auth["customer1"],
    )
    assert unknown_res.status_code == 422
    assert unknown_res.json()["error"]["code"] == "VOUCHER_NOT_APPLICABLE"

    # 8. Usage limit exhausted -> 422 VOUCHER_NOT_APPLICABLE
    db = SessionLocal()
    try:
        db.add(
            Voucher(
                code="HETLUOT",
                facility_id=1,
                name="Hết lượt",
                discount_type="FIXED",
                discount_value=20_000,
                usage_limit=1,
                used_count=1,
                valid_from=now_naive() - timedelta(days=1),
                valid_to=now_naive() + timedelta(days=1),
            )
        )
        db.commit()
    finally:
        db.close()

    exhausted_res = client.post(
        "/api/v1/vouchers/validate",
        json={"code": "HETLUOT", "facility_id": 1, "subtotal": 500_000},
        headers=auth["customer1"],
    )
    assert exhausted_res.status_code == 422
    assert exhausted_res.json()["error"]["code"] == "VOUCHER_NOT_APPLICABLE"

    # 9. Unauthenticated request -> 401
    unauth_res = client.post(
        "/api/v1/vouchers/validate",
        json={"code": "CHAOBANMOI", "facility_id": 1, "subtotal": 400_000},
    )
    assert unauth_res.status_code == 401

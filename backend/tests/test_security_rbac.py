"""Security & 2-Layer RBAC test suite: auth, token rotation, facility_staffs & endpoint scoping."""

from __future__ import annotations

import uuid
from datetime import date, timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.models import FacilityStaff, User
from app.security import decode_token, hash_password


def _tomorrow() -> str:
    return (date.today() + timedelta(days=2)).isoformat()


def test_login_by_phone_and_by_email_returns_enriched_user(client):
    # Login by phone (backward compatibility)
    res_phone = client.post(
        "/api/v1/auth/login",
        json={"phone": "0900000002", "password": "Password@123"},
    )
    assert res_phone.status_code == 200, res_phone.text
    data_phone = res_phone.json()["data"]
    assert data_phone["access_token"]
    assert data_phone["refresh_token"]
    assert data_phone["user"]["role"] == "MANAGER"
    assert len(data_phone["user"]["assigned_facilities"]) == 1
    assert data_phone["user"]["assigned_facilities"][0]["facility_id"] == 1
    assert "facility_name" in data_phone["user"]["assigned_facilities"][0]
    assert "pricing:manage" in data_phone["user"]["permissions"]

    # Login by email via identifier
    res_email = client.post(
        "/api/v1/auth/login",
        json={"identifier": "manager1@sportsvenue.vn", "password": "Password@123"},
    )
    assert res_email.status_code == 200, res_email.text
    data_email = res_email.json()["data"]
    assert data_email["user"]["phone"] == "0900000002"
    assert data_email["user"]["assigned_facilities"][0]["facility_id"] == 1

    # Login by phone via identifier
    res_ident_phone = client.post(
        "/api/v1/auth/login",
        json={"identifier": "0900000003", "password": "Password@123"},
    )
    assert res_ident_phone.status_code == 200, res_ident_phone.text
    staff_user = res_ident_phone.json()["data"]["user"]
    assert staff_user["role"] == "STAFF"
    assert staff_user["assigned_facilities"][0]["facility_id"] == 1
    assert "booking:checkin" in staff_user["permissions"]
    assert "pricing:manage" not in staff_user["permissions"]


def test_register_validates_vn_phone_and_password_strength(client):
    # Invalid non-VN phone
    bad_phone = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Bad Phone",
            "phone": "1234567890",
            "password": "Password@123",
        },
    )
    assert bad_phone.status_code == 422

    # Weak password (< 6 chars)
    weak_pw = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Weak Pw",
            "phone": "0912345678",
            "password": "123",
        },
    )
    assert weak_pw.status_code == 422

    # Valid +84 VN phone
    ok_res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Khách Việt Nam",
            "phone": "+84912345678",
            "password": "Password@123",
        },
    )
    assert ok_res.status_code == 201, ok_res.text
    data = ok_res.json()["data"]
    assert data["access_token"]
    assert data["refresh_token"]
    assert data["user"]["role"] == "CUSTOMER"
    assert data["user"]["assigned_facilities"] == []
    assert "booking:create" in data["user"]["permissions"]


def test_inactive_account_login_and_active_user_guard(client):
    # Login while active first to obtain a valid access token
    login_ok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "0900000005", "password": "Password@123"},
    )
    assert login_ok.status_code == 200
    token = login_ok.json()["data"]["access_token"]
    refresh_token = login_ok.json()["data"]["refresh_token"]

    # Disable user in DB
    db = SessionLocal()
    try:
        user = db.scalar(select(User).where(User.phone == "0900000005"))
        assert user is not None
        user.status = "INACTIVE"
        db.commit()
    finally:
        db.close()

    # Login must return 403 ACCOUNT_DISABLED
    login_disabled = client.post(
        "/api/v1/auth/login",
        json={"identifier": "0900000005", "password": "Password@123"},
    )
    assert login_disabled.status_code == 403
    assert login_disabled.json()["error"]["code"] == "ACCOUNT_DISABLED"

    # Active-user guard on protected endpoint must return 403 ACCOUNT_DISABLED
    me_disabled = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {token}"})
    assert me_disabled.status_code == 403
    assert me_disabled.json()["error"]["code"] == "ACCOUNT_DISABLED"

    # Refresh on disabled user must also return 403 ACCOUNT_DISABLED
    ref_disabled = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_token})
    assert ref_disabled.status_code == 403
    assert ref_disabled.json()["error"]["code"] == "ACCOUNT_DISABLED"


def test_refresh_token_rotation_and_reuse_detection_revokes_family(client):
    login_res = client.post(
        "/api/v1/auth/login",
        json={"identifier": "0900000004", "password": "Password@123"},
    )
    assert login_res.status_code == 200
    rt1 = login_res.json()["data"]["refresh_token"]
    claims1 = decode_token(rt1)
    assert claims1.get("family_id")
    assert claims1.get("jti")

    # 1. First refresh rotates rt1 -> rt2 (same family_id, new jti)
    ref1 = client.post("/api/v1/auth/refresh", json={"refresh_token": rt1})
    assert ref1.status_code == 200, ref1.text
    ref1_data = ref1.json()["data"]
    assert ref1_data["access_token"]
    rt2 = ref1_data["refresh_token"]
    assert rt2 != rt1
    claims2 = decode_token(rt2)
    assert claims2["family_id"] == claims1["family_id"]
    assert claims2["jti"] != claims1["jti"]

    # 2. Using rt2 works and rotates rt2 -> rt3
    ref2 = client.post("/api/v1/auth/refresh", json={"refresh_token": rt2})
    assert ref2.status_code == 200, ref2.text
    rt3 = ref2.json()["data"]["refresh_token"]
    assert rt3 != rt2

    # 3. Attacker replays OLD rt1 -> 401 TOKEN_REVOKED AND revokes entire family!
    replay = client.post("/api/v1/auth/refresh", json={"refresh_token": rt1})
    assert replay.status_code == 401
    assert replay.json()["error"]["code"] == "TOKEN_REVOKED"

    # 4. Legitimate user's latest rt3 in the same family is now ALSO revoked!
    ref3_after_compromise = client.post("/api/v1/auth/refresh", json={"refresh_token": rt3})
    assert ref3_after_compromise.status_code == 401
    assert ref3_after_compromise.json()["error"]["code"] == "TOKEN_REVOKED"


def test_verify_facility_access_blocks_cross_facility_staff_and_branch_manager(client, auth):
    # Staff of facility 1 calling facility 2 APIs -> 403 FACILITY_ACCESS_DENIED
    staff_bookings_f2 = client.get("/api/v1/bookings?facility_id=2", headers=auth["staff1"])
    assert staff_bookings_f2.status_code == 403
    assert staff_bookings_f2.json()["error"]["code"] == "FACILITY_ACCESS_DENIED"

    staff_blocks_f2 = client.get("/api/v1/facilities/2/court-blocks", headers=auth["staff1"])
    assert staff_blocks_f2.status_code == 403
    assert staff_blocks_f2.json()["error"]["code"] == "FACILITY_ACCESS_DENIED"

    # Manager of facility 1 calling facility 2 APIs -> 403 FACILITY_ACCESS_DENIED
    mgr_rev_f2 = client.get("/api/v1/reports/revenue?facility_id=2", headers=auth["manager1"])
    assert mgr_rev_f2.status_code == 403
    assert mgr_rev_f2.json()["error"]["code"] == "FACILITY_ACCESS_DENIED"

    mgr_pos_f2 = client.post(
        "/api/v1/facilities/2/pos/products",
        json={"name": "Nước thử", "category": "DRINK", "unit": "chai", "unit_price": 10_000, "stock_quantity": 5},
        headers=auth["manager1"],
    )
    assert mgr_pos_f2.status_code == 403
    assert mgr_pos_f2.json()["error"]["code"] == "FACILITY_ACCESS_DENIED"

    # Create a BRANCH_MANAGER user assigned to facility 1 via facility_staffs
    db = SessionLocal()
    try:
        bm = User(
            full_name="Quản Lý Chi Nhánh 1",
            phone="0911223344",
            email="bm1@sportsvenue.vn",
            password_hash=hash_password("Password@123"),
            role="BRANCH_MANAGER",
            membership_tier="STANDARD",
            facility_id=1,
            status="ACTIVE",
        )
        db.add(bm)
        db.flush()
        db.add(FacilityStaff(user_id=bm.id, facility_id=1, role_in_facility="BRANCH_MANAGER", is_active=True))
        db.commit()
    finally:
        db.close()

    bm_login = client.post(
        "/api/v1/auth/login",
        json={"identifier": "bm1@sportsvenue.vn", "password": "Password@123"},
    )
    assert bm_login.status_code == 200
    bm_headers = {"Authorization": f"Bearer {bm_login.json()['data']['access_token']}"}

    # Allowed on facility 1
    assert client.get("/api/v1/bookings?facility_id=1", headers=bm_headers).status_code == 200
    assert client.get("/api/v1/payments?facility_id=1", headers=bm_headers).status_code == 200

    # Denied on facility 2 with 403 FACILITY_ACCESS_DENIED
    bm_f2_bookings = client.get("/api/v1/bookings?facility_id=2", headers=bm_headers)
    assert bm_f2_bookings.status_code == 403
    assert bm_f2_bookings.json()["error"]["code"] == "FACILITY_ACCESS_DENIED"

    bm_f2_payments = client.get("/api/v1/payments?facility_id=2", headers=bm_headers)
    assert bm_f2_payments.status_code == 403
    assert bm_f2_payments.json()["error"]["code"] == "FACILITY_ACCESS_DENIED"


def test_staff_blocked_from_manager_only_endpoints(client, auth):
    target_date = _tomorrow()
    # Pricing rules write
    assert (
        client.post(
            "/api/v1/facilities/1/pricing-rules",
            json={
                "name": "Staff hack",
                "sport_type": "FOOTBALL",
                "day_type": "HOLIDAY",
                "start_time": "08:00",
                "end_time": "10:00",
                "price_per_hour": 100_000,
            },
            headers=auth["staff1"],
        ).status_code
        == 403
    )
    # Court blocks write
    assert (
        client.post(
            "/api/v1/courts/1/blocks",
            json={
                "start_at": f"{target_date}T09:00:00+07:00",
                "end_at": f"{target_date}T10:00:00+07:00",
                "reason": "Staff hack",
            },
            headers=auth["staff1"],
        ).status_code
        == 403
    )
    # Vouchers write
    assert (
        client.post(
            "/api/v1/vouchers",
            json={
                "code": "STAFFHACK",
                "facility_id": 1,
                "name": "Staff hack",
                "discount_type": "FIXED",
                "discount_value": 10_000,
            },
            headers=auth["staff1"],
        ).status_code
        == 403
    )
    # Reports & audit logs
    assert client.get("/api/v1/reports/revenue", headers=auth["staff1"]).status_code == 403
    assert client.get("/api/v1/reports/occupancy", headers=auth["staff1"]).status_code == 403
    assert client.get("/api/v1/reports/customers/debts", headers=auth["staff1"]).status_code == 403
    assert client.get("/api/v1/audit-logs", headers=auth["staff1"]).status_code == 403


def test_customer_cannot_access_or_cancel_other_customer_booking(client, auth):
    target_date = _tomorrow()
    # Customer 1 creates a booking
    create_res = client.post(
        "/api/v1/bookings",
        json={
            "facility_id": 1,
            "items": [
                {
                    "court_id": 1,
                    "date": target_date,
                    "start_time": "09:00",
                    "end_time": "10:00",
                }
            ],
        },
        headers={**auth["customer1"], "Idempotency-Key": str(uuid.uuid4())},
    )
    assert create_res.status_code == 201, create_res.text
    booking_id = create_res.json()["data"]["booking_id"]

    # Customer 2 cannot view, reschedule, or cancel Customer 1's booking -> 403
    assert client.get(f"/api/v1/bookings/{booking_id}", headers=auth["customer2"]).status_code == 403
    assert (
        client.post(
            f"/api/v1/bookings/{booking_id}/cancel",
            json={"reason": "Unauthorized cancel"},
            headers=auth["customer2"],
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/bookings/{booking_id}/reschedule",
            json={
                "items": [
                    {
                        "court_id": 1,
                        "date": target_date,
                        "start_time": "10:00",
                        "end_time": "11:00",
                    }
                ]
            },
            headers=auth["customer2"],
        ).status_code
        == 403
    )


def test_users_me_returns_assigned_facilities_and_permissions(client, auth):
    me_mgr = client.get("/api/v1/users/me", headers=auth["manager1"])
    assert me_mgr.status_code == 200
    mgr_data = me_mgr.json()["data"]
    assert mgr_data["role"] == "MANAGER"
    assert mgr_data["assigned_facilities"] == [
        {
            "facility_id": 1,
            "facility_name": "Sân bóng Mini Phú Thọ",
            "role_in_facility": "MANAGER",
        }
    ]
    assert "report:read" in mgr_data["permissions"]
    assert "system:admin" not in mgr_data["permissions"]

    me_admin = client.get("/api/v1/users/me", headers=auth["admin"])
    assert me_admin.status_code == 200
    admin_data = me_admin.json()["data"]
    assert admin_data["role"] == "ADMIN"
    assert admin_data["assigned_facilities"] == []
    assert "system:admin" in admin_data["permissions"]

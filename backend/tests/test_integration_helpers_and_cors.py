"""Tests for CORS preflight configuration and FE helper read/delete endpoints."""

from __future__ import annotations

from datetime import date, timedelta


def test_cors_preflight_allowed_origins_and_headers(client):
    for origin in (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
    ):
        res = client.options(
            "/api/v1/bookings",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Authorization, Idempotency-Key, Content-Type, X-Webhook-Signature",
            },
        )
        assert res.status_code == 200, res.text
        assert res.headers.get("access-control-allow-origin") == origin
        assert res.headers.get("access-control-allow-credentials") == "true"
        allowed_headers = (res.headers.get("access-control-allow-headers") or "").lower()
        for header in ("authorization", "idempotency-key", "content-type", "x-webhook-signature"):
            assert header in allowed_headers


def test_list_users_rbac_and_scoping(client, auth):
    # Customer and Staff rejected -> 403
    assert client.get("/api/v1/users", headers=auth["customer1"]).status_code == 403
    assert client.get("/api/v1/users", headers=auth["staff1"]).status_code == 403

    # Manager1 sees only facility 1 users (manager1 + staff1)
    m1_res = client.get("/api/v1/users", headers=auth["manager1"])
    assert m1_res.status_code == 200, m1_res.text
    m1_users = m1_res.json()["data"]
    assert len(m1_users) == 2
    assert all(u["facility_id"] == 1 for u in m1_users)

    # Manager1 cannot query facility 2 -> 403
    m1_cross = client.get("/api/v1/users?facility_id=2", headers=auth["manager1"])
    assert m1_cross.status_code == 403
    assert m1_cross.json()["error"]["code"] == "INSUFFICIENT_PERMISSION"

    # Admin sees all 6 seeded users and can filter by role/facility/search
    admin_res = client.get("/api/v1/users", headers=auth["admin"])
    assert admin_res.status_code == 200, admin_res.text
    assert admin_res.json()["pagination"]["total"] == 6

    admin_mgrs = client.get("/api/v1/users?role=BRANCH_MANAGER", headers=auth["admin"])
    assert admin_mgrs.status_code == 200
    assert {u["phone"] for u in admin_mgrs.json()["data"]} == {"0900000002", "0900000006"}

    admin_search = client.get("/api/v1/users?search=0900000003", headers=auth["admin"])
    assert admin_search.status_code == 200
    assert len(admin_search.json()["data"]) == 1
    assert admin_search.json()["data"][0]["role"] == "STAFF"


def test_list_court_blocks_rbac_and_filters(client, auth):
    target_date = (date.today() + timedelta(days=3)).isoformat()
    create_res = client.post(
        "/api/v1/courts/1/blocks",
        json={
            "start_at": f"{target_date}T10:00:00+07:00",
            "end_at": f"{target_date}T11:30:00+07:00",
            "reason": "Bảo trì lưới cầu môn",
        },
        headers=auth["manager1"],
    )
    assert create_res.status_code == 201, create_res.text
    block_id = create_res.json()["data"]["block_id"]

    # Customer rejected -> 403
    assert client.get("/api/v1/facilities/1/court-blocks", headers=auth["customer1"]).status_code == 403

    # Other branch manager rejected -> 403
    assert client.get("/api/v1/facilities/1/court-blocks", headers=auth["manager2"]).status_code == 403

    # Staff & Manager of facility 1 and Admin can list blocks
    for role_key in ("staff1", "manager1", "admin"):
        res = client.get(
            f"/api/v1/facilities/1/court-blocks?court_id=1&date_from={target_date}&date_to={target_date}",
            headers=auth[role_key],
        )
        assert res.status_code == 200, res.text
        blocks = res.json()["data"]
        assert any(b["block_id"] == block_id and b["court_name"] == "Sân 5A" for b in blocks)


def test_list_and_disable_vouchers_rbac_and_scoping(client, auth):
    # Create a global voucher as admin
    g_res = client.post(
        "/api/v1/vouchers",
        json={
            "code": "GLOBAL_TEST",
            "facility_id": None,
            "name": "Toàn hệ thống test",
            "discount_type": "FIXED",
            "discount_value": 25_000,
        },
        headers=auth["admin"],
    )
    assert g_res.status_code == 201, g_res.text
    global_id = g_res.json()["data"]["voucher_id"]

    # Create a facility 1 voucher as manager1
    f1_res = client.post(
        "/api/v1/vouchers",
        json={
            "code": "FAC1_TEST",
            "facility_id": 1,
            "name": "Cơ sở 1 test",
            "discount_type": "PERCENT",
            "discount_value": 15,
        },
        headers=auth["manager1"],
    )
    assert f1_res.status_code == 201, f1_res.text
    fac1_id = f1_res.json()["data"]["voucher_id"]

    # Guest / Customer lists active vouchers for facility 1 (sees seeded + global + fac1)
    pub_res = client.get("/api/v1/vouchers?facility_id=1")
    assert pub_res.status_code == 200, pub_res.text
    codes = {v["code"] for v in pub_res.json()["data"]}
    assert {"CHAOBANMOI", "WEEKEND10", "GLOBAL_TEST", "FAC1_TEST"}.issubset(codes)

    # Manager1 cannot query facility 2 vouchers -> 403
    assert client.get("/api/v1/vouchers?facility_id=2", headers=auth["manager1"]).status_code == 403

    # Manager1 cannot disable global voucher -> 403
    assert client.delete(f"/api/v1/vouchers/{global_id}", headers=auth["manager1"]).status_code == 403

    # Manager2 cannot disable facility 1 voucher -> 403
    assert client.delete(f"/api/v1/vouchers/{fac1_id}", headers=auth["manager2"]).status_code == 403

    # Manager1 disables facility 1 voucher -> 200, is_active=False
    del_f1 = client.delete(f"/api/v1/vouchers/{fac1_id}", headers=auth["manager1"])
    assert del_f1.status_code == 200, del_f1.text
    assert del_f1.json()["data"]["is_active"] is False

    # Disabled voucher hidden by default, visible with include_inactive=true for manager1
    default_list = client.get("/api/v1/vouchers?facility_id=1", headers=auth["manager1"]).json()["data"]
    assert all(v["voucher_id"] != fac1_id for v in default_list)

    with_inactive = client.get(
        "/api/v1/vouchers?facility_id=1&include_inactive=true", headers=auth["manager1"]
    ).json()["data"]
    assert any(v["voucher_id"] == fac1_id and v["is_active"] is False for v in with_inactive)

    # Admin disables global voucher -> 200
    del_global = client.delete(f"/api/v1/vouchers/{global_id}", headers=auth["admin"])
    assert del_global.status_code == 200, del_global.text
    assert del_global.json()["data"]["is_active"] is False


def test_staff_mark_no_show_and_onsite_checked_in_reschedule(client, auth):
    import uuid

    target_date = (date.today() + timedelta(days=2)).isoformat()

    # 1. Create CONFIRMED walk-in booking for no-show test
    b_noshow = client.post(
        "/api/v1/bookings",
        json={
            "facility_id": 1,
            "source": "WALK_IN",
            "initial_status": "CONFIRMED",
            "items": [{"court_id": 1, "date": target_date, "start_time": "08:00", "end_time": "09:00"}],
        },
        headers={**auth["staff1"], "Idempotency-Key": str(uuid.uuid4())},
    )
    assert b_noshow.status_code == 201, b_noshow.text
    noshow_id = b_noshow.json()["data"]["booking_id"]

    # Customer cannot mark no-show -> 403
    assert client.post(f"/api/v1/bookings/{noshow_id}/no-show", headers=auth["customer1"]).status_code == 403

    # Other-branch manager cannot mark no-show -> 403
    assert client.post(f"/api/v1/bookings/{noshow_id}/no-show", headers=auth["manager2"]).status_code == 403

    # Staff marks no-show -> 200, status NO_SHOW
    ns_res = client.post(
        f"/api/v1/bookings/{noshow_id}/no-show",
        json={"reason": "Quá 30 phút không thấy khách"},
        headers=auth["staff1"],
    )
    assert ns_res.status_code == 200, ns_res.text
    assert ns_res.json()["data"]["booking_status"] == "NO_SHOW"

    # Marking no-show again -> 409 INVALID_BOOKING_STATUS
    ns_again = client.post(f"/api/v1/bookings/{noshow_id}/no-show", headers=auth["staff1"])
    assert ns_again.status_code == 409
    assert ns_again.json()["error"]["code"] == "INVALID_BOOKING_STATUS"

    # 2. Create CHECKED_IN walk-in booking and let Staff move court + extend time via /reschedule
    b_checked = client.post(
        "/api/v1/bookings",
        json={
            "facility_id": 1,
            "source": "WALK_IN",
            "initial_status": "CHECKED_IN",
            "items": [{"court_id": 1, "date": target_date, "start_time": "09:00", "end_time": "10:00"}],
        },
        headers={**auth["staff1"], "Idempotency-Key": str(uuid.uuid4())},
    )
    assert b_checked.status_code == 201, b_checked.text
    checked_id = b_checked.json()["data"]["booking_id"]

    # Staff moves CHECKED_IN booking from court 1 -> court 2 and extends 09:00 -> 10:30
    moved = client.post(
        f"/api/v1/bookings/{checked_id}/reschedule",
        json={
            "items": [{"court_id": 2, "date": target_date, "start_time": "09:00", "end_time": "10:30"}],
            "reason": "Đổi sang sân 5B và gia hạn 30 phút",
        },
        headers=auth["staff1"],
    )
    assert moved.status_code == 200, moved.text
    moved_data = moved.json()["data"]
    assert moved_data["booking_status"] == "CHECKED_IN"
    assert moved_data["slots"][0]["court_id"] == 2
    assert moved_data["slots"][0]["end_time"] == "10:30"


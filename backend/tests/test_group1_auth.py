"""Tests cho Nhóm 1: Auth, User Profile, Token Revocation và Role/Facility Scoping."""

from __future__ import annotations

import pytest

from app.deps import ensure_facility_scope, require_facility_access, require_super_admin
from app.errors import ApiError
from app.security import CurrentUser


def _make_user(role: str, facility_id: int | None = None) -> CurrentUser:
    return CurrentUser(
        id=99,
        role=role,
        facility_id=facility_id,
        full_name="Test User",
        phone="0912345678",
        membership_tier="STANDARD",
    )


def test_register_success_and_duplicate_conflicts(client):
    res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Nguyễn Văn Mới",
            "phone": "0988777666",
            "email": "moi@example.com",
            "password": "Password@123",
        },
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["success"] is True
    assert body["data"]["access_token"]
    assert body["data"]["refresh_token"]
    user = body["data"]["user"]
    assert user["full_name"] == "Nguyễn Văn Mới"
    assert user["phone"] == "0988777666"
    assert user["email"] == "moi@example.com"
    assert user["role"] == "CUSTOMER"

    # Duplicate phone -> 409
    dup_phone = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Khác",
            "phone": "0988777666",
            "email": "other@example.com",
            "password": "Password@123",
        },
    )
    assert dup_phone.status_code == 409
    assert dup_phone.json()["error"]["code"] == "PHONE_ALREADY_EXISTS"

    # Duplicate email (case-insensitive) -> 409
    dup_email = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Khác 2",
            "phone": "0988777667",
            "email": "MOI@EXAMPLE.COM",
            "password": "Password@123",
        },
    )
    assert dup_email.status_code == 409
    assert dup_email.json()["error"]["code"] == "EMAIL_ALREADY_EXISTS"


def test_login_with_registered_user_and_me(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Lê Đăng Nhập",
            "phone": "0977111222",
            "password": "Secret@123",
        },
    )
    assert reg.status_code == 201

    login_res = client.post(
        "/api/v1/auth/login",
        json={"phone": "0977111222", "password": "Secret@123"},
    )
    assert login_res.status_code == 200, login_res.text
    token = login_res.json()["data"]["access_token"]

    me_res = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {token}"})
    assert me_res.status_code == 200
    assert me_res.json()["data"]["phone"] == "0977111222"
    assert me_res.json()["data"]["role"] == "CUSTOMER"


def test_logout_revokes_refresh_token(client):
    login_res = client.post(
        "/api/v1/auth/login",
        json={"phone": "0900000004", "password": "Password@123"},
    )
    assert login_res.status_code == 200
    data = login_res.json()["data"]
    access_token = data["access_token"]
    refresh_token = data["refresh_token"]

    # Refresh works before logout
    ref_ok = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_token})
    assert ref_ok.status_code == 200
    assert ref_ok.json()["data"]["access_token"]

    # Logout revokes refresh_token
    logout_res = client.post(
        "/api/v1/auth/logout",
        json={"refresh_token": refresh_token},
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert logout_res.status_code == 200, logout_res.text
    assert logout_res.json()["success"] is True
    assert logout_res.json()["data"] == {"logged_out": True}

    # Subsequent refresh with revoked token must return 401
    ref_revoked = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_token})
    assert ref_revoked.status_code == 401
    assert ref_revoked.json()["error"]["code"] == "TOKEN_REVOKED"


def test_patch_users_me_profile_and_password(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Trần Cũ",
            "phone": "0966333444",
            "email": "cu@example.com",
            "password": "OldPassword@123",
        },
    )
    assert reg.status_code == 201
    headers = {"Authorization": f"Bearer {reg.json()['data']['access_token']}"}

    # Update profile
    patch_ok = client.patch(
        "/api/v1/users/me",
        json={"full_name": "Trần Mới", "email": "moi_profile@example.com"},
        headers=headers,
    )
    assert patch_ok.status_code == 200, patch_ok.text
    assert patch_ok.json()["data"]["full_name"] == "Trần Mới"
    assert patch_ok.json()["data"]["email"] == "moi_profile@example.com"

    # Duplicate email from seeded user -> 409
    patch_dup = client.patch(
        "/api/v1/users/me",
        json={"email": "customer1@gmail.com"},
        headers=headers,
    )
    assert patch_dup.status_code == 409
    assert patch_dup.json()["error"]["code"] == "EMAIL_ALREADY_EXISTS"

    # Wrong old_password -> 400
    bad_pw = client.patch(
        "/api/v1/users/me",
        json={"old_password": "WrongPassword", "new_password": "NewPassword@456"},
        headers=headers,
    )
    assert bad_pw.status_code == 400
    assert bad_pw.json()["error"]["code"] == "INVALID_PASSWORD"

    # Correct old_password + new_password -> 200
    good_pw = client.patch(
        "/api/v1/users/me",
        json={"old_password": "OldPassword@123", "new_password": "NewPassword@456"},
        headers=headers,
    )
    assert good_pw.status_code == 200, good_pw.text

    # Old password no longer works, new password works
    old_login = client.post(
        "/api/v1/auth/login",
        json={"phone": "0966333444", "password": "OldPassword@123"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        "/api/v1/auth/login",
        json={"phone": "0966333444", "password": "NewPassword@456"},
    )
    assert new_login.status_code == 200


def test_role_and_facility_scoping_helpers():
    super_admin = _make_user("SUPER_ADMIN")
    legacy_admin = _make_user("ADMIN")
    branch_mgr = _make_user("BRANCH_MANAGER", facility_id=1)
    legacy_mgr = _make_user("MANAGER", facility_id=2)
    staff = _make_user("STAFF", facility_id=1)
    customer = _make_user("CUSTOMER")

    # require_super_admin accepts SUPER_ADMIN and ADMIN
    assert require_super_admin(super_admin) is super_admin
    assert require_super_admin(legacy_admin) is legacy_admin
    for denied in (branch_mgr, legacy_mgr, staff, customer):
        with pytest.raises(ApiError) as exc_info:
            require_super_admin(denied)
        assert exc_info.value.status_code == 403
        assert exc_info.value.code == "INSUFFICIENT_PERMISSION"

    # require_facility_access / ensure_facility_scope
    require_facility_access(super_admin, 999)
    ensure_facility_scope(legacy_admin, 999)
    require_facility_access(branch_mgr, 1)
    require_facility_access(legacy_mgr, 2)

    for denied_user, fid in ((branch_mgr, 2), (legacy_mgr, 1)):
        with pytest.raises(ApiError) as exc_info:
            require_facility_access(denied_user, fid)
        assert exc_info.value.status_code == 403
        assert exc_info.value.code == "FACILITY_ACCESS_DENIED"

    for denied_user, fid in ((staff, 1), (customer, 1)):
        with pytest.raises(ApiError) as exc_info:
            require_facility_access(denied_user, fid)
        assert exc_info.value.status_code == 403
        assert exc_info.value.code == "INSUFFICIENT_PERMISSION"

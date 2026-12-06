"""Xác thực JWT (HS256), phân quyền RBAC và phạm vi cơ sở (facility scoping)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from fastapi import Depends, Header
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import (
    ACCESS_TOKEN_TTL_MINUTES,
    JWT_SECRET,
    REFRESH_TOKEN_TTL_DAYS,
)
from .db import get_db
from .errors import ApiError
from .models import Facility, FacilityStaff, RevokedToken, User
from .timeutil import now_vn

bearer_scheme = HTTPBearer(auto_error=False)

SUPER_ADMIN_ROLES = frozenset({"SUPER_ADMIN", "ADMIN"})
MANAGER_ROLES = frozenset({"BRANCH_MANAGER", "MANAGER"})
STAFF_ROLES = frozenset({"STAFF"})

CUSTOMER_PERMISSIONS: tuple[str, ...] = (
    "booking:create",
    "booking:read_own",
    "booking:cancel_own",
    "booking:reschedule_own",
    "payment:create_own",
    "profile:update_own",
)

STAFF_PERMISSIONS: tuple[str, ...] = (
    "booking:create",
    "booking:read",
    "booking:checkin",
    "booking:checkout",
    "booking:no_show",
    "booking:cancel",
    "booking:reschedule",
    "payment:create",
    "pos:read",
    "pos:sell",
    "court_block:read",
    "voucher:read",
    "profile:update_own",
)

MANAGER_PERMISSIONS: tuple[str, ...] = STAFF_PERMISSIONS + (
    "facility:update",
    "court:manage",
    "court_block:manage",
    "pricing:manage",
    "voucher:manage",
    "pos:manage",
    "payment:read",
    "payment:refund",
    "report:read",
    "audit:read",
    "user:read",
)

ADMIN_PERMISSIONS: tuple[str, ...] = MANAGER_PERMISSIONS + (
    "facility:create",
    "voucher:manage_global",
    "user:manage",
    "system:admin",
)


def get_role_permissions(role: str) -> list[str]:
    upper = (role or "").upper()
    if upper in SUPER_ADMIN_ROLES:
        return list(ADMIN_PERMISSIONS)
    if upper in MANAGER_ROLES:
        return list(MANAGER_PERMISSIONS)
    if upper in STAFF_ROLES:
        return list(STAFF_PERMISSIONS)
    return list(CUSTOMER_PERMISSIONS)


def get_user_assigned_facilities(db: Session, user_id: int) -> list[dict[str, Any]]:
    rows = db.execute(
        select(FacilityStaff, Facility.name)
        .join(Facility, Facility.id == FacilityStaff.facility_id)
        .where(FacilityStaff.user_id == user_id, FacilityStaff.is_active.is_(True))
        .order_by(FacilityStaff.facility_id.asc())
    ).all()
    return [
        {
            "facility_id": fs.facility_id,
            "facility_name": fac_name,
            "role_in_facility": fs.role_in_facility,
        }
        for fs, fac_name in rows
    ]


def is_super_admin_role(role: str) -> bool:
    return role in SUPER_ADMIN_ROLES


def is_manager_role(role: str) -> bool:
    return role in MANAGER_ROLES


def _expand_allowed_roles(roles: tuple[str, ...]) -> set[str]:
    expanded = set(roles)
    if expanded & SUPER_ADMIN_ROLES:
        expanded |= SUPER_ADMIN_ROLES
    if expanded & MANAGER_ROLES:
        expanded |= MANAGER_ROLES
    return expanded


# --------------------------------------------------------------------------- password
def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"pbkdf2_sha256${salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algorithm, salt, digest = stored.split("$", 2)
    except ValueError:
        return False
    if algorithm != "pbkdf2_sha256":
        return False
    candidate = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return hmac.compare_digest(candidate.hex(), digest)


# --------------------------------------------------------------------------- JWT
def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def _sign(message: bytes) -> str:
    return _b64url_encode(hmac.new(JWT_SECRET.encode("utf-8"), message, hashlib.sha256).digest())


def create_token(
    user: User,
    token_type: str = "access",
    *,
    family_id: str | None = None,
) -> str:
    now = now_vn()
    ttl = timedelta(minutes=ACCESS_TOKEN_TTL_MINUTES) if token_type == "access" else timedelta(days=REFRESH_TOKEN_TTL_DAYS)
    payload: dict[str, Any] = {
        "sub": str(user.id),
        "role": user.role,
        "facility_id": user.facility_id,
        "type": token_type,
        "iat": int(now.timestamp()),
        "exp": int((now + ttl).timestamp()),
        "jti": secrets.token_hex(8),
    }
    if token_type == "refresh":
        payload["family_id"] = family_id or secrets.token_hex(12)
    header = {"alg": "HS256", "typ": "JWT"}
    segments = [
        _b64url_encode(json.dumps(header, separators=(",", ":")).encode()),
        _b64url_encode(json.dumps(payload, separators=(",", ":")).encode()),
    ]
    signing_input = ".".join(segments).encode("ascii")
    segments.append(_sign(signing_input))
    return ".".join(segments)


def decode_token(token: str) -> dict[str, Any]:
    try:
        header_seg, payload_seg, signature = token.split(".")
    except ValueError:
        raise ApiError(401, "INVALID_TOKEN", "Authorization token không đúng định dạng.")
    signing_input = f"{header_seg}.{payload_seg}".encode("ascii")
    if not hmac.compare_digest(_sign(signing_input), signature):
        raise ApiError(401, "INVALID_TOKEN", "Chữ ký token không hợp lệ.")
    try:
        payload = json.loads(_b64url_decode(payload_seg))
    except (ValueError, json.JSONDecodeError):
        raise ApiError(401, "INVALID_TOKEN", "Payload token không hợp lệ.")
    if int(payload.get("exp", 0)) < int(now_vn().timestamp()):
        raise ApiError(401, "TOKEN_EXPIRED", "Access Token đã hết hạn, vui lòng refresh.")
    return payload


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _family_marker(family_id: str) -> str:
    return f"family:{family_id}"


def is_family_revoked(db: Session, family_id: str | None) -> bool:
    if not family_id:
        return False
    marker = _family_marker(family_id)
    return db.scalar(select(RevokedToken.id).where(RevokedToken.jti == marker).limit(1)) is not None


def revoke_token_family(
    db: Session,
    family_id: str | None,
    *,
    user_id: int | None = None,
) -> RevokedToken | None:
    if not family_id:
        return None
    marker = _family_marker(family_id)
    existing = db.scalar(select(RevokedToken).where(RevokedToken.jti == marker))
    if existing is not None:
        return existing
    record = RevokedToken(
        jti=marker,
        token_hash=hash_token(marker),
        user_id=user_id,
        token_type="family",
        expires_at=None,
    )
    db.add(record)
    db.flush()
    return record


def is_token_revoked(db: Session, token: str, jti: str | None = None) -> bool:
    token_digest = hash_token(token)
    if db.scalar(select(RevokedToken.id).where(RevokedToken.token_hash == token_digest).limit(1)) is not None:
        return True
    if jti:
        if db.scalar(select(RevokedToken.id).where(RevokedToken.jti == jti).limit(1)) is not None:
            return True
    return False


def revoke_token(
    db: Session,
    token: str,
    *,
    claims: dict[str, Any] | None = None,
    user_id: int | None = None,
) -> RevokedToken:
    token_digest = hash_token(token)
    existing = db.scalar(select(RevokedToken).where(RevokedToken.token_hash == token_digest))
    if existing is not None:
        return existing
    if claims is None:
        claims = decode_token(token)
    jti = str(claims.get("jti") or token_digest[:32])
    existing_by_jti = db.scalar(select(RevokedToken).where(RevokedToken.jti == jti))
    if existing_by_jti is not None:
        return existing_by_jti
    exp_ts = claims.get("exp")
    expires_at = datetime.fromtimestamp(int(exp_ts)) if exp_ts else None
    resolved_user_id = user_id if user_id is not None else (int(claims["sub"]) if claims.get("sub") else None)
    record = RevokedToken(
        jti=jti,
        token_hash=token_digest,
        user_id=resolved_user_id,
        token_type=str(claims.get("type") or "refresh"),
        expires_at=expires_at,
    )
    db.add(record)
    db.flush()
    return record


# --------------------------------------------------------------------------- dependencies
@dataclass
class CurrentUser:
    id: int
    role: str
    facility_id: int | None
    full_name: str
    phone: str
    membership_tier: str
    assigned_facility_ids: tuple[int, ...] = ()
    has_facility_staff_records: bool = False

    @property
    def is_customer(self) -> bool:
        return self.role == "CUSTOMER"

    @property
    def is_super_admin(self) -> bool:
        return self.role in SUPER_ADMIN_ROLES

    @property
    def is_staff(self) -> bool:
        return self.role in (STAFF_ROLES | MANAGER_ROLES | SUPER_ADMIN_ROLES)

    @property
    def is_manager(self) -> bool:
        return self.role in (MANAGER_ROLES | SUPER_ADMIN_ROLES)


def _load_facility_staff_scope(db: Session, user_id: int) -> tuple[tuple[int, ...], bool]:
    rows = db.execute(
        select(FacilityStaff.facility_id, FacilityStaff.is_active)
        .where(FacilityStaff.user_id == user_id)
        .order_by(FacilityStaff.facility_id.asc())
    ).all()
    if not rows:
        return (), False
    active_ids = tuple(fid for fid, is_active in rows if is_active)
    return active_ids, True


def build_current_user(db: Session, user: User) -> CurrentUser:
    active_ids, has_records = _load_facility_staff_scope(db, user.id)
    return CurrentUser(
        id=user.id,
        role=user.role,
        facility_id=user.facility_id,
        full_name=user.full_name,
        phone=user.phone,
        membership_tier=user.membership_tier,
        assigned_facility_ids=active_ids,
        has_facility_staff_records=has_records,
    )


def get_user_facility_ids(db: Session | None, user: CurrentUser) -> tuple[int, ...]:
    if db is not None:
        active_ids, has_records = _load_facility_staff_scope(db, user.id)
        if has_records:
            return active_ids
        return (user.facility_id,) if user.facility_id is not None else ()
    if user.has_facility_staff_records:
        return user.assigned_facility_ids
    return (user.facility_id,) if user.facility_id is not None else ()


def get_current_active_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> CurrentUser:
    if credentials is None or not credentials.credentials:
        raise ApiError(401, "UNAUTHORIZED", "Thiếu Authorization: Bearer <access_token>.")
    payload = decode_token(credentials.credentials)
    if payload.get("type") != "access":
        raise ApiError(401, "INVALID_TOKEN", "Cần gửi access token, không phải refresh token.")
    user = db.get(User, int(payload["sub"]))
    if user is None:
        raise ApiError(401, "UNAUTHORIZED", "Tài khoản không tồn tại.")
    if user.status != "ACTIVE":
        raise ApiError(403, "ACCOUNT_DISABLED", "Tài khoản đã bị khóa hoặc vô hiệu hóa.")
    return build_current_user(db, user)


get_current_user = get_current_active_user


def require_roles(*roles: str):
    allowed = _expand_allowed_roles(roles)

    def dependency(user: CurrentUser = Depends(get_current_active_user)) -> CurrentUser:
        if user.role not in allowed:
            raise ApiError(
                403,
                "INSUFFICIENT_PERMISSION",
                f"Vai trò {user.role} không có quyền thực hiện thao tác này.",
                [{"required_roles": list(roles)}],
            )
        return user

    return dependency


def verify_facility_access(
    db: Session | None,
    user: CurrentUser,
    facility_id: int | None,
    *,
    allow_staff: bool = True,
) -> None:
    """Layer 2 RBAC: kiểm tra quyền truy cập theo cơ sở (facility_staffs).

    - SUPER_ADMIN / ADMIN: mọi cơ sở.
    - Role không nằm trong nhóm được phép (ví dụ CUSTOMER hoặc STAFF khi allow_staff=False):
      trả 403 INSUFFICIENT_PERMISSION.
    - BRANCH_MANAGER / MANAGER / STAFF không được gán cho facility_id:
      trả 403 FACILITY_ACCESS_DENIED.
    """
    if user.role in SUPER_ADMIN_ROLES:
        return
    allowed_roles = MANAGER_ROLES | (STAFF_ROLES if allow_staff else frozenset())
    if user.role not in allowed_roles:
        raise ApiError(
            403,
            "INSUFFICIENT_PERMISSION",
            f"Vai trò {user.role} không có quyền thực hiện thao tác này.",
            [{"facility_id": facility_id}],
        )
    allowed_ids = get_user_facility_ids(db, user)
    if facility_id is not None and facility_id in allowed_ids:
        return
    raise ApiError(
        403,
        "FACILITY_ACCESS_DENIED",
        "Bạn không có quyền truy cập hoặc thao tác trên cơ sở này.",
        [{"facility_id": facility_id, "assigned_facility_ids": list(allowed_ids)}],
    )


def enforce_facility_scope(user: CurrentUser, facility_id: int | None, db: Session | None = None) -> None:
    """Manager/Staff chỉ được thao tác trong cơ sở được gán; SUPER_ADMIN/ADMIN toàn hệ thống."""
    verify_facility_access(db, user, facility_id, allow_staff=True)


def enforce_booking_access(user: CurrentUser, booking, db: Session | None = None) -> None:
    """Customer chỉ xem đơn của mình; Staff/Manager phải đúng cơ sở."""
    if user.role == "CUSTOMER":
        if booking.customer_id != user.id:
            raise ApiError(403, "INSUFFICIENT_PERMISSION", "Bạn không có quyền truy cập đơn đặt sân này.")
        return
    verify_facility_access(db, user, booking.facility_id, allow_staff=True)


def idempotency_key_header(
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> str:
    if not idempotency_key or len(idempotency_key.strip()) < 8:
        raise ApiError(
            400,
            "MISSING_IDEMPOTENCY_KEY",
            "Thiếu header Idempotency-Key (UUID v4) cho thao tác tạo đơn/thanh toán.",
        )
    return idempotency_key.strip()


def optional_idempotency_key(
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> str | None:
    return idempotency_key.strip() if idempotency_key else None


def hash_request_payload(payload: Any) -> str:
    canonical = json.dumps(payload, sort_keys=True, default=str, ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()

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
from .models import User
from .timeutil import now_vn

bearer_scheme = HTTPBearer(auto_error=False)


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


def create_token(user: User, token_type: str = "access") -> str:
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


# --------------------------------------------------------------------------- dependencies
@dataclass
class CurrentUser:
    id: int
    role: str
    facility_id: int | None
    full_name: str
    phone: str
    membership_tier: str

    @property
    def is_customer(self) -> bool:
        return self.role == "CUSTOMER"

    @property
    def is_staff(self) -> bool:
        return self.role in ("STAFF", "MANAGER", "ADMIN")

    @property
    def is_manager(self) -> bool:
        return self.role in ("MANAGER", "ADMIN")


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> CurrentUser:
    if credentials is None or not credentials.credentials:
        raise ApiError(401, "UNAUTHORIZED", "Thiếu Authorization: Bearer <access_token>.")
    payload = decode_token(credentials.credentials)
    if payload.get("type") != "access":
        raise ApiError(401, "INVALID_TOKEN", "Cần gửi access token, không phải refresh token.")
    user = db.get(User, int(payload["sub"]))
    if user is None or user.status != "ACTIVE":
        raise ApiError(401, "UNAUTHORIZED", "Tài khoản không tồn tại hoặc đã bị khóa.")
    return CurrentUser(
        id=user.id,
        role=user.role,
        facility_id=user.facility_id,
        full_name=user.full_name,
        phone=user.phone,
        membership_tier=user.membership_tier,
    )


def require_roles(*roles: str):
    def dependency(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
        if user.role not in roles:
            raise ApiError(
                403,
                "INSUFFICIENT_PERMISSION",
                f"Vai trò {user.role} không có quyền thực hiện thao tác này.",
                [{"required_roles": list(roles)}],
            )
        return user

    return dependency


def enforce_facility_scope(user: CurrentUser, facility_id: int) -> None:
    """Manager/Staff chỉ được thao tác trong cơ sở được gán."""
    if user.role == "ADMIN":
        return
    if user.role in ("MANAGER", "STAFF") and user.facility_id != facility_id:
        raise ApiError(
            403,
            "INSUFFICIENT_PERMISSION",
            "Bạn không có quyền thao tác trên cơ sở này.",
            [{"facility_id": facility_id, "assigned_facility_id": user.facility_id}],
        )


def enforce_booking_access(user: CurrentUser, booking) -> None:
    """Customer chỉ xem đơn của mình; Staff/Manager phải đúng cơ sở."""
    if user.role == "CUSTOMER":
        if booking.customer_id != user.id:
            raise ApiError(403, "INSUFFICIENT_PERMISSION", "Bạn không có quyền truy cập đơn đặt sân này.")
        return
    enforce_facility_scope(user, booking.facility_id)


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

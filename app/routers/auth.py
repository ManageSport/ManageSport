"""Nhóm 1 (mock tối thiểu): đăng nhập/refresh để lấy JWT cho các API Nhóm 4-7."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import API_PREFIX
from ..db import get_db
from ..deps import get_trace_id
from ..errors import ApiError, success
from ..models import User
from ..security import (
    CurrentUser,
    create_token,
    decode_token,
    get_current_user,
    verify_password,
)

router = APIRouter(prefix=f"{API_PREFIX}", tags=["Nhóm 1 · Auth (mock)"])


class LoginRequest(BaseModel):
    phone: str = Field(min_length=8, max_length=20)
    password: str = Field(min_length=6, max_length=100)


class RefreshRequest(BaseModel):
    refresh_token: str


def _user_payload(user: User) -> dict:
    return {
        "user_id": user.id,
        "full_name": user.full_name,
        "phone": user.phone,
        "email": user.email,
        "role": user.role,
        "membership_tier": user.membership_tier,
        "facility_id": user.facility_id,
        "status": user.status,
    }


@router.post("/auth/login", summary="Đăng nhập (mock Nhóm 1) — trả access/refresh token")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.phone == payload.phone.strip()))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise ApiError(401, "INVALID_CREDENTIALS", "Số điện thoại hoặc mật khẩu không đúng.")
    if user.status != "ACTIVE":
        raise ApiError(403, "ACCOUNT_DISABLED", "Tài khoản đã bị khóa.")
    return success(
        {
            "access_token": create_token(user, "access"),
            "refresh_token": create_token(user, "refresh"),
            "token_type": "Bearer",
            "expires_in": 1800,
            "user": _user_payload(user),
        },
        get_trace_id(request),
    )


@router.post("/auth/refresh", summary="Cấp mới access_token (mock Nhóm 1)")
def refresh(payload: RefreshRequest, request: Request, db: Session = Depends(get_db)):
    claims = decode_token(payload.refresh_token)
    if claims.get("type") != "refresh":
        raise ApiError(401, "INVALID_TOKEN", "Cần gửi refresh_token.")
    user = db.get(User, int(claims["sub"]))
    if user is None or user.status != "ACTIVE":
        raise ApiError(401, "UNAUTHORIZED", "Tài khoản không hợp lệ.")
    return success(
        {"access_token": create_token(user, "access"), "token_type": "Bearer", "expires_in": 1800},
        get_trace_id(request),
    )


@router.get("/users/me", summary="Hồ sơ người dùng hiện tại (mock Nhóm 1)")
def me(request: Request, user: CurrentUser = Depends(get_current_user), db: Session = Depends(get_db)):
    db_user = db.get(User, user.id)
    return success(_user_payload(db_user), get_trace_id(request))

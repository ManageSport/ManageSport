"""Nhóm 1: Xác thực & Tài khoản (register, login, refresh, logout, profile me)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..config import ACCESS_TOKEN_TTL_MINUTES, API_PREFIX
from ..db import get_db
from ..deps import (
    get_current_active_user,
    get_current_user_optional,
    get_trace_id,
    pagination_params,
    verify_facility_access,
)
from ..errors import ApiError, paginated, success
from ..models import User
from ..schemas import (
    LoginRequest,
    LogoutRequest,
    RefreshTokenRequest,
    RegisterRequest,
    UserMeUpdateRequest,
)
from ..security import (
    CurrentUser,
    MANAGER_ROLES,
    SUPER_ADMIN_ROLES,
    create_token,
    decode_token,
    get_role_permissions,
    get_user_assigned_facilities,
    get_user_facility_ids,
    hash_password,
    is_family_revoked,
    is_token_revoked,
    require_roles,
    revoke_token,
    revoke_token_family,
    verify_password,
)
from ..timeutil import paginate

router = APIRouter(prefix=f"{API_PREFIX}", tags=["Nhóm 1 · Xác thực & Tài khoản"])


def _user_payload(db: Session, user: User) -> dict:
    return {
        "user_id": user.id,
        "full_name": user.full_name,
        "phone": user.phone,
        "email": user.email,
        "role": user.role,
        "membership_tier": user.membership_tier,
        "facility_id": user.facility_id,
        "status": user.status,
        "assigned_facilities": get_user_assigned_facilities(db, user.id),
        "permissions": get_role_permissions(user.role),
    }


def _auth_token_payload(db: Session, user: User) -> dict:
    return {
        "access_token": create_token(user, "access"),
        "refresh_token": create_token(user, "refresh"),
        "token_type": "Bearer",
        "expires_in": ACCESS_TOKEN_TTL_MINUTES * 60,
        "user": _user_payload(db, user),
    }


@router.post("/auth/register", status_code=201, summary="Đăng ký tài khoản CUSTOMER mới")
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    phone = payload.phone.strip()
    email = payload.email.strip().lower() if payload.email else None
    full_name = payload.full_name.strip()

    if db.scalar(select(User.id).where(User.phone == phone).limit(1)) is not None:
        raise ApiError(409, "PHONE_ALREADY_EXISTS", "Số điện thoại đã được đăng ký.")
    if email and db.scalar(select(User.id).where(User.email == email).limit(1)) is not None:
        raise ApiError(409, "EMAIL_ALREADY_EXISTS", "Email đã được đăng ký.")

    user = User(
        full_name=full_name,
        phone=phone,
        email=email,
        password_hash=hash_password(payload.password),
        role="CUSTOMER",
        membership_tier="STANDARD",
        status="ACTIVE",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return success(_auth_token_payload(db, user), get_trace_id(request))


@router.post("/auth/login", summary="Đăng nhập — trả access/refresh token")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    lookup = (payload.identifier or payload.phone or "").strip()
    user = db.scalar(select(User).where(or_(User.phone == lookup, User.email == lookup.lower())))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise ApiError(401, "INVALID_CREDENTIALS", "Số điện thoại/email hoặc mật khẩu không đúng.")
    if user.status != "ACTIVE":
        raise ApiError(403, "ACCOUNT_DISABLED", "Tài khoản đã bị khóa.")
    return success(_auth_token_payload(db, user), get_trace_id(request))


@router.post("/auth/refresh", summary="Cấp mới cặp access/refresh token (Token Rotation)")
def refresh(payload: RefreshTokenRequest, request: Request, db: Session = Depends(get_db)):
    claims = decode_token(payload.refresh_token)
    if claims.get("type") != "refresh":
        raise ApiError(401, "INVALID_TOKEN", "Cần gửi refresh_token.")

    token_user_id = int(claims["sub"])
    family_id = claims.get("family_id")

    if is_family_revoked(db, family_id):
        raise ApiError(401, "TOKEN_REVOKED", "Phiên đăng nhập đã bị thu hồi, vui lòng đăng nhập lại.")

    if is_token_revoked(db, payload.refresh_token, claims.get("jti")):
        # Phát hiện tái sử dụng refresh token đã quay vòng -> thu hồi toàn bộ family
        revoke_token_family(db, family_id, user_id=token_user_id)
        db.commit()
        raise ApiError(
            401,
            "TOKEN_REVOKED",
            "Refresh token đã bị thu hồi hoặc tái sử dụng bất hợp lệ. Toàn bộ phiên đã bị khóa.",
        )

    user = db.get(User, token_user_id)
    if user is None:
        raise ApiError(401, "UNAUTHORIZED", "Tài khoản không hợp lệ.")
    if user.status != "ACTIVE":
        raise ApiError(403, "ACCOUNT_DISABLED", "Tài khoản đã bị khóa.")

    # Token Rotation: thu hồi refresh_token cũ, cấp cặp token mới cùng family_id
    revoke_token(db, payload.refresh_token, claims=claims, user_id=user.id)
    new_access_token = create_token(user, "access")
    new_refresh_token = create_token(user, "refresh", family_id=family_id)
    db.commit()

    return success(
        {
            "access_token": new_access_token,
            "refresh_token": new_refresh_token,
            "token_type": "Bearer",
            "expires_in": ACCESS_TOKEN_TTL_MINUTES * 60,
        },
        get_trace_id(request),
    )


@router.post("/auth/logout", summary="Đăng xuất — thu hồi refresh_token")
def logout(
    payload: LogoutRequest,
    request: Request,
    user: CurrentUser | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    if payload.refresh_token:
        claims = decode_token(payload.refresh_token)
        if claims.get("type") != "refresh":
            raise ApiError(401, "INVALID_TOKEN", "Cần gửi refresh_token.")
        token_user_id = int(claims["sub"])
        if user is not None and token_user_id != user.id:
            raise ApiError(403, "INSUFFICIENT_PERMISSION", "Refresh token không thuộc về tài khoản hiện tại.")
        revoke_token(db, payload.refresh_token, claims=claims, user_id=token_user_id)
        if claims.get("family_id"):
            revoke_token_family(db, claims.get("family_id"), user_id=token_user_id)
        db.commit()
    elif user is None:
        raise ApiError(401, "UNAUTHORIZED", "Cần cung cấp refresh_token hoặc Authorization header.")
    return success({"logged_out": True}, get_trace_id(request))


@router.get("/users/me", summary="Hồ sơ người dùng hiện tại")
def me(request: Request, user: CurrentUser = Depends(get_current_active_user), db: Session = Depends(get_db)):
    db_user = db.get(User, user.id)
    return success(_user_payload(db, db_user), get_trace_id(request))


@router.patch("/users/me", summary="Cập nhật hồ sơ hoặc đổi mật khẩu người dùng hiện tại")
def update_me(
    payload: UserMeUpdateRequest,
    request: Request,
    user: CurrentUser = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    db_user = db.get(User, user.id)
    if db_user is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "Không tìm thấy tài khoản.")

    if payload.full_name is not None:
        db_user.full_name = payload.full_name.strip()

    if payload.email is not None:
        normalized_email = payload.email.strip().lower()
        duplicate = db.scalar(
            select(User.id).where(User.email == normalized_email, User.id != db_user.id).limit(1)
        )
        if duplicate is not None:
            raise ApiError(409, "EMAIL_ALREADY_EXISTS", "Email đã được sử dụng bởi tài khoản khác.")
        db_user.email = normalized_email

    provided_old = payload.old_password or payload.current_password
    if payload.new_password is not None:
        if not provided_old:
            raise ApiError(400, "OLD_PASSWORD_REQUIRED", "Vui lòng nhập mật khẩu hiện tại.")
        if not verify_password(provided_old, db_user.password_hash):
            raise ApiError(400, "INVALID_PASSWORD", "Mật khẩu hiện tại không đúng.")
        db_user.password_hash = hash_password(payload.new_password)
    elif provided_old is not None:
        raise ApiError(422, "NEW_PASSWORD_REQUIRED", "Vui lòng nhập mật khẩu mới.")

    db.commit()
    db.refresh(db_user)
    return success(_user_payload(db, db_user), get_trace_id(request))


@router.get("/users", summary="Danh sách nhân sự / tài khoản (theo quyền và phạm vi cơ sở)")
def list_users(
    request: Request,
    facility_id: int | None = Query(default=None, description="Lọc theo cơ sở"),
    role: str | None = Query(default=None, description="ADMIN/SUPER_ADMIN/MANAGER/BRANCH_MANAGER/STAFF/CUSTOMER"),
    status: str | None = Query(default=None, description="ACTIVE/DISABLED"),
    search: str | None = Query(default=None, description="Tìm theo họ tên, SĐT hoặc email"),
    pagination: tuple[int, int] = Depends(pagination_params),
    user: CurrentUser = Depends(require_roles("MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    page, limit = pagination
    query = select(User)

    normalized_role = role.strip().upper() if role and role.strip() else None
    if user.role not in SUPER_ADMIN_ROLES:
        if facility_id is not None:
            verify_facility_access(db, user, facility_id, allow_staff=False)
        if normalized_role == "CUSTOMER":
            query = query.where(User.role == "CUSTOMER")
        else:
            allowed_ids = (facility_id,) if facility_id is not None else get_user_facility_ids(db, user)
            query = query.where(User.facility_id.in_(allowed_ids or (-1,)))
    elif facility_id is not None:
        query = query.where(User.facility_id == facility_id)

    if normalized_role:
        if normalized_role in SUPER_ADMIN_ROLES:
            query = query.where(User.role.in_(SUPER_ADMIN_ROLES))
        elif normalized_role in MANAGER_ROLES:
            query = query.where(User.role.in_(MANAGER_ROLES))
        else:
            query = query.where(User.role == normalized_role)

    if status and status.strip():
        query = query.where(User.status == status.strip().upper())

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        query = query.where(
            or_(
                User.full_name.ilike(pattern),
                User.phone.ilike(pattern),
                User.email.ilike(pattern),
            )
        )

    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(
        query.order_by(User.id.asc()).offset((page - 1) * limit).limit(limit)
    ).all()
    return paginated(
        [_user_payload(db, item) for item in rows],
        paginate(page, limit, total),
        get_trace_id(request),
    )

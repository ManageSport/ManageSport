"""Nhóm 3 · Quản trị Bảng giá (Pricing Rules) & Mã giảm giá (Vouchers)."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..audit import write_audit
from ..config import VN_TZ
from ..db import get_db
from ..deps import (
    get_facility_or_404,
    get_optional_user,
    get_trace_id,
    require_facility_access,
    require_super_admin,
)
from ..errors import ApiError, success
from ..models import Court, PricingRule, Voucher
from ..pricing import compute_price, get_voucher
from ..schemas import (
    PricingRuleCreate,
    PricingRuleUpdate,
    VoucherCreate,
    VoucherValidateRequest,
)
from ..security import (
    CurrentUser,
    MANAGER_ROLES,
    SUPER_ADMIN_ROLES,
    enforce_facility_scope,
    get_current_user,
    get_user_facility_ids,
)
from ..serializers import court_name
from ..timeutil import hhmm_to_minutes, iso, ranges_overlap

router = APIRouter(prefix="/api/v1", tags=["Group 3 - Pricing & Vouchers"])


def _to_naive_vn(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(VN_TZ).replace(tzinfo=None)
    return dt


def _pricing_rule_payload(db: Session, rule: PricingRule) -> dict:
    return {
        "rule_id": rule.id,
        "facility_id": rule.facility_id,
        "name": rule.name,
        "sport_type": rule.sport_type,
        "court_id": rule.court_id,
        "court_name": court_name(db, rule.court_id) if rule.court_id else None,
        "day_type": rule.day_type,
        "start_time": rule.start_time,
        "end_time": rule.end_time,
        "price_per_hour": rule.price_per_hour,
        "lighting_fee_per_hour": rule.lighting_fee_per_hour,
        "priority": rule.priority,
        "is_active": rule.is_active,
        "created_at": iso(rule.created_at),
    }


def _voucher_payload(voucher: Voucher) -> dict:
    return {
        "voucher_id": voucher.id,
        "code": voucher.code,
        "facility_id": voucher.facility_id,
        "name": voucher.name,
        "discount_type": voucher.discount_type,
        "discount_value": voucher.discount_value,
        "max_discount": voucher.max_discount,
        "min_order_value": voucher.min_order_value,
        "usage_limit": voucher.usage_limit,
        "used_count": voucher.used_count,
        "valid_from": iso(voucher.valid_from),
        "valid_to": iso(voucher.valid_to),
        "is_active": voucher.is_active,
    }


def _validate_court_in_facility(db: Session, facility_id: int, court_id: int | None) -> None:
    if court_id is None:
        return
    court = db.get(Court, court_id)
    if court is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy sân id={court_id}.")
    if court.facility_id != facility_id:
        raise ApiError(
            422,
            "COURT_NOT_IN_FACILITY",
            f"Sân id={court_id} không thuộc cơ sở id={facility_id}.",
            [{"facility_id": facility_id, "court_id": court_id}],
        )


def _check_pricing_rule_overlap(
    db: Session,
    *,
    facility_id: int,
    sport_type: str,
    day_type: str,
    court_id: int | None,
    priority: int,
    start_time: str,
    end_time: str,
    exclude_rule_id: int | None = None,
) -> None:
    start_min = hhmm_to_minutes(start_time)
    end_min = hhmm_to_minutes(end_time)
    if end_min <= start_min:
        raise ApiError(
            422,
            "INVALID_TIME_RANGE",
            "end_time phải lớn hơn start_time.",
            [{"start_time": start_time, "end_time": end_time}],
        )

    stmt = select(PricingRule).where(
        PricingRule.facility_id == facility_id,
        PricingRule.sport_type == sport_type,
        PricingRule.day_type == day_type,
        PricingRule.priority == priority,
        PricingRule.is_active.is_(True),
    )
    if court_id is None:
        stmt = stmt.where(PricingRule.court_id.is_(None))
    else:
        stmt = stmt.where(PricingRule.court_id == court_id)
    if exclude_rule_id is not None:
        stmt = stmt.where(PricingRule.id != exclude_rule_id)

    for existing in db.scalars(stmt).all():
        existing_start = hhmm_to_minutes(existing.start_time)
        existing_end = hhmm_to_minutes(existing.end_time)
        if ranges_overlap(start_min, end_min, existing_start, existing_end):
            raise ApiError(
                409,
                "PRICING_RULE_OVERLAP",
                f"Khung giờ {start_time}-{end_time} bị trùng với quy tắc giá đang hoạt động "
                f"'{existing.name}' ({existing.start_time}-{existing.end_time}, priority={existing.priority}).",
                [
                    {
                        "conflicting_rule_id": existing.id,
                        "start_time": existing.start_time,
                        "end_time": existing.end_time,
                        "priority": existing.priority,
                    }
                ],
            )


def _normalize_discount_type(raw: str) -> str:
    upper = raw.strip().upper()
    if upper in ("PERCENT", "PERCENTAGE"):
        return "PERCENT"
    if upper in ("FIXED", "FIXED_AMOUNT"):
        return "FIXED"
    raise ApiError(
        422,
        "VALIDATION_ERROR",
        "discount_type phải là PERCENT hoặc FIXED.",
        [{"field": "discount_type", "value": raw}],
    )


# --------------------------------------------------------------------------- 1. POST /facilities/{facility_id}/pricing-rules
@router.post(
    "/facilities/{facility_id}/pricing-rules",
    status_code=201,
    summary="Tạo quy tắc tính giá mới cho cơ sở",
)
def create_pricing_rule(
    facility_id: int,
    payload: PricingRuleCreate,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_facility_access(user, facility_id, db=db)
    get_facility_or_404(db, facility_id)
    _validate_court_in_facility(db, facility_id, payload.court_id)

    if payload.is_active:
        _check_pricing_rule_overlap(
            db,
            facility_id=facility_id,
            sport_type=payload.sport_type,
            day_type=payload.day_type,
            court_id=payload.court_id,
            priority=payload.priority,
            start_time=payload.start_time,
            end_time=payload.end_time,
        )

    rule = PricingRule(
        facility_id=facility_id,
        sport_type=payload.sport_type,
        court_id=payload.court_id,
        name=payload.name.strip(),
        day_type=payload.day_type,
        start_time=payload.start_time,
        end_time=payload.end_time,
        price_per_hour=payload.price_per_hour,
        lighting_fee_per_hour=payload.lighting_fee_per_hour,
        priority=payload.priority,
        is_active=payload.is_active,
    )
    db.add(rule)
    db.flush()

    after = _pricing_rule_payload(db, rule)
    write_audit(
        db,
        actor_id=user.id,
        actor_role=user.role,
        facility_id=facility_id,
        action="CREATE_PRICING_RULE",
        entity_type="PRICING_RULE",
        entity_id=rule.id,
        before=None,
        after=after,
        request=request,
    )
    db.commit()
    return success(after, get_trace_id(request))


# --------------------------------------------------------------------------- 2. PATCH /pricing-rules/{rule_id}
@router.patch(
    "/pricing-rules/{rule_id}",
    summary="Cập nhật quy tắc tính giá (không thay đổi snapshot đơn cũ)",
)
def update_pricing_rule(
    rule_id: int,
    payload: PricingRuleUpdate,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rule = db.get(PricingRule, rule_id)
    if rule is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy quy tắc giá id={rule_id}.")
    require_facility_access(user, rule.facility_id, db=db)

    before = _pricing_rule_payload(db, rule)
    updates = payload.model_dump(exclude_unset=True)

    if "court_id" in updates:
        _validate_court_in_facility(db, rule.facility_id, updates["court_id"])

    eff_sport_type = updates.get("sport_type", rule.sport_type)
    eff_court_id = updates["court_id"] if "court_id" in updates else rule.court_id
    eff_day_type = updates.get("day_type", rule.day_type)
    eff_start_time = updates.get("start_time", rule.start_time)
    eff_end_time = updates.get("end_time", rule.end_time)
    eff_priority = updates.get("priority", rule.priority)
    eff_is_active = updates.get("is_active", rule.is_active)

    if hhmm_to_minutes(eff_end_time) <= hhmm_to_minutes(eff_start_time):
        raise ApiError(
            422,
            "INVALID_TIME_RANGE",
            "end_time phải lớn hơn start_time.",
            [{"start_time": eff_start_time, "end_time": eff_end_time}],
        )

    if eff_is_active:
        _check_pricing_rule_overlap(
            db,
            facility_id=rule.facility_id,
            sport_type=eff_sport_type,
            day_type=eff_day_type,
            court_id=eff_court_id,
            priority=eff_priority,
            start_time=eff_start_time,
            end_time=eff_end_time,
            exclude_rule_id=rule.id,
        )

    for field, value in updates.items():
        if field == "name" and value is not None:
            setattr(rule, field, value.strip())
        else:
            setattr(rule, field, value)

    db.flush()
    after = _pricing_rule_payload(db, rule)
    write_audit(
        db,
        actor_id=user.id,
        actor_role=user.role,
        facility_id=rule.facility_id,
        action="UPDATE_PRICING_RULE",
        entity_type="PRICING_RULE",
        entity_id=rule.id,
        before=before,
        after=after,
        request=request,
    )
    db.commit()
    return success(after, get_trace_id(request))


# --------------------------------------------------------------------------- 3. DELETE /pricing-rules/{rule_id}
@router.delete(
    "/pricing-rules/{rule_id}",
    summary="Vô hiệu hóa mềm quy tắc tính giá (is_active=False)",
)
def disable_pricing_rule(
    rule_id: int,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rule = db.get(PricingRule, rule_id)
    if rule is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy quy tắc giá id={rule_id}.")
    require_facility_access(user, rule.facility_id, db=db)

    before = _pricing_rule_payload(db, rule)
    rule.is_active = False
    db.flush()

    after = _pricing_rule_payload(db, rule)
    write_audit(
        db,
        actor_id=user.id,
        actor_role=user.role,
        facility_id=rule.facility_id,
        action="DISABLE_PRICING_RULE",
        entity_type="PRICING_RULE",
        entity_id=rule.id,
        before=before,
        after=after,
        request=request,
    )
    db.commit()
    return success(after, get_trace_id(request))


# --------------------------------------------------------------------------- 4a. GET /vouchers
@router.get(
    "/vouchers",
    summary="Danh sách mã giảm giá (toàn hệ thống và theo cơ sở)",
)
def list_vouchers(
    request: Request,
    facility_id: int | None = Query(default=None, description="Lọc theo cơ sở (kèm mã toàn hệ thống)"),
    include_inactive: bool = Query(default=False, description="Hiển thị cả mã đã vô hiệu hóa (Manager/Admin)"),
    user: CurrentUser | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    stmt = select(Voucher)
    can_see_inactive = user is not None and user.role in (SUPER_ADMIN_ROLES | MANAGER_ROLES)

    if user is not None and user.role in SUPER_ADMIN_ROLES:
        if facility_id is not None:
            get_facility_or_404(db, facility_id)
            stmt = stmt.where(or_(Voucher.facility_id == facility_id, Voucher.facility_id.is_(None)))
    elif user is not None and (user.role in MANAGER_ROLES or user.role == "STAFF"):
        if facility_id is not None:
            enforce_facility_scope(user, facility_id, db=db)
            stmt = stmt.where(or_(Voucher.facility_id == facility_id, Voucher.facility_id.is_(None)))
        else:
            allowed_ids = get_user_facility_ids(db, user)
            if allowed_ids:
                stmt = stmt.where(or_(Voucher.facility_id.in_(allowed_ids), Voucher.facility_id.is_(None)))
            else:
                stmt = stmt.where(Voucher.facility_id.is_(None))
    else:
        if facility_id is not None:
            get_facility_or_404(db, facility_id)
            stmt = stmt.where(or_(Voucher.facility_id == facility_id, Voucher.facility_id.is_(None)))

    if not (include_inactive and can_see_inactive):
        stmt = stmt.where(Voucher.is_active.is_(True))

    vouchers = db.scalars(stmt.order_by(Voucher.id.desc())).all()
    return success([_voucher_payload(v) for v in vouchers], get_trace_id(request))


# --------------------------------------------------------------------------- 4. POST /vouchers
@router.post(
    "/vouchers",
    status_code=201,
    summary="Tạo mã giảm giá (toàn hệ thống hoặc theo cơ sở)",
)
def create_voucher(
    payload: VoucherCreate,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.facility_id is None:
        require_super_admin(user)
    else:
        require_facility_access(user, payload.facility_id, db=db)
        get_facility_or_404(db, payload.facility_id)

    code = payload.code.strip().upper()
    existing = db.scalar(select(Voucher).where(Voucher.code == code))
    if existing is not None:
        raise ApiError(
            409,
            "VOUCHER_CODE_EXISTS",
            f"Mã giảm giá '{code}' đã tồn tại.",
            [{"code": code}],
        )

    discount_type = _normalize_discount_type(payload.discount_type)
    if discount_type == "PERCENT" and not (1 <= payload.discount_value <= 100):
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "Giá trị giảm phần trăm phải nằm trong khoảng 1..100.",
            [{"field": "discount_value", "value": payload.discount_value}],
        )

    valid_from = _to_naive_vn(payload.valid_from)
    valid_to = _to_naive_vn(payload.valid_to)
    if valid_from is not None and valid_to is not None and valid_to <= valid_from:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "valid_to phải lớn hơn valid_from.",
            [{"valid_from": iso(valid_from), "valid_to": iso(valid_to)}],
        )

    voucher = Voucher(
        code=code,
        facility_id=payload.facility_id,
        name=payload.name.strip(),
        discount_type=discount_type,
        discount_value=payload.discount_value,
        max_discount=payload.max_discount,
        min_order_value=payload.min_order_value,
        usage_limit=payload.usage_limit,
        valid_from=valid_from,
        valid_to=valid_to,
        is_active=payload.is_active,
    )
    db.add(voucher)
    db.flush()

    after = _voucher_payload(voucher)
    write_audit(
        db,
        actor_id=user.id,
        actor_role=user.role,
        facility_id=voucher.facility_id,
        action="CREATE_VOUCHER",
        entity_type="VOUCHER",
        entity_id=voucher.id,
        before=None,
        after=after,
        request=request,
    )
    db.commit()
    return success(after, get_trace_id(request))


# --------------------------------------------------------------------------- 4b. DELETE /vouchers/{voucher_id}
@router.delete(
    "/vouchers/{voucher_id}",
    summary="Vô hiệu hóa mềm mã giảm giá (is_active=False)",
)
def disable_voucher(
    voucher_id: int,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    voucher = db.get(Voucher, voucher_id)
    if voucher is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy mã giảm giá id={voucher_id}.")
    if voucher.facility_id is None:
        require_super_admin(user)
    else:
        require_facility_access(user, voucher.facility_id, db=db)

    before = _voucher_payload(voucher)
    voucher.is_active = False
    db.flush()

    after = _voucher_payload(voucher)
    write_audit(
        db,
        actor_id=user.id,
        actor_role=user.role,
        facility_id=voucher.facility_id,
        action="DISABLE_VOUCHER",
        entity_type="VOUCHER",
        entity_id=voucher.id,
        before=before,
        after=after,
        request=request,
    )
    db.commit()
    return success(after, get_trace_id(request))


# --------------------------------------------------------------------------- 5. POST /vouchers/validate
@router.post(
    "/vouchers/validate",
    summary="Kiểm tra hiệu lực và tính số tiền giảm của mã voucher",
)
def validate_voucher(
    payload: VoucherValidateRequest,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    facility = get_facility_or_404(db, payload.facility_id)

    if payload.subtotal is not None:
        subtotal_amount = payload.subtotal
    else:
        breakdown = compute_price(db, facility, payload.items or [])
        subtotal_amount = breakdown.court_subtotal

    voucher, discount_amount = get_voucher(db, payload.code, facility.id, subtotal_amount)
    if voucher is None:
        raise ApiError(
            422,
            "VOUCHER_NOT_APPLICABLE",
            "Mã giảm giá không hợp lệ.",
            [{"voucher_code": payload.code}],
        )

    final_amount = max(0, subtotal_amount - discount_amount)
    return success(
        {
            "valid": True,
            "voucher_id": voucher.id,
            "code": voucher.code,
            "name": voucher.name,
            "discount_type": voucher.discount_type,
            "discount_value": voucher.discount_value,
            "subtotal": subtotal_amount,
            "discount_amount": discount_amount,
            "final_amount": final_amount,
        },
        get_trace_id(request),
    )

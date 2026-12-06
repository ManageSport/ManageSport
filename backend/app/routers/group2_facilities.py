"""Group 2: Facilities, Courts & Court Blocks write endpoints."""

from __future__ import annotations

from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..audit import write_audit
from ..availability import ACTIVE_BOOKING_STATUSES, _hold_is_alive, composition_maps
from ..config import VN_TZ
from ..db import get_db, serialized_write
from ..deps import (
    get_facility_or_404,
    get_trace_id,
    require_facility_access,
    require_super_admin,
)
from ..errors import ApiError, success
from ..models import Booking, BookingSlot, Court, CourtBlock, CourtComposition, Facility
from ..schemas import (
    CourtBlockCreate,
    CourtCreate,
    CourtUpdate,
    FacilityCreate,
    FacilityUpdate,
)
from ..security import CurrentUser, enforce_facility_scope, get_current_user, require_roles
from ..timeutil import combine, hhmm_to_minutes, iso, now_naive

router = APIRouter(prefix="/api/v1", tags=["Group 2 - Facilities & Courts"])


def _normalize_amenities(value: str | list[str] | None) -> str | None:
    if value is None:
        return None
    if isinstance(value, list):
        cleaned = [item.strip() for item in value if isinstance(item, str) and item.strip()]
        return ", ".join(cleaned) if cleaned else None
    cleaned_str = value.strip()
    return cleaned_str or None


def _to_naive_vn(dt: datetime) -> datetime:
    if dt.tzinfo is not None:
        return dt.astimezone(VN_TZ).replace(tzinfo=None)
    return dt


def _facility_payload(facility: Facility) -> dict:
    return {
        "facility_id": facility.id,
        "name": facility.name,
        "address": facility.address,
        "open_time": facility.open_time,
        "close_time": facility.close_time,
        "slot_step_minutes": facility.slot_step_minutes,
        "deposit_rate": round(facility.deposit_rate_bps / 10_000, 4),
        "deposit_rate_bps": facility.deposit_rate_bps,
        "timezone": facility.timezone,
        "amenities": facility.amenities,
        "status": facility.status,
        "created_at": iso(facility.created_at),
    }


def _court_payload(db: Session, court: Court) -> dict:
    child_ids = list(
        db.scalars(
            select(CourtComposition.child_court_id)
            .where(CourtComposition.parent_court_id == court.id)
            .order_by(CourtComposition.child_court_id)
        ).all()
    )
    parent_ids = list(
        db.scalars(
            select(CourtComposition.parent_court_id)
            .where(CourtComposition.child_court_id == court.id)
            .order_by(CourtComposition.parent_court_id)
        ).all()
    )
    payload: dict = {
        "court_id": court.id,
        "facility_id": court.facility_id,
        "name": court.name,
        "sport_type": court.sport_type,
        "is_composite": court.is_composite,
        "status": court.status,
    }
    if court.is_composite or child_ids:
        payload["child_court_ids"] = child_ids
    if parent_ids:
        payload["parent_court_ids"] = parent_ids
    return payload


def _block_payload(block: CourtBlock, facility_id: int, court_name: str | None = None) -> dict:
    payload = {
        "block_id": block.id,
        "court_id": block.court_id,
        "facility_id": facility_id,
        "start_at": iso(block.start_at),
        "end_at": iso(block.end_at),
        "reason": block.reason,
        "created_by": block.created_by,
        "created_at": iso(block.created_at),
    }
    if court_name is not None:
        payload["court_name"] = court_name
    return payload


def _get_court_or_404(db: Session, court_id: int) -> Court:
    court = db.get(Court, court_id)
    if court is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy sân id={court_id}.")
    return court


def _validate_child_courts(
    db: Session,
    facility_id: int,
    child_court_ids: list[int],
    *,
    self_court_id: int | None = None,
) -> list[int]:
    unique_ids = list(dict.fromkeys(child_court_ids))
    if self_court_id is not None and self_court_id in unique_ids:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "Sân ghép không thể chứa chính nó làm sân con.",
            [{"field": "child_court_ids", "invalid_court_id": self_court_id}],
        )
    if not unique_ids:
        return []

    found = db.scalars(select(Court).where(Court.id.in_(unique_ids))).all()
    found_map = {c.id: c for c in found}
    missing = [cid for cid in unique_ids if cid not in found_map]
    if missing:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "Một hoặc nhiều sân con không tồn tại.",
            [{"field": "child_court_ids", "missing_court_ids": missing}],
        )

    wrong_facility = [cid for cid in unique_ids if found_map[cid].facility_id != facility_id]
    if wrong_facility:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "Tất cả sân con phải thuộc cùng cơ sở với sân ghép.",
            [
                {
                    "field": "child_court_ids",
                    "facility_id": facility_id,
                    "invalid_court_ids": wrong_facility,
                }
            ],
        )
    return unique_ids


# --------------------------------------------------------------------------- 1. Create Facility
@router.post("/facilities", status_code=201, summary="Tạo mới cơ sở thể thao (SUPER_ADMIN/ADMIN)")
def create_facility(
    payload: FacilityCreate,
    request: Request,
    user: CurrentUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    facility = Facility(
        name=payload.name.strip(),
        address=payload.address.strip(),
        open_time=payload.open_time,
        close_time=payload.close_time,
        slot_step_minutes=payload.slot_step_minutes,
        deposit_rate_bps=int(round(payload.deposit_rate * 10_000)),
        timezone=payload.timezone.strip(),
        amenities=_normalize_amenities(payload.amenities),
        status=payload.status,
    )
    db.add(facility)
    db.flush()

    after = _facility_payload(facility)
    write_audit(
        db,
        actor_id=user.id,
        actor_role=user.role,
        action="CREATE_FACILITY",
        entity_type="FACILITY",
        entity_id=facility.id,
        facility_id=facility.id,
        before=None,
        after=after,
        request=request,
    )
    db.commit()
    return success(after, get_trace_id(request))


# --------------------------------------------------------------------------- 2. Update Facility
@router.patch("/facilities/{facility_id}", summary="Cập nhật thông tin cơ sở")
def update_facility(
    facility_id: int,
    payload: FacilityUpdate,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_facility_access(user, facility_id, db=db)
    facility = get_facility_or_404(db, facility_id)

    before = _facility_payload(facility)

    next_open = payload.open_time if payload.open_time is not None else facility.open_time
    next_close = payload.close_time if payload.close_time is not None else facility.close_time
    if next_close <= next_open:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "close_time phải lớn hơn open_time.",
            [{"field": "close_time", "open_time": next_open, "close_time": next_close}],
        )

    fields_set = payload.model_fields_set
    if "name" in fields_set and payload.name is not None:
        facility.name = payload.name.strip()
    if "address" in fields_set and payload.address is not None:
        facility.address = payload.address.strip()
    if "open_time" in fields_set and payload.open_time is not None:
        facility.open_time = payload.open_time
    if "close_time" in fields_set and payload.close_time is not None:
        facility.close_time = payload.close_time
    if "slot_step_minutes" in fields_set and payload.slot_step_minutes is not None:
        facility.slot_step_minutes = payload.slot_step_minutes
    if "deposit_rate" in fields_set and payload.deposit_rate is not None:
        facility.deposit_rate_bps = int(round(payload.deposit_rate * 10_000))
    if "timezone" in fields_set and payload.timezone is not None:
        facility.timezone = payload.timezone.strip()
    if "amenities" in fields_set:
        facility.amenities = _normalize_amenities(payload.amenities)
    if "status" in fields_set and payload.status is not None:
        facility.status = payload.status

    db.flush()
    after = _facility_payload(facility)
    write_audit(
        db,
        actor_id=user.id,
        actor_role=user.role,
        action="UPDATE_FACILITY",
        entity_type="FACILITY",
        entity_id=facility.id,
        facility_id=facility.id,
        before=before,
        after=after,
        request=request,
    )
    db.commit()
    return success(after, get_trace_id(request))


# --------------------------------------------------------------------------- 3. Create Court
@router.post("/facilities/{facility_id}/courts", status_code=201, summary="Tạo sân mới (hỗ trợ sân ghép)")
def create_court(
    facility_id: int,
    payload: CourtCreate,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_facility_access(user, facility_id, db=db)
    get_facility_or_404(db, facility_id)

    child_ids: list[int] = []
    if payload.is_composite:
        child_ids = _validate_child_courts(db, facility_id, payload.child_court_ids)
        if not child_ids:
            raise ApiError(
                422,
                "VALIDATION_ERROR",
                "Sân ghép (is_composite=true) phải có ít nhất một sân con hợp lệ.",
                [{"field": "child_court_ids"}],
            )
    elif payload.child_court_ids:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "Chỉ sân ghép (is_composite=true) mới được khai báo child_court_ids.",
            [{"field": "child_court_ids"}],
        )

    court = Court(
        facility_id=facility_id,
        name=payload.name.strip(),
        sport_type=payload.sport_type,
        is_composite=payload.is_composite,
        status=payload.status,
    )
    db.add(court)
    db.flush()

    for child_id in child_ids:
        db.add(CourtComposition(parent_court_id=court.id, child_court_id=child_id))
    db.flush()

    after = _court_payload(db, court)
    write_audit(
        db,
        actor_id=user.id,
        actor_role=user.role,
        action="CREATE_COURT",
        entity_type="COURT",
        entity_id=court.id,
        facility_id=facility_id,
        before=None,
        after=after,
        request=request,
    )
    db.commit()
    return success(after, get_trace_id(request))


# --------------------------------------------------------------------------- 4. Update Court
@router.patch("/courts/{court_id}", summary="Cập nhật thông tin sân, trạng thái và cấu hình sân ghép")
def update_court(
    court_id: int,
    payload: CourtUpdate,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    court = _get_court_or_404(db, court_id)
    require_facility_access(user, court.facility_id, db=db)

    before = _court_payload(db, court)
    fields_set = payload.model_fields_set
    next_is_composite = payload.is_composite if payload.is_composite is not None else court.is_composite

    validated_children: list[int] | None = None
    if "child_court_ids" in fields_set and payload.child_court_ids is not None:
        if not next_is_composite and len(payload.child_court_ids) > 0:
            raise ApiError(
                422,
                "VALIDATION_ERROR",
                "Không thể gán child_court_ids khi is_composite=false.",
                [{"field": "child_court_ids"}],
            )
        validated_children = _validate_child_courts(
            db,
            court.facility_id,
            payload.child_court_ids,
            self_court_id=court.id,
        )

    if "name" in fields_set and payload.name is not None:
        court.name = payload.name.strip()
    if "sport_type" in fields_set and payload.sport_type is not None:
        court.sport_type = payload.sport_type
    if "is_composite" in fields_set and payload.is_composite is not None:
        court.is_composite = payload.is_composite
    if "status" in fields_set and payload.status is not None:
        court.status = payload.status

    if not court.is_composite:
        db.execute(delete(CourtComposition).where(CourtComposition.parent_court_id == court.id))
    elif validated_children is not None:
        db.execute(delete(CourtComposition).where(CourtComposition.parent_court_id == court.id))
        db.flush()
        for child_id in validated_children:
            db.add(CourtComposition(parent_court_id=court.id, child_court_id=child_id))

    db.flush()
    after = _court_payload(db, court)
    write_audit(
        db,
        actor_id=user.id,
        actor_role=user.role,
        action="UPDATE_COURT",
        entity_type="COURT",
        entity_id=court.id,
        facility_id=court.facility_id,
        before=before,
        after=after,
        request=request,
    )
    db.commit()
    return success(after, get_trace_id(request))


# --------------------------------------------------------------------------- 5a. List Court Blocks
@router.get("/facilities/{facility_id}/court-blocks", summary="Danh sách lịch khóa sân (bảo trì/sự kiện) theo cơ sở")
def list_court_blocks(
    facility_id: int,
    request: Request,
    court_id: int | None = Query(default=None, description="Lọc theo sân cụ thể"),
    date_from: date | None = Query(default=None, description="Lọc từ ngày (YYYY-MM-DD)"),
    date_to: date | None = Query(default=None, description="Lọc đến ngày (YYYY-MM-DD)"),
    user: CurrentUser = Depends(require_roles("STAFF", "MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    get_facility_or_404(db, facility_id)
    enforce_facility_scope(user, facility_id, db=db)

    stmt = (
        select(CourtBlock, Court)
        .join(Court, Court.id == CourtBlock.court_id)
        .where(Court.facility_id == facility_id)
    )
    if court_id is not None:
        stmt = stmt.where(CourtBlock.court_id == court_id)
    if date_from is not None:
        stmt = stmt.where(CourtBlock.end_at > combine(date_from, 0))
    if date_to is not None:
        stmt = stmt.where(CourtBlock.start_at < combine(date_to + timedelta(days=1), 0))

    rows = db.execute(stmt.order_by(CourtBlock.start_at.desc(), CourtBlock.id.desc())).all()
    data = [_block_payload(block, facility_id, court_name=court.name) for block, court in rows]
    return success(data, get_trace_id(request))


# --------------------------------------------------------------------------- 5. Create Court Block
@router.post("/courts/{court_id}/blocks", status_code=201, summary="Tạo lịch khóa sân (bảo trì/sự kiện)")
def create_court_block(
    court_id: int,
    payload: CourtBlockCreate,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    with serialized_write():
        court = _get_court_or_404(db, court_id)
        require_facility_access(user, court.facility_id, db=db)

        block_start = _to_naive_vn(payload.start_at)
        block_end = _to_naive_vn(payload.end_at)
        if block_end <= block_start:
            raise ApiError(
                422,
                "VALIDATION_ERROR",
                "end_at phải lớn hơn start_at.",
                [{"field": "end_at"}],
            )

        children, parents = composition_maps(db)
        child_set = set(children.get(court.id, []))
        parent_set = set(parents.get(court.id, []))
        check_ids = {court.id} | child_set | parent_set

        now = now_naive()
        rows = db.execute(
            select(BookingSlot, Booking)
            .join(Booking, Booking.id == BookingSlot.booking_id)
            .where(
                BookingSlot.court_id.in_(check_ids),
                BookingSlot.booking_date >= block_start.date(),
                BookingSlot.booking_date <= block_end.date(),
                Booking.booking_status.in_(ACTIVE_BOOKING_STATUSES),
            )
        ).all()

        conflicts: list[dict] = []
        for slot, booking in rows:
            if not _hold_is_alive(booking.booking_status, booking.hold_expires_at, now):
                continue
            slot_start = combine(slot.booking_date, hhmm_to_minutes(slot.start_time))
            slot_end = combine(slot.booking_date, hhmm_to_minutes(slot.end_time))
            if slot_start < block_end and slot_end > block_start:
                relation = (
                    "DIRECT"
                    if slot.court_id == court.id
                    else ("CHILD_COURT" if slot.court_id in child_set else "PARENT_COURT")
                )
                conflicts.append(
                    {
                        "court_id": court.id,
                        "conflict_court_id": slot.court_id,
                        "relation": relation,
                        "booking_id": booking.id,
                        "booking_code": booking.booking_code,
                        "booking_status": booking.booking_status,
                        "date": slot.booking_date.isoformat(),
                        "start_time": slot.start_time,
                        "end_time": slot.end_time,
                    }
                )

        if conflicts:
            raise ApiError(
                409,
                "BOOKING_CONFLICT",
                "Không thể khóa sân vì khung giờ trùng với đơn đặt sân đang hoạt động trên sân này hoặc sân ghép liên quan.",
                conflicts,
            )

        block = CourtBlock(
            court_id=court.id,
            start_at=block_start,
            end_at=block_end,
            reason=payload.reason.strip(),
            created_by=user.id,
        )
        db.add(block)
        db.flush()

        after = _block_payload(block, court.facility_id)
        write_audit(
            db,
            actor_id=user.id,
            actor_role=user.role,
            action="CREATE_COURT_BLOCK",
            entity_type="COURT_BLOCK",
            entity_id=block.id,
            facility_id=court.facility_id,
            before=None,
            after=after,
            request=request,
        )
        db.commit()
    return success(after, get_trace_id(request))


# --------------------------------------------------------------------------- 6. Delete Court Block
@router.delete("/court-blocks/{block_id}", summary="Hủy lịch khóa sân")
def delete_court_block(
    block_id: int,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    with serialized_write():
        block = db.get(CourtBlock, block_id)
        if block is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy lịch khóa sân id={block_id}.")

        court = _get_court_or_404(db, block.court_id)
        require_facility_access(user, court.facility_id, db=db)

        before = _block_payload(block, court.facility_id)
        db.delete(block)
        write_audit(
            db,
            actor_id=user.id,
            actor_role=user.role,
            action="DELETE_COURT_BLOCK",
            entity_type="COURT_BLOCK",
            entity_id=block_id,
            facility_id=court.facility_id,
            before=before,
            after=None,
            request=request,
        )
        db.commit()
    return success({"block_id": block_id, "deleted": True}, get_trace_id(request))

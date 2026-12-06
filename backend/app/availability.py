"""Tra cứu lịch trống & kiểm tra xung đột slot (kể cả sân ghép hai chiều)."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from .errors import ApiError
from .models import Booking, BookingSlot, Court, CourtBlock, CourtComposition, PricingRule
from .pricing import _pick_rule, _round_div
from .schemas import BookingItemIn
from .timeutil import (
    combine,
    day_type,
    hhmm_to_minutes,
    minutes_to_hhmm,
    now_naive,
    ranges_overlap,
)

ACTIVE_BOOKING_STATUSES = ("HOLDING", "CONFIRMED", "CHECKED_IN")


def _hold_is_alive(booking_status: str, hold_expires_at: datetime | None, now: datetime) -> bool:
    if booking_status != "HOLDING":
        return True
    return hold_expires_at is not None and hold_expires_at > now


def composition_maps(db: Session) -> tuple[dict[int, list[int]], dict[int, list[int]]]:
    """(children theo sân cha, parents theo sân con)."""
    children: dict[int, list[int]] = defaultdict(list)
    parents: dict[int, list[int]] = defaultdict(list)
    for comp in db.scalars(select(CourtComposition)).all():
        children[comp.parent_court_id].append(comp.child_court_id)
        parents[comp.child_court_id].append(comp.parent_court_id)
    return children, parents


def _related_court_ids(court: Court, children: dict[int, list[int]], parents: dict[int, list[int]]) -> set[int]:
    related: set[int] = set()
    if court.is_composite:
        related.update(children.get(court.id, []))
    related.update(parents.get(court.id, []))
    return related


def collect_conflicts(
    db: Session, items: list[BookingItemIn], exclude_booking_id: int | None = None
) -> list[dict]:
    """Trả về mọi xung đột (đơn đang giữ/đã đặt, lịch khóa, sân cha/con) cho danh sách item."""
    now = now_naive()
    children, parents = composition_maps(db)
    conflicts: list[dict] = []
    for item in items:
        court = db.get(Court, item.court_id)
        if court is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy sân id={item.court_id}.")
        if court.status != "ACTIVE":
            raise ApiError(409, "COURT_UNDER_MAINTENANCE", f"Sân {court.name} đang bảo trì/ngừng khai thác.")
        start_min = hhmm_to_minutes(item.start_time)
        end_min = hhmm_to_minutes(item.end_time)
        related = _related_court_ids(court, children, parents)
        check_ids = {court.id} | related

        slots = db.execute(
            select(BookingSlot, Booking)
            .join(Booking, Booking.id == BookingSlot.booking_id)
            .where(
                BookingSlot.court_id.in_(check_ids),
                BookingSlot.booking_date == item.date,
                Booking.booking_status.in_(ACTIVE_BOOKING_STATUSES),
                BookingSlot.start_time < item.end_time,
                BookingSlot.end_time > item.start_time,
            )
        ).all()
        for slot, booking in slots:
            if exclude_booking_id is not None and booking.id == exclude_booking_id:
                continue
            if not _hold_is_alive(booking.booking_status, booking.hold_expires_at, now):
                continue
            is_direct = slot.court_id == court.id
            conflicts.append(
                {
                    "court_id": court.id,
                    "conflict_court_id": slot.court_id,
                    "date": item.date.isoformat(),
                    "start_time": item.start_time,
                    "end_time": item.end_time,
                    "overlap_start": max(slot.start_time, item.start_time),
                    "overlap_end": min(slot.end_time, item.end_time),
                    "reason": "SLOT_ALREADY_BOOKED" if is_direct else "COMPOSITE_COURT_CONFLICT",
                    "booking_id": booking.id,
                    "booking_status": booking.booking_status,
                }
            )

        day_start = combine(item.date, 0)
        day_end = combine(item.date, 24 * 60)
        blocks = db.scalars(
            select(CourtBlock).where(
                CourtBlock.court_id.in_(check_ids),
                CourtBlock.start_at < day_end,
                CourtBlock.end_at > day_start,
            )
        ).all()
        slot_start_dt = combine(item.date, start_min)
        slot_end_dt = combine(item.date, end_min)
        for block in blocks:
            if block.start_at < slot_end_dt and block.end_at > slot_start_dt:
                conflicts.append(
                    {
                        "court_id": court.id,
                        "conflict_court_id": block.court_id,
                        "date": item.date.isoformat(),
                        "start_time": item.start_time,
                        "end_time": item.end_time,
                        "reason": "COURT_UNDER_MAINTENANCE",
                        "block_id": block.id,
                        "block_reason": block.reason,
                    }
                )
    return conflicts


def raise_if_conflicts(
    db: Session, items: list[BookingItemIn], exclude_booking_id: int | None = None
) -> None:
    conflicts = collect_conflicts(db, items, exclude_booking_id=exclude_booking_id)
    if not conflicts:
        return
    priority = {"SLOT_ALREADY_BOOKED": 0, "COMPOSITE_COURT_CONFLICT": 1, "COURT_UNDER_MAINTENANCE": 2}
    conflicts.sort(key=lambda c: priority.get(c["reason"], 9))
    first = conflicts[0]
    if first["reason"] == "COURT_UNDER_MAINTENANCE":
        raise ApiError(
            409,
            "COURT_UNDER_MAINTENANCE",
            "Khung giờ nằm trong lịch bảo trì/sự kiện của sân.",
            conflicts,
        )
    if first["reason"] == "COMPOSITE_COURT_CONFLICT":
        raise ApiError(
            409,
            "COMPOSITE_COURT_CONFLICT",
            "Sân con hoặc sân ghép cha đang có lịch trùng.",
            conflicts,
        )
    raise ApiError(
        409,
        "SLOT_ALREADY_BOOKED",
        "Khung giờ vừa bị người khác giữ chỗ hoặc đặt trước.",
        conflicts,
    )


def _load_day_state(db: Session, facility_id: int, on_date: date, now: datetime):
    courts = db.scalars(
        select(Court).where(Court.facility_id == facility_id).order_by(Court.id)
    ).all()
    court_ids = [c.id for c in courts]
    children, parents = composition_maps(db)

    booked: dict[int, list[dict]] = defaultdict(list)
    rows = db.execute(
        select(BookingSlot, Booking)
        .join(Booking, Booking.id == BookingSlot.booking_id)
        .where(
            BookingSlot.court_id.in_(court_ids),
            BookingSlot.booking_date == on_date,
            Booking.booking_status.in_(ACTIVE_BOOKING_STATUSES),
        )
    ).all()
    for slot, booking in rows:
        if not _hold_is_alive(booking.booking_status, booking.hold_expires_at, now):
            continue
        booked[slot.court_id].append(
            {
                "start": hhmm_to_minutes(slot.start_time),
                "end": hhmm_to_minutes(slot.end_time),
                "status": "HOLDING" if booking.booking_status == "HOLDING" else "BOOKED",
                "booking_id": booking.id,
            }
        )

    day_start = combine(on_date, 0)
    day_end = combine(on_date, 24 * 60)
    blocks: dict[int, list[dict]] = defaultdict(list)
    for block in db.scalars(
        select(CourtBlock).where(
            CourtBlock.court_id.in_(court_ids),
            CourtBlock.start_at < day_end,
            CourtBlock.end_at > day_start,
        )
    ).all():
        local_start = block.start_at.replace(tzinfo=None) if block.start_at.tzinfo else block.start_at
        local_end = block.end_at.replace(tzinfo=None) if block.end_at.tzinfo else block.end_at
        start_min = max(0, int((local_start - day_start).total_seconds() // 60))
        end_min = min(24 * 60, int((local_end - day_start).total_seconds() // 60))
        blocks[block.court_id].append({"start": start_min, "end": end_min, "reason": block.reason})
    return courts, children, parents, booked, blocks


def _status_for_slot(
    court: Court,
    start_min: int,
    end_min: int,
    now: datetime,
    on_date: date,
    children: dict[int, list[int]],
    parents: dict[int, list[int]],
    booked: dict[int, list[dict]],
    blocks: dict[int, list[dict]],
) -> dict:
    def find(items: list[dict]) -> dict | None:
        for entry in items:
            if ranges_overlap(start_min, end_min, entry["start"], entry["end"]):
                return entry
        return None

    block = find(blocks.get(court.id, []))
    if block:
        return {"status": "MAINTENANCE", "reason": "COURT_BLOCK"}
    direct = find(booked.get(court.id, []))
    if direct:
        return {
            "status": "HOLDING" if direct["status"] == "HOLDING" else "BOOKED",
            "reason": "HOLD" if direct["status"] == "HOLDING" else "BOOKING",
        }
    for parent_id in parents.get(court.id, []):
        parent_block = find(blocks.get(parent_id, []))
        if parent_block:
            return {"status": "UNAVAILABLE", "reason": "PARENT_COURT_BLOCKED"}
        parent_booking = find(booked.get(parent_id, []))
        if parent_booking:
            return {"status": "UNAVAILABLE", "reason": "PARENT_COURT_BOOKED"}
    if court.is_composite:
        for child_id in children.get(court.id, []):
            child_block = find(blocks.get(child_id, []))
            if child_block:
                return {"status": "UNAVAILABLE", "reason": "CHILD_COURT_MAINTENANCE"}
            child_booking = find(booked.get(child_id, []))
            if child_booking:
                return {
                    "status": "UNAVAILABLE",
                    "reason": "CHILD_COURT_HOLDING" if child_booking["status"] == "HOLDING" else "CHILD_COURT_BOOKED",
                }
    if court.status != "ACTIVE":
        return {"status": "UNAVAILABLE", "reason": "COURT_INACTIVE"}
    slot_start_dt = combine(on_date, start_min)
    if slot_start_dt < now:
        return {"status": "PAST", "reason": "PAST"}
    return {"status": "AVAILABLE"}


def _compute_slot_price_from_rules(
    court: Court,
    rules: list[PricingRule],
    start_min: int,
    end_min: int,
) -> int | None:
    """Tính giá cho 1 slot trực tiếp trên RAM từ danh sách PricingRule đã nạp sẵn (tránh N+1 SQL)."""
    if court.status != "ACTIVE" or end_min <= start_min:
        return None

    boundaries = {start_min, end_min}
    for rule in rules:
        r_start = hhmm_to_minutes(rule.start_time)
        r_end = hhmm_to_minutes(rule.end_time)
        if start_min < r_start < end_min:
            boundaries.add(r_start)
        if start_min < r_end < end_min:
            boundaries.add(r_end)

    ordered = sorted(boundaries)
    total = 0
    for seg_start, seg_end in zip(ordered, ordered[1:]):
        rule = _pick_rule(rules, seg_start, seg_end)
        if rule is None:
            return None
        minutes = seg_end - seg_start
        subtotal = _round_div(rule.price_per_hour * minutes, 60)
        lighting = _round_div(rule.lighting_fee_per_hour * minutes, 60)
        total += subtotal + lighting
    return total


def build_availability(
    db: Session,
    facility,
    on_date: date,
    sport_type: str | None = None,
) -> dict:
    now = now_naive()
    courts, children, parents, booked, blocks = _load_day_state(db, facility.id, on_date, now)
    if sport_type:
        courts = [c for c in courts if c.sport_type == sport_type.upper()]

    # Batch-load all active pricing rules for this facility & day_type in 1 SQL query
    # instead of calling compute_price() per court x slot (which caused 300+ roundtrips on TiDB Cloud).
    all_rules = db.scalars(
        select(PricingRule).where(
            PricingRule.facility_id == facility.id,
            PricingRule.day_type == day_type(on_date),
            PricingRule.is_active.is_(True),
        )
    ).all()
    rules_by_sport: dict[str, list[PricingRule]] = defaultdict(list)
    for r in all_rules:
        rules_by_sport[r.sport_type].append(r)

    open_min = hhmm_to_minutes(facility.open_time)
    close_min = hhmm_to_minutes(facility.close_time)
    step = facility.slot_step_minutes or 30

    court_payload = []
    for court in courts:
        court_rules = sorted(
            (
                r
                for r in rules_by_sport.get(court.sport_type, [])
                if r.court_id is None or r.court_id == court.id
            ),
            key=lambda r: (r.court_id is not None, r.priority, r.id),
            reverse=True,
        )
        slots = []
        for start_min in range(open_min, close_min, step):
            end_min = start_min + step
            if end_min > close_min:
                break
            state = _status_for_slot(
                court, start_min, end_min, now, on_date, children, parents, booked, blocks
            )
            slot_price = _compute_slot_price_from_rules(court, court_rules, start_min, end_min)
            slot = {
                "start_time": minutes_to_hhmm(start_min),
                "end_time": minutes_to_hhmm(end_min),
                "status": state["status"],
                "price": slot_price,
            }
            if state.get("reason"):
                slot["reason"] = state["reason"]
            slots.append(slot)

        node = {
            "court_id": court.id,
            "name": court.name,
            "sport_type": court.sport_type,
            "is_composite": court.is_composite,
            "status": court.status,
            "slots": slots,
        }
        if court.is_composite:
            node["child_court_ids"] = children.get(court.id, [])
        if court.id in parents:
            node["parent_court_ids"] = parents[court.id]
        court_payload.append(node)

    return {
        "facility_id": facility.id,
        "facility_name": facility.name,
        "date": on_date.isoformat(),
        "slot_step_minutes": step,
        "courts": court_payload,
    }

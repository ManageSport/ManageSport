"""Nhóm 2-3 (mock read-only): cơ sở, sân, bảng giá phục vụ tra cứu Nhóm 4-7."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import API_PREFIX
from ..db import get_db
from ..deps import get_facility_or_404, get_trace_id
from ..errors import success
from ..models import Court, CourtComposition, Facility, PricingRule
from ..serializers import court_name

router = APIRouter(prefix=f"{API_PREFIX}", tags=["Nhóm 2-3 · Dữ liệu nền (mock)"])


@router.get("/facilities", summary="Danh sách cơ sở (mock Nhóm 2)")
def list_facilities(request: Request, db: Session = Depends(get_db)):
    facilities = db.scalars(select(Facility).where(Facility.status == "ACTIVE").order_by(Facility.id)).all()
    return success(
        [
            {
                "facility_id": f.id,
                "name": f.name,
                "address": f.address,
                "open_time": f.open_time,
                "close_time": f.close_time,
                "slot_step_minutes": f.slot_step_minutes,
                "deposit_rate": round(f.deposit_rate_bps / 10_000, 4),
                "amenities": f.amenities,
            }
            for f in facilities
        ],
        get_trace_id(request),
    )


@router.get("/facilities/{facility_id}", summary="Chi tiết cơ sở (mock Nhóm 2)")
def facility_detail(facility_id: int, request: Request, db: Session = Depends(get_db)):
    facility = get_facility_or_404(db, facility_id)
    return success(
        {
            "facility_id": facility.id,
            "name": facility.name,
            "address": facility.address,
            "open_time": facility.open_time,
            "close_time": facility.close_time,
            "slot_step_minutes": facility.slot_step_minutes,
            "deposit_rate": round(facility.deposit_rate_bps / 10_000, 4),
            "timezone": facility.timezone,
            "amenities": facility.amenities,
        },
        get_trace_id(request),
    )


@router.get("/facilities/{facility_id}/courts", summary="Danh sách sân + quan hệ sân ghép (mock Nhóm 2)")
def list_courts(facility_id: int, request: Request, db: Session = Depends(get_db)):
    get_facility_or_404(db, facility_id)
    courts = db.scalars(select(Court).where(Court.facility_id == facility_id).order_by(Court.id)).all()
    compositions = db.scalars(select(CourtComposition)).all()
    children: dict[int, list[int]] = {}
    parents: dict[int, list[int]] = {}
    for comp in compositions:
        children.setdefault(comp.parent_court_id, []).append(comp.child_court_id)
        parents.setdefault(comp.child_court_id, []).append(comp.parent_court_id)
    payload = []
    for court in courts:
        item = {
            "court_id": court.id,
            "name": court.name,
            "sport_type": court.sport_type,
            "is_composite": court.is_composite,
            "status": court.status,
        }
        if court.is_composite:
            item["child_court_ids"] = children.get(court.id, [])
        if court.id in parents:
            item["parent_court_ids"] = parents[court.id]
        payload.append(item)
    return success(payload, get_trace_id(request))


@router.get("/facilities/{facility_id}/pricing-rules", summary="Bảng giá công khai (mock Nhóm 3)")
def pricing_rules(facility_id: int, request: Request, db: Session = Depends(get_db)):
    get_facility_or_404(db, facility_id)
    rules = db.scalars(
        select(PricingRule)
        .where(PricingRule.facility_id == facility_id, PricingRule.is_active.is_(True))
        .order_by(PricingRule.sport_type, PricingRule.day_type, PricingRule.start_time, PricingRule.id)
    ).all()
    cache: dict[int, str] = {}
    return success(
        [
            {
                "rule_id": r.id,
                "name": r.name,
                "sport_type": r.sport_type,
                "court_id": r.court_id,
                "court_name": court_name(db, r.court_id, cache) if r.court_id else None,
                "day_type": r.day_type,
                "start_time": r.start_time,
                "end_time": r.end_time,
                "price_per_hour": r.price_per_hour,
                "lighting_fee_per_hour": r.lighting_fee_per_hour,
                "priority": r.priority,
            }
            for r in rules
        ],
        get_trace_id(request),
    )

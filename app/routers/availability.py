"""Nhóm 4 · Endpoint 1: tra cứu lịch trống (tự suy diễn sân ghép)."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ..availability import build_availability
from ..config import API_PREFIX
from ..db import get_db
from ..deps import get_facility_or_404, get_trace_id
from ..errors import success

router = APIRouter(prefix=f"{API_PREFIX}", tags=["Nhóm 4 · Availability"])


@router.get(
    "/facilities/{facility_id}/availability",
    summary="Tra cứu slot trống/đã đặt/đang giữ/bảo trì theo ngày và môn",
)
def availability(
    facility_id: int,
    request: Request,
    date: date = Query(..., description="Ngày cần tra cứu (YYYY-MM-DD)"),
    sport_type: str | None = Query(default=None, description="FOOTBALL/BADMINTON/PICKLEBALL/TENNIS"),
    db: Session = Depends(get_db),
):
    facility = get_facility_or_404(db, facility_id)
    result = build_availability(db, facility, date, sport_type)
    return success(result, get_trace_id(request))

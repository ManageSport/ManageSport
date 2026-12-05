"""Động cơ tính giá: tách đoạn theo khung giờ, phụ phí đèn, voucher, tiền cọc."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .errors import ApiError
from .models import Court, Facility, PricingRule, Voucher
from .schemas import BookingItemIn
from .timeutil import day_type, hhmm_to_minutes, minutes_to_hhmm, now_naive


def _round_div(value: int, divisor: int) -> int:
    """Chia làm tròn half-up cho số nguyên (tránh sai số float)."""
    return (value + divisor // 2) // divisor


@dataclass
class PriceBreakdown:
    segments: list[dict] = field(default_factory=list)
    item_totals: list[dict] = field(default_factory=list)
    court_subtotal: int = 0
    discount_amount: int = 0
    grand_total: int = 0
    deposit_rate: float = 0.3
    deposit_required: int = 0
    voucher_code: str | None = None


def _candidate_rules(db: Session, facility_id: int, sport_type: str, court_id: int, on_date: date) -> list[PricingRule]:
    rules = db.scalars(
        select(PricingRule).where(
            PricingRule.facility_id == facility_id,
            PricingRule.sport_type == sport_type,
            PricingRule.day_type == day_type(on_date),
            PricingRule.is_active.is_(True),
            or_(PricingRule.court_id.is_(None), PricingRule.court_id == court_id),
        )
    ).all()
    # Ưu tiên: rule theo sân > rule chung, priority cao hơn, id tạo sau
    return sorted(
        rules,
        key=lambda r: (r.court_id is not None, r.priority, r.id),
        reverse=True,
    )


def _pick_rule(rules: list[PricingRule], start_min: int, end_min: int) -> PricingRule | None:
    for rule in rules:  # đã sắp xếp ưu tiên giảm dần
        r_start = hhmm_to_minutes(rule.start_time)
        r_end = hhmm_to_minutes(rule.end_time)
        if r_start <= start_min and end_min <= r_end:
            return rule
    return None


def get_voucher(db: Session, code: str | None, facility_id: int, subtotal: int) -> tuple[Voucher | None, int]:
    """Trả (voucher, số tiền giảm). Raise VOUCHER_NOT_APPLICABLE nếu không dùng được."""
    if not code:
        return None, 0
    voucher = db.scalar(select(Voucher).where(Voucher.code == code.strip().upper()))
    now = now_naive()
    reason: str | None = None
    if voucher is None or not voucher.is_active:
        reason = "Mã giảm giá không tồn tại hoặc đã bị vô hiệu hóa."
    elif voucher.facility_id is not None and voucher.facility_id != facility_id:
        reason = "Mã giảm giá không áp dụng cho cơ sở này."
    elif voucher.valid_from and now < voucher.valid_from:
        reason = "Mã giảm giá chưa tới thời gian sử dụng."
    elif voucher.valid_to and now > voucher.valid_to:
        reason = "Mã giảm giá đã hết hạn."
    elif voucher.usage_limit is not None and voucher.used_count >= voucher.usage_limit:
        reason = "Mã giảm giá đã hết lượt sử dụng."
    elif subtotal < voucher.min_order_value:
        reason = f"Đơn tối thiểu {voucher.min_order_value} VND mới áp dụng được mã."
    if reason:
        raise ApiError(422, "VOUCHER_NOT_APPLICABLE", reason, [{"voucher_code": code}])

    if voucher.discount_type == "PERCENT":
        discount = _round_div(subtotal * voucher.discount_value, 100)
        if voucher.max_discount:
            discount = min(discount, voucher.max_discount)
    else:
        discount = voucher.discount_value
    discount = max(0, min(discount, subtotal))
    return voucher, discount


def compute_price(
    db: Session,
    facility: Facility,
    items: list[BookingItemIn],
    *,
    voucher_code: str | None = None,
    deposit_rate: float | None = None,
) -> PriceBreakdown:
    result = PriceBreakdown()
    seen: set[tuple[int, str, str, str]] = set()

    for item in items:
        court = db.get(Court, item.court_id)
        if court is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy sân id={item.court_id}.")
        if court.facility_id != facility.id:
            raise ApiError(422, "COURT_NOT_IN_FACILITY", "Sân không thuộc cơ sở đang đặt.")
        if court.status != "ACTIVE":
            raise ApiError(409, "COURT_UNDER_MAINTENANCE", f"Sân {court.name} đang bảo trì/ngừng khai thác.")

        start_min = hhmm_to_minutes(item.start_time)
        end_min = hhmm_to_minutes(item.end_time)
        if end_min <= start_min:
            raise ApiError(422, "INVALID_TIME_RANGE", "Giờ kết thúc phải lớn hơn giờ bắt đầu.", [item.model_dump()])
        if start_min % facility.slot_step_minutes or end_min % facility.slot_step_minutes:
            raise ApiError(
                422,
                "INVALID_TIME_RANGE",
                f"Thời gian phải là bội số của {facility.slot_step_minutes} phút.",
                [item.model_dump()],
            )
        open_min = hhmm_to_minutes(facility.open_time)
        close_min = hhmm_to_minutes(facility.close_time)
        if start_min < open_min or end_min > close_min:
            raise ApiError(
                422,
                "INVALID_TIME_RANGE",
                f"Khung giờ phải nằm trong giờ mở cửa {facility.open_time} - {facility.close_time}.",
                [item.model_dump()],
            )

        duplicate_key = (item.court_id, item.date.isoformat(), item.start_time, item.end_time)
        if duplicate_key in seen:
            raise ApiError(422, "DUPLICATE_ITEM", "Cùng một sân/khung giờ bị gửi trùng trong yêu cầu.", [item.model_dump()])
        seen.add(duplicate_key)

        rules = _candidate_rules(db, court.facility_id, court.sport_type, court.id, item.date)
        boundaries = {start_min, end_min}
        for rule in rules:
            r_start = hhmm_to_minutes(rule.start_time)
            r_end = hhmm_to_minutes(rule.end_time)
            for point in (r_start, r_end):
                if start_min < point < end_min:
                    boundaries.add(point)
        ordered = sorted(boundaries)

        item_total = 0
        for seg_start, seg_end in zip(ordered, ordered[1:]):
            rule = _pick_rule(rules, seg_start, seg_end)
            if rule is None:
                raise ApiError(
                    422,
                    "PRICING_RULE_NOT_FOUND",
                    f"Chưa có bảng giá cho {court.name} khung {minutes_to_hhmm(seg_start)} - {minutes_to_hhmm(seg_end)}.",
                    [{"court_id": court.id, "date": item.date.isoformat()}],
                )
            minutes = seg_end - seg_start
            subtotal = _round_div(rule.price_per_hour * minutes, 60)
            lighting = _round_div(rule.lighting_fee_per_hour * minutes, 60)
            segment_total = subtotal + lighting
            item_total += segment_total
            result.segments.append(
                {
                    "court_id": court.id,
                    "court_name": court.name,
                    "date": item.date.isoformat(),
                    "segment": f"{minutes_to_hhmm(seg_start)} - {minutes_to_hhmm(seg_end)}",
                    "start_time": minutes_to_hhmm(seg_start),
                    "end_time": minutes_to_hhmm(seg_end),
                    "minutes": minutes,
                    "rule_name": rule.name,
                    "unit_price_per_hour": rule.price_per_hour,
                    "lighting_fee": lighting,
                    "subtotal": segment_total,
                }
            )
        result.item_totals.append(
            {
                "court_id": court.id,
                "court_name": court.name,
                "date": item.date.isoformat(),
                "start_time": item.start_time,
                "end_time": item.end_time,
                "total": item_total,
            }
        )
        result.court_subtotal += item_total

    voucher, discount = get_voucher(db, voucher_code, facility.id, result.court_subtotal)
    result.discount_amount = discount
    result.voucher_code = voucher.code if voucher else None
    result.grand_total = result.court_subtotal - discount
    rate_bps = facility.deposit_rate_bps if deposit_rate is None else int(round(deposit_rate * 10_000))
    result.deposit_rate = round(rate_bps / 10_000, 4)
    result.deposit_required = _round_div(result.grand_total * rate_bps, 10_000)
    return result

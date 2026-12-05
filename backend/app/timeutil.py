"""Tiện ích thời gian: mọi thời điểm nghiệp vụ dùng múi giờ Việt Nam +07:00."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta

from .config import VN_TZ


def now_vn() -> datetime:
    return datetime.now(tz=VN_TZ)


def now_naive() -> datetime:
    """Giờ Việt Nam dạng naive (dùng cho cột DateTime của SQLite)."""
    return now_vn().replace(tzinfo=None)


def today_vn() -> date:
    return now_vn().date()


def iso(dt: datetime | None) -> str | None:
    """ISO 8601 kèm offset +07:00, độ chính xác giây."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=VN_TZ)
    return dt.astimezone(VN_TZ).isoformat(timespec="seconds")


def parse_iso(value: str) -> datetime:
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=VN_TZ)
    return dt.astimezone(VN_TZ)


def parse_date(value: str) -> date:
    return date.fromisoformat(value)


def hhmm_to_minutes(value: str) -> int:
    hh, mm = value.split(":")
    hours, minutes = int(hh), int(mm)
    if not (0 <= hours <= 23 and 0 <= minutes <= 59):
        raise ValueError("invalid HH:MM")
    return hours * 60 + minutes


def minutes_to_hhmm(value: int) -> str:
    value = int(value)
    return f"{value // 60:02d}:{value % 60:02d}"


def combine(date_value: date, minutes: int) -> datetime:
    """Ghép ngày + phút thành datetime naive theo giờ Việt Nam (đồng bộ với cột SQLite)."""
    return datetime.combine(date_value, time(0, 0)) + timedelta(minutes=minutes)


def ranges_overlap(a_start: int, a_end: int, b_start: int, b_end: int) -> bool:
    return a_start < b_end and b_start < a_end


def day_type(date_value: date) -> str:
    """WEEKDAY (T2-T6) / WEEKEND (T7, CN). Ngày lễ được cấu hình qua bảng riêng (rút gọn)."""
    return "WEEKEND" if date_value.weekday() >= 5 else "WEEKDAY"


def paginate(page: int, limit: int, total: int) -> dict:
    total_pages = (total + limit - 1) // limit if limit else 0
    return {"page": page, "limit": limit, "total": total, "total_pages": total_pages}

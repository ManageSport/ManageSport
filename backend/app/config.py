"""Cấu hình chung cho API Nhóm 4-7."""

from __future__ import annotations

import os
from datetime import timezone, timedelta
from pathlib import Path
from urllib.parse import quote_plus

import certifi
from dotenv import load_dotenv

# Múi giờ Việt Nam +07:00 (không có DST)
VN_TZ = timezone(timedelta(hours=7))

APP_NAME = "Sports Venue Management API (Groups 4-7)"
APP_VERSION = "1.0.0"
API_PREFIX = "/api/v1"

BASE_DIR = Path(__file__).resolve().parents[1]

# Load backend/.env if present without overriding explicit process environment variables (e.g. pytest).
load_dotenv(BASE_DIR / ".env", override=False)

# Bí mật ký JWT / HMAC webhook. Trong môi trường thật phải lấy từ vault/ENV.
JWT_SECRET = os.getenv("SV_JWT_SECRET", "dev-jwt-secret-sports-venue-2026")
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_TTL_MINUTES = 30
REFRESH_TOKEN_TTL_DAYS = 14

WEBHOOK_SECRET = os.getenv("SV_WEBHOOK_SECRET", "dev-webhook-secret-sports-venue-2026")
WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS = 300

# Nghiệp vụ giữ chỗ / chống lạm dụng
HOLD_TTL_MINUTES = 10
MAX_ACTIVE_HOLDS_PER_CUSTOMER = 2

# Chính sách hủy / đổi lịch
CANCEL_FULL_REFUND_HOURS = 24
CANCEL_RESCHEDULE_WINDOW_HOURS = 6
RESCHEDULE_MAX_DAYS_AHEAD = 7
RESCHEDULE_LIMIT_IN_WINDOW = 1

# Đặt lịch định kỳ
RECURRING_MAX_SESSIONS = 60

DEFAULT_PAGE_LIMIT = 20
MAX_PAGE_LIMIT = 100

DB_HOST = os.getenv("DB_HOST", "").strip()
DB_PORT = int(os.getenv("DB_PORT", "4000") or "4000")
DB_USER = os.getenv("DB_USER", "").strip()
DB_PASSWORD = os.getenv("DB_PASSWORD", "")
DB_NAME = os.getenv("DB_NAME", "sports_venue_db").strip() or "sports_venue_db"
DB_SSL = os.getenv("DB_SSL", "true").strip().lower() in {"1", "true", "yes", "on"}
DB_SSL_CA = (os.getenv("DB_SSL_CA", "").strip() or certifi.where()) if DB_SSL else None


def _build_db_url() -> str:
    explicit_url = os.getenv("SV_DATABASE_URL", "").strip()
    if explicit_url:
        return explicit_url
    if DB_HOST:
        user_enc = quote_plus(DB_USER)
        pass_enc = quote_plus(DB_PASSWORD)
        return (
            f"mysql+pymysql://{user_enc}:{pass_enc}@{DB_HOST}:{DB_PORT}/{DB_NAME}"
            "?charset=utf8mb4"
        )
    return f"sqlite:///{(BASE_DIR / 'sports_venue.db').as_posix()}"


DB_URL = _build_db_url()

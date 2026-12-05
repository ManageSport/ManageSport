"""Cấu hình chung cho API Nhóm 4-7."""

from __future__ import annotations

import os
from datetime import timezone, timedelta
from pathlib import Path

# Múi giờ Việt Nam +07:00 (không có DST)
VN_TZ = timezone(timedelta(hours=7))

APP_NAME = "Sports Venue Management API (Groups 4-7)"
APP_VERSION = "1.0.0"
API_PREFIX = "/api/v1"

BASE_DIR = Path(__file__).resolve().parents[1]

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

DB_URL = os.getenv("SV_DATABASE_URL", f"sqlite:///{(BASE_DIR / 'sports_venue.db').as_posix()}")

"""FastAPI application cho Nhóm API 4-7 của hệ thống quản lý sân tập."""

from __future__ import annotations

import asyncio
import logging
import os
import secrets
import time
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import API_PREFIX, APP_NAME, APP_VERSION
from .db import init_db
from .errors import ApiError, api_error_handler, error_body, validation_error_handler
from .jobs import hold_expiry_loop, no_show_loop
from .routers import (
    auth,
    availability,
    bookings,
    group2_facilities,
    group3_pricing_vouchers,
    meta,
    payments,
    pos,
    reports,
)
from .seed import seed_if_empty
from .timeutil import iso, now_vn

logger = logging.getLogger("sports_venue")

API_DESCRIPTION = """
Bản triển khai **Nhóm API 4-7** theo đặc tả README.md (46 API / 7 phân hệ).

* **Nhóm 4 (10 API)**: tra cứu sân trống, tính giá, đặt sân, định kỳ, đổi/hủy, check-in/out.
* **Nhóm 5 (5 API)**: thanh toán, webhook HMAC-SHA256, hoàn cọc, đối soát.
* **Nhóm 6 (6 API)**: POS sản phẩm, dịch vụ trên đơn, hóa đơn.
* **Nhóm 7 (4 API)**: doanh thu, tỷ lệ lấp đầy, công nợ, audit log.

Dữ liệu nền Nhóm 1-3 (users/cơ sở/sân/bảng giá/voucher) được seed sẵn.
Đăng nhập mẫu: `POST /api/v1/auth/login` với `phone=0900000004`, `password=Password@123`.
"""


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    if os.getenv("SV_AUTO_SEED", "true") == "true":
        seed_if_empty()
    stop_event = asyncio.Event()
    tasks: list[asyncio.Task] = []
    if os.getenv("SV_DISABLE_JOBS", "false") != "true":
        tasks.append(asyncio.create_task(hold_expiry_loop(stop_event)))
        tasks.append(asyncio.create_task(no_show_loop(stop_event)))
    yield
    stop_event.set()
    for task in tasks:
        task.cancel()
    for task in tasks:
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(
    title=APP_NAME,
    version=APP_VERSION,
    description=API_DESCRIPTION,
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
)

DEFAULT_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]


def _resolve_cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "").strip()
    if not raw:
        return DEFAULT_CORS_ORIGINS
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return origins or DEFAULT_CORS_ORIGINS


app.add_middleware(
    CORSMiddleware,
    allow_origins=_resolve_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Trace-Id", "Idempotency-Replayed"],
)


@app.middleware("http")
async def trace_and_log(request: Request, call_next):
    trace_id = f"req_{secrets.token_hex(6)}"
    request.state.trace_id = trace_id
    started = time.perf_counter()
    response = await call_next(request)
    elapsed_ms = (time.perf_counter() - started) * 1000
    response.headers["X-Trace-Id"] = trace_id
    logger.info(
        "%s %s -> %s %.1fms trace=%s",
        request.method,
        request.url.path,
        response.status_code,
        elapsed_ms,
        trace_id,
    )
    return response


app.add_exception_handler(ApiError, api_error_handler)
app.add_exception_handler(RequestValidationError, validation_error_handler)


@app.exception_handler(Exception)
async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:  # pragma: no cover
    trace_id = getattr(request.state, "trace_id", "req_unknown")
    logger.exception("Unhandled error trace=%s: %s", trace_id, exc)
    return JSONResponse(
        status_code=500,
        content=error_body("INTERNAL_ERROR", "Hệ thống gặp lỗi ngoài dự kiến, vui lòng thử lại.", trace_id),
    )


for router in (
    auth.router,
    meta.router,
    group2_facilities.router,
    group3_pricing_vouchers.router,
    availability.router,
    bookings.router,
    payments.router,
    pos.router,
    reports.router,
):
    app.include_router(router)


@app.get("/health", tags=["Health"], summary="Health check")
def health():
    return {"status": "ok", "service": "sports-venue-api-groups-4-7", "time": iso(now_vn())}


@app.get("/", include_in_schema=False)
def root():
    return {
        "service": APP_NAME,
        "version": APP_VERSION,
        "docs": "/docs",
        "openapi": "/openapi.json",
        "api_prefix": API_PREFIX,
    }

"""Lỗi nghiệp vụ chuẩn hóa theo Error Catalog + response envelope."""

from __future__ import annotations

from typing import Any

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .timeutil import iso, now_vn


class ApiError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: list[dict[str, Any]] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or []


def error_body(code: str, message: str, trace_id: str, details: list[dict[str, Any]] | None = None) -> dict:
    return {
        "success": False,
        "error": {
            "code": code,
            "message": message,
            "details": details or [],
            "trace_id": trace_id,
        },
    }


def meta(trace_id: str) -> dict:
    return {"timestamp": iso(now_vn()), "trace_id": trace_id}


def success(data: Any, trace_id: str) -> dict:
    return {"success": True, "data": data, "meta": meta(trace_id)}


def paginated(data: Any, pagination: dict, trace_id: str) -> dict:
    return {"success": True, "data": data, "pagination": pagination, "meta": meta(trace_id)}


async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
    trace_id = getattr(request.state, "trace_id", "req_unknown")
    return JSONResponse(
        status_code=exc.status_code,
        content=error_body(exc.code, exc.message, trace_id, exc.details),
    )


async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    trace_id = getattr(request.state, "trace_id", "req_unknown")
    details = [
        {
            "field": ".".join(str(p) for p in err.get("loc", []) if p not in ("body", "query", "path")),
            "issue": err.get("msg", "invalid value"),
        }
        for err in exc.errors()
    ]
    return JSONResponse(
        status_code=422,
        content=error_body("VALIDATION_ERROR", "Dữ liệu yêu cầu không hợp lệ.", trace_id, details),
    )

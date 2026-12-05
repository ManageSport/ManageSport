"""Comprehensive Live E2E Verification against running FastAPI (:8000) + TiDB Cloud + Vite (:5173).

Covers:
  a. Frontend serving & CORS preflight
  b. Role 1 — Guest (public discovery + 401 guards)
  c. Role 2 — Customer (auth, refresh, cross-segment price preview, voucher 200/422,
              booking + idempotency replay, VietQR payment + poll, recurring SKIP_CONFLICTS,
              list & cancel bookings, 403 RBAC guards)
  d. Role 3 — Staff (walk-in booking, check-in, POS stock deduction in live TiDB Cloud,
              invoice court+POS lines, check-out, 403 RBAC & cross-branch guards)
  e. Role 4 — Branch Manager (court block 409 conflict, create/delete block, pricing rule CRUD,
              facility voucher CRUD, reports & audit logs, 403 RBAC guards)
  f. Role 5 — Super Admin (facility create/patch, global voucher create/delete, reports & audit
              verification of E2E actions, logout refresh-token revocation -> 401)
  g. Optional targeted cleanup of temporary E2E rows in TiDB Cloud + demo account re-verification.

Usage (from repo root):
    backend\\.venv\\Scripts\\python.exe backend\\scripts\\e2e_5roles_tidb.py
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
import uuid
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

DEMO_PASSWORD = "Password@123"
DEMO_ACCOUNTS = {
    "SUPER_ADMIN": ("0900000001", DEMO_PASSWORD, None),
    "BRANCH_MANAGER": ("0900000002", DEMO_PASSWORD, 1),
    "STAFF": ("0900000003", DEMO_PASSWORD, 1),
    "CUSTOMER": ("0900000004", DEMO_PASSWORD, None),
}


@dataclass
class CheckResult:
    section: str
    name: str
    passed: bool
    status_code: int | None
    detail: str


@dataclass
class E2ETracker:
    booking_ids: list[int] = field(default_factory=list)
    block_ids: list[int] = field(default_factory=list)
    pricing_rule_ids: list[int] = field(default_factory=list)
    voucher_ids: list[int] = field(default_factory=list)
    facility_ids: list[int] = field(default_factory=list)
    idempotency_keys: list[str] = field(default_factory=list)
    pos_stock_restores: list[tuple[int, int]] = field(default_factory=list)
    max_audit_id_before: int = 0
    max_revoked_id_before: int = 0


def _next_weekday(min_days_ahead: int = 21) -> date:
    d = date.today() + timedelta(days=min_days_ahead)
    while d.weekday() >= 5:  # Mon..Fri only
        d += timedelta(days=1)
    return d


def _capture_db_watermarks(tracker: E2ETracker) -> None:
    from sqlalchemy import func, select
    from app.db import SessionLocal
    from app.models import AuditLog, RevokedToken

    db = SessionLocal()
    try:
        tracker.max_audit_id_before = db.scalar(select(func.coalesce(func.max(AuditLog.id), 0))) or 0
        tracker.max_revoked_id_before = db.scalar(select(func.coalesce(func.max(RevokedToken.id), 0))) or 0
    finally:
        db.close()


def _cleanup_tidb(tracker: E2ETracker) -> dict[str, int]:
    """Surgically delete only rows created by this E2E run and restore POS stock."""
    from sqlalchemy import delete
    from app.db import SessionLocal
    from app.models import (
        AuditLog,
        Booking,
        BookingService,
        BookingSlot,
        CourtBlock,
        Facility,
        IdempotencyRecord,
        Payment,
        PosProduct,
        PricingRule,
        RevokedToken,
        Voucher,
    )

    counts: dict[str, int] = {}
    db = SessionLocal()
    try:
        if tracker.idempotency_keys:
            res = db.execute(delete(IdempotencyRecord).where(IdempotencyRecord.key.in_(tracker.idempotency_keys)))
            counts["idempotency_keys"] = res.rowcount or 0

        if tracker.booking_ids:
            res = db.execute(delete(Payment).where(Payment.booking_id.in_(tracker.booking_ids)))
            counts["payments"] = res.rowcount or 0
            res = db.execute(delete(BookingService).where(BookingService.booking_id.in_(tracker.booking_ids)))
            counts["booking_services"] = res.rowcount or 0
            res = db.execute(delete(BookingSlot).where(BookingSlot.booking_id.in_(tracker.booking_ids)))
            counts["booking_slots"] = res.rowcount or 0
            res = db.execute(delete(Booking).where(Booking.id.in_(tracker.booking_ids)))
            counts["bookings"] = res.rowcount or 0

        if tracker.block_ids:
            res = db.execute(delete(CourtBlock).where(CourtBlock.id.in_(tracker.block_ids)))
            counts["court_blocks"] = res.rowcount or 0

        if tracker.pricing_rule_ids:
            res = db.execute(delete(PricingRule).where(PricingRule.id.in_(tracker.pricing_rule_ids)))
            counts["pricing_rules"] = res.rowcount or 0

        if tracker.voucher_ids:
            res = db.execute(delete(Voucher).where(Voucher.id.in_(tracker.voucher_ids)))
            counts["vouchers"] = res.rowcount or 0

        # Remove E2E audit logs before deleting temp facilities (FK audit_logs.facility_id -> facilities.id)
        res = db.execute(delete(AuditLog).where(AuditLog.id > tracker.max_audit_id_before))
        counts["audit_logs"] = res.rowcount or 0

        res = db.execute(delete(RevokedToken).where(RevokedToken.id > tracker.max_revoked_id_before))
        counts["revoked_tokens"] = res.rowcount or 0

        if tracker.facility_ids:
            res = db.execute(delete(Facility).where(Facility.id.in_(tracker.facility_ids)))
            counts["facilities"] = res.rowcount or 0

        restored_products = 0
        for product_id, qty in tracker.pos_stock_restores:
            prod = db.get(PosProduct, product_id)
            if prod is not None:
                prod.stock_quantity += qty
                restored_products += 1
        counts["pos_stock_restored_products"] = restored_products

        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
    return counts


class E2ERunner:
    def __init__(self, api_base: str, fe_base: str) -> None:
        self.api_base = api_base.rstrip("/")
        self.fe_base = fe_base.rstrip("/")
        self.client = httpx.Client(timeout=30.0)
        self.results: list[CheckResult] = []
        self.tracker = E2ETracker()
        self.run_tag = uuid.uuid4().hex[:6].upper()

    def close(self) -> None:
        self.client.close()

    def record(self, section: str, name: str, passed: bool, status_code: int | None, detail: str) -> None:
        self.results.append(CheckResult(section, name, passed, status_code, detail))
        mark = "PASS" if passed else "FAIL"
        print(f"  [{mark}] ({section}) {name} | HTTP {status_code} | {detail}")
        if not passed:
            raise AssertionError(f"[{section}] {name} FAILED: HTTP {status_code} - {detail}")

    def api(self, method: str, path: str, **kwargs: Any) -> httpx.Response:
        return self.client.request(method, f"{self.api_base}{path}", **kwargs)

    @staticmethod
    def _auth_headers(token: str, extra: dict[str, str] | None = None) -> dict[str, str]:
        h = {"Authorization": f"Bearer {token}"}
        if extra:
            h.update(extra)
        return h

    def _new_idem_key(self) -> str:
        key = str(uuid.uuid4())
        self.tracker.idempotency_keys.append(key)
        return key

    def _login(self, phone: str, password: str) -> tuple[httpx.Response, dict[str, Any]]:
        r = self.api("POST", "/auth/login", json={"phone": phone, "password": password})
        data = r.json().get("data", {}) if r.headers.get("content-type", "").startswith("application/json") else {}
        return r, data

    def run_all(self) -> None:
        _capture_db_watermarks(self.tracker)

        future_weekday = _next_weekday(21)
        future_date = future_weekday.isoformat()
        # Use separate dates/times for Staff & Manager so zero unintended collisions
        staff_date = (_next_weekday(25)).isoformat()
        mgr_date = (_next_weekday(28)).isoformat()

        # ------------------------------------------------------------------
        # a. Frontend Serving & CORS Preflight
        # ------------------------------------------------------------------
        print("\n=== (a) Frontend Serving & CORS Preflight ===")
        r_fe = self.client.get(f"{self.fe_base}/")
        has_root = '<div id="root">' in r_fe.text
        fe_ok = r_fe.status_code == 200 and has_root
        self.record(
            "FE/CORS",
            "GET Vite / serves HTML with #root",
            fe_ok,
            r_fe.status_code,
            f"len={len(r_fe.text)}, has_root={has_root}",
        )

        r_opt = self.api(
            "OPTIONS",
            "/bookings",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization, idempotency-key, content-type",
            },
        )
        acao = r_opt.headers.get("access-control-allow-origin", "")
        acah = r_opt.headers.get("access-control-allow-headers", "").lower()
        cors_ok = (
            r_opt.status_code == 200
            and acao == "http://localhost:5173"
            and "authorization" in acah
            and "idempotency-key" in acah
        )
        self.record(
            "FE/CORS",
            "OPTIONS /bookings CORS preflight",
            cors_ok,
            r_opt.status_code,
            f"ACAO={acao!r}, ACAH={acah!r}",
        )

        # ------------------------------------------------------------------
        # b. Role 1 — Guest
        # ------------------------------------------------------------------
        print("\n=== (b) Role 1 — Guest ===")
        for label, path in [
            ("GET /facilities", "/facilities"),
            ("GET /facilities/1/courts", "/facilities/1/courts"),
            ("GET /facilities/1/pricing-rules", "/facilities/1/pricing-rules"),
            ("GET /facilities/1/availability", f"/facilities/1/availability?date={future_date}"),
        ]:
            r = self.api("GET", path)
            ok = r.status_code == 200 and r.json().get("success") is True
            self.record("Guest", label, ok, r.status_code, f"success={r.json().get('success') if r.status_code == 200 else r.text[:120]}")

        for label, method, path, body, extra_headers in [
            ("GET /users/me without token -> 401", "GET", "/users/me", None, None),
            ("GET /bookings without token -> 401", "GET", "/bookings", None, None),
            (
                "POST /bookings without token -> 401",
                "POST",
                "/bookings",
                {"facility_id": 1, "items": [{"court_id": 1, "date": future_date, "start_time": "08:00", "end_time": "09:00"}]},
                {"Idempotency-Key": str(uuid.uuid4())},
            ),
        ]:
            kwargs: dict[str, Any] = {}
            if body is not None:
                kwargs["json"] = body
            if extra_headers is not None:
                kwargs["headers"] = extra_headers
            r = self.api(method, path, **kwargs)
            self.record("Guest", label, r.status_code == 401, r.status_code, r.text[:120])

        # ------------------------------------------------------------------
        # c. Role 2 — Customer (0900000004)
        # ------------------------------------------------------------------
        print("\n=== (c) Role 2 — Customer ===")
        r_login, cust_data = self._login("0900000004", DEMO_PASSWORD)
        cust_token = cust_data.get("access_token", "")
        cust_refresh = cust_data.get("refresh_token", "")
        self.record(
            "Customer",
            "POST /auth/login",
            r_login.status_code == 200 and bool(cust_token) and cust_data.get("user", {}).get("role") == "CUSTOMER",
            r_login.status_code,
            f"user={cust_data.get('user', {}).get('full_name')}, role={cust_data.get('user', {}).get('role')}",
        )

        r_ref = self.api("POST", "/auth/refresh", json={"refresh_token": cust_refresh})
        ref_token = r_ref.json().get("data", {}).get("access_token", "") if r_ref.status_code == 200 else ""
        self.record(
            "Customer",
            "POST /auth/refresh",
            r_ref.status_code == 200 and bool(ref_token),
            r_ref.status_code,
            "new access_token issued",
        )
        cust_headers = self._auth_headers(ref_token)

        # Preview price crossing normal (16:30-17:00) + peak (17:00-18:00)
        r_prev = self.api(
            "POST",
            "/bookings/preview-price",
            headers=cust_headers,
            json={
                "facility_id": 1,
                "items": [{"court_id": 1, "date": future_date, "start_time": "16:30", "end_time": "18:00"}],
            },
        )
        prev_data = r_prev.json().get("data", {}) if r_prev.status_code == 200 else {}
        segments = prev_data.get("breakdown", [])
        self.record(
            "Customer",
            "POST /bookings/preview-price (16:30-18:00 cross-segment)",
            r_prev.status_code == 200 and len(segments) >= 2 and prev_data.get("grand_total", 0) > 0,
            r_prev.status_code,
            f"segments={len(segments)}, grand_total={prev_data.get('grand_total')}, deposit={prev_data.get('deposit_required')}",
        )

        # Voucher validate: CHAOBANMOI -> 200; BADCODE999 -> 422 VOUCHER_NOT_APPLICABLE
        r_vok = self.api(
            "POST",
            "/vouchers/validate",
            headers=cust_headers,
            json={"code": "CHAOBANMOI", "facility_id": 1, "subtotal": 600000},
        )
        vok_data = r_vok.json().get("data", {}) if r_vok.status_code == 200 else {}
        self.record(
            "Customer",
            "POST /vouchers/validate CHAOBANMOI -> 200",
            r_vok.status_code == 200 and vok_data.get("valid") is True and vok_data.get("discount_amount", 0) > 0,
            r_vok.status_code,
            f"discount={vok_data.get('discount_amount')}, final={vok_data.get('final_amount')}",
        )

        r_vbad = self.api(
            "POST",
            "/vouchers/validate",
            headers=cust_headers,
            json={"code": "BADCODE999", "facility_id": 1, "subtotal": 600000},
        )
        vbad_code = r_vbad.json().get("error", {}).get("code") if r_vbad.status_code == 422 else None
        self.record(
            "Customer",
            "POST /vouchers/validate BADCODE999 -> 422 VOUCHER_NOT_APPLICABLE",
            r_vbad.status_code == 422 and vbad_code == "VOUCHER_NOT_APPLICABLE",
            r_vbad.status_code,
            f"error.code={vbad_code}",
        )

        # POST /bookings with Idempotency-Key -> 201 HOLDING + idempotency replay returns same booking
        idem_key = self._new_idem_key()
        booking_payload = {
            "facility_id": 1,
            "items": [{"court_id": 1, "date": future_date, "start_time": "16:30", "end_time": "18:00"}],
            "note": f"E2E-HOLD-{self.run_tag}",
        }
        r_bk1 = self.api(
            "POST",
            "/bookings",
            headers=self._auth_headers(ref_token, {"Idempotency-Key": idem_key}),
            json=booking_payload,
        )
        bk1 = r_bk1.json().get("data", {}) if r_bk1.status_code in (200, 201) else {}
        hold_booking_id = bk1.get("booking_id")
        if hold_booking_id:
            self.tracker.booking_ids.append(hold_booking_id)
        self.record(
            "Customer",
            "POST /bookings (Idempotency-Key) -> 201 HOLDING",
            r_bk1.status_code == 201 and bk1.get("booking_status") == "HOLDING" and bool(hold_booking_id),
            r_bk1.status_code,
            f"booking_id={hold_booking_id}, code={bk1.get('booking_code')}, status={bk1.get('booking_status')}",
        )

        r_bk2 = self.api(
            "POST",
            "/bookings",
            headers=self._auth_headers(ref_token, {"Idempotency-Key": idem_key}),
            json=booking_payload,
        )
        bk2 = r_bk2.json().get("data", {}) if r_bk2.status_code in (200, 201) else {}
        self.record(
            "Customer",
            "POST /bookings idempotency replay -> same booking_id",
            r_bk2.status_code in (200, 201) and bk2.get("booking_id") == hold_booking_id,
            r_bk2.status_code,
            f"replayed_id={bk2.get('booking_id')}, header={r_bk2.headers.get('idempotency-replayed')}",
        )

        # POST /bookings/{id}/payments (VIETQR) -> 201 + GET /payments/{id} -> 200
        r_pay = self.api(
            "POST",
            f"/bookings/{hold_booking_id}/payments",
            headers=self._auth_headers(ref_token, {"Idempotency-Key": self._new_idem_key()}),
            json={"provider": "VIETQR", "transaction_type": "DEPOSIT"},
        )
        pay_data = r_pay.json().get("data", {}) if r_pay.status_code == 201 else {}
        payment_id = pay_data.get("payment", {}).get("payment_id")
        self.record(
            "Customer",
            "POST /bookings/{id}/payments (VIETQR) -> 201",
            r_pay.status_code == 201 and bool(payment_id),
            r_pay.status_code,
            f"payment_id={payment_id}, qr_url_present={bool(pay_data.get('qr_url') or pay_data.get('qr_content'))}",
        )

        r_pay_get = self.api("GET", f"/payments/{payment_id}", headers=cust_headers)
        self.record(
            "Customer",
            "GET /payments/{id} -> 200",
            r_pay_get.status_code == 200 and r_pay_get.json().get("data", {}).get("payment_id") == payment_id,
            r_pay_get.status_code,
            f"status={r_pay_get.json().get('data', {}).get('status') if r_pay_get.status_code == 200 else r_pay_get.text[:100]}",
        )

        # POST /bookings/recurring (SKIP_CONFLICTS) spanning 3 weeks on same weekday & slot
        # Week 0 overlaps our HOLDING booking -> 1 skipped, 2 created!
        rec_end = (future_weekday + timedelta(days=14)).isoformat()
        r_rec = self.api(
            "POST",
            "/bookings/recurring",
            headers=self._auth_headers(ref_token, {"Idempotency-Key": self._new_idem_key()}),
            json={
                "facility_id": 1,
                "court_ids": [1],
                "start_date": future_date,
                "end_date": rec_end,
                "days_of_week": [future_weekday.weekday()],
                "start_time": "16:30",
                "end_time": "18:00",
                "conflict_strategy": "SKIP_CONFLICTS",
                "note": f"E2E-REC-{self.run_tag}",
            },
        )
        rec_data = r_rec.json().get("data", {}) if r_rec.status_code == 201 else {}
        rec_bookings = rec_data.get("bookings", [])
        for b in rec_bookings:
            if b.get("booking_id"):
                self.tracker.booking_ids.append(b["booking_id"])
        self.record(
            "Customer",
            "POST /bookings/recurring (SKIP_CONFLICTS) -> 201",
            r_rec.status_code == 201
            and rec_data.get("created_count", 0) >= 1
            and len(rec_data.get("skipped_dates", [])) >= 1,
            r_rec.status_code,
            f"created_count={rec_data.get('created_count')}, skipped_dates={len(rec_data.get('skipped_dates', []))}",
        )

        # GET /bookings -> shows own bookings
        r_list = self.api("GET", "/bookings?limit=50", headers=cust_headers)
        listed_ids = [b["booking_id"] for b in r_list.json().get("data", [])] if r_list.status_code == 200 else []
        self.record(
            "Customer",
            "GET /bookings shows own bookings",
            r_list.status_code == 200 and hold_booking_id in listed_ids,
            r_list.status_code,
            f"count={len(listed_ids)}, contains_hold={hold_booking_id in listed_ids}",
        )

        # Cancel the temporary holding & recurring bookings
        to_cancel = [hold_booking_id] + [b["booking_id"] for b in rec_bookings]
        cancelled_ok = 0
        for bid in to_cancel:
            r_c = self.api("POST", f"/bookings/{bid}/cancel", headers=cust_headers, json={"reason": "E2E cleanup test"})
            if r_c.status_code == 200 and r_c.json().get("data", {}).get("booking_status") == "CANCELLED":
                cancelled_ok += 1
        self.record(
            "Customer",
            "POST /bookings/{id}/cancel on temp holding & recurring bookings",
            cancelled_ok == len(to_cancel),
            200 if cancelled_ok == len(to_cancel) else 400,
            f"cancelled {cancelled_ok}/{len(to_cancel)}",
        )

        # Customer 403 RBAC checks
        for label, method, path, body in [
            ("POST /facilities -> 403", "POST", "/facilities", {"name": "Hack", "address": "123"}),
            ("GET /reports/revenue -> 403", "GET", "/reports/revenue", None),
            ("GET /audit-logs -> 403", "GET", "/audit-logs", None),
        ]:
            r = self.api(method, path, headers=cust_headers, json=body) if body else self.api(method, path, headers=cust_headers)
            err_code = r.json().get("error", {}).get("code") if r.status_code == 403 else None
            self.record("Customer", label, r.status_code == 403 and err_code == "INSUFFICIENT_PERMISSION", r.status_code, f"error.code={err_code}")

        # ------------------------------------------------------------------
        # d. Role 3 — Staff (0900000003, facility_id=1)
        # ------------------------------------------------------------------
        print("\n=== (d) Role 3 — Staff ===")
        r_slogin, staff_data = self._login("0900000003", DEMO_PASSWORD)
        staff_token = staff_data.get("access_token", "")
        staff_headers = self._auth_headers(staff_token)
        self.record(
            "Staff",
            "POST /auth/login (facility_id=1)",
            r_slogin.status_code == 200 and staff_data.get("user", {}).get("facility_id") == 1,
            r_slogin.status_code,
            f"role={staff_data.get('user', {}).get('role')}, facility_id={staff_data.get('user', {}).get('facility_id')}",
        )

        # Create WALK_IN booking -> 201 CONFIRMED
        r_wi = self.api(
            "POST",
            "/bookings",
            headers=self._auth_headers(staff_token, {"Idempotency-Key": self._new_idem_key()}),
            json={
                "facility_id": 1,
                "source": "WALK_IN",
                "items": [{"court_id": 2, "date": staff_date, "start_time": "10:00", "end_time": "11:00"}],
                "note": f"E2E-WALKIN-{self.run_tag}",
            },
        )
        wi_data = r_wi.json().get("data", {}) if r_wi.status_code == 201 else {}
        walkin_id = wi_data.get("booking_id")
        if walkin_id:
            self.tracker.booking_ids.append(walkin_id)
        self.record(
            "Staff",
            "POST /bookings (WALK_IN) -> 201 CONFIRMED",
            r_wi.status_code == 201 and wi_data.get("booking_status") == "CONFIRMED",
            r_wi.status_code,
            f"booking_id={walkin_id}, status={wi_data.get('booking_status')}",
        )

        # Check-in -> 200 CHECKED_IN
        r_ci = self.api("POST", f"/bookings/{walkin_id}/check-in", headers=staff_headers)
        self.record(
            "Staff",
            "POST /bookings/{id}/check-in -> 200 CHECKED_IN",
            r_ci.status_code == 200 and r_ci.json().get("data", {}).get("booking_status") == "CHECKED_IN",
            r_ci.status_code,
            f"status={r_ci.json().get('data', {}).get('booking_status') if r_ci.status_code == 200 else r_ci.text[:100]}",
        )

        # Read POS product stock -> add service qty 2 -> assert stock decreased by 2 in live TiDB
        r_pos1 = self.api("GET", "/facilities/1/pos/products", headers=staff_headers)
        products1 = r_pos1.json().get("data", {}).get("products", []) if r_pos1.status_code == 200 else []
        target_prod = next((p for p in products1 if p.get("is_active") and p.get("stock_quantity", 0) >= 5), None)
        assert target_prod is not None, "No active POS product with stock >= 5 found on facility 1"
        prod_id = target_prod["product_id"]
        stock_before = target_prod["stock_quantity"]
        self.record(
            "Staff",
            "GET /facilities/1/pos/products (read stock before)",
            r_pos1.status_code == 200,
            r_pos1.status_code,
            f"product_id={prod_id} ({target_prod['name']}), stock_before={stock_before}",
        )

        r_add_svc = self.api(
            "POST",
            f"/bookings/{walkin_id}/services",
            headers=staff_headers,
            json={"items": [{"product_id": prod_id, "quantity": 2}]},
        )
        if r_add_svc.status_code in (200, 201):
            self.tracker.pos_stock_restores.append((prod_id, 2))
        self.record(
            "Staff",
            "POST /bookings/{id}/services (qty=2)",
            r_add_svc.status_code in (200, 201),
            r_add_svc.status_code,
            f"service_subtotal={r_add_svc.json().get('data', {}).get('service_subtotal') if r_add_svc.status_code in (200, 201) else r_add_svc.text[:120]}",
        )

        r_pos2 = self.api("GET", "/facilities/1/pos/products", headers=staff_headers)
        products2 = r_pos2.json().get("data", {}).get("products", []) if r_pos2.status_code == 200 else []
        prod_after = next((p for p in products2 if p["product_id"] == prod_id), None)
        stock_after = prod_after["stock_quantity"] if prod_after else -1
        self.record(
            "Staff",
            "Verify POS stock decreased by 2 in TiDB Cloud",
            r_pos2.status_code == 200 and stock_after == stock_before - 2,
            r_pos2.status_code,
            f"stock_before={stock_before} -> stock_after={stock_after}",
        )

        # GET /bookings/{id}/invoice -> 200 with COURT + POS lines
        r_inv = self.api("GET", f"/bookings/{walkin_id}/invoice", headers=staff_headers)
        inv_lines = r_inv.json().get("data", {}).get("lines", []) if r_inv.status_code == 200 else []
        line_types = {ln.get("line_type") for ln in inv_lines}
        self.record(
            "Staff",
            "GET /bookings/{id}/invoice (COURT + POS lines)",
            r_inv.status_code == 200 and "COURT" in line_types and "POS" in line_types,
            r_inv.status_code,
            f"invoice_no={r_inv.json().get('data', {}).get('invoice_no')}, line_types={sorted(line_types)}, total={r_inv.json().get('data', {}).get('summary', {}).get('grand_total')}",
        )

        # Check-out -> 200 COMPLETED
        r_co = self.api(
            "POST",
            f"/bookings/{walkin_id}/check-out",
            headers=staff_headers,
            json={"settle_remaining": True, "provider": "CASH", "note": "E2E checkout"},
        )
        self.record(
            "Staff",
            "POST /bookings/{id}/check-out -> 200 COMPLETED",
            r_co.status_code == 200 and r_co.json().get("data", {}).get("booking_status") == "COMPLETED",
            r_co.status_code,
            f"status={r_co.json().get('data', {}).get('booking_status')}, payment_status={r_co.json().get('data', {}).get('payment_status')}",
        )

        # Staff 403 RBAC & cross-branch checks
        for label, method, path, body in [
            (
                "POST /facilities/1/pricing-rules -> 403",
                "POST",
                "/facilities/1/pricing-rules",
                {"name": "Hack", "sport_type": "FOOTBALL", "day_type": "HOLIDAY", "start_time": "08:00", "end_time": "10:00", "price_per_hour": 200000},
            ),
            ("GET /reports/revenue -> 403", "GET", "/reports/revenue", None),
            ("GET /audit-logs -> 403", "GET", "/audit-logs", None),
            ("GET /facilities/2/court-blocks (cross-branch) -> 403", "GET", "/facilities/2/court-blocks", None),
        ]:
            r = self.api(method, path, headers=staff_headers, json=body) if body else self.api(method, path, headers=staff_headers)
            err_code = r.json().get("error", {}).get("code") if r.status_code == 403 else None
            self.record("Staff", label, r.status_code == 403 and err_code == "INSUFFICIENT_PERMISSION", r.status_code, f"error.code={err_code}")

        # ------------------------------------------------------------------
        # e. Role 4 — Branch Manager (0900000002, facility_id=1)
        # ------------------------------------------------------------------
        print("\n=== (e) Role 4 — Branch Manager ===")
        r_mlogin, mgr_data = self._login("0900000002", DEMO_PASSWORD)
        mgr_token = mgr_data.get("access_token", "")
        mgr_headers = self._auth_headers(mgr_token)
        self.record(
            "Manager",
            "POST /auth/login (facility_id=1)",
            r_mlogin.status_code == 200 and mgr_data.get("user", {}).get("facility_id") == 1,
            r_mlogin.status_code,
            f"role={mgr_data.get('user', {}).get('role')}, facility_id={mgr_data.get('user', {}).get('facility_id')}",
        )

        # Create active booking to trigger 409 BOOKING_CONFLICT on overlapping court block
        r_mbk = self.api(
            "POST",
            "/bookings",
            headers=self._auth_headers(mgr_token, {"Idempotency-Key": self._new_idem_key()}),
            json={
                "facility_id": 1,
                "source": "WALK_IN",
                "items": [{"court_id": 1, "date": mgr_date, "start_time": "14:00", "end_time": "15:00"}],
                "note": f"E2E-MGR-CONFLICT-{self.run_tag}",
            },
        )
        mgr_bk_id = r_mbk.json().get("data", {}).get("booking_id") if r_mbk.status_code == 201 else None
        if mgr_bk_id:
            self.tracker.booking_ids.append(mgr_bk_id)

        r_blk_conf = self.api(
            "POST",
            "/courts/1/blocks",
            headers=mgr_headers,
            json={
                "start_at": f"{mgr_date}T14:00:00+07:00",
                "end_at": f"{mgr_date}T15:00:00+07:00",
                "reason": f"E2E conflict test {self.run_tag}",
            },
        )
        conf_code = r_blk_conf.json().get("error", {}).get("code") if r_blk_conf.status_code == 409 else None
        self.record(
            "Manager",
            "POST /courts/1/blocks overlapping active booking -> 409 BOOKING_CONFLICT",
            r_blk_conf.status_code == 409 and conf_code == "BOOKING_CONFLICT",
            r_blk_conf.status_code,
            f"error.code={conf_code}",
        )
        if mgr_bk_id:
            self.api("POST", f"/bookings/{mgr_bk_id}/cancel", headers=mgr_headers, json={"reason": "E2E cleanup"})

        # POST /courts/1/blocks on free slot -> 201, DELETE -> 200
        r_blk_ok = self.api(
            "POST",
            "/courts/1/blocks",
            headers=mgr_headers,
            json={
                "start_at": f"{mgr_date}T08:00:00+07:00",
                "end_at": f"{mgr_date}T09:00:00+07:00",
                "reason": f"E2E maintenance {self.run_tag}",
            },
        )
        blk_id = r_blk_ok.json().get("data", {}).get("block_id") if r_blk_ok.status_code == 201 else None
        if blk_id:
            self.tracker.block_ids.append(blk_id)
        self.record(
            "Manager",
            "POST /courts/1/blocks (free slot) -> 201",
            r_blk_ok.status_code == 201 and bool(blk_id),
            r_blk_ok.status_code,
            f"block_id={blk_id}",
        )

        r_blk_del = self.api("DELETE", f"/court-blocks/{blk_id}", headers=mgr_headers)
        self.record(
            "Manager",
            "DELETE /court-blocks/{id} -> 200",
            r_blk_del.status_code == 200 and r_blk_del.json().get("data", {}).get("deleted") is True,
            r_blk_del.status_code,
            f"deleted={r_blk_del.json().get('data', {}).get('deleted')}",
        )

        # Pricing Rule CRUD: POST -> 201, PATCH -> 200, DELETE -> 200
        r_pr_c = self.api(
            "POST",
            "/facilities/1/pricing-rules",
            headers=mgr_headers,
            json={
                "name": f"E2E Holiday Rule {self.run_tag}",
                "sport_type": "FOOTBALL",
                "day_type": "HOLIDAY",
                "start_time": "17:00",
                "end_time": "20:00",
                "price_per_hour": 520000,
                "lighting_fee_per_hour": 50000,
                "priority": 1,
            },
        )
        rule_id = r_pr_c.json().get("data", {}).get("rule_id") if r_pr_c.status_code == 201 else None
        if rule_id:
            self.tracker.pricing_rule_ids.append(rule_id)
        self.record("Manager", "POST /facilities/1/pricing-rules -> 201", r_pr_c.status_code == 201 and bool(rule_id), r_pr_c.status_code, f"rule_id={rule_id}")

        r_pr_u = self.api("PATCH", f"/pricing-rules/{rule_id}", headers=mgr_headers, json={"price_per_hour": 550000})
        self.record(
            "Manager",
            "PATCH /pricing-rules/{id} -> 200",
            r_pr_u.status_code == 200 and r_pr_u.json().get("data", {}).get("price_per_hour") == 550000,
            r_pr_u.status_code,
            f"price_per_hour={r_pr_u.json().get('data', {}).get('price_per_hour')}",
        )

        r_pr_d = self.api("DELETE", f"/pricing-rules/{rule_id}", headers=mgr_headers)
        self.record("Manager", "DELETE /pricing-rules/{id} -> 200", r_pr_d.status_code == 200, r_pr_d.status_code, "soft-deleted")

        # Facility voucher CRUD: POST -> 201, DELETE -> 200
        mgr_vcode = f"E2EMGR{self.run_tag}"
        r_mv_c = self.api(
            "POST",
            "/vouchers",
            headers=mgr_headers,
            json={
                "code": mgr_vcode,
                "facility_id": 1,
                "name": f"E2E Branch Voucher {self.run_tag}",
                "discount_type": "FIXED",
                "discount_value": 25000,
                "min_order_value": 100000,
            },
        )
        mv_id = r_mv_c.json().get("data", {}).get("voucher_id") if r_mv_c.status_code == 201 else None
        if mv_id:
            self.tracker.voucher_ids.append(mv_id)
        self.record("Manager", "POST /vouchers (facility 1) -> 201", r_mv_c.status_code == 201 and bool(mv_id), r_mv_c.status_code, f"voucher_id={mv_id}, code={mgr_vcode}")

        r_mv_d = self.api("DELETE", f"/vouchers/{mv_id}", headers=mgr_headers)
        self.record("Manager", "DELETE /vouchers/{id} (facility 1) -> 200", r_mv_d.status_code == 200, r_mv_d.status_code, "disabled")

        # Manager reports & audit logs -> 200
        for label, path in [
            ("GET /reports/revenue?facility_id=1", "/reports/revenue?facility_id=1"),
            ("GET /reports/occupancy?facility_id=1", "/reports/occupancy?facility_id=1"),
            ("GET /reports/customers/debts", "/reports/customers/debts"),
            ("GET /audit-logs", "/audit-logs"),
        ]:
            r = self.api("GET", path, headers=mgr_headers)
            self.record("Manager", f"{label} -> 200", r.status_code == 200 and r.json().get("success") is True, r.status_code, "OK")

        # Manager 403 RBAC checks
        for label, method, path, body in [
            ("POST /facilities -> 403", "POST", "/facilities", {"name": "Blocked", "address": "123"}),
            ("PATCH /facilities/2 (other branch) -> 403", "PATCH", "/facilities/2", {"name": "Blocked"}),
            (
                "POST /vouchers (global facility_id=null) -> 403",
                "POST",
                "/vouchers",
                {"code": f"E2EBLOCK{self.run_tag}", "facility_id": None, "name": "Blocked Global", "discount_type": "FIXED", "discount_value": 10000},
            ),
        ]:
            r = self.api(method, path, headers=mgr_headers, json=body)
            err_code = r.json().get("error", {}).get("code") if r.status_code == 403 else None
            self.record("Manager", label, r.status_code == 403 and err_code == "INSUFFICIENT_PERMISSION", r.status_code, f"error.code={err_code}")

        # ------------------------------------------------------------------
        # f. Role 5 — Super Admin (0900000001)
        # ------------------------------------------------------------------
        print("\n=== (f) Role 5 — Super Admin ===")
        r_alogin, admin_data = self._login("0900000001", DEMO_PASSWORD)
        admin_token = admin_data.get("access_token", "")
        admin_refresh = admin_data.get("refresh_token", "")
        admin_headers = self._auth_headers(admin_token)
        self.record(
            "SuperAdmin",
            "POST /auth/login (facility_id=null)",
            r_alogin.status_code == 200 and admin_data.get("user", {}).get("facility_id") is None,
            r_alogin.status_code,
            f"role={admin_data.get('user', {}).get('role')}, facility_id={admin_data.get('user', {}).get('facility_id')}",
        )

        # POST /facilities -> 201, PATCH /facilities/{id} -> 200
        r_fac_c = self.api(
            "POST",
            "/facilities",
            headers=admin_headers,
            json={
                "name": f"E2E Temp Branch {self.run_tag}",
                "address": "999 E2E QA Street, TP.HCM",
                "open_time": "06:00",
                "close_time": "22:00",
                "slot_step_minutes": 30,
                "deposit_rate": 0.3,
                "amenities": "Wifi, Parking",
            },
        )
        temp_fac_id = r_fac_c.json().get("data", {}).get("facility_id") if r_fac_c.status_code == 201 else None
        if temp_fac_id:
            self.tracker.facility_ids.append(temp_fac_id)
        self.record("SuperAdmin", "POST /facilities (temp E2E branch) -> 201", r_fac_c.status_code == 201 and bool(temp_fac_id), r_fac_c.status_code, f"facility_id={temp_fac_id}")

        r_fac_u = self.api(
            "PATCH",
            f"/facilities/{temp_fac_id}",
            headers=admin_headers,
            json={"name": f"E2E Temp Branch Updated {self.run_tag}", "deposit_rate": 0.35},
        )
        self.record(
            "SuperAdmin",
            "PATCH /facilities/{id} -> 200",
            r_fac_u.status_code == 200 and r_fac_u.json().get("data", {}).get("deposit_rate") == 0.35,
            r_fac_u.status_code,
            f"name={r_fac_u.json().get('data', {}).get('name')}",
        )

        # Global voucher: POST -> 201, DELETE -> 200
        adm_vcode = f"E2EGLOB{self.run_tag}"
        r_gv_c = self.api(
            "POST",
            "/vouchers",
            headers=admin_headers,
            json={
                "code": adm_vcode,
                "facility_id": None,
                "name": f"E2E Global Voucher {self.run_tag}",
                "discount_type": "PERCENT",
                "discount_value": 15,
                "max_discount": 100000,
                "min_order_value": 200000,
            },
        )
        gv_id = r_gv_c.json().get("data", {}).get("voucher_id") if r_gv_c.status_code == 201 else None
        if gv_id:
            self.tracker.voucher_ids.append(gv_id)
        self.record(
            "SuperAdmin",
            "POST /vouchers (global facility_id=null) -> 201",
            r_gv_c.status_code == 201 and r_gv_c.json().get("data", {}).get("facility_id") is None,
            r_gv_c.status_code,
            f"voucher_id={gv_id}, code={adm_vcode}",
        )

        r_gv_d = self.api("DELETE", f"/vouchers/{gv_id}", headers=admin_headers)
        self.record("SuperAdmin", "DELETE /vouchers/{id} (global) -> 200", r_gv_d.status_code == 200, r_gv_d.status_code, "disabled")

        # Reports & audit-logs verification
        for label, path in [
            ("GET /reports/revenue", "/reports/revenue"),
            ("GET /reports/occupancy", "/reports/occupancy"),
            ("GET /reports/customers/debts", "/reports/customers/debts"),
        ]:
            r = self.api("GET", path, headers=admin_headers)
            self.record("SuperAdmin", f"{label} -> 200", r.status_code == 200 and r.json().get("success") is True, r.status_code, "OK")

        r_aud = self.api("GET", "/audit-logs?limit=50", headers=admin_headers)
        audit_items = r_aud.json().get("data", []) if r_aud.status_code == 200 else []
        audit_actions = {item.get("action") for item in audit_items}
        expected_actions = {"CREATE_FACILITY", "UPDATE_FACILITY", "CREATE_VOUCHER", "DISABLE_VOUCHER", "CREATE_PRICING_RULE"}
        found_actions = expected_actions & audit_actions
        self.record(
            "SuperAdmin",
            "GET /audit-logs contains E2E actions",
            r_aud.status_code == 200 and len(found_actions) >= 4,
            r_aud.status_code,
            f"matched={sorted(found_actions)} (total fetched={len(audit_items)})",
        )

        # Logout revokes refresh token -> subsequent /auth/refresh returns 401
        r_lo = self.api("POST", "/auth/logout", headers=admin_headers, json={"refresh_token": admin_refresh})
        self.record(
            "SuperAdmin",
            "POST /auth/logout -> 200",
            r_lo.status_code == 200 and r_lo.json().get("data", {}).get("logged_out") is True,
            r_lo.status_code,
            "logged_out=True",
        )

        r_ref_rev = self.api("POST", "/auth/refresh", json={"refresh_token": admin_refresh})
        self.record(
            "SuperAdmin",
            "POST /auth/refresh with revoked token -> 401",
            r_ref_rev.status_code == 401,
            r_ref_rev.status_code,
            f"error={r_ref_rev.json().get('error', {}).get('code') if r_ref_rev.headers.get('content-type', '').startswith('application/json') else r_ref_rev.text[:100]}",
        )

    def verify_demo_accounts_post_cleanup(self) -> None:
        print("\n=== Post-Cleanup Demo Accounts Verification ===")
        for label, (phone, pwd, expected_fid) in DEMO_ACCOUNTS.items():
            r, data = self._login(phone, pwd)
            ok = r.status_code == 200 and bool(data.get("access_token")) and data.get("user", {}).get("facility_id") == expected_fid
            self.record(
                "PostCleanup",
                f"Login demo {label} ({phone})",
                ok,
                r.status_code,
                f"role={data.get('user', {}).get('role')}, facility_id={data.get('user', {}).get('facility_id')}",
            )


def _terminate_process_tree(proc: subprocess.Popen[bytes] | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )
    else:
        proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()


def _wait_for_http(url: str, label: str, timeout_s: float = 35.0) -> None:
    deadline = time.monotonic() + timeout_s
    last_err: Exception | None = None
    with httpx.Client(timeout=3.0) as client:
        while time.monotonic() < deadline:
            try:
                r = client.get(url)
                if r.status_code < 500:
                    print(f"[servers] {label} ready ({url} -> HTTP {r.status_code})")
                    return
            except Exception as exc:
                last_err = exc
            time.sleep(0.4)
    raise RuntimeError(f"Timed out waiting for {label} at {url}: {last_err}")


def _start_managed_servers(api_port: int, fe_port: int) -> tuple[subprocess.Popen[bytes], subprocess.Popen[bytes]]:
    uvicorn_cmd = [
        sys.executable,
        "-m",
        "uvicorn",
        "app.main:app",
        "--host",
        "127.0.0.1",
        "--port",
        str(api_port),
    ]
    npm_bin = shutil.which("npm.cmd") or shutil.which("npm") or "npm"
    vite_cmd = [npm_bin, "run", "dev", "--", "--host", "127.0.0.1", "--port", str(fe_port), "--strictPort"]

    print(f"[servers] Launching uvicorn on 127.0.0.1:{api_port} (cwd={BACKEND_DIR})")
    be_proc = subprocess.Popen(
        uvicorn_cmd,
        cwd=str(BACKEND_DIR),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    print(f"[servers] Launching Vite on 127.0.0.1:{fe_port} (cwd={REPO_ROOT})")
    fe_proc = subprocess.Popen(
        vite_cmd,
        cwd=str(REPO_ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        _wait_for_http(f"http://127.0.0.1:{api_port}/health", "FastAPI/TiDB")
        _wait_for_http(f"http://127.0.0.1:{fe_port}/", "Vite dev server")
    except Exception:
        _terminate_process_tree(fe_proc)
        _terminate_process_tree(be_proc)
        raise
    return be_proc, fe_proc


def main() -> int:
    parser = argparse.ArgumentParser(description="Live 5-role E2E QA against FastAPI + TiDB Cloud + Vite")
    parser.add_argument("--api-base", default="http://127.0.0.1:8000/api/v1")
    parser.add_argument("--fe-base", default="http://127.0.0.1:5173")
    parser.add_argument("--no-cleanup", action="store_true", help="Skip targeted TiDB cleanup after E2E")
    parser.add_argument(
        "--spawn-servers",
        action="store_true",
        help="Start uvicorn and Vite automatically on the configured ports and tear them down on exit",
    )
    args = parser.parse_args()

    api_port = urlparse(args.api_base).port or 8000
    fe_port = urlparse(args.fe_base).port or 5173

    be_proc: subprocess.Popen[bytes] | None = None
    fe_proc: subprocess.Popen[bytes] | None = None
    runner = E2ERunner(api_base=args.api_base, fe_base=args.fe_base)
    exit_code = 0
    try:
        if args.spawn_servers:
            be_proc, fe_proc = _start_managed_servers(api_port, fe_port)
        runner.run_all()
        print(f"\nALL {len(runner.results)} LIVE E2E CHECKS PASSED!")
    except Exception as exc:
        print(f"\nE2E FAILED: {exc}", file=sys.stderr)
        exit_code = 1
    finally:
        if not args.no_cleanup:
            print("\n=== Cleaning Up Temporary E2E Records on TiDB Cloud ===")
            try:
                deleted = _cleanup_tidb(runner.tracker)
                print(f"Cleanup summary: {deleted}")
                if exit_code == 0:
                    runner.verify_demo_accounts_post_cleanup()
            except Exception as cleanup_exc:
                print(f"CLEANUP ERROR: {cleanup_exc}", file=sys.stderr)
                exit_code = 1
        runner.close()
        if args.spawn_servers:
            print("\n=== Shutting Down Managed Servers ===")
            _terminate_process_tree(fe_proc)
            _terminate_process_tree(be_proc)
            print("[servers] Stopped Vite and uvicorn cleanly.")

    total = len(runner.results)
    passed = sum(1 for r in runner.results if r.passed)
    print(f"\n=== FINAL E2E SUMMARY: {passed}/{total} PASSED ===")
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())

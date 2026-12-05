# Sports Venue API — Nhóm 4–7 (FastAPI + SQLite)

Triển khai chạy được cho **25 endpoint thuộc Nhóm 4, 5, 6, 7** theo đặc tả trong [`../README.md`](../README.md). Dữ liệu nền của Nhóm 1–3 (người dùng, cơ sở, sân, bảng giá, voucher, sản phẩm POS) được seed sẵn để test ngay.

| Hạng mục | Nội dung |
|---|---|
| Framework | FastAPI 0.165 + SQLAlchemy 2.1 + SQLite (WAL) |
| Số endpoint nghiệp vụ | **25** (Nhóm 4: 10, Nhóm 5: 5, Nhóm 6: 6, Nhóm 7: 4) + 6 endpoint mock Nhóm 1–3 |
| Kiểm thử | **25/25 test pass**, bao phủ đủ 8 kịch bản edge-case ở mục 3.2 |
| Tài liệu API | [`API_GROUP_4_7.md`](API_GROUP_4_7.md) · Swagger `/docs` · OpenAPI [`openapi.json`](openapi.json) |

## Chạy nhanh

```powershell
cd backend

# 1. Cài dependency (Python 3.12+)
python -m pip install -r requirements.txt

# 2. Tạo DB + dữ liệu mẫu (6 users, 2 cơ sở, 7 sân, bảng giá, POS, voucher, lịch sử 10 ngày)
python -m app.seed --reset

# 3. Chạy server
python -m uvicorn app.main:app --reload --port 8000
```

Mở:

- Swagger UI: <http://127.0.0.1:8000/docs>
- ReDoc: <http://127.0.0.1:8000/redoc>
- Health: <http://127.0.0.1:8000/health>

### Tài khoản mẫu (mật khẩu chung: `Password@123`)

| SĐT | Vai trò | Phạm vi |
|---|---|---|
| `0900000001` | ADMIN | Toàn hệ thống |
| `0900000002` | MANAGER | Cơ sở 1 (Sân bóng Mini Phú Thọ) |
| `0900000003` | STAFF | Cơ sở 1 |
| `0900000004` | CUSTOMER | Khách hàng |
| `0900000005` | CUSTOMER | Khách hàng |
| `0900000006` | MANAGER | Cơ sở 2 (Cụm sân Tân Bình) |

```powershell
$login = Invoke-RestMethod -Method Post http://127.0.0.1:8000/api/v1/auth/login `
  -ContentType application/json `
  -Body '{"phone":"0900000004","password":"Password@123"}'
$token = $login.data.access_token

Invoke-RestMethod http://127.0.0.1:8000/api/v1/facilities/1/availability?date=2026-12-10 `
  -Headers @{ Authorization = "Bearer $token" }
```

## Cấu trúc project

```
backend/
├─ app/
│  ├─ main.py                 # FastAPI app, middleware trace_id, exception handler, background jobs
│  ├─ config.py               # hằng số nghiệp vụ (TTL 10', cọc 30%, cửa sổ hủy 24h/6h, secret)
│  ├─ db.py                   # engine SQLite, session, WRITE_LOCK chống race
│  ├─ models.py               # 13 bảng ORM (11 thực thể chuẩn + vouchers/idempotency)
│  ├─ schemas.py              # Pydantic request
│  ├─ security.py             # JWT HS256, RBAC, facility scoping, Idempotency-Key
│  ├─ pricing.py              # động cơ tách đoạn giá + đèn + voucher + cọc
│  ├─ availability.py         # lịch trống, xung đột sân ghép 2 chiều
│  ├─ serializers.py          # response snake_case / VND integer
│  ├─ audit.py                # ghi audit_logs kèm facility_id
│  ├─ idempotency.py          # replay Idempotency-Key
│  ├─ seed.py                 # seed Nhóm 1–3 + lịch sử demo
│  ├─ jobs.py                 # job giải phóng HOLDING + NO_SHOW
│  ├─ routers/                # availability, bookings, payments, pos, reports, auth/meta mock
│  └─ services/               # booking_service, payment_service, pos_service, report_service
├─ tests/                     # 25 test API (pytest + TestClient)
├─ scripts/export_openapi.py
├─ API_GROUP_4_7.md           # đặc tả chi tiết đã triển khai
├─ openapi.json               # OpenAPI 3.1 export
└─ requirements.txt
```

## Chạy test

```powershell
cd backend
python -m pytest -q
# 25 passed
```

Test dùng DB SQLite tạm, seed dữ liệu nền, không đụng DB demo.

## Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `SV_DATABASE_URL` | `sqlite:///backend/sports_venue.db` | Chuỗi kết nối SQLAlchemy |
| `SV_JWT_SECRET` | `dev-jwt-secret-...` | Khóa ký JWT |
| `SV_WEBHOOK_SECRET` | `dev-webhook-secret-...` | Khóa HMAC webhook thanh toán |
| `SV_AUTO_SEED` | `true` | Tự seed khi DB rỗng lúc khởi động |
| `SV_SEED_DEMO_HISTORY` | `true` | Seed 10 ngày lịch sử cho báo cáo |
| `SV_DISABLE_JOBS` | `false` | Tắt background job (dùng trong test) |

## Lưu ý triển khai

- **SQLite + `WRITE_LOCK`** đảm bảo kiểm tra-trùng và ghi đơn là nguyên tử trong 1 process, đủ cho đồ án/demo. Khi chạy nhiều instance cần chuyển PostgreSQL + `SELECT ... FOR UPDATE` hoặc Redis distributed lock theo key `court_id:date:slot` như đặc tả mục 1.4.
- Cổng thanh toán là **mô phỏng**: VietQR trả URL ảnh QR, VNPay/MoMo trả payment URL sandbox; webhook được ký HMAC thật để test chống giả mạo/replay.
- Không có refresh token rotation đầy đủ (Nhóm 1 chỉ mock); access token 30 phút, refresh 14 ngày.
- Response luôn có `meta.trace_id` và header `X-Trace-Id`; lỗi theo đúng envelope trong đặc tả.

# Sports Venue Management — FastAPI + TiDB

Backend cho 21 API nhóm 1–3, theo DOCX v1.0.0 ngày 05/12/2026 (mục 1.2, 1.3, 1.4, 1.6 và 2.1–2.4). Các endpoint giữ nguyên; các request/response chi tiết, enum và quy tắc chưa có trong DOCX là hợp đồng đề xuất để thống nhất với nhóm. Không phải hệ thống 46 API hoàn chỉnh.

## 1. Cài đặt database online

1. Đăng nhập https://tidbcloud.com, tạo TiDB Cloud Starter/Essential instance, lấy Host, Port, Username, Password trong **Connect**. Kiểm tra hạn mức/chi phí và quyền truy cập mạng của instance.
2. Dùng SQL Editor (nếu có) hoặc DBeaver / MySQL CLI kết nối với TLS có xác minh certificate/hostname. Chạy toàn bộ `schema.sql`, sau đó chạy `seed.sql` **một lần trên database mới**. Seed có ID cố định, không chạy lại trên DB đã có dữ liệu. Không dùng seed ở production.
3. Kiểm tra:

```sql
USE sports_venue_db;
SHOW TABLES;
SELECT id, full_name, role FROM users;
SELECT id, name, facility_id FROM courts;
```

Nếu không có quyền CREATE DATABASE, tạo database trong giao diện trước, rồi bỏ câu CREATE DATABASE và sửa USE nếu tên khác. `IF NOT EXISTS` không tự migrate bảng đã tồn tại. Kiểm tra DDL, constraints và index trên instance thật trước khi dùng chung với nhóm.

CLI (thay giá trị bằng thông tin Connect; không đưa mật khẩu lên dòng lệnh):

```bash
mysql --host YOUR_HOST --port 4000 --user YOUR_USER -p --ssl-mode=VERIFY_IDENTITY --ssl-ca=/path/to/ca.pem < schema.sql
mysql --host YOUR_HOST --port 4000 --user YOUR_USER -p --ssl-mode=VERIFY_IDENTITY --ssl-ca=/path/to/ca.pem < seed.sql
```

CA lấy theo hướng dẫn Connect của TiDB. Python dùng certifi mặc định; có thể chỉ định CA bằng DB_SSL_CA. Không tắt xác minh TLS. Tài liệu: https://docs.pingcap.com/developer/dev-guide-sample-application-python-sqlalchemy/ và https://docs.pingcap.com/tidbcloud/connect-to-tidb-cluster-serverless/.

## 2. Chạy backend local

Python 3.11+ được khuyến nghị. Từ thư mục chứa README:

```bash
python -m venv .venv
```

Windows PowerShell: `.venv\Scripts\Activate.ps1` và `Copy-Item .env.example .env`.
macOS/Linux: `source .venv/bin/activate` và `cp .env.example .env`.

```bash
python -m pip install -r requirements.txt
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Điền kết nối TiDB và secret vừa tạo vào `.env` (không commit):

```dotenv
DB_HOST=your-instance.tidbcloud.com
DB_PORT=4000
DB_USER=your-prefix.root
DB_PASSWORD=your-password
DB_NAME=sports_venue_db
DB_SSL_CA=
JWT_SECRET=your-generated-random-secret
```

`DB_SSL_CA` để trống dùng certifi; nếu Connect cung cấp CA riêng thì điền đường dẫn. Driver PyMySQL + SQLAlchemy Core. Không dùng root cho deployment thật; tạo tài khoản DB quyền tối thiểu. Schema do SQL quản lý, app không tự tạo bảng khi khởi động.

```bash
python -m uvicorn app.main:app --reload --port 8080
```

Swagger: http://localhost:8080/docs ; OpenAPI: http://localhost:8080/openapi.json . Base URL: http://localhost:8080/api/v1 . TiDB chỉ là DB online; backend cần deploy riêng nếu muốn API public.

## 3. Seed demo

Mật khẩu chung `Demo@123456` — chỉ dùng demo. SQL lưu Argon2id hash, không lưu plaintext.

| Email | Role | Phạm vi |
|---|---|---|
| admin@example.com | SUPER_ADMIN | Tất cả |
| manager@example.com | MANAGER | Cơ sở 1 |
| customer@example.com | CUSTOMER | API khách hàng |
| staff@example.com | STAFF | Cơ sở 1; không có quyền quản trị trong 21 API |

Cơ sở 1: sân 101, 102, 103 (ghép 101 + 102), 104 (cầu lông). Cơ sở 2: sân 201 pickleball. Seed có bảng giá thường/cuối tuần/ngày lễ, voucher CHAOBANMOI, block 501 sân 101 ngày 10/12/2026 08:00–11:00 giờ VN. Bảng holidays chứa một ngày giả lập để test, không phải lịch nghỉ chính thức. Voucher seed hiệu lực 2025–2035 để dễ demo, không phải chính sách thật.

## 4. Danh mục API

Tất cả dưới `/api/v1`. GET danh sách phân trang mặc định page=1, limit=20 (tối đa 100). Các POST tạo mới trả 201, các API còn lại trả 200; lỗi thống nhất `success:false,error:{code,message,details,trace_id}`. Success đơn lẻ có `meta.timestamp`, `meta.trace_id`. Header `X-Trace-Id` được gắn bởi middleware. OpenAPI có request schemas và status codes mặc định; response thành công sử dụng envelope JSON động, chưa có response_model chi tiết cho mỗi route.

| Method | Path | Quyền |
|---|---|---|
| POST | /auth/register | Public |
| POST | /auth/login | Public |
| POST | /auth/refresh | Public |
| POST | /auth/logout | Authenticated |
| GET | /users/me | Authenticated |
| PATCH | /users/me | Authenticated |
| GET | /facilities | Public |
| GET | /facilities/{facility_id} | Public |
| POST | /facilities | Super Admin |
| PATCH | /facilities/{facility_id} | Manager / Super Admin |
| GET | /facilities/{facility_id}/courts | Public |
| POST | /facilities/{facility_id}/courts | Manager / Super Admin |
| PATCH | /courts/{court_id} | Manager / Super Admin |
| POST | /courts/{court_id}/blocks | Manager / Super Admin |
| DELETE | /court-blocks/{block_id} | Manager / Super Admin |
| GET | /facilities/{facility_id}/pricing-rules | Public |
| POST | /facilities/{facility_id}/pricing-rules | Manager / Super Admin |
| PATCH | /pricing-rules/{rule_id} | Manager / Super Admin |
| DELETE | /pricing-rules/{rule_id} | Manager / Super Admin |
| POST | /vouchers | Manager / Super Admin |
| POST | /vouchers/validate | Authenticated |

### Test Swagger theo thứ tự

1. POST `/auth/login`: `{"identifier":"manager@example.com","password":"Demo@123456"}`. Copy `data.access_token` vào nút Authorize (chỉ token, không thêm Bearer). GET `/users/me`.
2. GET `/facilities`, `/facilities/1/courts`, `/facilities/1/pricing-rules`.
3. Với manager thử PATCH `/facilities/2` — phải trả 403. Đăng nhập admin để POST `/facilities`.
4. Đăng nhập customer và validate voucher:

```json
{
  "code": "CHAOBANMOI",
  "facility_id": 1,
  "items": [{"court_id":101,"date":"2026-12-10","start_time":"16:30","end_time":"18:30"}]
}
```

Kỳ vọng: `data.order_amount=825000`, `discount_amount=50000`, `final_amount=775000`, `valid=true`. Giá 30 phút * 300000/giờ = 150000; 90 phút * (400000+50000)/giờ = 675000. Không trừ lượt voucher ở validate. Đây là kiểm tra giá/điều kiện voucher, không xác nhận sân trống.

### Chạy test độc lập (không đụng TiDB)

```bash
python -m pip install -r requirements-dev.txt
python -m pytest -q
```

Test dùng SQLite in-memory, tự tạo và seed DB, kiểm tra 21 route, refresh/logout, RBAC, sân ghép, chặn lịch đã đặt, overlap giá và voucher. Không chứng minh locking/race condition, TLS hay tương thích DDL thực tế trên TiDB. Để chạy trực tiếp cần instance thật; không có credentials trong repo. `generate_sql.py` tái sinh schema/seed từ Core metadata và fixture (seed hash sẽ khác do salt); không cần chạy để cài đặt.

## 5. Schema và cấu trúc

14 bảng: 11 bảng của phạm vi đã thống nhất trước đó (`users`, `refresh_tokens`, `facilities`, `user_facilities`, `courts`, `court_compositions`, `court_blocks`, `pricing_rules`, `vouchers`, `voucher_usages`, `audit_logs`), 2 bảng giao tiếp nhóm 4 (`bookings`, `booking_slots`) và `holidays` hỗ trợ phân loại HOLIDAY. Không tạo bảng thanh toán/POS còn lại ngoài phạm vi. Các FK và index đặt trong schema. `app/tables.py` là nguồn metadata để tạo DDL, tránh lệch giữa code và SQL; chưa có Alembic migrations.

```
app/
  main.py              # FastAPI, exception handlers, trace ID
  db.py                # SQLAlchemy engine/session, TLS, UTC
  tables.py            # Core metadata (14 tables)
  schemas.py           # Pydantic DTOs
  security.py          # Argon2id, JWT, hashed refresh token
  common.py            # envelopes, queries, audit, RBAC, lock
  scheduling.py        # conflict graph, slot / booking overlap
  pricing.py           # price engine + voucher validation
  routers/
    auth.py            # 6 API
    facilities.py      # 9 API
    pricing.py         # 6 API
schema.sql
seed.sql
seed_data.py
generate_sql.py
openapi.json
postman_collection.json
tests/test_api.py
.env.example
requirements.txt
requirements-dev.txt
```

## 6. Quyết định thiết kế và tích hợp nhóm 4

- `SUPER_ADMIN` là role Admin trong API Manager/Admin; Manager được gán vào `user_facilities`. Public register luôn CUSTOMER. Access token 30 phút, refresh token opaque 14 ngày, hash SHA-256, rotation + revoke family khi reuse; logout/password change thu hồi refresh, access JWT vẫn sống tối đa 30 phút. JWT secret bắt buộc random >=32 ký tự; production cần rate limit login, HTTPS backend, secret manager, thêm xác minh email/phone nếu yêu cầu. Chưa có API cấp quyền nhân sự (ngoài phạm vi).
- Lưu các mốc tuyệt đối UTC DATETIME; JSON ISO 8601 +07:00; TIME và DATE lịch sân là giờ địa phương. Chỉ hỗ trợ Asia/Ho_Chi_Minh và cơ sở không mở xuyên đêm. Lịch block nhiều ngày cho phép nếu hai đầu đúng bước slot/giờ mở cửa (các giờ đóng cửa ở giữa không được đặt).
- Sân ghép tối thiểu 2 sân đơn, cùng cơ sở/bộ môn; không ghép lồng. Xung đột dựa trên giao nhau của sân vật lý, nên 5A và 5B độc lập, nhưng cả hai xung đột với 7AB. Cấu hình thay đổi ảnh hưởng đơn/lịch tương lai bị từ chối bảo thủ, thay vì tự động hủy.
- Với TiDB, session dùng READ COMMITTED + pessimistic. Các mutation liên quan lịch, sân, bảng giá khóa dòng `facilities.id` trước khi kiểm tra/ghi. **Nhóm 4 phải dùng cùng khóa facility bằng `SELECT ... FOR UPDATE` trong cùng transaction trước khi đọc/ghi booking/slot và khi đổi/hủy/giải phóng giữ chỗ**; nếu không, không bảo đảm chống race. Không dùng khóa range đơn thuần vì TiDB không có gap lock tương tự MySQL. Không được commit giữa bước check và insert. Đây là khóa thô, ưu tiên tính đúng cho MVP, cần đo throughput 200 người dùng.
- Khi tính giá: HOLIDAY theo bảng holidays, nếu không là WEEKEND (T7/CN) hoặc WEEKDAY. Giá riêng sân ưu tiên hơn giá chung, sau đó priority lớn hơn thắng. Cùng phạm vi + priority + khoảng trùng bị 409. Thiếu giá bất kỳ đoạn nào trả 422. Tổng tiền segment làm tròn half-up tới VND; phần trăm giảm làm tròn xuống. Chưa tính discount membership vì DOCX chưa quy định tier/rate/cộng dồn. Nhóm 4 dùng cùng price engine, lưu snapshot bất biến vào booking_slots; hàm `quote` hiện trả tổng, cần mở rộng breakdown trước khi thực hiện preview-price của nhóm 4.
- Voucher scope một cơ sở; code unique toàn hệ thống, case-insensitive qua uppercase. Hạn hiệu lực xét thời điểm validate (start inclusive, end exclusive), giờ áp dụng xét slot. Validate chỉ là kiểm tra, không giữ lượt. Nhóm 4 cần chốt chính sách giữ/hoàn voucher theo trạng thái booking, khóa facility rồi khóa voucher (SELECT FOR UPDATE), kiểm tra lại hạn, quota, per-user và tính giá trong transaction, insert voucher_usages và tăng used_count nguyên tử khi ghi nhận sử dụng. Chưa triển khai redeem/restore vì nằm ngoài 21 endpoint.
- Xóa bảng giá là soft delete; block xóa vật lý có audit. Không xóa dữ liệu booking cũ. Giá/booking status phải được kiểm tra lại khi tích hợp.
- Chưa deploy, chưa chạy DDL/seed trên TiDB thật, chưa test deadlock/concurrency, chưa có Redis/worker, chưa có typed response schemas đầy đủ, chưa triển khai nhóm 4–7. Cần review schema với các thành viên trước khi dùng chung DB.

# Đặc tả triển khai — Nhóm API 4, 5, 6, 7

Tài liệu này mô tả **đúng những gì đã code** trong `backend/`, đối chiếu với đặc tả gốc [`../README.md`](../README.md). Toàn bộ request/response dùng `snake_case`, tiền là **số nguyên VND**, thời gian ISO 8601 kèm `+07:00`.

- Base URL: `http://127.0.0.1:8000/api/v1`
- Swagger: `/docs` · OpenAPI: [`openapi.json`](openapi.json)
- Tổng cộng: **25 endpoint** (Nhóm 4: 10, Nhóm 5: 5, Nhóm 6: 6, Nhóm 7: 4)

---

## 1. Quy ước chung

### 1.1 Xác thực & phân quyền

```
Authorization: Bearer <access_token>
```

JWT HS256, access token hết hạn sau **30 phút**, refresh 14 ngày. Vai trò: `CUSTOMER`, `STAFF`, `MANAGER`, `ADMIN`.

- `CUSTOMER`: chỉ thao tác trên đơn của mình.
- `STAFF` / `MANAGER`: bị giới hạn theo `facility_id` được gán (`enforce_facility_scope`).
- `ADMIN`: toàn hệ thống.
- Staff/Manager cơ sở A gọi API cơ sở B → `403 INSUFFICIENT_PERMISSION`.

Mock đăng nhập (Nhóm 1):

```http
POST /api/v1/auth/login
{"phone":"0900000004","password":"Password@123"}
```

### 1.2 Response envelope

Thành công:

```json
{
  "success": true,
  "data": { },
  "meta": { "timestamp": "2026-12-05T17:20:06+07:00", "trace_id": "req_9f8a7b6c5d" }
}
```

Danh sách có `pagination`:

```json
{
  "success": true,
  "data": [ ],
  "pagination": { "page": 1, "limit": 20, "total": 145, "total_pages": 8 },
  "meta": { "timestamp": "2026-12-05T17:20:06+07:00", "trace_id": "req_9f8a7b6c5d" }
}
```

Lỗi:

```json
{
  "success": false,
  "error": {
    "code": "SLOT_ALREADY_BOOKED",
    "message": "Khung giờ vừa bị người khác giữ chỗ hoặc đặt trước.",
    "details": [{ "court_id": 1, "date": "2026-12-10", "start_time": "18:00", "end_time": "19:00" }],
    "trace_id": "req_9f8a7b6c5d"
  }
}
```

Mọi response có header `X-Trace-Id`; response replay idempotency có thêm `Idempotency-Replayed: true`.

### 1.3 Idempotency

Bắt buộc với:

- `POST /bookings`
- `POST /bookings/recurring`
- `POST /bookings/{id}/payments`

Header: `Idempotency-Key: <uuid-v4>`.

- Gửi lặp cùng key + cùng payload → trả lại đúng kết quả cũ (HTTP 200, cùng `booking_id`/`payment_id`), không tạo bản ghi mới.
- Cùng key nhưng payload khác → `409 IDEMPOTENCY_KEY_REUSED`.
- Thiếu header → `400 MISSING_IDEMPOTENCY_KEY`.

### 1.4 Trạng thái

`booking_status`: `HOLDING → CONFIRMED → CHECKED_IN → COMPLETED`, nhánh `CANCELLED`, `EXPIRED`, `NO_SHOW`.

`payment_status`: `UNPAID`, `PARTIALLY_PAID`, `PAID`, `REFUND_PENDING`, `REFUNDED`.

---

## 2. Nhóm 4 — Tra cứu sân trống & Quản lý đặt sân (10 API)

| # | Method | Endpoint | Quyền |
|---|---|---|---|
| 4.1 | GET | `/facilities/{facility_id}/availability` | Public |
| 4.2 | POST | `/bookings/preview-price` | Authenticated |
| 4.3 | POST | `/bookings` | Customer / Staff+ |
| 4.4 | POST | `/bookings/recurring` | Customer / Staff+ |
| 4.5 | GET | `/bookings` | Authenticated (scoped) |
| 4.6 | GET | `/bookings/{booking_id}` | Owner / Staff+ |
| 4.7 | POST | `/bookings/{booking_id}/reschedule` | Owner / Staff+ |
| 4.8 | POST | `/bookings/{booking_id}/cancel` | Owner / Staff+ |
| 4.9 | POST | `/bookings/{booking_id}/check-in` | Staff / Manager / Admin |
| 4.10 | POST | `/bookings/{booking_id}/check-out` | Staff / Manager / Admin |

### 4.1 Tra cứu lịch trống

```http
GET /api/v1/facilities/1/availability?date=2026-12-10&sport_type=FOOTBALL
```

`sport_type` tùy chọn: `FOOTBALL | BADMINTON | PICKLEBALL | TENNIS`.

```json
{
  "success": true,
  "data": {
    "facility_id": 1,
    "facility_name": "Sân bóng Mini Phú Thọ",
    "date": "2026-12-10",
    "slot_step_minutes": 30,
    "courts": [
      {
        "court_id": 1,
        "name": "Sân 5A",
        "sport_type": "FOOTBALL",
        "is_composite": false,
        "status": "ACTIVE",
        "slots": [
          { "start_time": "17:00", "end_time": "17:30", "status": "AVAILABLE", "price": 200000 },
          { "start_time": "17:30", "end_time": "18:00", "status": "AVAILABLE", "price": 225000 },
          { "start_time": "18:00", "end_time": "18:30", "status": "BOOKED", "reason": "BOOKING", "price": 225000 }
        ]
      },
      {
        "court_id": 3,
        "name": "Sân 7AB (Ghép 5A + 5B)",
        "is_composite": true,
        "child_court_ids": [1, 2],
        "slots": [
          { "start_time": "18:00", "end_time": "18:30", "status": "UNAVAILABLE", "reason": "CHILD_COURT_BOOKED", "price": 450000 }
        ]
      }
    ]
  },
  "meta": { "timestamp": "2026-12-05T17:20:06+07:00", "trace_id": "req_..." }
}
```

Quy tắc trạng thái slot:

| status | reason | Ý nghĩa |
|---|---|---|
| `AVAILABLE` | — | Còn trống, `price` là giá 1 slot |
| `BOOKED` | `BOOKING` | Đã có đơn CONFIRMED/CHECKED_IN/COMPLETED |
| `HOLDING` | `HOLD` | Đang giữ chỗ online chưa thanh toán |
| `MAINTENANCE` | `COURT_BLOCK` | Lịch khóa sân |
| `UNAVAILABLE` | `CHILD_COURT_BOOKED` / `CHILD_COURT_HOLDING` / `CHILD_COURT_MAINTENANCE` | Sân ghép cha bị chặn bởi sân con |
| `UNAVAILABLE` | `PARENT_COURT_BOOKED` / `PARENT_COURT_BLOCKED` | Sân con bị chặn bởi sân cha |
| `UNAVAILABLE` | `COURT_INACTIVE` | Sân bảo trì/ngừng khai thác |
| `PAST` | `PAST` | Slot đã trôi qua trong ngày |

Sân con bị ảnh hưởng bởi sân cha và ngược lại (**kiểm tra đồ thị xung đột hai chiều**).

### 4.2 Tính giá dự kiến

```http
POST /api/v1/bookings/preview-price
```

```json
{
  "facility_id": 1,
  "items": [
    { "court_id": 1, "date": "2026-12-10", "start_time": "16:30", "end_time": "18:30" }
  ],
  "voucher_code": "CHAOBANMOI"
}
```

```json
{
  "success": true,
  "data": {
    "currency": "VND",
    "facility_id": 1,
    "breakdown": [
      {
        "court_id": 1, "court_name": "Sân 5A", "date": "2026-12-10",
        "segment": "16:30 - 17:00", "start_time": "16:30", "end_time": "17:00", "minutes": 30,
        "rule_name": "Giờ thường ngày thường",
        "unit_price_per_hour": 300000, "lighting_fee": 0, "subtotal": 150000
      },
      {
        "court_id": 1, "court_name": "Sân 5A", "date": "2026-12-10",
        "segment": "17:00 - 18:30", "start_time": "17:00", "end_time": "18:30", "minutes": 90,
        "rule_name": "Giờ vàng ngày thường",
        "unit_price_per_hour": 400000, "lighting_fee": 75000, "subtotal": 675000
      }
    ],
    "items": [{ "court_id": 1, "date": "2026-12-10", "start_time": "16:30", "end_time": "18:30", "total": 825000 }],
    "court_subtotal": 825000,
    "discount_amount": 50000,
    "grand_total": 775000,
    "voucher_code": "CHAOBANMOI",
    "deposit_rate": 0.3,
    "deposit_required": 232500
  }
}
```

Quy tắc tính giá:

1. Chọn `pricing_rules` theo `facility_id + sport_type + day_type + (court_id null hoặc đúng sân)`.
2. Ưu tiên: rule riêng của sân > rule chung; `priority` cao hơn; tạo sau hơn.
3. Tách khoảng đặt tại mọi biên khung giá, tính từng đoạn: `price_per_hour × phút / 60 + lighting_fee_per_hour × phút / 60` (làm tròn half-up, số nguyên).
4. Cộng dồn, áp voucher, tính cọc `grand_total × deposit_rate` (basis points).
5. Nếu thiếu bảng giá → `422 PRICING_RULE_NOT_FOUND`; sai bước slot/ngoài giờ mở cửa → `422 INVALID_TIME_RANGE`.

### 4.3 Tạo đơn đặt sân

```http
POST /api/v1/bookings
Authorization: Bearer <token>
Idempotency-Key: 7c9e6679-7425-40de-944b-e07fc1f90ae7
```

```json
{
  "facility_id": 1,
  "source": "ONLINE",
  "voucher_code": "CHAOBANMOI",
  "note": "Cho mình mượn thêm 1 quả bóng số 5",
  "items": [
    { "court_id": 1, "date": "2026-12-10", "start_time": "16:30", "end_time": "18:30" }
  ]
}
```

`source`:

- `ONLINE`: khách tự đặt → `HOLDING`, giữ chỗ **10 phút** (`hold_expires_at`), `payment_status = UNPAID`.
- `WALK_IN`: chỉ Staff/Manager/Admin, `customer_id` tùy chọn, `initial_status` = `CONFIRMED` (mặc định) hoặc `CHECKED_IN`, không có TTL.

Response `201 Created`:

```json
{
  "success": true,
  "data": {
    "booking_id": 5042,
    "booking_code": "BK-20261210-5042",
    "facility_id": 1,
    "customer_id": 4,
    "source": "ONLINE",
    "booking_status": "HOLDING",
    "payment_status": "UNPAID",
    "court_subtotal": 825000,
    "service_subtotal": 0,
    "discount_amount": 50000,
    "grand_total": 775000,
    "deposit_required": 232500,
    "paid_amount": 0,
    "remaining_amount": 775000,
    "hold_expires_at": "2026-12-05T17:30:00+07:00",
    "slot_count": 1,
    "first_slot": { "court_id": 1, "court_name": "Sân 5A", "date": "2026-12-10", "start_time": "16:30", "end_time": "18:30" },
    "created_at": "2026-12-05T17:20:00+07:00"
  }
}
```

Kiểm tra trước khi ghi:

- Sân tồn tại, thuộc cơ sở, `ACTIVE`, thời gian đúng bội số slot, trong giờ mở cửa, không ở quá khứ.
- Không trùng đơn đang `HOLDING` (còn hạn) / `CONFIRMED` / `CHECKED_IN`.
- Không trùng lịch khóa sân, không xung đột sân cha/con.
- Chống lạm dụng: mỗi khách tối đa **2 đơn HOLDING** active → đơn thứ 3 trả `429 MAX_ACTIVE_HOLDS_EXCEEDED`.
- Toàn bộ kiểm tra + ghi nằm trong `WRITE_LOCK` (tuần tự hóa) → 10 request đồng thời chỉ 1 thành công, 9 nhận `409 SLOT_ALREADY_BOOKED`.
- Giá được **snapshot** vào `booking_slots.price_breakdown_json`; sửa bảng giá sau đó không làm thay đổi đơn cũ.

### 4.4 Đặt lịch định kỳ

```http
POST /api/v1/bookings/recurring
```

```json
{
  "facility_id": 1,
  "court_ids": [1],
  "start_date": "2027-01-05",
  "end_date": "2027-01-26",
  "days_of_week": [1],
  "start_time": "18:00",
  "end_time": "19:00",
  "conflict_strategy": "SKIP_CONFLICTS"
}
```

`days_of_week`: 0 = Thứ 2 … 6 = Chủ nhật. Tối đa 60 buổi.

- `ALL_OR_NOTHING`: có bất kỳ buổi trùng → `409 RECURRING_CONFLICT`, **không tạo đơn nào**, `details` liệt kê buổi trùng.
- `SKIP_CONFLICTS`: tạo các buổi trống, trả `skipped_dates[]` kèm lý do.
- Đơn định kỳ được tạo ở trạng thái `CONFIRMED`, `payment_status = UNPAID` (cọc thu sau), cùng `recurring_group_id`.

```json
{
  "success": true,
  "data": {
    "recurring_group_id": "RG-A1B2C3D4E5F6",
    "conflict_strategy": "SKIP_CONFLICTS",
    "created_count": 3,
    "skipped_count": 1,
    "skipped_dates": [
      { "date": "2027-01-12", "reason": "SLOT_CONFLICT", "conflicts": [ { "court_id": 1, "reason": "SLOT_ALREADY_BOOKED" } ] }
    ],
    "bookings": [ { "booking_id": 6001, "booking_code": "BK-20270105-6001", "booking_status": "CONFIRMED" } ]
  }
}
```

### 4.5 Danh sách đơn

```http
GET /api/v1/bookings?facility_id=1&status=CONFIRMED&payment_status=PARTIALLY_PAID&date_from=2026-12-01&date_to=2026-12-31&page=1&limit=20
```

- `CUSTOMER`: luôn bị lọc `customer_id = chính mình`.
- `STAFF/MANAGER`: bắt buộc trong cơ sở được gán.
- `ADMIN`: có thể lọc bất kỳ cơ sở.
- Lọc theo ngày dựa trên `booking_slots.booking_date` (không phải ngày tạo).
- Sắp xếp mới nhất trước, trả `pagination`.

### 4.6 Chi tiết đơn

```http
GET /api/v1/bookings/5042
```

Trả đầy đủ: thông tin đơn, `slots[]` kèm `price_breakdown`, `services[]`, `payments[]`, tổng tiền, số còn lại. Đơn HOLDING đã quá hạn được tự chuyển `EXPIRED` khi đọc.

### 4.7 Đổi lịch

```http
POST /api/v1/bookings/5042/reschedule
```

```json
{
  "items": [
    { "court_id": 2, "date": "2026-12-12", "start_time": "19:00", "end_time": "20:00" }
  ],
  "reason": "Đổi sang sân 5B"
}
```

Điều kiện:

- Chỉ đơn `CONFIRMED`.
- Phải còn **≥ 6 giờ** trước giờ chơi, nếu không → `422 CANCELLATION_WINDOW_EXPIRED`.
- Trong khung 6–24 giờ: chỉ được đổi **1 lần** (`RESCHEDULE_LIMIT_REACHED`) và ngày mới trong vòng 7 ngày.
- Kiểm tra trùng lịch loại trừ chính đơn đang đổi; tính lại giá theo bảng giá hiện tại và cập nhật `reschedule_count`, audit log.

### 4.8 Hủy đơn & hoàn cọc

```http
POST /api/v1/bookings/5042/cancel
{"reason": "Bận việc"}
```

| Thời điểm hủy | Chính sách | Kết quả |
|---|---|---|
| Chưa thanh toán (HOLDING) | Hủy tự do | `CANCELLED`, không hoàn tiền |
| ≥ 24 giờ trước giờ chơi | Hoàn 100% tiền đã thu | Tạo payment `REFUND` **PENDING**, `payment_status = REFUND_PENDING` |
| 6 – < 24 giờ | Không hoàn tiền mặt, được đổi lịch 1 lần trong 7 ngày | `refund_amount = 0`, `reschedule_allowed = true` |
| < 6 giờ / NO_SHOW | Mất 100% cọc | `refund_amount = 0` |

```json
{
  "success": true,
  "data": {
    "booking_id": 5042,
    "booking_code": "BK-20261210-5042",
    "booking_status": "CANCELLED",
    "payment_status": "REFUND_PENDING",
    "hours_until_start": 48.5,
    "refund_amount": 232500,
    "refund_payment_id": 901,
    "refund_policy": "Hủy trước 24 giờ: hoàn 100% tiền cọc.",
    "reschedule_allowed": false,
    "cancelled_at": "2026-12-05T17:21:00+07:00"
  }
}
```

### 4.9 Check-in

```http
POST /api/v1/bookings/5042/check-in
```

Chỉ `CONFIRMED → CHECKED_IN`, ghi `checked_in_at`, audit log. Khách hàng gọi → `403`.

### 4.10 Check-out

```http
POST /api/v1/bookings/5042/check-out
{"settle_remaining": true, "provider": "CASH", "note": "Thu tại quầy"}
```

- Chỉ `CHECKED_IN → COMPLETED`.
- Nếu còn tiền và `settle_remaining = false` → `409 PAYMENT_INCOMPLETE` kèm `remaining_amount`.
- Nếu `settle_remaining = true` → tự tạo payment `FINAL` (CASH SUCCESS), cập nhật `paid_amount`, `payment_status = PAID`, trả hóa đơn chi tiết trong `data`.

---

## 3. Nhóm 5 — Thanh toán, Đặt cọc & Webhook (5 API)

| # | Method | Endpoint | Quyền |
|---|---|---|---|
| 5.1 | POST | `/bookings/{booking_id}/payments` | Owner / Staff+ |
| 5.2 | GET | `/payments/{payment_id}` | Owner / Staff+ |
| 5.3 | POST | `/webhooks/payment/{provider}` | Payment Gateway (HMAC) |
| 5.4 | POST | `/bookings/{booking_id}/refunds` | Manager / Admin |
| 5.5 | GET | `/payments` | Manager / Admin |

### 5.1 Khởi tạo giao dịch

```http
POST /api/v1/bookings/5042/payments
Idempotency-Key: <uuid-v4>
{"provider":"VIETQR","transaction_type":"DEPOSIT"}
```

- `provider`: `VIETQR | VNPAY | MOMO | CASH`
- `transaction_type`: `DEPOSIT | FINAL`
- `amount` tùy chọn, mặc định = tiền cọc còn thiếu (DEPOSIT) hoặc phần còn lại (FINAL).
- `CASH`: ghi nhận **SUCCESS ngay**, cộng `paid_amount`; nếu đơn đang `HOLDING` → chuyển `CONFIRMED`, xóa TTL.
- `VIETQR`: trả `qr_content` (URL ảnh VietQR) + `transfer_note`, trạng thái `PENDING`.
- `VNPAY`/`MOMO`: trả `payment_url` sandbox.

```json
{
  "success": true,
  "data": {
    "payment": {
      "payment_id": 9001, "booking_id": 5042, "provider": "VIETQR",
      "transaction_type": "DEPOSIT", "amount": 232500, "status": "PENDING",
      "provider_tx_id": null, "paid_at": null, "created_at": "2026-12-05T17:22:00+07:00"
    },
    "booking": { "booking_id": 5042, "booking_status": "HOLDING", "payment_status": "UNPAID", "paid_amount": 0 },
    "qr_content": "https://img.vietqr.io/image/970422-0123456789-compact2.png?amount=232500&addInfo=BK-20261210-5042&accountName=SPORTS%20VENUE",
    "bank": "Vietcombank", "account_no": "0123456789",
    "transfer_note": "BK-20261210-5042",
    "expires_at": "2026-12-05T17:32:00+07:00"
  }
}
```

Đơn đã hết hạn giữ chỗ → `409 BOOKING_HOLD_EXPIRED`. Đơn đã hủy/hoàn tất → `409 INVALID_BOOKING_STATUS`. Không còn gì để thu → `409 NOTHING_TO_PAY`.

### 5.2 Polling trạng thái giao dịch

```http
GET /api/v1/payments/9001
```

Trả `payment` (status, provider_tx_id, paid_at...). Owner hoặc Staff cùng cơ sở.

### 5.3 Webhook thanh toán

```http
POST /api/v1/webhooks/payment/vietqr
X-Signature: <hmac-sha256-hex>
X-Timestamp: 1764911400
```

**Công thức chữ ký:**

```
signature = HMAC_SHA256(WEBHOOK_SECRET, timestamp + "." + raw_body)  // hex
```

Xác thực theo thứ tự:

1. Đủ header + `|now - timestamp| ≤ 300s` (chống replay) → sai: `401 INVALID_SIGNATURE`.
2. `hmac.compare_digest` với raw body.
3. Payload hợp lệ.
4. `provider_tx_id` đã tồn tại → trả `200` với `duplicated = true`, **không cộng tiền lần 2**.
5. `amount >= deposit_required` → nếu nhỏ hơn: `422 AMOUNT_MISMATCH`.
6. Xử lý theo trạng thái đơn:

| Trạng thái đơn khi webhook đến | Xử lý | `resolution` |
|---|---|---|
| `HOLDING` | Cộng tiền, chuyển `CONFIRMED`, xóa TTL | `PAYMENT_CONFIRMED` |
| `EXPIRED`, slot gốc **còn trống** | Khôi phục `CONFIRMED`, ghi nhận thanh toán | `LATE_PAYMENT_RECOVERED` |
| `EXPIRED`, slot **đã bị đặt** | Giữ `EXPIRED`, ghi nhận tiền, `payment_status = REFUND_PENDING`, cảnh báo Manager | `LATE_PAYMENT_REFUND_PENDING` |
| `CANCELLED` / `NO_SHOW` | Ghi nhận tiền, `REFUND_PENDING` | `PAYMENT_ON_CANCELLED_BOOKING_REFUND_PENDING` |
| `status = FAILED` | Ghi payment `FAILED`, không cộng tiền | `PAYMENT_FAILED` |

```json
{
  "success": true,
  "data": {
    "duplicated": false,
    "resolution": "PAYMENT_CONFIRMED",
    "booking_id": 5042,
    "booking_code": "BK-20261210-5042",
    "booking_status": "CONFIRMED",
    "payment_id": 9002,
    "paid_amount": 232500,
    "payment_status": "PARTIALLY_PAID",
    "amount": 232500
  }
}
```

### 5.4 Hoàn cọc

```http
POST /api/v1/bookings/5042/refunds
{"amount": 232500, "reason": "Hủy trước 24h", "provider": "VIETQR"}
```

- Chỉ `MANAGER` / `ADMIN`, đúng cơ sở.
- Nếu đã có payment `REFUND` PENDING (do hủy đơn) → xác nhận luôn payment đó thành `SUCCESS` (không tạo trùng).
- Chưa có → tạo payment `REFUND` SUCCESS.
- Cập nhật `refunded_amount`; hoàn đủ → `payment_status = REFUNDED`, còn thiếu → `REFUND_PENDING`.
- Không còn gì để hoàn → `409 NOTHING_TO_REFUND`.

### 5.5 Đối soát dòng tiền

```http
GET /api/v1/payments?facility_id=1&provider=CASH&transaction_type=DEPOSIT&date_from=2026-12-01&date_to=2026-12-31&page=1&limit=20
```

Trả danh sách payment (kèm `booking_code`, `facility_id`) và trong `pagination` có thêm `collected_total`, `refunded_total`. Manager chỉ thấy cơ sở mình.

---

## 4. Nhóm 6 — Dịch vụ POS & Hóa đơn (6 API)

| # | Method | Endpoint | Quyền |
|---|---|---|---|
| 6.1 | GET | `/facilities/{facility_id}/pos/products` | Public / Staff+ |
| 6.2 | POST | `/facilities/{facility_id}/pos/products` | Manager / Admin |
| 6.3 | PATCH | `/pos/products/{product_id}` | Manager / Admin |
| 6.4 | POST | `/bookings/{booking_id}/services` | Staff / Manager |
| 6.5 | DELETE | `/bookings/{booking_id}/services/{item_id}` | Staff / Manager |
| 6.6 | GET | `/bookings/{booking_id}/invoice` | Owner / Staff+ |

### 6.1 Danh sách sản phẩm

```http
GET /api/v1/facilities/1/pos/products?category=DRINK
```

```json
{
  "success": true,
  "data": {
    "facility_id": 1,
    "products": [
      {
        "product_id": 1, "facility_id": 1, "name": "Nước khoáng Revive",
        "category": "DRINK", "unit": "chai", "unit_price": 15000,
        "stock_quantity": 100, "is_active": true
      }
    ]
  }
}
```

Public chỉ thấy sản phẩm đang bán; Staff+ có thể dùng `include_inactive=true`.

### 6.2 / 6.3 Tạo & cập nhật sản phẩm

```http
POST /api/v1/facilities/1/pos/products
{"name":"Trà đá","category":"DRINK","unit":"ly","unit_price":5000,"stock_quantity":50}
```

```http
PATCH /api/v1/pos/products/7
{"unit_price":7000,"stock_quantity":40,"is_active":true}
```

`category`: `DRINK | RENTAL | EQUIPMENT`. Cập nhật một phần (`exclude_unset`), audit log ghi before/after.

### 6.4 Thêm dịch vụ POS vào đơn

```http
POST /api/v1/bookings/5042/services
{"items":[{"product_id":1,"quantity":4},{"product_id":3,"quantity":1}]}
```

```json
{
  "success": true,
  "data": {
    "booking_id": 5042,
    "added_items": [
      { "item_id": 901, "product_id": 1, "name": "Nước khoáng Revive", "unit_price": 15000, "quantity": 4, "line_total": 60000 },
      { "item_id": 902, "product_id": 3, "name": "Thuê bộ áo bib (10 cái)", "unit_price": 30000, "quantity": 1, "line_total": 30000 }
    ],
    "court_subtotal": 825000,
    "service_subtotal": 90000,
    "discount_amount": 50000,
    "grand_total": 865000,
    "paid_amount": 232500,
    "remaining_amount": 632500,
    "payment_status": "PARTIALLY_PAID"
  }
}
```

- Chỉ cho đơn `CONFIRMED` hoặc `CHECKED_IN` (trước check-out).
- Snapshot tên + đơn giá tại thời điểm bán.
- Trừ kho trong transaction; thiếu hàng → `409 INSUFFICIENT_STOCK` kèm `available`.
- Tính lại `service_subtotal`, `grand_total`, `remaining_amount`; nếu đơn đã PAID mà thêm dịch vụ → tự chuyển `PARTIALLY_PAID`.

### 6.5 Xóa dịch vụ

```http
DELETE /api/v1/bookings/5042/services/902
```

Hoàn lại tồn kho, tính lại tổng tiền. Sau `COMPLETED` → `409` (không cho sửa hóa đơn đã chốt).

### 6.6 Hóa đơn tổng hợp

```http
GET /api/v1/bookings/5042/invoice
```

```json
{
  "success": true,
  "data": {
    "invoice_no": "INV-BK-20261210-5042",
    "booking_id": 5042,
    "booking_code": "BK-20261210-5042",
    "booking_status": "CHECKED_IN",
    "payment_status": "PARTIALLY_PAID",
    "issued_at": "2026-12-05T17:23:00+07:00",
    "customer": { "customer_id": 4 },
    "lines": [
      { "line_type": "COURT", "description": "Tiền sân Sân 5A 2026-12-10 16:30-18:30", "quantity": 1, "unit_price": 825000, "line_total": 825000 },
      { "line_type": "POS", "item_id": 901, "description": "Nước khoáng Revive", "quantity": 4, "unit_price": 15000, "line_total": 60000 }
    ],
    "summary": {
      "court_subtotal": 825000, "service_subtotal": 60000, "subtotal": 885000,
      "discount_amount": 50000, "grand_total": 835000, "deposit_required": 232500,
      "paid_amount": 232500, "refunded_amount": 0, "remaining_amount": 602500, "currency": "VND"
    },
    "payments": [ { "payment_id": 9001, "provider": "CASH", "transaction_type": "DEPOSIT", "amount": 232500, "status": "SUCCESS" } ]
  }
}
```

---

## 5. Nhóm 7 — Báo cáo, Thống kê & Audit Log (4 API)

| # | Method | Endpoint | Quyền |
|---|---|---|---|
| 7.1 | GET | `/reports/revenue` | Manager / Admin |
| 7.2 | GET | `/reports/occupancy` | Manager / Admin |
| 7.3 | GET | `/reports/customers/debts` | Manager / Admin |
| 7.4 | GET | `/audit-logs` | Manager / Admin |

Mặc định kỳ báo cáo: từ đầu tháng hiện tại đến hôm nay; tối đa 366 ngày; `date_to < date_from` → `422 INVALID_TIME_RANGE`.

### 7.1 Doanh thu

```http
GET /api/v1/reports/revenue?facility_id=1&date_from=2026-12-01&date_to=2026-12-31&group_by=day
```

`group_by = day | month`.

```json
{
  "success": true,
  "data": {
    "facility_id": 1,
    "period": { "date_from": "2026-12-01", "date_to": "2026-12-31", "group_by": "day" },
    "currency": "VND",
    "summary": {
      "court_revenue": 8250000,
      "pos_revenue": 1275000,
      "discount_amount": 250000,
      "net_revenue": 9275000,
      "deposits_collected": 2325000,
      "refunds": 500000,
      "collected": 8500000,
      "net_collected": 8000000,
      "booking_count": 24,
      "completed_count": 18
    },
    "by_provider": [
      { "provider": "CASH", "collected": 6000000, "refunded": 0, "net": 6000000, "transaction_count": 15 },
      { "provider": "VIETQR", "collected": 2500000, "refunded": 500000, "net": 2000000, "transaction_count": 9 }
    ],
    "series": [
      { "period": "2026-12-01", "court_revenue": 675000, "pos_revenue": 90000, "discount_amount": 0, "net_revenue": 765000, "collected": 232500, "refunded": 0, "net_collected": 232500 }
    ]
  }
}
```

- Doanh thu sân/POS ghi nhận theo **ngày chơi** (`booking_slots.booking_date`), chỉ tính đơn `CONFIRMED`, `CHECKED_IN`, `COMPLETED`.
- Tiền thực thu/hoàn ghi nhận theo **ngày `paid_at`** của payment SUCCESS, tách theo provider.
- Manager chỉ xem cơ sở của mình; gọi cơ sở khác → `403`.

### 7.2 Tỷ lệ lấp đầy

```http
GET /api/v1/reports/occupancy?facility_id=1&date_from=2026-12-01&date_to=2026-12-31
```

```json
{
  "success": true,
  "data": {
    "facility_id": 1,
    "period": { "date_from": "2026-12-01", "date_to": "2026-12-31" },
    "summary": {
      "available_minutes": 200000,
      "booked_minutes": 45000,
      "occupancy_rate": 22.5,
      "peak_occupancy_rate": 48.1,
      "off_peak_occupancy_rate": 15.3
    },
    "courts": [
      {
        "court_id": 1, "court_name": "Sân 5A", "facility_id": 1, "sport_type": "FOOTBALL",
        "available_minutes": 40000, "booked_minutes": 12000, "occupancy_rate": 30.0,
        "peak": { "available_minutes": 8000, "booked_minutes": 6000, "occupancy_rate": 75.0 },
        "off_peak": { "available_minutes": 32000, "booked_minutes": 6000, "occupancy_rate": 18.75 }
      }
    ],
    "by_hour": [
      { "hour": "17:00", "booked_minutes": 3000, "available_minutes": 6200, "occupancy_rate": 48.39 }
    ]
  }
}
```

- Giờ vàng mặc định **17:00–21:00**, còn lại là giờ thường.
- Thời gian khả dụng = (giờ đóng − giờ mở) × số ngày × số sân − thời gian khóa sân.
- Thời gian đã đặt lấy từ `booking_slots` của đơn CONFIRMED/CHECKED_IN/COMPLETED.

### 7.3 Công nợ khách hàng

```http
GET /api/v1/reports/customers/debts?facility_id=1&only_recurring=true
```

```json
{
  "success": true,
  "data": {
    "generated_at": "2026-12-05T17:24:00+07:00",
    "total_debt": 3045000,
    "customer_count": 2,
    "customers": [
      {
        "customer_id": 5,
        "customer_name": "Hoàng Khách",
        "phone": "0900000005",
        "membership_tier": "STANDARD",
        "total_debt": 2025000,
        "recurring_debt": 2025000,
        "booking_count": 3,
        "bookings": [
          { "booking_id": 6101, "booking_code": "BK-20261208-6101", "booking_status": "CONFIRMED", "payment_status": "UNPAID", "grand_total": 675000, "paid_amount": 0, "remaining_amount": 675000, "recurring_group_id": "RG-DEMO0001" }
        ]
      }
    ]
  }
}
```

Chỉ tính đơn `CONFIRMED` / `CHECKED_IN` còn `remaining_amount > 0`.

### 7.4 Audit log

```http
GET /api/v1/audit-logs?actor_id=3&action=BOOKING_CANCELLED&date_from=2026-12-01&date_to=2026-12-31&page=1&limit=20
```

```json
{
  "success": true,
  "data": [
    {
      "audit_id": 120,
      "actor_id": 4,
      "actor_role": "CUSTOMER",
      "facility_id": 1,
      "action": "BOOKING_CANCELLED",
      "entity_type": "BOOKING",
      "entity_id": 5042,
      "before": "{\"booking_status\":\"HOLDING\",\"paid_amount\":0}",
      "after": "{\"booking_status\":\"CANCELLED\",\"refund_amount\":0}",
      "ip_address": "127.0.0.1",
      "created_at": "2026-12-05T17:25:00+07:00"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "total_pages": 1 }
}
```

Các action được ghi: `BOOKING_CREATED`, `RECURRING_BOOKING_CREATED`, `BOOKING_RESCHEDULED`, `BOOKING_CANCELLED`, `BOOKING_CHECKED_IN`, `BOOKING_CHECKED_OUT`, `BOOKING_EXPIRED`, `BOOKING_NO_SHOW`, `PAYMENT_CREATED`, `PAYMENT_SUCCEEDED`, `LATE_PAYMENT_RECOVERED`, `LATE_PAYMENT_UNRECOVERABLE`, `REFUND_PROCESSED`, `POS_PRODUCT_CREATED`, `POS_PRODUCT_UPDATED`, `POS_SERVICES_ADDED`, `POS_SERVICE_REMOVED`.

Manager chỉ thấy log có `facility_id` thuộc cơ sở mình; Admin thấy tất cả.

---

## 6. Background jobs

| Job | Chu kỳ | Hành vi |
|---|---|---|
| Giải phóng giữ chỗ | 60 giây | `HOLDING` có `hold_expires_at <= now` → `EXPIRED`, nhả sân, ghi audit |
| Đánh dấu NO_SHOW | 15 phút | `CONFIRMED` quá 30 phút sau `start_time` chưa check-in → `NO_SHOW` |

Chạy thủ công:

```powershell
python -m app.jobs expire-holds
python -m app.jobs no-show
```

Tắt khi test bằng `SV_DISABLE_JOBS=true`. Đọc chi tiết đơn cũng tự chuyển HOLDING quá hạn sang EXPIRED.

---

## 7. Mã lỗi đã triển khai

| HTTP | Code | Tình huống |
|---|---|---|
| 400 | `MISSING_IDEMPOTENCY_KEY` | Thiếu header ở API tạo đơn/thanh toán |
| 401 | `TOKEN_EXPIRED` / `INVALID_TOKEN` / `UNAUTHORIZED` | Token hết hạn/sai/thiếu |
| 401 | `INVALID_SIGNATURE` | Webhook sai HMAC hoặc timestamp ngoài 5 phút |
| 403 | `INSUFFICIENT_PERMISSION` | Sai vai trò hoặc khác cơ sở |
| 404 | `RESOURCE_NOT_FOUND` | Không thấy cơ sở/sân/đơn/payment/sản phẩm |
| 409 | `SLOT_ALREADY_BOOKED` | Slot vừa bị giữ/đặt |
| 409 | `COMPOSITE_COURT_CONFLICT` | Xung đột sân cha/con |
| 409 | `COURT_UNDER_MAINTENANCE` | Trùng lịch khóa sân hoặc sân ngừng hoạt động |
| 409 | `BOOKING_HOLD_EXPIRED` | Thanh toán sau khi hết TTL |
| 429 | `MAX_ACTIVE_HOLDS_EXCEEDED` | Quá 2 đơn HOLDING |
| 409 | `INSUFFICIENT_STOCK` | Kho POS không đủ |
| 409 | `INVALID_BOOKING_STATUS` | Sai trạng thái cho thao tác |
| 409 | `PAYMENT_INCOMPLETE` | Check-out khi còn nợ |
| 409 | `NOTHING_TO_PAY` / `NOTHING_TO_REFUND` | Không còn khoản thu/hoàn |
| 409 | `RECURRING_CONFLICT` | Chuỗi định kỳ trùng (ALL_OR_NOTHING) |
| 409 | `IDEMPOTENCY_KEY_REUSED` | Cùng key, payload khác |
| 422 | `INVALID_TIME_RANGE` | Giờ sai, ngoài giờ mở cửa, quá khứ |
| 422 | `PRICING_RULE_NOT_FOUND` | Thiếu bảng giá |
| 422 | `VOUCHER_NOT_APPLICABLE` | Voucher hết hạn/hết lượt/không đủ điều kiện |
| 422 | `CANCELLATION_WINDOW_EXPIRED` | Quá mốc 6 giờ để đổi/hủy |
| 422 | `RESCHEDULE_LIMIT_REACHED` / `RESCHEDULE_WINDOW_INVALID` | Vượt lượt/7 ngày |
| 422 | `AMOUNT_MISMATCH` / `AMOUNT_EXCEEDED` | Tiền webhook/thanh toán sai |
| 422 | `VALIDATION_ERROR` | Pydantic validate |
| 429 | `MAX_ACTIVE_HOLDS_EXCEEDED` | Chống giữ chỗ ảo |
| 500 | `INTERNAL_ERROR` | Lỗi ngoài dự kiến (có trace_id) |

---

## 8. Kiểm thử — 25/25 pass

```powershell
cd backend
python -m pytest -q     # 25 passed
```

Bản đồ 8 kịch bản trọng yếu (mục 3.2 đặc tả) → test:

| # | Kịch bản | Test |
|---|---|---|
| 1 | Race Condition 10 request cùng slot | `test_race_condition_only_one_booking` |
| 2 | Idempotency gửi lặp 3 lần | `test_idempotency_same_key_creates_one_booking` |
| 3 | Composite Court 2 chiều + mở lại sau hủy | `test_availability_and_composite_two_way` |
| 4 | Cross-Segment Pricing 16:30–18:30 | `test_preview_price_cross_segment_and_voucher` |
| 5 | Price Snapshot Immutability | `test_price_snapshot_immutable` |
| 6 | Duplicate Webhook không cộng tiền 2 lần | `test_payment_qr_then_webhook_and_duplicate` |
| 7 | Late Webhook → REFUND_PENDING, đơn mới nguyên vẹn | `test_late_webhook_keeps_new_booking_and_marks_refund_pending` |
| 8 | Anti-Abuse Hold (đơn thứ 3 bị 429) | `test_anti_abuse_max_two_holds` |

Ngoài ra: preview-price, reschedule, hủy theo 3 mốc giờ, check-in/out + POS, RBAC theo vai trò/cơ sở, voucher hết hạn, webhook sai chữ ký/replay timestamp, tồn kho, hóa đơn, báo cáo doanh thu/occupancy/công nợ/audit.

---

## 9. Sai khác có chủ đích so với bản đặc tả

1. **`lighting_fee` trong breakdown** là **số tiền của đoạn** (đã nhân theo số phút), không phải đơn giá/giờ. Ví dụ 17:00–18:30 với 50.000đ/h → 75.000đ; `subtotal` = tiền sân + đèn. Cách này khớp với ví dụ tổng 675.000đ của đặc tả.
2. **Đơn định kỳ** tạo trạng thái `CONFIRMED` (không tạo 10 phút HOLDING cho từng buổi) để tránh vượt giới hạn 2 hold và phù hợp luồng thu cọc sau.
3. **Đơn CANCELLED/EXPIRED/NO_SHOW** trả `remaining_amount = 0` (không còn nghĩa vụ thu tiền).
4. **Availability** trả thêm trạng thái `PAST` cho các slot đã trôi qua trong ngày và `price = null` nếu thiếu rule.
5. **Cổng thanh toán mô phỏng** (QR URL/payment URL sandbox), nhưng **chữ ký webhook là thật** (HMAC-SHA256 + timestamp) để kiểm thử bảo mật.
6. **Audit log có thêm `facility_id`** (không nằm trong schema gốc) để Manager xem đúng phạm vi cơ sở.
7. **Chống race condition** dùng `WRITE_LOCK` + SQLite transaction trong 1 process; môi trường nhiều instance cần thay bằng PostgreSQL row lock / Redis lock như khuyến nghị ở mục 1.4 của đặc tả.

"""Pydantic schemas cho request của Nhóm 1-7."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

TIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"
PHONE_PATTERN = r"^(?:0|\+84)[35789]\d{8}$"
EMAIL_PATTERN = r"^[^\s@]+@[^\s@]+\.[^\s@]+$"

SportType = Literal["FOOTBALL", "BADMINTON", "PICKLEBALL", "TENNIS"]
DayType = Literal["WEEKDAY", "WEEKEND", "HOLIDAY"]
FacilityStatus = Literal["ACTIVE", "INACTIVE"]
CourtStatus = Literal["ACTIVE", "MAINTENANCE", "RETIRED", "INACTIVE"]
DiscountType = Literal["FIXED", "PERCENT", "FIXED_AMOUNT", "PERCENTAGE"]
BookingSource = Literal["ONLINE", "WALK_IN"]
ConflictStrategy = Literal["ALL_OR_NOTHING", "SKIP_CONFLICTS"]
PaymentProvider = Literal["VIETQR", "VNPAY", "MOMO", "CASH"]
TransactionType = Literal["DEPOSIT", "FINAL"]


# --------------------------------------------------------------------------- Group 1: Auth & Users
class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=8, max_length=20, pattern=PHONE_PATTERN)
    email: str | None = Field(default=None, max_length=120, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=6, max_length=100)


class LoginRequest(BaseModel):
    phone: str | None = Field(default=None, min_length=8, max_length=20)
    identifier: str | None = Field(default=None, min_length=3, max_length=120)
    password: str = Field(min_length=6, max_length=100)

    @model_validator(mode="after")
    def check_identifier(self) -> "LoginRequest":
        if not (self.phone or self.identifier):
            raise ValueError("Cần cung cấp phone hoặc identifier")
        return self


class RefreshTokenRequest(BaseModel):
    refresh_token: str = Field(min_length=10, max_length=2048)


class LogoutRequest(BaseModel):
    refresh_token: str | None = Field(default=None, min_length=10, max_length=2048)


class UserMeUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=120)
    email: str | None = Field(default=None, max_length=120, pattern=EMAIL_PATTERN)
    old_password: str | None = Field(default=None, min_length=1, max_length=100)
    current_password: str | None = Field(default=None, min_length=1, max_length=100)
    new_password: str | None = Field(default=None, min_length=6, max_length=100)


# --------------------------------------------------------------------------- Group 2: Facilities, Courts & Blocks
class FacilityCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    address: str = Field(min_length=2, max_length=255)
    open_time: str = Field(default="06:00", pattern=TIME_PATTERN)
    close_time: str = Field(default="23:00", pattern=TIME_PATTERN)
    slot_step_minutes: Literal[30, 60] = 30
    deposit_rate: float = Field(default=0.3, ge=0.0, le=1.0)
    timezone: str = Field(default="Asia/Ho_Chi_Minh", max_length=40)
    amenities: str | list[str] | None = None
    status: FacilityStatus = "ACTIVE"

    @model_validator(mode="after")
    def check_hours(self) -> "FacilityCreate":
        if self.close_time <= self.open_time:
            raise ValueError("close_time phải lớn hơn open_time")
        return self


class FacilityUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    address: str | None = Field(default=None, min_length=2, max_length=255)
    open_time: str | None = Field(default=None, pattern=TIME_PATTERN)
    close_time: str | None = Field(default=None, pattern=TIME_PATTERN)
    slot_step_minutes: Literal[30, 60] | None = None
    deposit_rate: float | None = Field(default=None, ge=0.0, le=1.0)
    timezone: str | None = Field(default=None, max_length=40)
    amenities: str | list[str] | None = None
    status: FacilityStatus | None = None

    @model_validator(mode="after")
    def check_hours(self) -> "FacilityUpdate":
        if self.open_time is not None and self.close_time is not None and self.close_time <= self.open_time:
            raise ValueError("close_time phải lớn hơn open_time")
        return self


class CourtCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    sport_type: SportType
    is_composite: bool = False
    child_court_ids: list[int] = Field(default_factory=list, max_length=50)
    status: CourtStatus = "ACTIVE"


class CourtUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    sport_type: SportType | None = None
    is_composite: bool | None = None
    child_court_ids: list[int] | None = Field(default=None, max_length=50)
    status: CourtStatus | None = None


class CourtBlockCreate(BaseModel):
    start_at: datetime
    end_at: datetime
    reason: str = Field(min_length=1, max_length=255)

    @model_validator(mode="after")
    def check_range(self) -> "CourtBlockCreate":
        if self.end_at <= self.start_at:
            raise ValueError("end_at phải lớn hơn start_at")
        return self


# --------------------------------------------------------------------------- Group 3: Pricing Rules & Vouchers
class PricingRuleCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    sport_type: SportType
    court_id: int | None = Field(default=None, gt=0)
    day_type: DayType = "WEEKDAY"
    start_time: str = Field(pattern=TIME_PATTERN)
    end_time: str = Field(pattern=TIME_PATTERN)
    price_per_hour: int = Field(ge=0)
    lighting_fee_per_hour: int = Field(default=0, ge=0)
    priority: int = Field(default=0, ge=0, le=10_000)
    is_active: bool = True

    @model_validator(mode="after")
    def check_range(self) -> "PricingRuleCreate":
        if self.end_time <= self.start_time:
            raise ValueError("end_time phải lớn hơn start_time")
        return self


class PricingRuleUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    sport_type: SportType | None = None
    court_id: int | None = Field(default=None, gt=0)
    day_type: DayType | None = None
    start_time: str | None = Field(default=None, pattern=TIME_PATTERN)
    end_time: str | None = Field(default=None, pattern=TIME_PATTERN)
    price_per_hour: int | None = Field(default=None, ge=0)
    lighting_fee_per_hour: int | None = Field(default=None, ge=0)
    priority: int | None = Field(default=None, ge=0, le=10_000)
    is_active: bool | None = None

    @model_validator(mode="after")
    def check_range(self) -> "PricingRuleUpdate":
        if self.start_time is not None and self.end_time is not None and self.end_time <= self.start_time:
            raise ValueError("end_time phải lớn hơn start_time")
        return self


class VoucherCreate(BaseModel):
    code: str = Field(min_length=1, max_length=40, pattern=r"^[a-zA-Z0-9_-]+$")
    facility_id: int | None = Field(default=None, gt=0)
    name: str = Field(min_length=1, max_length=120)
    discount_type: DiscountType = "FIXED"
    discount_value: int = Field(gt=0)
    max_discount: int | None = Field(default=None, ge=0)
    min_order_value: int = Field(default=0, ge=0)
    usage_limit: int | None = Field(default=None, gt=0)
    valid_from: datetime | None = None
    valid_to: datetime | None = None
    is_active: bool = True

    @model_validator(mode="after")
    def check_voucher(self) -> "VoucherCreate":
        if self.valid_from is not None and self.valid_to is not None and self.valid_to <= self.valid_from:
            raise ValueError("valid_to phải lớn hơn valid_from")
        if self.discount_type in ("PERCENT", "PERCENTAGE") and self.discount_value > 100:
            raise ValueError("discount_value phần trăm không được vượt quá 100")
        return self


# --------------------------------------------------------------------------- Group 4-7: Bookings, Payments, POS


class BookingItemIn(BaseModel):
    court_id: int = Field(gt=0)
    date: date
    start_time: str = Field(pattern=TIME_PATTERN)
    end_time: str = Field(pattern=TIME_PATTERN)

    @model_validator(mode="after")
    def check_range(self) -> "BookingItemIn":
        if self.end_time <= self.start_time:
            raise ValueError("end_time phải lớn hơn start_time")
        return self


class PreviewPriceRequest(BaseModel):
    facility_id: int = Field(gt=0)
    items: list[BookingItemIn] = Field(min_length=1, max_length=60)
    voucher_code: str | None = Field(default=None, max_length=40)
    source: BookingSource = "ONLINE"
    deposit_rate: float | None = Field(default=None, ge=0, le=1)


class BookingCreateRequest(BaseModel):
    facility_id: int = Field(gt=0)
    items: list[BookingItemIn] = Field(min_length=1, max_length=20)
    voucher_code: str | None = Field(default=None, max_length=40)
    note: str | None = Field(default=None, max_length=500)
    source: BookingSource = "ONLINE"
    deposit_rate: float | None = Field(default=None, ge=0, le=1)
    customer_id: int | None = Field(default=None, gt=0)
    initial_status: Literal["CONFIRMED", "CHECKED_IN"] | None = None
    deposit_rate: float | None = Field(default=None, ge=0, le=1)


class RecurringBookingRequest(BaseModel):
    facility_id: int = Field(gt=0)
    court_ids: list[int] = Field(min_length=1, max_length=5)
    start_date: date
    end_date: date
    days_of_week: list[int] = Field(min_length=1, max_length=7)
    start_time: str = Field(pattern=TIME_PATTERN)
    end_time: str = Field(pattern=TIME_PATTERN)
    conflict_strategy: ConflictStrategy = "ALL_OR_NOTHING"
    voucher_code: str | None = Field(default=None, max_length=40)
    note: str | None = Field(default=None, max_length=500)
    source: BookingSource = "ONLINE"
    deposit_rate: float | None = Field(default=None, ge=0, le=1)

    @field_validator("days_of_week")
    @classmethod
    def valid_days(cls, value: list[int]) -> list[int]:
        if any(day < 0 or day > 6 for day in value):
            raise ValueError("days_of_week phải nằm trong 0..6 (0 = Thứ 2)")
        return sorted(set(value))

    @model_validator(mode="after")
    def check_range(self) -> "RecurringBookingRequest":
        if self.end_date < self.start_date:
            raise ValueError("end_date phải >= start_date")
        if self.end_time <= self.start_time:
            raise ValueError("end_time phải lớn hơn start_time")
        return self


class RescheduleRequest(BaseModel):
    items: list[BookingItemIn] = Field(min_length=1, max_length=20)
    reason: str | None = Field(default=None, max_length=255)


class CancelRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=255)


class CheckOutRequest(BaseModel):
    settle_remaining: bool = False
    provider: PaymentProvider = "CASH"
    note: str | None = Field(default=None, max_length=255)


class PaymentCreateRequest(BaseModel):
    provider: PaymentProvider = "VIETQR"
    transaction_type: TransactionType = "DEPOSIT"
    amount: int | None = Field(default=None, gt=0)
    note: str | None = Field(default=None, max_length=255)


class WebhookPayload(BaseModel):
    provider_tx_id: str = Field(min_length=3, max_length=80)
    booking_code: str = Field(min_length=3, max_length=32)
    amount: int = Field(gt=0)
    status: Literal["SUCCESS", "FAILED"] = "SUCCESS"
    paid_at: datetime | None = None


class RefundRequest(BaseModel):
    amount: int | None = Field(default=None, gt=0)
    reason: str | None = Field(default=None, max_length=255)
    provider: PaymentProvider = "VIETQR"


class ProductCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    category: Literal["DRINK", "RENTAL", "EQUIPMENT"] = "DRINK"
    unit: str = Field(default="chai", max_length=20)
    unit_price: int = Field(gt=0)
    stock_quantity: int = Field(default=0, ge=0)
    is_active: bool = True


class ProductUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    category: Literal["DRINK", "RENTAL", "EQUIPMENT"] | None = None
    unit: str | None = Field(default=None, max_length=20)
    unit_price: int | None = Field(default=None, gt=0)
    stock_quantity: int | None = Field(default=None, ge=0)
    is_active: bool | None = None


class ServiceItemIn(BaseModel):
    product_id: int = Field(gt=0)
    quantity: int = Field(gt=0, le=100)


class ServiceAddRequest(BaseModel):
    items: list[ServiceItemIn] = Field(min_length=1, max_length=20)


class VoucherValidateRequest(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    facility_id: int = Field(gt=0)
    subtotal: int | None = Field(default=None, ge=0)
    items: list[BookingItemIn] | None = Field(default=None, min_length=1, max_length=50)

    @model_validator(mode="after")
    def check_target(self) -> "VoucherValidateRequest":
        if self.subtotal is None and not self.items:
            raise ValueError("Cần cung cấp subtotal hoặc items để kiểm tra voucher")
        return self

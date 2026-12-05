"""Pydantic schemas cho request của Nhóm 4-7."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

TIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"

SportType = Literal["FOOTBALL", "BADMINTON", "PICKLEBALL", "TENNIS"]
BookingSource = Literal["ONLINE", "WALK_IN"]
ConflictStrategy = Literal["ALL_OR_NOTHING", "SKIP_CONFLICTS"]
PaymentProvider = Literal["VIETQR", "VNPAY", "MOMO", "CASH"]
TransactionType = Literal["DEPOSIT", "FINAL"]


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
    items: list[BookingItemIn] = Field(min_length=1, max_length=20)
    voucher_code: str | None = Field(default=None, max_length=40)
    source: BookingSource = "ONLINE"


class BookingCreateRequest(BaseModel):
    facility_id: int = Field(gt=0)
    items: list[BookingItemIn] = Field(min_length=1, max_length=20)
    voucher_code: str | None = Field(default=None, max_length=40)
    note: str | None = Field(default=None, max_length=500)
    source: BookingSource = "ONLINE"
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

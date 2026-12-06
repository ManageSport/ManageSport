"""Seed dữ liệu nền (Nhóm 1-3 mock) + lịch sử demo cho báo cáo Nhóm 7."""

from __future__ import annotations

import os
import sys
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import SessionLocal, init_db
from .models import (
    Booking,
    BookingService,
    Court,
    CourtComposition,
    Facility,
    FacilityStaff,
    Payment,
    PosProduct,
    PricingRule,
    User,
    Voucher,
)
from .pricing import compute_price
from .schemas import BookingItemIn
from .security import MANAGER_ROLES, STAFF_ROLES, hash_password
from .services.booking_service import _assign_slots
from .timeutil import combine, hhmm_to_minutes, now_naive, today_vn

PASSWORD = "Password@123"


def _seed_users(db: Session, facilities: dict[int, Facility]) -> dict[str, User]:
    users = {
        "admin": User(
            full_name="Nguyễn Quản Trị",
            phone="0900000001",
            email="admin@sportsvenue.vn",
            password_hash=hash_password(PASSWORD),
            role="ADMIN",
            membership_tier="STANDARD",
        ),
        "manager1": User(
            full_name="Trần Quản Lý",
            phone="0900000002",
            email="manager1@sportsvenue.vn",
            password_hash=hash_password(PASSWORD),
            role="MANAGER",
            membership_tier="STANDARD",
            facility_id=facilities[1].id,
        ),
        "staff1": User(
            full_name="Lê Nhân Viên",
            phone="0900000003",
            email="staff1@sportsvenue.vn",
            password_hash=hash_password(PASSWORD),
            role="STAFF",
            membership_tier="STANDARD",
            facility_id=facilities[1].id,
        ),
        "customer1": User(
            full_name="Phạm Khách Hàng",
            phone="0900000004",
            email="customer1@gmail.com",
            password_hash=hash_password(PASSWORD),
            role="CUSTOMER",
            membership_tier="GOLD",
        ),
        "customer2": User(
            full_name="Hoàng Khách",
            phone="0900000005",
            email="customer2@gmail.com",
            password_hash=hash_password(PASSWORD),
            role="CUSTOMER",
            membership_tier="STANDARD",
        ),
        "manager2": User(
            full_name="Vũ Quản Lý 2",
            phone="0900000006",
            email="manager2@sportsvenue.vn",
            password_hash=hash_password(PASSWORD),
            role="MANAGER",
            membership_tier="STANDARD",
            facility_id=facilities[2].id,
        ),
    }
    db.add_all(users.values())
    db.flush()
    return users


def _seed_facilities(db: Session) -> dict[int, Facility]:
    facility1 = Facility(
        name="Sân bóng Mini Phú Thọ",
        address="219 Lý Thường Kiệt, Quận 11, TP.HCM",
        open_time="06:00",
        close_time="23:00",
        slot_step_minutes=30,
        deposit_rate_bps=3000,
        amenities="Bãi xe, phòng thay đồ, căng tin, wifi",
    )
    facility2 = Facility(
        name="Cụm sân Tân Bình",
        address="45 Hoàng Văn Thụ, Tân Bình, TP.HCM",
        open_time="06:00",
        close_time="22:00",
        slot_step_minutes=60,
        deposit_rate_bps=5000,
        amenities="Bãi xe, đèn LED, căng tin",
    )
    db.add_all([facility1, facility2])
    db.flush()
    return {1: facility1, 2: facility2}


def _seed_courts(db: Session, facilities: dict[int, Facility]) -> dict[str, Court]:
    f1 = facilities[1].id
    f2 = facilities[2].id
    courts = {
        "5A": Court(facility_id=f1, name="Sân 5A", sport_type="FOOTBALL"),
        "5B": Court(facility_id=f1, name="Sân 5B", sport_type="FOOTBALL"),
        "7AB": Court(facility_id=f1, name="Sân 7AB (Ghép 5A + 5B)", sport_type="FOOTBALL", is_composite=True),
        "CL1": Court(facility_id=f1, name="Sân Cầu lông 1", sport_type="BADMINTON"),
        "PK1": Court(facility_id=f1, name="Sân Pickleball 1", sport_type="PICKLEBALL"),
        "TN1": Court(facility_id=f2, name="Sân Tennis 1", sport_type="TENNIS"),
        "CL2": Court(facility_id=f2, name="Sân Cầu lông Tân Bình", sport_type="BADMINTON"),
    }
    db.add_all(courts.values())
    db.flush()
    db.add(CourtComposition(parent_court_id=courts["7AB"].id, child_court_id=courts["5A"].id))
    db.add(CourtComposition(parent_court_id=courts["7AB"].id, child_court_id=courts["5B"].id))
    db.flush()
    return courts


def _rules_football(facility_id: int) -> list[PricingRule]:
    rules = []
    weekday = [
        ("Giờ sáng ngày thường", "06:00", "12:00", 200_000, 0),
        ("Giờ trưa ngày thường", "12:00", "16:00", 180_000, 0),
        ("Giờ thường ngày thường", "16:00", "17:00", 300_000, 0),
        ("Giờ vàng ngày thường", "17:00", "21:00", 400_000, 50_000),
        ("Giờ tối ngày thường", "21:00", "23:00", 350_000, 50_000),
    ]
    weekend = [
        ("Giờ sáng cuối tuần", "06:00", "12:00", 250_000, 0),
        ("Giờ trưa cuối tuần", "12:00", "16:00", 220_000, 0),
        ("Giờ thường cuối tuần", "16:00", "17:00", 350_000, 0),
        ("Giờ vàng cuối tuần", "17:00", "21:00", 450_000, 50_000),
        ("Giờ tối cuối tuần", "21:00", "23:00", 400_000, 50_000),
    ]
    for day_type, entries in (("WEEKDAY", weekday), ("WEEKEND", weekend)):
        for name, start, end, price, light in entries:
            rules.append(
                PricingRule(
                    facility_id=facility_id,
                    sport_type="FOOTBALL",
                    name=name,
                    day_type=day_type,
                    start_time=start,
                    end_time=end,
                    price_per_hour=price,
                    lighting_fee_per_hour=light,
                )
            )
    return rules


def _rules_badminton(facility_id: int, close: str) -> list[PricingRule]:
    rules = []
    weekday = [
        ("Cầu lông giờ thường", "06:00", "17:00", 120_000, 0),
        ("Cầu lông giờ vàng", "17:00", "22:00", 180_000, 20_000),
    ]
    weekend = [
        ("Cầu lông cuối tuần sáng", "06:00", "17:00", 140_000, 0),
        ("Cầu lông cuối tuần vàng", "17:00", "22:00", 200_000, 20_000),
    ]
    if close == "23:00":
        weekday.append(("Cầu lông giờ tối", "22:00", "23:00", 150_000, 20_000))
        weekend.append(("Cầu lông cuối tuần tối", "22:00", "23:00", 170_000, 20_000))
    for day_type, entries in (("WEEKDAY", weekday), ("WEEKEND", weekend)):
        for name, start, end, price, light in entries:
            rules.append(
                PricingRule(
                    facility_id=facility_id,
                    sport_type="BADMINTON",
                    name=name,
                    day_type=day_type,
                    start_time=start,
                    end_time=end,
                    price_per_hour=price,
                    lighting_fee_per_hour=light,
                )
            )
    return rules


def _seed_pricing(db: Session, facilities: dict[int, Facility], courts: dict[str, Court]) -> None:
    rules: list[PricingRule] = []
    rules += _rules_football(facilities[1].id)
    rules += _rules_badminton(facilities[1].id, "23:00")
    rules += _rules_badminton(facilities[2].id, "22:00")

    for day_type in ("WEEKDAY", "WEEKEND"):
        rules.append(
            PricingRule(
                facility_id=facilities[1].id,
                sport_type="PICKLEBALL",
                name="Pickleball giờ thường",
                day_type=day_type,
                start_time="06:00",
                end_time="17:00",
                price_per_hour=150_000,
            )
        )
        rules.append(
            PricingRule(
                facility_id=facilities[1].id,
                sport_type="PICKLEBALL",
                name="Pickleball giờ vàng",
                day_type=day_type,
                start_time="17:00",
                end_time="22:00",
                price_per_hour=220_000,
                lighting_fee_per_hour=20_000,
            )
        )
        rules.append(
            PricingRule(
                facility_id=facilities[1].id,
                sport_type="PICKLEBALL",
                name="Pickleball giờ tối",
                day_type=day_type,
                start_time="22:00",
                end_time="23:00",
                price_per_hour=180_000,
                lighting_fee_per_hour=20_000,
            )
        )
        rules.append(
            PricingRule(
                facility_id=facilities[2].id,
                sport_type="TENNIS",
                name="Tennis giờ thường" if day_type == "WEEKDAY" else "Tennis cuối tuần",
                day_type=day_type,
                start_time="06:00",
                end_time="17:00",
                price_per_hour=250_000 if day_type == "WEEKDAY" else 280_000,
            )
        )
        rules.append(
            PricingRule(
                facility_id=facilities[2].id,
                sport_type="TENNIS",
                name="Tennis giờ vàng" if day_type == "WEEKDAY" else "Tennis cuối tuần vàng",
                day_type=day_type,
                start_time="17:00",
                end_time="22:00",
                price_per_hour=350_000 if day_type == "WEEKDAY" else 400_000,
                lighting_fee_per_hour=30_000,
            )
        )

    # Sân ghép 7AB có giá riêng cao hơn, ưu tiên cao hơn rule chung
    for day_type in ("WEEKDAY", "WEEKEND"):
        rules.append(
            PricingRule(
                facility_id=facilities[1].id,
                sport_type="FOOTBALL",
                court_id=courts["7AB"].id,
                name="Sân 7AB giờ vàng (giá riêng)",
                day_type=day_type,
                start_time="17:00",
                end_time="21:00",
                price_per_hour=800_000,
                lighting_fee_per_hour=100_000,
                priority=10,
            )
        )
    db.add_all(rules)
    db.flush()


def _seed_products(db: Session, facilities: dict[int, Facility]) -> dict[str, PosProduct]:
    products = {
        "revive": PosProduct(
            facility_id=facilities[1].id, name="Nước khoáng Revive", category="DRINK", unit="chai", unit_price=15_000, stock_quantity=100
        ),
        "sting": PosProduct(
            facility_id=facilities[1].id, name="Nước tăng lực Sting", category="DRINK", unit="chai", unit_price=12_000, stock_quantity=80
        ),
        "bib": PosProduct(
            facility_id=facilities[1].id,
            name="Thuê bộ áo bib (10 cái)",
            category="RENTAL",
            unit="bộ",
            unit_price=30_000,
            stock_quantity=20,
        ),
        "shuttle": PosProduct(
            facility_id=facilities[1].id,
            name="Hộp cầu lông (12 quả)",
            category="EQUIPMENT",
            unit="hộp",
            unit_price=85_000,
            stock_quantity=10,
        ),
        "racket": PosProduct(
            facility_id=facilities[1].id,
            name="Thuê vợt cầu lông",
            category="RENTAL",
            unit="cây",
            unit_price=20_000,
            stock_quantity=15,
        ),
        "water2": PosProduct(
            facility_id=facilities[2].id, name="Nước suối Aquafina", category="DRINK", unit="chai", unit_price=10_000, stock_quantity=60
        ),
    }
    db.add_all(products.values())
    db.flush()
    return products


def _seed_vouchers(db: Session, facilities: dict[int, Facility]) -> None:
    db.add_all(
        [
            Voucher(
                code="CHAOBANMOI",
                facility_id=facilities[1].id,
                name="Chào bạn mới",
                discount_type="FIXED",
                discount_value=50_000,
                min_order_value=300_000,
                usage_limit=100,
            ),
            Voucher(
                code="WEEKEND10",
                facility_id=facilities[1].id,
                name="Cuối tuần giảm 10%",
                discount_type="PERCENT",
                discount_value=10,
                max_discount=100_000,
                min_order_value=500_000,
                usage_limit=50,
            ),
            Voucher(
                code="HETHAN",
                facility_id=facilities[1].id,
                name="Mã đã hết hạn",
                discount_type="FIXED",
                discount_value=20_000,
                valid_to=combine(date(2025, 1, 1), 0),
            ),
        ]
    )
    db.flush()


def _make_booking(
    db: Session,
    facility: Facility,
    court: Court,
    customer: User,
    on_date: date,
    start: str,
    end: str,
    *,
    status: str,
    paid: int,
    payment_status: str,
    services: list[tuple[PosProduct, int]] | None = None,
    source: str = "WALK_IN",
) -> Booking:
    item = BookingItemIn(court_id=court.id, date=on_date, start_time=start, end_time=end)
    price = compute_price(db, facility, [item])
    booking = Booking(
        booking_code="TMP",
        facility_id=facility.id,
        customer_id=customer.id,
        created_by=customer.id,
        booking_status=status,
        payment_status=payment_status,
        source=source,
        court_subtotal=price.court_subtotal,
        service_subtotal=0,
        discount_amount=price.discount_amount,
        grand_total=price.grand_total,
        deposit_required=price.deposit_required,
        paid_amount=0,
        hold_expires_at=None,
    )
    db.add(booking)
    db.flush()
    booking.booking_code = f"BK-{on_date.strftime('%Y%m%d')}-{booking.id}"
    _assign_slots(booking, [item], price)
    service_total = 0
    for product, quantity in services or []:
        line_total = product.unit_price * quantity
        service_total += line_total
        product.stock_quantity = max(0, product.stock_quantity - quantity)
        db.add(
            BookingService(
                booking_id=booking.id,
                product_id=product.id,
                product_name_snapshot=product.name,
                unit_price_snapshot=product.unit_price,
                quantity=quantity,
                line_total=line_total,
                created_by=booking.created_by,
            )
        )
    booking.service_subtotal = service_total
    booking.grand_total = booking.court_subtotal + service_total - booking.discount_amount
    booking.paid_amount = min(paid, booking.grand_total)
    if booking.paid_amount > 0:
        db.add(
            Payment(
                booking_id=booking.id,
                provider="CASH",
                transaction_type="FINAL" if booking.paid_amount >= booking.grand_total else "DEPOSIT",
                amount=booking.paid_amount,
                status="SUCCESS",
                paid_at=combine(on_date, hhmm_to_minutes(end) - 30),
                created_by=booking.created_by,
                note="Seed demo",
            )
        )
    db.flush()
    return booking


def _seed_demo_history(
    db: Session,
    facilities: dict[int, Facility],
    courts: dict[str, Court],
    users: dict[str, User],
    products: dict[str, PosProduct],
) -> None:
    today = today_vn()
    f1 = facilities[1]
    customer = users["customer1"]
    customer2 = users["customer2"]

    for offset in range(1, 11):
        on_date = today - timedelta(days=offset)
        booking = _make_booking(
            db,
            f1,
            courts["5A"],
            customer,
            on_date,
            "18:00",
            "19:30",
            status="COMPLETED",
            paid=10**9,
            payment_status="PAID",
            services=[(products["revive"], 4), (products["bib"], 1)],
        )
        booking.checked_in_at = combine(on_date, 17 * 60 + 55)
        booking.checked_out_at = combine(on_date, 19 * 60 + 35)
        if offset % 3 == 0:
            _make_booking(
                db,
                f1,
                courts["CL1"],
                customer2,
                on_date,
                "07:00",
                "08:00",
                status="COMPLETED",
                paid=10**9,
                payment_status="PAID",
                services=[(products["shuttle"], 1), (products["racket"], 2)],
            )
        if offset % 4 == 0:
            _make_booking(
                db,
                f1,
                courts["5B"],
                customer,
                on_date,
                "20:00",
                "21:00",
                status="NO_SHOW",
                paid=price_deposit(f1, 240_000),
                payment_status="PAID",
            )

    # Đơn tương lai đã cọc (CONFIRMED) + đơn định kỳ
    _make_booking(
        db,
        f1,
        courts["7AB"],
        customer,
        today + timedelta(days=2),
        "18:00",
        "19:30",
        status="CONFIRMED",
        paid=price_deposit(f1, 1_350_000),
        payment_status="PARTIALLY_PAID",
    )
    recurring_group = "RG-DEMO0001"
    for offset in (3, 5, 7):
        booking = _make_booking(
            db,
            f1,
            courts["5B"],
            customer2,
            today + timedelta(days=offset),
            "17:00",
            "18:30",
            status="CONFIRMED",
            paid=0,
            payment_status="UNPAID",
        )
        booking.recurring_group_id = recurring_group

    # Đơn hủy đúng chính sách, đang chờ hoàn cọc
    cancelled = _make_booking(
        db,
        f1,
        courts["5A"],
        customer2,
        today + timedelta(days=4),
        "19:00",
        "20:00",
        status="CANCELLED",
        paid=price_deposit(f1, 400_000),
        payment_status="REFUND_PENDING",
        source="ONLINE",
    )
    db.add(
        Payment(
            booking_id=cancelled.id,
            provider="VIETQR",
            transaction_type="DEPOSIT",
            amount=cancelled.paid_amount,
            status="SUCCESS",
            provider_tx_id=f"SEED-DEP-{cancelled.id}",
            paid_at=now_naive(),
        )
    )
    db.add(
        Payment(
            booking_id=cancelled.id,
            provider="VIETQR",
            transaction_type="REFUND",
            amount=cancelled.paid_amount,
            status="PENDING",
            note="Chờ quản lý duyệt hoàn cọc",
        )
    )


def price_deposit(facility: Facility, grand_total: int) -> int:
    return (grand_total * facility.deposit_rate_bps + 5000) // 10_000


def backfill_facility_staffs(db: Session) -> int:
    """Đảm bảo mọi user STAFF/MANAGER/BRANCH_MANAGER có facility_id đều có bản ghi trong facility_staffs."""
    scoped_roles = tuple(MANAGER_ROLES | STAFF_ROLES)
    scoped_users = db.scalars(
        select(User).where(User.role.in_(scoped_roles), User.facility_id.is_not(None))
    ).all()
    created = 0
    for user in scoped_users:
        exists = db.scalar(
            select(FacilityStaff.id)
            .where(
                FacilityStaff.user_id == user.id,
                FacilityStaff.facility_id == user.facility_id,
            )
            .limit(1)
        )
        if exists is None:
            db.add(
                FacilityStaff(
                    user_id=user.id,
                    facility_id=user.facility_id,
                    role_in_facility=user.role,
                    is_active=True,
                )
            )
            created += 1
    if created > 0:
        db.flush()
    return created


def seed_database(db: Session, *, demo_history: bool = True, force: bool = False) -> bool:
    init_db()
    if not force and db.scalar(select(User).limit(1)):
        return False
    facilities = _seed_facilities(db)
    users = _seed_users(db, facilities)
    backfill_facility_staffs(db)
    courts = _seed_courts(db, facilities)
    _seed_pricing(db, facilities, courts)
    products = _seed_products(db, facilities)
    _seed_vouchers(db, facilities)
    if demo_history:
        _seed_demo_history(db, facilities, courts, users, products)
    db.commit()
    return True


def _safe_print(message: str) -> None:
    """Print safely on Windows consoles using non-UTF-8 codepages (e.g. cp1252/cp437)."""
    try:
        print(message)
    except UnicodeEncodeError:
        encoding = getattr(sys.stdout, "encoding", None) or "ascii"
        safe_msg = message.encode(encoding, errors="replace").decode(encoding, errors="replace")
        print(safe_msg)


def seed_if_empty() -> None:
    init_db()
    db = SessionLocal()
    try:
        if seed_database(db, demo_history=os.getenv("SV_SEED_DEMO_HISTORY", "true") == "true"):
            _safe_print("[seed] Đã tạo dữ liệu mẫu: 6 users, 2 cơ sở, 7 sân, bảng giá, POS, voucher.")
    finally:
        db.close()


if __name__ == "__main__":
    import argparse

    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    parser = argparse.ArgumentParser(description="Seed dữ liệu cho Sports Venue API")
    parser.add_argument("--reset", action="store_true", help="Xóa toàn bộ bảng và seed lại")
    parser.add_argument("--no-history", action="store_true", help="Không tạo lịch sử demo")
    args = parser.parse_args()

    from .db import Base, engine

    if args.reset:
        Base.metadata.drop_all(bind=engine)
        _safe_print("[seed] Đã xóa toàn bộ bảng cũ.")
    db = SessionLocal()
    try:
        seed_database(db, demo_history=not args.no_history, force=args.reset)
        _safe_print("[seed] Hoàn tất.")
    finally:
        db.close()

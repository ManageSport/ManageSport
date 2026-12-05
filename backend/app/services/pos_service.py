"""Nghiệp vụ POS: sản phẩm, thêm/xóa dịch vụ vào đơn, tồn kho, hóa đơn."""

from __future__ import annotations

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..audit import write_audit
from ..errors import ApiError
from ..models import Booking, BookingService, PosProduct
from ..schemas import ProductCreateRequest, ProductUpdateRequest, ServiceAddRequest
from ..security import CurrentUser
from ..serializers import invoice_payload, product_payload, service_payload
from .booking_service import refresh_totals


def list_products(db: Session, facility_id: int, category: str | None, active_only: bool) -> list[dict]:
    query = select(PosProduct).where(PosProduct.facility_id == facility_id)
    if category:
        query = query.where(PosProduct.category == category.upper())
    if active_only:
        query = query.where(PosProduct.is_active.is_(True))
    products = db.scalars(query.order_by(PosProduct.id)).all()
    return [product_payload(product) for product in products]


def create_product(
    db: Session, actor: CurrentUser, facility_id: int, payload: ProductCreateRequest, request: Request | None = None
) -> dict:
    product = PosProduct(
        facility_id=facility_id,
        name=payload.name,
        category=payload.category,
        unit=payload.unit,
        unit_price=payload.unit_price,
        stock_quantity=payload.stock_quantity,
        is_active=payload.is_active,
    )
    db.add(product)
    db.flush()
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="POS_PRODUCT_CREATED",
        entity_type="POS_PRODUCT",
        entity_id=product.id,
        after=product_payload(product),
        request=request,
    )
    return product_payload(product)


def update_product(
    db: Session, actor: CurrentUser, product: PosProduct, payload: ProductUpdateRequest, request: Request | None = None
) -> dict:
    before = product_payload(product)
    data = payload.model_dump(exclude_unset=True)
    for field, value in data.items():
        setattr(product, field, value)
    db.flush()
    after = product_payload(product)
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="POS_PRODUCT_UPDATED",
        entity_type="POS_PRODUCT",
        entity_id=product.id,
        before=before,
        after=after,
        request=request,
    )
    return after


def add_services(
    db: Session, actor: CurrentUser, booking: Booking, payload: ServiceAddRequest, request: Request | None = None
) -> dict:
    if booking.booking_status not in ("CONFIRMED", "CHECKED_IN"):
        raise ApiError(
            409,
            "INVALID_BOOKING_STATUS",
            "Chỉ thêm dịch vụ POS cho đơn CONFIRMED/CHECKED_IN.",
            [{"booking_status": booking.booking_status}],
        )
    aggregated: dict[int, int] = {}
    for item in payload.items:
        aggregated[item.product_id] = aggregated.get(item.product_id, 0) + item.quantity

    products: dict[int, PosProduct] = {}
    for product_id, quantity in aggregated.items():
        product = db.get(PosProduct, product_id)
        if product is None or product.facility_id != booking.facility_id:
            raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy sản phẩm id={product_id} trong cơ sở.")
        if not product.is_active:
            raise ApiError(409, "PRODUCT_INACTIVE", f"Sản phẩm {product.name} đang ngừng bán.")
        if product.stock_quantity < quantity:
            raise ApiError(
                409,
                "INSUFFICIENT_STOCK",
                f"Sản phẩm {product.name} chỉ còn {product.stock_quantity} trong kho.",
                [
                    {
                        "product_id": product.id,
                        "requested": quantity,
                        "available": product.stock_quantity,
                    }
                ],
            )
        products[product_id] = product

    added = []
    for product_id, quantity in aggregated.items():
        product = products[product_id]
        product.stock_quantity -= quantity
        service = BookingService(
            booking_id=booking.id,
            product_id=product.id,
            product_name_snapshot=product.name,
            unit_price_snapshot=product.unit_price,
            quantity=quantity,
            line_total=product.unit_price * quantity,
            created_by=actor.id,
        )
        db.add(service)
        booking.services.append(service)
        added.append(service)

    db.flush()
    refresh_totals(booking)
    db.flush()
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="POS_SERVICES_ADDED",
        entity_type="BOOKING",
        entity_id=booking.id,
        after={
            "items": [
                {"item_id": s.id, "product_id": s.product_id, "quantity": s.quantity, "line_total": s.line_total}
                for s in added
            ],
            "service_subtotal": booking.service_subtotal,
            "grand_total": booking.grand_total,
        },
        request=request,
    )
    return {
        "booking_id": booking.id,
        "added_items": [service_payload(service) for service in added],
        "court_subtotal": booking.court_subtotal,
        "service_subtotal": booking.service_subtotal,
        "discount_amount": booking.discount_amount,
        "grand_total": booking.grand_total,
        "paid_amount": booking.paid_amount,
        "remaining_amount": max(0, booking.grand_total - booking.paid_amount),
        "payment_status": booking.payment_status,
    }


def remove_service(
    db: Session, actor: CurrentUser, booking: Booking, item_id: int, request: Request | None = None
) -> dict:
    if booking.booking_status not in ("CONFIRMED", "CHECKED_IN"):
        raise ApiError(
            409,
            "INVALID_BOOKING_STATUS",
            "Chỉ xóa dịch vụ trước khi check-out.",
            [{"booking_status": booking.booking_status}],
        )
    service = db.get(BookingService, item_id)
    if service is None or service.booking_id != booking.id:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy dòng dịch vụ id={item_id} trong đơn.")

    if service.product_id:
        product = db.get(PosProduct, service.product_id)
        if product:
            product.stock_quantity += service.quantity
    removed = {
        "item_id": service.id,
        "product_id": service.product_id,
        "name": service.product_name_snapshot,
        "quantity": service.quantity,
        "line_total": service.line_total,
    }
    if service in booking.services:
        booking.services.remove(service)
    db.delete(service)
    db.flush()
    refresh_totals(booking)
    db.flush()
    write_audit(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="POS_SERVICE_REMOVED",
        entity_type="BOOKING",
        entity_id=booking.id,
        before={"removed_item": removed},
        after={
            "service_subtotal": booking.service_subtotal,
            "grand_total": booking.grand_total,
        },
        request=request,
    )
    return {
        "booking_id": booking.id,
        "removed_item": removed,
        "service_subtotal": booking.service_subtotal,
        "grand_total": booking.grand_total,
        "paid_amount": booking.paid_amount,
        "remaining_amount": max(0, booking.grand_total - booking.paid_amount),
        "payment_status": booking.payment_status,
    }


def get_invoice(db: Session, booking: Booking) -> dict:
    return invoice_payload(db, booking)

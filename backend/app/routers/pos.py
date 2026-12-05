"""Nhóm 6 · Dịch vụ POS & hóa đơn (6 endpoint)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from ..config import API_PREFIX
from ..db import get_db, serialized_write
from ..deps import get_booking_or_404, get_facility_or_404, get_optional_user, get_trace_id
from ..errors import ApiError, success
from ..models import PosProduct
from ..schemas import ProductCreateRequest, ProductUpdateRequest, ServiceAddRequest
from ..security import (
    CurrentUser,
    enforce_booking_access,
    enforce_facility_scope,
    get_current_user,
    require_roles,
)
from ..serializers import booking_detail
from ..services import pos_service

router = APIRouter(prefix=f"{API_PREFIX}", tags=["Nhóm 6 · POS & Hóa đơn"])


# --------------------------------------------------------------------------- 1. danh sách sản phẩm
@router.get("/facilities/{facility_id}/pos/products", summary="Danh sách đồ uống/dụng cụ và tồn kho")
def list_products(
    facility_id: int,
    request: Request,
    category: str | None = Query(default=None, description="DRINK/RENTAL/EQUIPMENT"),
    include_inactive: bool = Query(default=False),
    user: CurrentUser | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    get_facility_or_404(db, facility_id)
    can_manage = user is not None and user.role in ("STAFF", "MANAGER", "ADMIN")
    products = pos_service.list_products(
        db,
        facility_id,
        category,
        active_only=not (include_inactive and can_manage),
    )
    return success({"facility_id": facility_id, "products": products}, get_trace_id(request))


# --------------------------------------------------------------------------- 2. tạo sản phẩm
@router.post("/facilities/{facility_id}/pos/products", status_code=201, summary="Thêm sản phẩm/dịch vụ POS mới")
def create_product(
    facility_id: int,
    payload: ProductCreateRequest,
    request: Request,
    user: CurrentUser = Depends(require_roles("MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    get_facility_or_404(db, facility_id)
    enforce_facility_scope(user, facility_id)
    data = pos_service.create_product(db, user, facility_id, payload, request)
    db.commit()
    return success(data, get_trace_id(request))


# --------------------------------------------------------------------------- 3. cập nhật sản phẩm
@router.patch("/pos/products/{product_id}", summary="Cập nhật đơn giá, tồn kho, trạng thái bán")
def update_product(
    product_id: int,
    payload: ProductUpdateRequest,
    request: Request,
    user: CurrentUser = Depends(require_roles("MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    product = db.get(PosProduct, product_id)
    if product is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", f"Không tìm thấy sản phẩm id={product_id}.")
    enforce_facility_scope(user, product.facility_id)
    data = pos_service.update_product(db, user, product, payload, request)
    db.commit()
    return success(data, get_trace_id(request))


# --------------------------------------------------------------------------- 4. thêm dịch vụ vào đơn
@router.post("/bookings/{booking_id}/services", summary="Thêm dịch vụ POS vào đơn (tự trừ kho, tính lại hóa đơn)")
def add_services(
    booking_id: int,
    payload: ServiceAddRequest,
    request: Request,
    user: CurrentUser = Depends(require_roles("STAFF", "MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    with serialized_write():
        booking = get_booking_or_404(db, booking_id)
        enforce_facility_scope(user, booking.facility_id)
        data = pos_service.add_services(db, user, booking, payload, request)
        db.commit()
    return success(data, get_trace_id(request))


# --------------------------------------------------------------------------- 5. xóa dịch vụ
@router.delete("/bookings/{booking_id}/services/{item_id}", summary="Xóa dòng dịch vụ nhập nhầm (hoàn kho)")
def remove_service(
    booking_id: int,
    item_id: int,
    request: Request,
    user: CurrentUser = Depends(require_roles("STAFF", "MANAGER", "ADMIN")),
    db: Session = Depends(get_db),
):
    with serialized_write():
        booking = get_booking_or_404(db, booking_id)
        enforce_facility_scope(user, booking.facility_id)
        data = pos_service.remove_service(db, user, booking, item_id, request)
        db.commit()
    return success(data, get_trace_id(request))


# --------------------------------------------------------------------------- 6. hóa đơn
@router.get("/bookings/{booking_id}/invoice", summary="Hóa đơn tổng hợp để in/hiển thị")
def get_invoice(
    booking_id: int,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    booking = get_booking_or_404(db, booking_id)
    enforce_booking_access(user, booking)
    return success(pos_service.get_invoice(db, booking), get_trace_id(request))

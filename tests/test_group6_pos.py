"""Nhóm 6: POS sản phẩm, thêm/xóa dịch vụ trên đơn, tồn kho, hóa đơn."""

from __future__ import annotations

from tests.utils import booking_body, create_booking, next_weekday, pay


def court_id_by_name(courts: dict, keyword: str) -> int:
    for cid, court in courts.items():
        if keyword in court["name"]:
            return cid
    raise AssertionError(keyword)


def paid_booking(client, auth, courts):
    court_5a = court_id_by_name(courts, "5A")
    created = create_booking(
        client,
        auth["customer1"],
        booking_body(court_5a, next_weekday(3), "16:30", "18:30", voucher_code="CHAOBANMOI"),
    )
    assert created.status_code == 201, created.text
    booking_id = created.json()["data"]["booking_id"]
    paid = pay(client, auth["customer1"], booking_id, provider="CASH")
    assert paid.status_code == 201, paid.text
    return booking_id


def test_product_crud_and_role_scope(client, auth, products):
    created = client.post(
        "/api/v1/facilities/1/pos/products",
        json={
            "name": "Trà đá",
            "category": "DRINK",
            "unit": "ly",
            "unit_price": 5000,
            "stock_quantity": 50,
        },
        headers=auth["manager1"],
    )
    assert created.status_code == 201, created.text
    product_id = created.json()["data"]["product_id"]

    updated = client.patch(
        f"/api/v1/pos/products/{product_id}",
        json={"unit_price": 7000, "stock_quantity": 40},
        headers=auth["manager1"],
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["unit_price"] == 7000
    assert updated.json()["data"]["stock_quantity"] == 40

    cross_facility = client.patch(
        f"/api/v1/pos/products/{product_id}",
        json={"unit_price": 9000},
        headers=auth["manager2"],
    )
    assert cross_facility.status_code == 403

    forbidden = client.post(
        "/api/v1/facilities/1/pos/products",
        json={"name": "Nước cam", "category": "DRINK", "unit_price": 20000, "stock_quantity": 10},
        headers=auth["customer1"],
    )
    assert forbidden.status_code == 403


def test_add_services_updates_invoice_and_stock(client, auth, courts, products):
    booking_id = paid_booking(client, auth, courts)
    revive = products["Nước khoáng Revive"]
    bib = products["Thuê bộ áo bib (10 cái)"]

    added = client.post(
        f"/api/v1/bookings/{booking_id}/services",
        json={"items": [{"product_id": revive["product_id"], "quantity": 4}, {"product_id": bib["product_id"], "quantity": 1}]},
        headers=auth["staff1"],
    )
    assert added.status_code == 200, added.text
    data = added.json()["data"]
    assert data["service_subtotal"] == 90_000
    assert data["court_subtotal"] == 825_000
    assert data["discount_amount"] == 50_000
    assert data["grand_total"] == 865_000
    assert data["paid_amount"] == 232_500
    assert data["remaining_amount"] == 632_500
    assert [item["line_total"] for item in data["added_items"]] == [60_000, 30_000]

    after_stock = client.get("/api/v1/facilities/1/pos/products").json()["data"]["products"]
    stock = {item["product_id"]: item["stock_quantity"] for item in after_stock}
    assert stock[revive["product_id"]] == revive["stock_quantity"] - 4
    assert stock[bib["product_id"]] == bib["stock_quantity"] - 1

    invoice = client.get(f"/api/v1/bookings/{booking_id}/invoice", headers=auth["customer1"])
    assert invoice.status_code == 200
    invoice_data = invoice.json()["data"]
    assert invoice_data["summary"]["grand_total"] == 865_000
    assert invoice_data["summary"]["remaining_amount"] == 632_500
    assert len([line for line in invoice_data["lines"] if line["line_type"] == "POS"]) == 2

    item_id = data["added_items"][1]["item_id"]
    removed = client.delete(
        f"/api/v1/bookings/{booking_id}/services/{item_id}", headers=auth["staff1"]
    )
    assert removed.status_code == 200, removed.text
    assert removed.json()["data"]["service_subtotal"] == 60_000
    assert removed.json()["data"]["grand_total"] == 835_000

    restored_stock = client.get("/api/v1/facilities/1/pos/products").json()["data"]["products"]
    stock_after = {item["product_id"]: item["stock_quantity"] for item in restored_stock}
    assert stock_after[bib["product_id"]] == bib["stock_quantity"]


def test_insufficient_stock_and_forbidden_roles(client, auth, courts, products):
    booking_id = paid_booking(client, auth, courts)
    shuttle = products["Hộp cầu lông (12 quả)"]
    response = client.post(
        f"/api/v1/bookings/{booking_id}/services",
        json={"items": [{"product_id": shuttle["product_id"], "quantity": 50}]},
        headers=auth["staff1"],
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "INSUFFICIENT_STOCK"
    assert response.json()["error"]["details"][0]["available"] == shuttle["stock_quantity"]

    forbidden = client.post(
        f"/api/v1/bookings/{booking_id}/services",
        json={"items": [{"product_id": shuttle["product_id"], "quantity": 1}]},
        headers=auth["customer1"],
    )
    assert forbidden.status_code == 403


def test_remove_service_after_checkout_is_blocked(client, auth, courts, products):
    court_5a = court_id_by_name(courts, "5A")
    created = create_booking(
        client,
        auth["staff1"],
        booking_body(court_5a, next_weekday(2), "10:00", "11:00", source="WALK_IN", initial_status="CHECKED_IN"),
    )
    booking_id = created.json()["data"]["booking_id"]
    revive = products["Nước khoáng Revive"]
    added = client.post(
        f"/api/v1/bookings/{booking_id}/services",
        json={"items": [{"product_id": revive["product_id"], "quantity": 2}]},
        headers=auth["staff1"],
    )
    item_id = added.json()["data"]["added_items"][0]["item_id"]
    checkout = client.post(
        f"/api/v1/bookings/{booking_id}/check-out",
        json={"settle_remaining": True, "provider": "CASH"},
        headers=auth["staff1"],
    )
    assert checkout.status_code == 200, checkout.text
    removed = client.delete(
        f"/api/v1/bookings/{booking_id}/services/{item_id}", headers=auth["staff1"]
    )
    assert removed.status_code == 409

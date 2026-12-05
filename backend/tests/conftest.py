"""Fixtures pytest: DB tạm, seed dữ liệu nền, TestClient và tài khoản mẫu."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

TEST_DIR = Path(tempfile.mkdtemp(prefix="sports_venue_test_"))
os.environ["SV_DATABASE_URL"] = f"sqlite:///{(TEST_DIR / 'test.db').as_posix()}"
os.environ["SV_DISABLE_JOBS"] = "true"
os.environ["SV_AUTO_SEED"] = "false"
os.environ["SV_SEED_DEMO_HISTORY"] = "false"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed_database  # noqa: E402

PASSWORD = "Password@123"


@pytest.fixture()
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db, demo_history=False)
    finally:
        db.close()
    with TestClient(app) as test_client:
        yield test_client


def _login(client: TestClient, phone: str) -> dict:
    response = client.post("/api/v1/auth/login", json={"phone": phone, "password": PASSWORD})
    assert response.status_code == 200, response.text
    token = response.json()["data"]["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def auth(client):
    return {
        "admin": _login(client, "0900000001"),
        "manager1": _login(client, "0900000002"),
        "staff1": _login(client, "0900000003"),
        "customer1": _login(client, "0900000004"),
        "customer2": _login(client, "0900000005"),
        "manager2": _login(client, "0900000006"),
    }


@pytest.fixture()
def courts(client):
    response = client.get("/api/v1/facilities/1/courts")
    assert response.status_code == 200
    return {court["court_id"]: court for court in response.json()["data"]}


@pytest.fixture()
def products(client):
    response = client.get("/api/v1/facilities/1/pos/products")
    assert response.status_code == 200
    return {product["name"]: product for product in response.json()["data"]["products"]}

import dataclasses
import secrets
import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.auth import hash_password, token_digest, verify_password
from app.main import create_app

ADMIN_EMAIL = "admin@pfis.test"
ADMIN_PASSWORD = secrets.token_urlsafe(16) + "Aa1"
VALID_TEST_PASSWORD = secrets.token_urlsafe(16) + "Aa1"


@pytest.fixture()
def auth_settings(tmp_path, settings):
    return dataclasses.replace(
        settings,
        db_path=tmp_path / "auth.db",
        auth_enabled=True,
        auth_admin_email=ADMIN_EMAIL,
        auth_admin_password=ADMIN_PASSWORD,
        auth_max_failures=3,
        auth_failure_window=60,
    )


@pytest.fixture()
def auth_client(auth_settings, trained):
    with TestClient(create_app(auth_settings)) as client:
        yield client


def login(client, **overrides):
    payload = {"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD} | overrides
    return client.post("/api/auth/login", json=payload)


def test_health_and_auth_config_are_public_but_apis_are_protected(auth_client):
    assert auth_client.get("/health").json() == {"status": "ok"}
    config = auth_client.get("/api/auth/config").json()
    assert config["auth_enabled"] is True and config["password_reset"] is False

    for path in ("/api/status", "/api/system/info", "/api/metrics", "/api/auth/me"):
        response = auth_client.get(path)
        assert response.status_code == 401, path
        assert response.json()["detail"] == "Authentication required"


def test_valid_login_sets_hardened_session_cookie(auth_client):
    response = login(auth_client)
    assert response.status_code == 200
    user = response.json()["user"]
    assert user["email"] == ADMIN_EMAIL and user["role"] == "admin"
    assert "password_hash" not in user and "password" not in str(user).lower()

    header = response.headers["set-cookie"].lower()
    assert "pfis_session=" in header
    assert "httponly" in header
    assert "samesite=lax" in header
    assert "path=/" in header
    assert "max-age" not in header  # session cookie unless "remember me" is checked

    assert auth_client.get("/api/auth/me").json()["user"]["email"] == ADMIN_EMAIL
    assert auth_client.get("/api/status").status_code == 200


def test_invalid_credentials_do_not_reveal_account_existence(auth_client):
    wrong_password = login(auth_client, password="wrong-password")
    unknown_email = login(auth_client, email="nobody@pfis.test")
    assert wrong_password.status_code == 401
    assert unknown_email.status_code == 401
    assert wrong_password.json()["detail"] == unknown_email.json()["detail"] == "Invalid email or password."
    assert auth_client.get("/api/auth/me").status_code == 401


def test_public_registration_creates_user_and_allows_login(tmp_path, settings, trained):
    registration_settings = dataclasses.replace(
        settings,
        db_path=tmp_path / "registration.db",
        auth_enabled=True,
        auth_admin_email="",
        auth_admin_password="",
    )
    with TestClient(create_app(registration_settings)) as client:
        payload = {
            "full_name": "PFIS Operator",
            "email": "operator@pfis.test",
            "password": VALID_TEST_PASSWORD,
            "confirm_password": VALID_TEST_PASSWORD,
        }
        response = client.post("/api/auth/register", json=payload)
        assert response.status_code == 201
        assert response.json()["user"]["role"] == "user"
        assert "password_hash" not in response.json()["user"]

        login_response = client.post(
            "/api/auth/login",
            json={"email": payload["email"], "password": payload["password"]},
        )
        assert login_response.status_code == 200
        assert client.get("/api/auth/me").status_code == 200
        assert client.get("/api/status").status_code == 200


def test_public_registration_rejects_duplicate_and_invalid_inputs(tmp_path, settings, trained):
    registration_settings = dataclasses.replace(
        settings,
        db_path=tmp_path / "registration-validation.db",
        auth_enabled=True,
        auth_admin_email="",
        auth_admin_password="",
    )
    payload = {
        "full_name": "Valid User",
        "email": "valid@pfis.test",
        "password": VALID_TEST_PASSWORD,
        "confirm_password": VALID_TEST_PASSWORD,
    }
    with TestClient(create_app(registration_settings)) as client:
        assert client.post("/api/auth/register", json=payload).status_code == 201
        assert client.post("/api/auth/register", json=payload).status_code == 409

        mismatched = payload | {
            "email": "other@pfis.test",
            "confirm_password": "Different1",
        }
        assert client.post("/api/auth/register", json=mismatched).status_code == 400

        weak = payload | {
            "email": "weak@pfis.test",
            "password": "password",
            "confirm_password": "password",
        }
        assert client.post("/api/auth/register", json=weak).status_code == 400

        missing_name = payload | {"email": "missing@pfis.test", "full_name": ""}
        assert client.post("/api/auth/register", json=missing_name).status_code == 422


def test_registration_cannot_create_administrator(tmp_path, settings, trained):
    registration_settings = dataclasses.replace(
        settings,
        db_path=tmp_path / "registration-role.db",
        auth_enabled=True,
        auth_admin_email="",
        auth_admin_password="",
    )
    with TestClient(create_app(registration_settings)) as client:
        response = client.post(
            "/api/auth/register",
            json={
                "full_name": "Regular User",
                "email": "regular@pfis.test",
                "password": VALID_TEST_PASSWORD,
                "confirm_password": VALID_TEST_PASSWORD,
                "role": "admin",
            },
        )
        assert response.status_code == 201
        assert response.json()["user"]["role"] == "user"


def test_failed_logins_are_rate_limited(auth_client):
    for _ in range(3):
        assert login(auth_client, password="wrong-password").status_code == 401
    blocked = login(auth_client)
    assert blocked.status_code == 429
    assert "retry-after" in {key.lower() for key in blocked.headers}
    assert blocked.json()["detail"].startswith("Too many failed sign-in attempts")


def test_remember_me_uses_a_persistent_cookie(auth_client):
    response = login(auth_client, remember_me=True)
    assert response.status_code == 200
    header = response.headers["set-cookie"].lower()
    assert "max-age=" in header and "httponly" in header and "samesite=lax" in header


def test_logout_revokes_the_session_server_side(auth_client):
    assert login(auth_client).status_code == 200
    token = auth_client.cookies.get("pfis_session")
    assert token and auth_client.get("/api/auth/me").status_code == 200

    assert auth_client.post("/api/auth/logout").status_code == 200
    assert auth_client.get("/api/auth/me").status_code == 401

    # Replaying the captured cookie must fail: the server deleted the session row.
    auth_client.cookies.set("pfis_session", token)
    assert auth_client.get("/api/auth/me").status_code == 401


def test_tampered_and_expired_tokens_are_rejected(auth_client):
    auth_client.cookies.set("pfis_session", "not-a-real-token")
    assert auth_client.get("/api/auth/me").status_code == 401

    assert login(auth_client).status_code == 200
    user_id = auth_client.get("/api/auth/me").json()["user"]["id"]
    expired_token = "expired-token-value"
    auth_client.app.state.repo.create_session(
        token_digest(expired_token), user_id, time.time() - 5
    )
    auth_client.cookies.clear()
    auth_client.cookies.set("pfis_session", expired_token)
    assert auth_client.get("/api/auth/me").status_code == 401


def test_password_hashing_round_trip():
    password = secrets.token_urlsafe(16) + "Aa1"
    stored = hash_password(password)
    assert stored.startswith("pbkdf2_sha256$")
    assert password not in stored
    assert verify_password(password, stored) is True
    assert verify_password("wrong-password", stored) is False
    assert verify_password("a-real-password", "garbage") is False


def test_websocket_requires_authentication(auth_client):
    with pytest.raises(WebSocketDisconnect) as exc:
        with auth_client.websocket_connect("/ws/live") as websocket:
            websocket.receive_text()
    assert exc.value.code == 1008

    assert login(auth_client).status_code == 200
    with auth_client.websocket_connect("/ws/live") as websocket:
        websocket.close()


def test_startup_allows_registration_when_database_has_no_users(tmp_path, settings, trained):
    empty = dataclasses.replace(
        settings,
        db_path=tmp_path / "empty.db",
        auth_enabled=True,
        auth_admin_email="",
        auth_admin_password="",
    )
    with TestClient(create_app(empty)) as client:
        assert client.get("/health").status_code == 200
        assert client.post(
            "/api/auth/register",
            json={
                "full_name": "First User",
                "email": "first@pfis.test",
                "password": VALID_TEST_PASSWORD,
                "confirm_password": VALID_TEST_PASSWORD,
            },
        ).status_code == 201

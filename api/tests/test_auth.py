"""End-to-end backend tests for authentication, CSRF, token rotation, lockout and RBAC."""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.core.db import utcnow
from app.core.security import ACCESS_COOKIE, REFRESH_COOKIE, hash_password
from app.models import EmailToken, RefreshToken, Role, User
from app.services import mailer
from tests.conftest import CsrfClient, extract_token_from_mail


def _signup_and_verify(
    client: CsrfClient,
    email: str = "aarav@indore.example.com",
    password: str = "IndoreRoad2026!",
    name: str = "Aarav Verma",
    phone: str | None = "+919826012345",
) -> str:
    res = client.post(
        "/api/auth/signup",
        json={"email": email, "password": password, "full_name": name, "phone": phone},
    )
    assert res.status_code == 202
    assert len(mailer.TEST_OUTBOX) >= 1
    token = extract_token_from_mail(mailer.TEST_OUTBOX[-1].text)
    verify = client.post("/api/auth/verify-email", json={"token": token})
    assert verify.status_code == 200
    return token


def test_health_and_providers(client: CsrfClient) -> None:
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok", "city": "indore"}

    providers = client.get("/api/auth/providers")
    assert providers.status_code == 200
    assert providers.json()["password"] is True


def test_signup_verify_login_logout_flow(client: CsrfClient) -> None:
    res = client.post(
        "/api/auth/signup",
        json={
            "email": "meera@indore.example.com",
            "password": "SafePassword123",
            "full_name": "Meera Joshi",
            "phone": "9826011223",
            "locale": "hi",
        },
    )
    assert res.status_code == 202
    assert res.json() == {"status": "verification_sent"}
    assert len(mailer.TEST_OUTBOX) == 1
    assert "CityPulse" in mailer.TEST_OUTBOX[0].subject

    # Unverified account cannot log in.
    blocked = client.post(
        "/api/auth/login",
        json={"email": "meera@indore.example.com", "password": "SafePassword123"},
    )
    assert blocked.status_code == 403
    assert blocked.json()["detail"]["code"] == "email_not_verified"

    # Verify email signs the user in directly and normalizes Indian phone.
    token = extract_token_from_mail(mailer.TEST_OUTBOX[0].text)
    verified = client.post("/api/auth/verify-email", json={"token": token})
    assert verified.status_code == 200
    data = verified.json()
    assert data["user"]["email"] == "meera@indore.example.com"
    assert data["user"]["phone"] == "+919826011223"
    assert data["user"]["role"] == "citizen"
    assert ACCESS_COOKIE in client.cookies
    assert REFRESH_COOKIE in client.cookies

    # Reusing the verification link gives an explicit inline code.
    reused = client.post("/api/auth/verify-email", json={"token": token})
    assert reused.status_code == 400
    assert reused.json()["detail"]["code"] == "already_verified"

    # Authenticated /me succeeds.
    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "meera@indore.example.com"

    # Logout clears cookies and invalidates /me.
    out = client.post("/api/auth/logout")
    assert out.status_code == 204
    assert client.get("/api/auth/me").status_code == 401

    # Login now succeeds.
    login = client.post(
        "/api/auth/login",
        json={"email": "meera@indore.example.com", "password": "SafePassword123"},
    )
    assert login.status_code == 200


def test_duplicate_signup_does_not_enumerate(client: CsrfClient) -> None:
    _signup_and_verify(client, email="dup@indore.example.com")
    mailer.TEST_OUTBOX.clear()
    res = client.post(
        "/api/auth/signup",
        json={
            "email": "dup@indore.example.com",
            "password": "AnotherPassword99",
            "full_name": "Other Person",
        },
    )
    assert res.status_code == 202
    assert res.json() == {"status": "verification_sent"}
    assert len(mailer.TEST_OUTBOX) == 1
    assert "already exists" in mailer.TEST_OUTBOX[0].text


def test_expired_verification_token(client: CsrfClient, db_session) -> None:
    client.post(
        "/api/auth/signup",
        json={
            "email": "expired@indore.example.com",
            "password": "LongPassword123",
            "full_name": "Expired Link",
        },
    )
    token = extract_token_from_mail(mailer.TEST_OUTBOX[-1].text)
    et = db_session.scalar(select(EmailToken))
    et.expires_at = utcnow() - timedelta(minutes=1)
    db_session.commit()

    res = client.post("/api/auth/verify-email", json={"token": token})
    assert res.status_code == 400
    assert res.json()["detail"]["code"] == "token_expired"


def test_lockout_after_failed_logins(client: CsrfClient) -> None:
    _signup_and_verify(client, email="lock@indore.example.com", password="CorrectPassword1")
    client.post("/api/auth/logout")

    for attempt in range(1, 5):
        r = client.post(
            "/api/auth/login",
            json={"email": "lock@indore.example.com", "password": "WrongPassword1"},
        )
        assert r.status_code == 401
        assert r.json()["detail"]["code"] == "invalid_credentials"
        assert r.json()["detail"]["attempts_remaining"] == 5 - attempt

    # 5th failure locks the account.
    locked = client.post(
        "/api/auth/login",
        json={"email": "lock@indore.example.com", "password": "WrongPassword1"},
    )
    assert locked.status_code == 423
    assert locked.json()["detail"]["code"] == "account_locked"

    # Even the correct password is rejected while locked.
    still_locked = client.post(
        "/api/auth/login",
        json={"email": "lock@indore.example.com", "password": "CorrectPassword1"},
    )
    assert still_locked.status_code == 423


def test_refresh_rotation_and_reuse_detection(client: CsrfClient, db_session) -> None:
    _signup_and_verify(client, email="rotate@indore.example.com")
    first_refresh = client.cookies.get(REFRESH_COOKIE)
    assert first_refresh

    refreshed = client.post("/api/auth/refresh")
    assert refreshed.status_code == 200
    second_refresh = client.cookies.get(REFRESH_COOKIE)
    assert second_refresh and second_refresh != first_refresh

    # Age the revoked token past the multi-tab race grace window, then replay it.
    old_rt = db_session.scalar(select(RefreshToken).where(RefreshToken.revoked_at.is_not(None)))
    assert old_rt is not None
    old_rt.revoked_at = utcnow() - timedelta(seconds=30)
    db_session.commit()

    client.cookies.set(REFRESH_COOKIE, first_refresh, path="/api/auth")
    replay = client.post("/api/auth/refresh")
    assert replay.status_code == 401
    assert replay.json()["detail"]["code"] == "session_revoked"

    # The entire token family is now revoked, so the second token also fails.
    client.cookies.set(REFRESH_COOKIE, second_refresh, path="/api/auth")
    after_revoke = client.post("/api/auth/refresh")
    assert after_revoke.status_code == 401


def test_forgot_and_reset_password(client: CsrfClient) -> None:
    _signup_and_verify(client, email="reset@indore.example.com", password="OldPassword123")
    mailer.TEST_OUTBOX.clear()

    forgot = client.post("/api/auth/forgot-password", json={"email": "reset@indore.example.com"})
    assert forgot.status_code == 202
    assert len(mailer.TEST_OUTBOX) == 1
    reset_token = extract_token_from_mail(mailer.TEST_OUTBOX[0].text)

    done = client.post(
        "/api/auth/reset-password",
        json={"token": reset_token, "password": "NewPassword456"},
    )
    assert done.status_code == 204

    # Old password fails, new password works, and reset token cannot be reused.
    old_try = client.post(
        "/api/auth/login",
        json={"email": "reset@indore.example.com", "password": "OldPassword123"},
    )
    assert old_try.status_code == 401

    new_try = client.post(
        "/api/auth/login",
        json={"email": "reset@indore.example.com", "password": "NewPassword456"},
    )
    assert new_try.status_code == 200

    reuse = client.post(
        "/api/auth/reset-password",
        json={"token": reset_token, "password": "AnotherPassword789"},
    )
    assert reuse.status_code == 400
    assert reuse.json()["detail"]["code"] == "token_used"


def test_csrf_protection(client: CsrfClient) -> None:
    missing = client.post(
        "/api/auth/login",
        include_csrf=False,
        json={"email": "nobody@indore.example.com", "password": "Password1234"},
    )
    assert missing.status_code == 403
    assert missing.json()["detail"]["code"] == "csrf_failed"

    bad_origin = client.post(
        "/api/auth/login",
        headers={"Origin": "https://evil.example"},
        json={"email": "nobody@indore.example.com", "password": "Password1234"},
    )
    assert bad_origin.status_code == 403
    assert bad_origin.json()["detail"]["code"] == "csrf_origin"


def test_role_protection_on_workspace_endpoints(client: CsrfClient, db_session) -> None:
    # Anonymous user rejected.
    assert client.get("/api/workspace/citizen").status_code == 401
    assert client.get("/api/officer/overview").status_code == 401
    assert client.get("/api/admin/overview").status_code == 401

    # Citizen can reach citizen workspace, not officer or admin.
    _signup_and_verify(client, email="citizen@indore.example.com")
    assert client.get("/api/workspace/citizen").status_code == 200
    assert client.get("/api/officer/overview").status_code == 403
    assert client.get("/api/admin/overview").status_code == 403

    # Field officer can reach officer overview, not admin.
    officer = User(
        email="officer@indore.example.com",
        full_name="Officer Rao",
        role=Role.field_officer,
        password_hash=hash_password("OfficerPass123"),
        email_verified_at=utcnow(),
    )
    admin = User(
        email="admin@indore.example.com",
        full_name="Admin Sharma",
        role=Role.admin,
        password_hash=hash_password("AdminPass1234"),
        email_verified_at=utcnow(),
    )
    db_session.add_all([officer, admin])
    db_session.commit()

    client.post("/api/auth/logout")
    assert client.post(
        "/api/auth/login",
        json={"email": "officer@indore.example.com", "password": "OfficerPass123"},
    ).status_code == 200
    off_resp = client.get("/api/officer/overview")
    assert off_resp.status_code == 200
    assert off_resp.json()["active_officers"] == 2
    assert client.get("/api/admin/overview").status_code == 403

    # Admin can reach all three and sees real DB user counts.
    client.post("/api/auth/logout")
    assert client.post(
        "/api/auth/login",
        json={"email": "admin@indore.example.com", "password": "AdminPass1234"},
    ).status_code == 200
    adm_resp = client.get("/api/admin/overview")
    assert adm_resp.status_code == 200
    body = adm_resp.json()
    assert body["total_users"] == 3
    assert body["verified_users"] == 3
    assert body["users_by_role"] == {"citizen": 1, "field_officer": 1, "admin": 1}


def test_validation_errors_and_indian_phone(client: CsrfClient) -> None:
    bad = client.post(
        "/api/auth/signup",
        json={
            "email": "valid@indore.example.com",
            "password": "short",
            "full_name": "A",
            "phone": "+12025550100",
        },
    )
    assert bad.status_code == 422
    fields = bad.json()["detail"]["fields"]
    assert fields["password"] == "password_too_short"
    assert fields["phone"] == "phone_invalid"

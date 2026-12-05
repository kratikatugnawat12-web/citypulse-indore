"""Phase 6 tests: Admin user listing, role updates, disablement, self-lockout guard & RBAC."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Role, User
from app.services import mailer
from tests.conftest import CsrfClient, extract_token_from_mail


def _signup_and_login(
    client: CsrfClient,
    db: Session,
    *,
    email: str,
    name: str,
    role: Role = Role.citizen,
) -> User:
    r = client.post(
        "/api/auth/signup",
        json={"email": email, "password": "StrongPassword!23", "full_name": name},
    )
    assert r.status_code == 202, r.text
    token = extract_token_from_mail(mailer.TEST_OUTBOX[-1].text)
    r = client.post("/api/auth/verify-email", json={"token": token})
    assert r.status_code == 200, r.text
    user = db.scalar(select(User).where(User.email == email))
    assert user is not None
    if role != Role.citizen:
        user.role = role
        db.commit()
        db.refresh(user)
    r = client.post("/api/auth/login", json={"email": email, "password": "StrongPassword!23"})
    assert r.status_code == 200, r.text
    return user


def test_admin_users_management_self_guard_and_rbac(
    client: CsrfClient, db_session: Session
) -> None:
    cit = _signup_and_login(
        client, db_session, email="cit.p6@indore.example.com", name="Meera Citizen"
    )
    assert client.get("/api/admin/users").status_code == 403
    assert client.patch(f"/api/admin/users/{cit.id}", json={"role": "admin"}).status_code == 403

    _signup_and_login(
        client,
        db_session,
        email="off.p6@indore.example.com",
        name="Vikram Officer",
        role=Role.field_officer,
    )
    assert client.get("/api/admin/users").status_code == 403

    adm = _signup_and_login(
        client, db_session, email="adm.p6@indore.example.com", name="Neha Admin", role=Role.admin
    )

    r_list = client.get("/api/admin/users")
    assert r_list.status_code == 200, r_list.text
    users = r_list.json()
    assert len(users) == 3

    # Search filter works
    r_search = client.get("/api/admin/users?q=Meera")
    assert r_search.status_code == 200
    assert len(r_search.json()) == 1
    assert r_search.json()[0]["email"] == "cit.p6@indore.example.com"

    # Promote citizen -> field_officer
    r_prom = client.patch(f"/api/admin/users/{cit.id}", json={"role": "field_officer"})
    assert r_prom.status_code == 200, r_prom.text
    assert r_prom.json()["role"] == "field_officer"

    # Disable citizen account
    r_dis = client.patch(f"/api/admin/users/{cit.id}", json={"is_active": False})
    assert r_dis.status_code == 200, r_dis.text
    assert r_dis.json()["is_active"] is False

    # Self-demotion and self-disablement are blocked
    r_self_role = client.patch(f"/api/admin/users/{adm.id}", json={"role": "citizen"})
    assert r_self_role.status_code == 400
    assert r_self_role.json()["detail"]["code"] == "cannot_modify_self"

    r_self_dis = client.patch(f"/api/admin/users/{adm.id}", json={"is_active": False})
    assert r_self_dis.status_code == 400
    assert r_self_dis.json()["detail"]["code"] == "cannot_modify_self"

    # Disabled user cannot log in
    r_blocked = client.post(
        "/api/auth/login",
        json={"email": "cit.p6@indore.example.com", "password": "StrongPassword!23"},
    )
    assert r_blocked.status_code == 403
    assert r_blocked.json()["detail"]["code"] == "account_disabled"

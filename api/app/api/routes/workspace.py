"""Role-gated workspace endpoints and Admin user management (real database records only)."""

from __future__ import annotations

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from app.api.deps import api_error, get_current_user, require_admin, require_officer
from app.core.config import get_settings
from app.core.db import get_db, utcnow
from app.models import Incident, RefreshToken, Role, User

router = APIRouter(prefix="/api", tags=["workspace"])


class CitizenOverview(BaseModel):
    city: str
    role: Role
    user_email: str


class OfficerOverview(BaseModel):
    city: str
    role: Role
    active_officers: int


class AdminOverview(BaseModel):
    city: str
    role: Role
    total_users: int
    verified_users: int
    users_by_role: dict[str, int]


class AdminUserOut(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    phone: str | None
    role: Role
    is_active: bool
    email_verified_at: datetime | None
    created_at: datetime
    incident_count: int


class AdminUserUpdateIn(BaseModel):
    role: Role | None = None
    is_active: bool | None = None


@router.get("/workspace/citizen", response_model=CitizenOverview)
def citizen_overview(user: User = Depends(get_current_user)) -> CitizenOverview:
    return CitizenOverview(
        city=get_settings().city.slug,
        role=user.role,
        user_email=user.email,
    )


@router.get("/officer/overview", response_model=OfficerOverview)
def officer_overview(
    user: User = Depends(require_officer),
    db: Session = Depends(get_db),
) -> OfficerOverview:
    count = db.scalar(
        select(func.count(User.id)).where(
            User.role.in_([Role.field_officer, Role.admin]),
            User.is_active.is_(True),
        )
    )
    return OfficerOverview(
        city=get_settings().city.slug,
        role=user.role,
        active_officers=int(count or 0),
    )


@router.get("/admin/overview", response_model=AdminOverview)
def admin_overview(
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminOverview:
    total = int(db.scalar(select(func.count(User.id))) or 0)
    verified = int(
        db.scalar(select(func.count(User.id)).where(User.email_verified_at.is_not(None))) or 0
    )
    rows = db.execute(select(User.role, func.count(User.id)).group_by(User.role)).all()
    by_role = {r.value: 0 for r in Role}
    for role_val, cnt in rows:
        by_role[role_val.value] = int(cnt)
    return AdminOverview(
        city=get_settings().city.slug,
        role=user.role,
        total_users=total,
        verified_users=verified,
        users_by_role=by_role,
    )


@router.get("/admin/users", response_model=list[AdminUserOut])
def list_admin_users(
    role: Role | None = Query(default=None),
    q: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=100, ge=1, le=250),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[AdminUserOut]:
    stmt = select(User)
    if role is not None:
        stmt = stmt.where(User.role == role)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(or_(User.email.ilike(pattern), User.full_name.ilike(pattern)))
    users = list(db.scalars(stmt.order_by(User.created_at.desc()).limit(limit)).all())

    user_ids = [u.id for u in users]
    incident_counts: dict[uuid.UUID, int] = {}
    if user_ids:
        rows = db.execute(
            select(Incident.created_by_id, func.count(Incident.id))
            .where(Incident.created_by_id.in_(user_ids))
            .group_by(Incident.created_by_id)
        ).all()
        for uid, cnt in rows:
            if uid is not None:
                incident_counts[uid] = int(cnt)

    return [
        AdminUserOut(
            id=u.id,
            email=u.email,
            full_name=u.full_name,
            phone=u.phone,
            role=u.role,
            is_active=u.is_active,
            email_verified_at=u.email_verified_at,
            created_at=u.created_at,
            incident_count=incident_counts.get(u.id, 0),
        )
        for u in users
    ]


@router.patch("/admin/users/{user_id}", response_model=AdminUserOut)
def update_admin_user(
    user_id: uuid.UUID,
    payload: AdminUserUpdateIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminUserOut:
    target = db.get(User, user_id)
    if target is None:
        raise api_error(404, "user_not_found", "User account not found.")

    if target.id == admin.id:
        if payload.role is not None and payload.role != admin.role:
            raise api_error(
                400, "cannot_modify_self", "You cannot change your own administrator role."
            )
        if payload.is_active is False:
            raise api_error(
                400, "cannot_modify_self", "You cannot disable your own administrator account."
            )

    if payload.role is not None:
        target.role = payload.role
    if payload.is_active is not None:
        target.is_active = payload.is_active
        if payload.is_active is False:
            db.execute(
                update(RefreshToken)
                .where(RefreshToken.user_id == target.id, RefreshToken.revoked_at.is_(None))
                .values(revoked_at=utcnow())
            )

    db.commit()
    db.refresh(target)

    inc_cnt = int(
        db.scalar(select(func.count(Incident.id)).where(Incident.created_by_id == target.id)) or 0
    )
    return AdminUserOut(
        id=target.id,
        email=target.email,
        full_name=target.full_name,
        phone=target.phone,
        role=target.role,
        is_active=target.is_active,
        email_verified_at=target.email_verified_at,
        created_at=target.created_at,
        incident_count=inc_cnt,
    )

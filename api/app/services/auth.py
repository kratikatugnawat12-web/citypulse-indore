"""Session issuance, refresh-token rotation, email tokens and audit logging."""

from __future__ import annotations

import uuid
from datetime import timedelta

from fastapi import Request, Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.api.deps import client_ip
from app.core.config import get_settings
from app.core.db import utcnow
from app.core.security import create_access_token, new_opaque_token, set_auth_cookies, sha256
from app.models import AuthEvent, EmailToken, EmailTokenPurpose, RefreshToken, User

# Two tabs refreshing at the same moment both present the same token. Within this window
# a second use of a just-rotated token is treated as a race, not as theft.
REFRESH_RACE_GRACE_SECONDS = 10


def audit(db: Session, event: str, request: Request | None, user: User | None = None,
          email: str | None = None, **detail: object) -> None:
    db.add(AuthEvent(
        user_id=user.id if user else None,
        email=email or (user.email if user else None),
        event=event,
        ip=client_ip(request) if request else None,
        detail=detail or None,
    ))


def issue_session(db: Session, user: User, request: Request, response: Response,
                  family_id: uuid.UUID | None = None) -> tuple[RefreshToken, int]:
    s = get_settings()
    raw_refresh = new_opaque_token()
    rt = RefreshToken(
        user_id=user.id,
        family_id=family_id or uuid.uuid4(),
        token_hash=sha256(raw_refresh),
        expires_at=utcnow() + timedelta(days=s.refresh_token_ttl_days),
        user_agent=(request.headers.get("user-agent") or "")[:300] or None,
        ip=client_ip(request),
    )
    db.add(rt)
    db.flush()
    access, ttl = create_access_token(user.id, user.role.value)
    set_auth_cookies(response, access, ttl, raw_refresh)
    return rt, ttl


def revoke_family(db: Session, family_id: uuid.UUID) -> None:
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )


def revoke_all_for_user(db: Session, user_id: uuid.UUID) -> None:
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )


def create_email_token(db: Session, user: User, purpose: EmailTokenPurpose) -> str:
    s = get_settings()
    # Invalidate earlier unused tokens of the same purpose so only the newest link works.
    db.execute(
        update(EmailToken)
        .where(EmailToken.user_id == user.id, EmailToken.purpose == purpose,
               EmailToken.used_at.is_(None))
        .values(used_at=utcnow())
    )
    ttl = (timedelta(hours=s.verify_token_ttl_hours) if purpose == EmailTokenPurpose.verify_email
           else timedelta(minutes=s.reset_token_ttl_minutes))
    raw = new_opaque_token()
    db.add(EmailToken(user_id=user.id, purpose=purpose, token_hash=sha256(raw),
                      expires_at=utcnow() + ttl))
    db.flush()
    return raw


def find_email_token(db: Session, raw: str, purpose: EmailTokenPurpose) -> EmailToken | None:
    return db.scalar(
        select(EmailToken).where(EmailToken.token_hash == sha256(raw),
                                 EmailToken.purpose == purpose)
    )

"""Authentication endpoints. All responses use {detail: {code, message}} for errors so the
frontend can map codes to localised inline messages."""

from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import SessionEnded, api_error, client_ip, get_current_user
from app.core import ratelimit
from app.core.config import get_settings
from app.core.db import get_db, utcnow
from app.core.security import (
    REFRESH_COOKIE,
    clear_auth_cookies,
    hash_password,
    password_needs_rehash,
    sha256,
    verify_password,
)
from app.models import EmailTokenPurpose, RefreshToken, User
from app.schemas.auth import (
    EmailIn,
    LocaleIn,
    LoginIn,
    ProvidersOut,
    ResetPasswordIn,
    SessionOut,
    SignupIn,
    TokenIn,
    UserOut,
)
from app.services import mailer
from app.services.auth import (
    REFRESH_RACE_GRACE_SECONDS,
    audit,
    create_email_token,
    find_email_token,
    issue_session,
    revoke_all_for_user,
    revoke_family,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _limit(key: str, limit: int, window: int) -> None:
    res = ratelimit.hit(key, limit, window)
    if not res.allowed:
        raise api_error(status.HTTP_429_TOO_MANY_REQUESTS, "rate_limited",
                        "Too many attempts. Wait and try again.",
                        retry_after=res.retry_after)


@router.get("/providers", response_model=ProvidersOut)
def providers() -> ProvidersOut:
    return ProvidersOut(google=get_settings().google_enabled)


@router.get("/csrf")
def csrf() -> dict[str, bool]:
    """Ensures the CSRF cookie is present (the middleware sets it when missing)."""
    return {"ok": True}


@router.post("/signup", status_code=status.HTTP_202_ACCEPTED)
def signup(body: SignupIn, request: Request, background: BackgroundTasks,
           db: Session = Depends(get_db)) -> dict[str, str]:
    ip = client_ip(request) or "unknown"
    _limit(f"signup:ip:{ip}", 10, 3600)
    _limit(f"signup:email:{body.email.lower()}", 5, 3600)

    existing = db.scalar(select(User).where(User.email == body.email))
    if existing:
        # Same response as a fresh signup so the endpoint does not reveal registered emails.
        audit(db, "signup_existing", request, existing)
        db.commit()
        background.add_task(mailer.send_account_exists, existing.email, existing.locale)
        return {"status": "verification_sent"}

    user = User(email=body.email, password_hash=hash_password(body.password),
                full_name=body.full_name, phone=body.phone, locale=body.locale)
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return {"status": "verification_sent"}
    token = create_email_token(db, user, EmailTokenPurpose.verify_email)
    audit(db, "signup", request, user)
    db.commit()
    background.add_task(mailer.send_verification, user.email, token, user.locale)
    return {"status": "verification_sent"}


@router.post("/resend-verification", status_code=status.HTTP_202_ACCEPTED)
def resend_verification(body: EmailIn, request: Request, background: BackgroundTasks,
                        db: Session = Depends(get_db)) -> dict[str, str]:
    _limit(f"resend:email:{body.email.lower()}", 3, 900)
    _limit(f"resend:ip:{client_ip(request) or 'unknown'}", 10, 900)
    user = db.scalar(select(User).where(User.email == body.email))
    if user and not user.is_verified and user.is_active:
        token = create_email_token(db, user, EmailTokenPurpose.verify_email)
        audit(db, "verification_resent", request, user)
        db.commit()
        background.add_task(mailer.send_verification, user.email, token, user.locale)
    return {"status": "verification_sent"}


@router.post("/verify-email", response_model=SessionOut)
def verify_email(body: TokenIn, request: Request, response: Response,
                 db: Session = Depends(get_db)) -> SessionOut:
    _limit(f"verify:ip:{client_ip(request) or 'unknown'}", 30, 900)
    et = find_email_token(db, body.token, EmailTokenPurpose.verify_email)
    if et is None:
        raise api_error(400, "token_invalid", "This verification link is not valid.")
    user = et.user
    if et.used_at is not None:
        if user.is_verified:
            raise api_error(400, "already_verified", "Email already verified. Log in.")
        raise api_error(400, "token_used",
                        "This link was already used or replaced by a newer one.")
    if et.expires_at < utcnow():
        raise api_error(400, "token_expired", "This verification link has expired.",
                        email=user.email)
    et.used_at = utcnow()
    if not user.is_verified:
        user.email_verified_at = utcnow()
    # Verifying proves inbox ownership, so sign the user in directly.
    _, ttl = issue_session(db, user, request, response)
    user.last_login_at = utcnow()
    audit(db, "email_verified", request, user)
    db.commit()
    return SessionOut(user=UserOut.model_validate(user), access_expires_in=ttl)


@router.post("/login", response_model=SessionOut)
def login(body: LoginIn, request: Request, response: Response,
          db: Session = Depends(get_db)) -> SessionOut:
    s = get_settings()
    ip = client_ip(request) or "unknown"
    _limit(f"login:ip:{ip}", s.login_rate_per_minute_ip, 60)

    user = db.scalar(select(User).where(User.email == body.email))
    now = utcnow()

    if user and user.locked_until and user.locked_until > now:
        audit(db, "login_locked", request, user)
        db.commit()
        raise api_error(423, "account_locked",
                        "Account temporarily locked after repeated failed logins.",
                        locked_until=user.locked_until.isoformat())

    if not user or not verify_password(user.password_hash, body.password):
        if user:
            user.failed_login_count += 1
            remaining = s.login_max_failed - user.failed_login_count
            if remaining <= 0:
                user.locked_until = now + timedelta(minutes=s.login_lockout_minutes)
                user.failed_login_count = 0
                audit(db, "account_locked", request, user)
                db.commit()
                raise api_error(423, "account_locked",
                                "Account temporarily locked after repeated failed logins.",
                                locked_until=user.locked_until.isoformat())
            audit(db, "login_failed", request, user)
            db.commit()
            raise api_error(401, "invalid_credentials", "Email or password is incorrect.",
                            attempts_remaining=remaining)
        audit(db, "login_failed", request, email=body.email)
        db.commit()
        raise api_error(401, "invalid_credentials", "Email or password is incorrect.")

    if not user.is_active:
        raise api_error(403, "account_disabled", "This account has been disabled.")
    if not user.is_verified:
        raise api_error(403, "email_not_verified",
                        "Verify your email before logging in. Check your inbox.")

    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now
    if user.password_hash and password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)
    _, ttl = issue_session(db, user, request, response)
    audit(db, "login_success", request, user)
    db.commit()
    return SessionOut(user=UserOut.model_validate(user), access_expires_in=ttl)


@router.post("/refresh", response_model=SessionOut)
def refresh(request: Request, response: Response, db: Session = Depends(get_db)) -> SessionOut:
    raw = request.cookies.get(REFRESH_COOKIE)
    if not raw:
        raise api_error(401, "no_session", "Session expired. Log in again.")
    rt = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == sha256(raw)))
    now = utcnow()
    if rt is None:
        raise SessionEnded(401, "no_session", "Session expired. Log in again.")
    if rt.revoked_at is not None:
        if rt.replaced_by_id and (now - rt.revoked_at).total_seconds() < REFRESH_RACE_GRACE_SECONDS:
            raise api_error(409, "refresh_race", "Session was refreshed in another tab. Retry.")
        # A rotated token was presented again outside the grace window: possible theft.
        revoke_family(db, rt.family_id)
        audit(db, "refresh_reuse_detected", request, rt.user)
        db.commit()
        raise SessionEnded(401, "session_revoked", "Session ended for security. Log in again.")
    if rt.expires_at < now:
        raise SessionEnded(401, "no_session", "Session expired. Log in again.")
    user = rt.user
    if not user.is_active:
        revoke_family(db, rt.family_id)
        db.commit()
        raise SessionEnded(403, "account_disabled", "This account has been disabled.")

    new_rt, ttl = issue_session(db, user, request, response, family_id=rt.family_id)
    rt.revoked_at = now
    rt.replaced_by_id = new_rt.id
    db.commit()
    return SessionOut(user=UserOut.model_validate(user), access_expires_in=ttl)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response, db: Session = Depends(get_db)) -> Response:
    raw = request.cookies.get(REFRESH_COOKIE)
    if raw:
        rt = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == sha256(raw)))
        if rt:
            revoke_family(db, rt.family_id)
            audit(db, "logout", request, rt.user)
            db.commit()
    response.status_code = status.HTTP_204_NO_CONTENT
    clear_auth_cookies(response)
    return response


@router.post("/forgot-password", status_code=status.HTTP_202_ACCEPTED)
def forgot_password(body: EmailIn, request: Request, background: BackgroundTasks,
                    db: Session = Depends(get_db)) -> dict[str, str]:
    _limit(f"forgot:email:{body.email.lower()}", 3, 900)
    _limit(f"forgot:ip:{client_ip(request) or 'unknown'}", 10, 900)
    user = db.scalar(select(User).where(User.email == body.email))
    if user and user.is_active:
        token = create_email_token(db, user, EmailTokenPurpose.reset_password)
        audit(db, "password_reset_requested", request, user)
        db.commit()
        background.add_task(mailer.send_password_reset, user.email, token, user.locale)
    return {"status": "reset_sent"}


@router.post("/reset-password", status_code=status.HTTP_204_NO_CONTENT)
def reset_password(body: ResetPasswordIn, request: Request, response: Response,
                   db: Session = Depends(get_db)) -> Response:
    _limit(f"reset:ip:{client_ip(request) or 'unknown'}", 20, 900)
    et = find_email_token(db, body.token, EmailTokenPurpose.reset_password)
    if et is None:
        raise api_error(400, "token_invalid", "This reset link is not valid.")
    if et.used_at is not None:
        raise api_error(400, "token_used",
                        "This link was already used or replaced by a newer one.")
    if et.expires_at < utcnow():
        raise api_error(400, "token_expired", "This reset link has expired.")
    user = et.user
    user.password_hash = hash_password(body.password)
    user.failed_login_count = 0
    user.locked_until = None
    if not user.is_verified:
        user.email_verified_at = utcnow()
    et.used_at = utcnow()
    revoke_all_for_user(db, user.id)
    audit(db, "password_reset", request, user)
    db.commit()
    response.status_code = status.HTTP_204_NO_CONTENT
    clear_auth_cookies(response)
    return response


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)) -> User:
    return user


@router.patch("/me/locale", response_model=UserOut)
def update_locale(
    body: LocaleIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> User:
    user.locale = body.locale
    db.commit()
    db.refresh(user)
    return user

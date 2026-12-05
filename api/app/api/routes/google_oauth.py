"""Optional Google sign-in (OpenID Connect authorization code flow with PKCE).

Enabled only when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set. The redirect URI
registered in Google Cloud must be {WEB_ORIGIN}/api/auth/google/callback.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, Depends, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import api_error
from app.core.config import get_settings
from app.core.db import get_db, utcnow
from app.core.security import constant_time_equals
from app.models import User
from app.services.auth import audit, issue_session

router = APIRouter(prefix="/api/auth/google", tags=["auth"])

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"  # noqa: S105
JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
ISSUERS = ("https://accounts.google.com", "accounts.google.com")
STATE_COOKIE = "cp_oauth"

_jwks_client: jwt.PyJWKClient | None = None


def _redirect_uri() -> str:
    return f"{get_settings().web_origin}/api/auth/google/callback"


def _require_enabled() -> None:
    if not get_settings().google_enabled:
        raise api_error(404, "google_not_configured", "Google sign-in is not configured.")


@router.get("/start")
def start(next: str = "/") -> RedirectResponse:  # noqa: A002
    _require_enabled()
    s = get_settings()
    state = secrets.token_urlsafe(24)
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=")
    params = {
        "client_id": s.google_client_id,
        "redirect_uri": _redirect_uri(),
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "code_challenge": challenge.decode(),
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    safe_next = next if next.startswith("/") and not next.startswith("//") else "/"
    resp = RedirectResponse(f"{AUTH_URL}?{urlencode(params)}", status_code=302)
    resp.set_cookie(STATE_COOKIE, f"{state}|{verifier}|{safe_next}", max_age=600,
                    httponly=True, secure=s.cookie_secure, samesite="lax",
                    path="/api/auth/google")
    return resp


@router.get("/callback")
def callback(request: Request, code: str = "", state: str = "", error: str = "",
             db: Session = Depends(get_db)) -> RedirectResponse:
    _require_enabled()
    s = get_settings()
    fail = RedirectResponse(f"{s.web_origin}/login?error=google_failed", status_code=302)
    cookie = request.cookies.get(STATE_COOKIE, "")
    parts = cookie.split("|", 2)
    if error or not code or len(parts) != 3 or not constant_time_equals(parts[0], state):
        return fail
    _, verifier, next_path = parts

    try:
        token_resp = httpx.post(TOKEN_URL, timeout=10, data={
            "code": code,
            "client_id": s.google_client_id,
            "client_secret": s.google_client_secret,
            "redirect_uri": _redirect_uri(),
            "grant_type": "authorization_code",
            "code_verifier": verifier,
        })
        token_resp.raise_for_status()
        id_token = token_resp.json()["id_token"]
        global _jwks_client
        if _jwks_client is None:
            _jwks_client = jwt.PyJWKClient(JWKS_URL)
        key = _jwks_client.get_signing_key_from_jwt(id_token)
        claims = jwt.decode(id_token, key.key, algorithms=["RS256"],
                            audience=s.google_client_id, issuer=ISSUERS)
    except (httpx.HTTPError, KeyError, jwt.PyJWTError):
        return fail

    if not claims.get("email_verified") or not claims.get("email"):
        return fail

    user = db.scalar(select(User).where(User.google_sub == claims["sub"]))
    if user is None:
        user = db.scalar(select(User).where(User.email == claims["email"]))
        if user is not None:
            if not user.is_verified:
                # Unverified local account with this email: drop its password so whoever
                # registered it without owning the inbox cannot keep access.
                user.password_hash = None
            user.google_sub = claims["sub"]
        else:
            user = User(email=claims["email"], full_name=claims.get("name") or claims["email"],
                        google_sub=claims["sub"], password_hash=None)
            db.add(user)
            db.flush()
    if not user.is_active:
        return fail
    if not user.is_verified:
        user.email_verified_at = utcnow()

    resp = RedirectResponse(f"{s.web_origin}{next_path}", status_code=302)
    issue_session(db, user, request, resp)
    user.last_login_at = utcnow()
    audit(db, "login_google", request, user)
    db.commit()
    resp.delete_cookie(STATE_COOKIE, path="/api/auth/google")
    return resp

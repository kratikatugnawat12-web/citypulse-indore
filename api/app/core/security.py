"""Password hashing, token generation, JWT access tokens and auth cookies."""

from __future__ import annotations

import contextlib
import hashlib
import hmac
import secrets
import uuid
from datetime import timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import Response

from app.core.config import get_settings
from app.core.db import utcnow

ACCESS_COOKIE = "cp_access"
REFRESH_COOKIE = "cp_refresh"
CSRF_COOKIE = "cp_csrf"
CSRF_HEADER = "x-csrf-token"
REFRESH_COOKIE_PATH = "/api/auth"
JWT_ALG = "HS256"

# OWASP recommended Argon2id profile (19 MiB, 3 iterations, 1 thread): strong and safe
# under memory pressure on smaller hosts. Existing hashes verify transparently.
_hasher = PasswordHasher(time_cost=3, memory_cost=19456, parallelism=1)
# Used to equalise timing when the account does not exist.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    if not password_hash:
        with contextlib.suppress(VerificationError):
            _hasher.verify(_DUMMY_HASH, password)
        return False
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


def new_opaque_token() -> str:
    return secrets.token_urlsafe(32)


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())


def create_access_token(user_id: uuid.UUID, role: str) -> tuple[str, int]:
    s = get_settings()
    now = utcnow()
    ttl = timedelta(minutes=s.access_token_ttl_minutes)
    payload = {
        "sub": str(user_id),
        "role": role,
        "typ": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + ttl).timestamp()),
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, s.jwt_secret, algorithm=JWT_ALG), int(ttl.total_seconds())


def decode_access_token(token: str) -> dict | None:
    try:
        payload = jwt.decode(token, get_settings().jwt_secret, algorithms=[JWT_ALG],
                             options={"require": ["sub", "exp", "typ"]})
    except jwt.PyJWTError:
        return None
    if payload.get("typ") != "access":
        return None
    return payload


def _cookie_kwargs() -> dict:
    s = get_settings()
    return {"secure": s.cookie_secure, "domain": s.cookie_domain}


def set_auth_cookies(response: Response, access_token: str, access_ttl: int,
                     refresh_token: str) -> None:
    s = get_settings()
    response.set_cookie(ACCESS_COOKIE, access_token, max_age=access_ttl, httponly=True,
                        samesite="lax", path="/", **_cookie_kwargs())
    response.set_cookie(REFRESH_COOKIE, refresh_token,
                        max_age=s.refresh_token_ttl_days * 86400, httponly=True,
                        samesite="strict", path=REFRESH_COOKIE_PATH, **_cookie_kwargs())


def clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(ACCESS_COOKIE, path="/", **_cookie_kwargs())
    response.delete_cookie(REFRESH_COOKIE, path=REFRESH_COOKIE_PATH, **_cookie_kwargs())


def set_csrf_cookie(response: Response, token: str) -> None:
    # Readable by JS on purpose (double-submit pattern); the value is echoed in a header.
    response.set_cookie(CSRF_COOKIE, token, max_age=30 * 86400, httponly=False,
                        samesite="strict", path="/", **_cookie_kwargs())

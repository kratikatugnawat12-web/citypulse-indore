"""Request dependencies: current user and role guards."""

from __future__ import annotations

import ipaddress
import uuid
from collections.abc import Callable

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import ACCESS_COOKIE, decode_access_token
from app.models import Role, User


def api_error(status_code: int, code: str, message: str, **extra: object) -> HTTPException:
    return HTTPException(status_code=status_code,
                         detail={"code": code, "message": message, **extra})


class SessionEnded(Exception):  # noqa: N818
    """Raised when a session is no longer valid; the handler also clears auth cookies."""

    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


def get_optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    token = request.cookies.get(ACCESS_COOKIE)
    if not token:
        return None
    payload = decode_access_token(token)
    if not payload:
        return None
    try:
        user_id = uuid.UUID(payload["sub"])
    except ValueError:
        return None
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        return None
    return user


def get_current_user(user: User | None = Depends(get_optional_user)) -> User:
    if user is None:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "not_authenticated",
                        "Log in to continue.")
    return user


def require_roles(*roles: Role) -> Callable[[User], User]:
    allowed = set(roles)

    def _guard(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed:
            raise api_error(status.HTTP_403_FORBIDDEN, "forbidden",
                            "Your role does not have access to this resource.")
        return user

    return _guard


require_officer = require_roles(Role.field_officer, Role.admin)
require_admin = require_roles(Role.admin)


def client_ip(request: Request) -> str | None:
    # Requests arrive through the Next.js dev proxy; trust X-Forwarded-For only from loopback.
    peer = request.client.host if request.client else None
    fwd = request.headers.get("x-forwarded-for")
    candidate = fwd.split(",")[0].strip() if fwd and peer in {"127.0.0.1", "::1"} else peer
    if not candidate:
        return None
    try:
        return str(ipaddress.ip_address(candidate))
    except ValueError:
        return None

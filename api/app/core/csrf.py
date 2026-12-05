"""CSRF protection: Origin check plus double-submit cookie for state-changing requests."""

from __future__ import annotations

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.responses import Response

from app.core.config import get_settings
from app.core.security import (
    CSRF_COOKIE,
    CSRF_HEADER,
    constant_time_equals,
    new_opaque_token,
    set_csrf_cookie,
)

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
# OAuth callbacks arrive as top-level GET redirects and carry their own state check.
EXEMPT_PATHS: set[str] = set()


def _error(code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=403, content={"detail": {"code": code, "message": message}})


class CSRFMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        settings = get_settings()
        cookie_token = request.cookies.get(CSRF_COOKIE)

        if request.method not in SAFE_METHODS and request.url.path not in EXEMPT_PATHS:
            origin = request.headers.get("origin")
            if origin and origin.rstrip("/") not in settings.allowed_origins:
                return _error("csrf_origin", "Request origin is not allowed.")
            header_token = request.headers.get(CSRF_HEADER)
            if not cookie_token or not header_token or not constant_time_equals(
                cookie_token, header_token
            ):
                return _error("csrf_failed", "Missing or invalid CSRF token. Reload the page.")

        response = await call_next(request)
        if not cookie_token:
            set_csrf_cookie(response, new_opaque_token())
        return response

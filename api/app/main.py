"""CityPulse API entrypoint."""

from __future__ import annotations

import contextlib
import logging
from collections.abc import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api.deps import SessionEnded
from app.api.routes import (
    auth,
    google_oauth,
    incidents,
    intelligence,
    layers,
    ml_ops,
    risk_priority,
    system,
    workspace,
)
from app.core.config import get_settings
from app.core.csrf import CSRFMiddleware
from app.core.db import engine
from app.core.security import clear_auth_cookies
from app.services import storage

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")


@contextlib.asynccontextmanager
async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
    if not get_settings().is_test:
        with contextlib.suppress(Exception):
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            storage.ensure_bucket()
    yield


app = FastAPI(
    title="CityPulse API",
    version="0.1.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    lifespan=_lifespan,
)
app.add_middleware(CSRFMiddleware)


@app.exception_handler(SessionEnded)
async def _session_ended(_: Request, exc: SessionEnded) -> JSONResponse:
    resp = JSONResponse(status_code=exc.status_code,
                        content={"detail": {"code": exc.code, "message": exc.message}})
    clear_auth_cookies(resp)
    return resp


@app.exception_handler(RequestValidationError)
async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
    """Flatten validation errors to {field: code} so the UI can show inline messages."""
    fields: dict[str, str] = {}
    for err in exc.errors():
        loc = [str(p) for p in err.get("loc", []) if p not in ("body", "query", "path")]
        key = ".".join(loc) or "_"
        msg = str(err.get("msg", "invalid"))
        code = msg.removeprefix("Value error, ") if msg.startswith("Value error, ") else err.get(
            "type", "invalid")
        fields.setdefault(key, code)
    return JSONResponse(status_code=422, content={"detail": {
        "code": "validation_error", "message": "Some fields need attention.", "fields": fields}})


app.include_router(auth.router)
app.include_router(google_oauth.router)
app.include_router(incidents.router)
app.include_router(intelligence.router)
app.include_router(layers.router)
app.include_router(ml_ops.router)
app.include_router(risk_priority.router)
app.include_router(system.router)
app.include_router(workspace.router)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "city": get_settings().city.slug}

"""Service health for the status bar. Reports reachability only; no data is invented."""

from __future__ import annotations

import logging
import time
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import text

from app.core import ratelimit
from app.core.config import get_settings
from app.core.db import engine, utcnow
from app.services import mailer, storage

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/system", tags=["system"])


class ServiceStatus(BaseModel):
    name: str
    status: Literal["up", "down"]
    latency_ms: float | None
    detail: str | None = None


class SystemStatus(BaseModel):
    checked_at: str
    city: str
    services: list[ServiceStatus]


def _timed(name: str, fn) -> ServiceStatus:  # noqa: ANN001
    t0 = time.perf_counter()
    try:
        fn()
        return ServiceStatus(name=name, status="up",
                             latency_ms=round((time.perf_counter() - t0) * 1000, 1))
    except Exception as exc:  # noqa: BLE001
        log.warning("system check %s failed: %s: %s", name, type(exc).__name__, exc)
        return ServiceStatus(name=name, status="down", latency_ms=None, detail=type(exc).__name__)


def _db() -> None:
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))


def _redis() -> None:
    ratelimit.get_redis().ping()


def _storage() -> None:
    storage.check_health()


def _smtp() -> None:
    mailer.check_health()


_CACHE_TTL_SECONDS = 15.0
_cached_status: tuple[float, SystemStatus] | None = None


@router.get("/status", response_model=SystemStatus)
def status() -> SystemStatus:
    global _cached_status
    now_mono = time.monotonic()
    if _cached_status is not None and (now_mono - _cached_status[0]) < _CACHE_TTL_SECONDS:
        return _cached_status[1]
    s = get_settings()
    result = SystemStatus(
        checked_at=utcnow().isoformat(),
        city=s.city.slug,
        services=[
            _timed("database", _db),
            _timed("cache", _redis),
            _timed("storage", _storage),
            _timed("mail", _smtp),
        ],
    )
    _cached_status = (now_mono, result)
    return result

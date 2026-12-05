"""Pytest fixtures backed by the real PostGIS test database and Redis."""

from __future__ import annotations

import contextlib
import os
import re
from collections.abc import Iterator

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ["APP_ENV"] = "test"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core import ratelimit
from app.core.db import SessionLocal, engine
from app.core.security import CSRF_COOKIE, CSRF_HEADER
from app.main import app
from app.services import mailer


@pytest.fixture(autouse=True)
def clean_state() -> Iterator[None]:
    """Reset test database tables, Redis rate-limit keys and in-memory outbox per test."""
    mailer.TEST_OUTBOX.clear()
    with engine.begin() as conn:
        conn.execute(
            text(
                "TRUNCATE TABLE priority_config, h3_risk_predictions, "
                "model_registry, local_training_images, "
                "wards, h3_terrain, weather_hourly, osm_features, data_sources, "
                "incident_status_events, incident_photos, incident_reports, "
                "incidents, auth_events, refresh_tokens, email_tokens, users "
                "RESTART IDENTITY CASCADE"
            )
        )
        conn.execute(text("ALTER SEQUENCE incident_short_code_seq RESTART WITH 1"))
    with contextlib.suppress(Exception):
        r = ratelimit.get_redis()
        keys = r.keys("rl:*")
        if keys:
            r.delete(*keys)
    yield
    mailer.TEST_OUTBOX.clear()


class CsrfClient:
    """Thin wrapper around FastAPI TestClient that attaches the double-submit CSRF header."""

    def __init__(self, inner: TestClient) -> None:
        self.inner = inner
        self.inner.get("/api/auth/csrf")

    @property
    def csrf_token(self) -> str:
        return self.inner.cookies.get(CSRF_COOKIE, "")

    @property
    def cookies(self):  # noqa: ANN201
        return self.inner.cookies

    def get(self, url: str, **kwargs):  # noqa: ANN201
        return self.inner.get(url, **kwargs)

    def post(self, url: str, include_csrf: bool = True, **kwargs):  # noqa: ANN201
        headers = dict(kwargs.pop("headers", {}))
        if include_csrf and self.csrf_token and CSRF_HEADER not in headers:
            headers[CSRF_HEADER] = self.csrf_token
        return self.inner.post(url, headers=headers, **kwargs)

    def patch(self, url: str, include_csrf: bool = True, **kwargs):  # noqa: ANN201
        headers = dict(kwargs.pop("headers", {}))
        if include_csrf and self.csrf_token and CSRF_HEADER not in headers:
            headers[CSRF_HEADER] = self.csrf_token
        return self.inner.patch(url, headers=headers, **kwargs)

    def put(self, url: str, include_csrf: bool = True, **kwargs):  # noqa: ANN201
        headers = dict(kwargs.pop("headers", {}))
        if include_csrf and self.csrf_token and CSRF_HEADER not in headers:
            headers[CSRF_HEADER] = self.csrf_token
        return self.inner.put(url, headers=headers, **kwargs)


@pytest.fixture
def client() -> Iterator[CsrfClient]:
    with TestClient(app, base_url="https://testserver") as inner:
        yield CsrfClient(inner)


@pytest.fixture
def db_session():  # noqa: ANN201
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def extract_token_from_mail(text_body: str) -> str:
    match = re.search(r"token=([A-Za-z0-9_-]+)", text_body)
    assert match is not None, f"No token found in email body: {text_body}"
    return match.group(1)

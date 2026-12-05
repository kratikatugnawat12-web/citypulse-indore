"""Unit tests for mailer Brevo HTTPS API and SMTP fallback."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx

from app.services import mailer


def test_parse_sender_formats() -> None:
    assert mailer._parse_sender("CityPulse <ops@example.com>") == {
        "name": "CityPulse",
        "email": "ops@example.com",
    }
    assert mailer._parse_sender("ops@example.com") == {"email": "ops@example.com"}


def test_send_uses_brevo_https_when_api_key_set(monkeypatch) -> None:  # noqa: ANN001
    fake_settings = SimpleNamespace(
        is_test=False,
        brevo_api_key="xkeysib-test-key",
        mail_from="CityPulse <ops@example.com>",
        smtp_host="localhost",
        smtp_port=1025,
        smtp_starttls=False,
        smtp_user=None,
        smtp_password=None,
    )
    monkeypatch.setattr(mailer, "get_settings", lambda: fake_settings)

    captured: dict[str, object] = {}

    def fake_post(url: str, *, headers: dict[str, str], json: dict[str, object], timeout: float):
        captured["url"] = url
        captured["headers"] = headers
        captured["json"] = json
        captured["timeout"] = timeout
        resp = MagicMock()
        resp.status_code = 201
        resp.text = '{"messageId":"<abc>"}'
        return resp

    monkeypatch.setattr(httpx, "post", fake_post)

    mailer._send("citizen@example.com", "Verify", "Click link")

    assert captured["url"] == mailer.BREVO_SEND_URL
    assert captured["headers"] == {
        "api-key": "xkeysib-test-key",
        "accept": "application/json",
        "content-type": "application/json",
    }
    assert captured["json"] == {
        "sender": {"name": "CityPulse", "email": "ops@example.com"},
        "to": [{"email": "citizen@example.com"}],
        "subject": "Verify",
        "textContent": "Click link",
    }


def test_check_health_uses_brevo_account_endpoint(monkeypatch) -> None:  # noqa: ANN001
    fake_settings = SimpleNamespace(
        brevo_api_key="xkeysib-test-key",
        smtp_host="localhost",
        smtp_port=1025,
    )
    monkeypatch.setattr(mailer, "get_settings", lambda: fake_settings)

    called: dict[str, object] = {}

    def fake_get(url: str, *, headers: dict[str, str], timeout: float):
        called["url"] = url
        called["headers"] = headers
        resp = MagicMock()
        resp.status_code = 200
        resp.raise_for_status = MagicMock()
        return resp

    monkeypatch.setattr(httpx, "get", fake_get)

    mailer.check_health()

    assert called["url"] == mailer.BREVO_ACCOUNT_URL
    assert called["headers"] == {
        "api-key": "xkeysib-test-key",
        "accept": "application/json",
    }

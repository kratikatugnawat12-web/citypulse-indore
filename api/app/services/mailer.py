"""Transactional email via Brevo HTTPS API (when BREVO_API_KEY is set) or SMTP."""

from __future__ import annotations

import logging
import smtplib
import socket
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import parseaddr

import httpx

from app.core.config import get_settings

log = logging.getLogger(__name__)

BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email"
BREVO_ACCOUNT_URL = "https://api.brevo.com/v3/account"


@dataclass
class OutgoingMail:
    to: str
    subject: str
    text: str


# Populated instead of sending when APP_ENV=test.
TEST_OUTBOX: list[OutgoingMail] = []

_COPY = {
    "verify": {
        "en": (
            "Verify your CityPulse email",
            "Confirm this address to activate your CityPulse account.\n\n{link}\n\n"
            "The link expires in {hours} hours. If you did not sign up, ignore this email.",
        ),
        "hi": (
            "CityPulse ईमेल सत्यापित करें",
            "अपना CityPulse खाता सक्रिय करने के लिए इस पते की पुष्टि करें।\n\n{link}\n\n"
            "यह लिंक {hours} घंटे में समाप्त हो जाएगा। यदि आपने साइन अप नहीं किया है, तो इसे अनदेखा करें।",
        ),
    },
    "reset": {
        "en": (
            "Reset your CityPulse password",
            "Use this link to set a new password.\n\n{link}\n\n"
            "The link expires in {minutes} minutes and works once. "
            "If you did not request this, ignore this email; your password is unchanged.",
        ),
        "hi": (
            "CityPulse पासवर्ड रीसेट करें",
            "नया पासवर्ड सेट करने के लिए इस लिंक का उपयोग करें।\n\n{link}\n\n"
            "यह लिंक {minutes} मिनट में समाप्त होगा और केवल एक बार काम करेगा। "
            "यदि आपने यह अनुरोध नहीं किया है, तो इसे अनदेखा करें।",
        ),
    },
    "exists": {
        "en": (
            "CityPulse sign-up attempt",
            "Someone tried to create a CityPulse account with this email, but an account "
            "already exists.\n\nLog in: {login}\nForgot your password: {forgot}\n\n"
            "If this was not you, no action is needed.",
        ),
        "hi": (
            "CityPulse साइन-अप प्रयास",
            "इस ईमेल से CityPulse खाता बनाने का प्रयास किया गया, लेकिन खाता पहले से मौजूद है।\n\n"
            "लॉग इन: {login}\nपासवर्ड भूल गए: {forgot}\n\n"
            "यदि यह आप नहीं थे, तो कोई कार्रवाई आवश्यक नहीं है।",
        ),
    },
}


def _parse_sender(mail_from: str) -> dict[str, str]:
    name, addr = parseaddr(mail_from)
    email = addr or mail_from.strip()
    sender: dict[str, str] = {"email": email}
    if name:
        sender["name"] = name
    return sender


def _send_brevo_https(
    api_key: str, mail_from: str, to: str, subject: str, text: str
) -> None:
    try:
        resp = httpx.post(
            BREVO_SEND_URL,
            headers={
                "api-key": api_key,
                "accept": "application/json",
                "content-type": "application/json",
            },
            json={
                "sender": _parse_sender(mail_from),
                "to": [{"email": to}],
                "subject": subject,
                "textContent": text,
            },
            timeout=10.0,
        )
        if resp.status_code >= 400:
            log.error(
                "Brevo HTTPS API error (%s) sending to %s: %s",
                resp.status_code,
                to,
                resp.text[:300],
            )
    except httpx.HTTPError as exc:
        log.error("failed to send email via Brevo HTTPS API to %s: %s", to, exc)


def check_health() -> None:
    """Verify mail transport reachability (Brevo HTTPS API when configured, else SMTP)."""
    s = get_settings()
    if s.brevo_api_key:
        resp = httpx.get(
            BREVO_ACCOUNT_URL,
            headers={
                "api-key": s.brevo_api_key,
                "accept": "application/json",
            },
            timeout=5.0,
        )
        if resp.status_code >= 400:
            log.warning(
                "Brevo health check failed (%s): %s",
                resp.status_code,
                resp.text[:300],
            )
        resp.raise_for_status()
        return
    with socket.create_connection((s.smtp_host, s.smtp_port), timeout=2):
        pass


def _send(to: str, subject: str, text: str) -> None:
    s = get_settings()
    if s.is_test:
        TEST_OUTBOX.append(OutgoingMail(to=to, subject=subject, text=text))
        return
    if s.brevo_api_key:
        _send_brevo_https(s.brevo_api_key, s.mail_from, to, subject, text)
        return
    msg = EmailMessage()
    msg["From"] = s.mail_from
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)
    try:
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=10) as smtp:
            if s.smtp_starttls:
                smtp.starttls()
            if s.smtp_user and s.smtp_password:
                smtp.login(s.smtp_user, s.smtp_password)
            smtp.send_message(msg)
    except (OSError, smtplib.SMTPException) as exc:
        log.error("failed to send email to %s: %s", to, exc)


def _lang(locale: str) -> str:
    return "hi" if locale.startswith("hi") else "en"


def send_verification(to: str, token: str, locale: str) -> None:
    s = get_settings()
    subject, body = _COPY["verify"][_lang(locale)]
    link = f"{s.web_origin}/verify-email?token={token}"
    _send(to, subject, body.format(link=link, hours=s.verify_token_ttl_hours))


def send_password_reset(to: str, token: str, locale: str) -> None:
    s = get_settings()
    subject, body = _COPY["reset"][_lang(locale)]
    link = f"{s.web_origin}/reset-password?token={token}"
    _send(to, subject, body.format(link=link, minutes=s.reset_token_ttl_minutes))


def send_account_exists(to: str, locale: str) -> None:
    s = get_settings()
    subject, body = _COPY["exists"][_lang(locale)]
    _send(to, subject, body.format(login=f"{s.web_origin}/login",
                                   forgot=f"{s.web_origin}/forgot-password"))

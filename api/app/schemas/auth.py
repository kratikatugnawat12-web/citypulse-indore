from __future__ import annotations

import re
import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models import Role

PHONE_IN = re.compile(r"^\+91[6-9]\d{9}$")


def _password_rules(v: str) -> str:
    if len(v) < 10:
        raise ValueError("password_too_short")
    if len(v) > 128:
        raise ValueError("password_too_long")
    if v.strip() != v or not v.strip():
        raise ValueError("password_whitespace")
    return v


class SignupIn(BaseModel):
    email: EmailStr
    password: str
    full_name: str = Field(min_length=2, max_length=120)
    phone: str | None = None
    locale: str = Field(default="en", pattern="^(en|hi)$")

    @field_validator("password")
    @classmethod
    def _pw(cls, v: str) -> str:
        return _password_rules(v)

    @field_validator("full_name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("name_too_short")
        return v

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        digits = re.sub(r"[\s-]", "", v)
        if digits.startswith("0"):
            digits = digits[1:]
        if not digits.startswith("+"):
            digits = "+91" + digits[-10:] if len(digits) >= 10 else digits
        if not PHONE_IN.match(digits):
            raise ValueError("phone_invalid")
        return digits


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


class EmailIn(BaseModel):
    email: EmailStr


class TokenIn(BaseModel):
    token: str = Field(min_length=10, max_length=200)


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=10, max_length=200)
    password: str

    @field_validator("password")
    @classmethod
    def _pw(cls, v: str) -> str:
        return _password_rules(v)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    full_name: str
    phone: str | None
    role: Role
    locale: str
    email_verified_at: datetime | None
    created_at: datetime


class SessionOut(BaseModel):
    user: UserOut
    access_expires_in: int


class ProvidersOut(BaseModel):
    password: bool = True
    google: bool


class LocaleIn(BaseModel):
    locale: str = Field(pattern="^(en|hi)$")

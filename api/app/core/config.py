"""Runtime settings, read from environment variables and the repository-root .env file."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.city import CityConfig, get_city

REPO_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(REPO_ROOT / ".env",),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = Field(default="development", alias="APP_ENV")
    city_slug: str = Field(default="indore", alias="CITY_SLUG")

    database_url: str = Field(alias="DATABASE_URL")
    test_database_url: str | None = Field(default=None, alias="TEST_DATABASE_URL")
    redis_url: str = Field(default="redis://localhost:6379/0", alias="REDIS_URL")

    # Auth
    jwt_secret: str = Field(alias="JWT_SECRET", min_length=32)
    access_token_ttl_minutes: int = Field(default=15, alias="ACCESS_TOKEN_TTL_MINUTES")
    refresh_token_ttl_days: int = Field(default=30, alias="REFRESH_TOKEN_TTL_DAYS")
    verify_token_ttl_hours: int = Field(default=24, alias="VERIFY_TOKEN_TTL_HOURS")
    reset_token_ttl_minutes: int = Field(default=30, alias="RESET_TOKEN_TTL_MINUTES")
    login_max_failed: int = Field(default=5, alias="LOGIN_MAX_FAILED")
    login_lockout_minutes: int = Field(default=15, alias="LOGIN_LOCKOUT_MINUTES")
    login_rate_per_minute_ip: int = Field(default=20, alias="LOGIN_RATE_PER_MINUTE_IP")
    cookie_secure: bool = Field(default=True, alias="COOKIE_SECURE")
    cookie_domain: str | None = Field(default=None, alias="COOKIE_DOMAIN")

    web_origin: str = Field(default="http://localhost:3000", alias="WEB_ORIGIN")
    extra_allowed_origins: str = Field(default="", alias="EXTRA_ALLOWED_ORIGINS")

    # Mail
    smtp_host: str = Field(default="localhost", alias="SMTP_HOST")
    smtp_port: int = Field(default=1025, alias="SMTP_PORT")
    smtp_user: str | None = Field(default=None, alias="SMTP_USER")
    smtp_password: str | None = Field(default=None, alias="SMTP_PASSWORD")
    smtp_starttls: bool = Field(default=False, alias="SMTP_STARTTLS")
    brevo_api_key: str | None = Field(default=None, alias="BREVO_API_KEY")
    mail_from: str = Field(default="CityPulse <no-reply@citypulse.local>", alias="MAIL_FROM")

    # Object storage
    s3_endpoint: str = Field(default="http://localhost:9000", alias="S3_ENDPOINT")
    s3_access_key: str = Field(default="", alias="S3_ACCESS_KEY")
    s3_secret_key: str = Field(default="", alias="S3_SECRET_KEY")
    s3_bucket: str = Field(default="citypulse", alias="S3_BUCKET")
    s3_region: str = Field(default="us-east-1", alias="S3_REGION")

    # Optional Google OAuth
    google_client_id: str | None = Field(default=None, alias="GOOGLE_CLIENT_ID")
    google_client_secret: str | None = Field(default=None, alias="GOOGLE_CLIENT_SECRET")

    # GeoPulse & external ingestion
    duplicate_radius_meters: float = Field(default=30.0, alias="DUPLICATE_RADIUS_METERS")
    duplicate_clip_threshold: float = Field(default=0.78, alias="DUPLICATE_CLIP_THRESHOLD")
    clip_model_name: str = Field(default="clip-ViT-B-32", alias="CLIP_MODEL_NAME")
    overpass_url: str = Field(
        default="https://overpass-api.de/api/interpreter", alias="OVERPASS_URL"
    )

    # UrbanEye & CivicSense ML settings
    urbaneye_confidence_threshold: float = Field(
        default=0.70, alias="URBANEYE_CONFIDENCE_THRESHOLD"
    )
    urbaneye_weights_path: str = Field(
        default="models/urbaneye/urbaneye_v1.pt", alias="URBANEYE_WEIGHTS_PATH"
    )
    urbaneye_metrics_path: str = Field(
        default="models/urbaneye/metrics.json", alias="URBANEYE_METRICS_PATH"
    )
    civicsense_model_path: str = Field(
        default="models/civicsense/classifier.joblib", alias="CIVICSENSE_MODEL_PATH"
    )
    civicsense_metrics_path: str = Field(
        default="models/civicsense/metrics.json", alias="CIVICSENSE_METRICS_PATH"
    )
    privacy_blur_enabled: bool = Field(default=True, alias="PRIVACY_BLUR_ENABLED")

    # RiskCast ML settings (Phase 5)
    riskcast_model_path: str = Field(
        default="models/riskcast/riskcast_v1.joblib", alias="RISKCAST_MODEL_PATH"
    )
    riskcast_metrics_path: str = Field(
        default="models/riskcast/metrics.json", alias="RISKCAST_METRICS_PATH"
    )
    riskcast_min_local_incidents: int = Field(
        default=50, alias="RISKCAST_MIN_LOCAL_INCIDENTS"
    )

    @field_validator("database_url", "test_database_url", mode="before")
    @classmethod
    def _normalize_postgres_driver(cls, v: object) -> object:
        if not isinstance(v, str):
            return v
        s = v.strip()
        if s.startswith("postgres://"):
            return "postgresql+psycopg://" + s[len("postgres://") :]
        if s.startswith("postgresql://"):
            return "postgresql+psycopg://" + s[len("postgresql://") :]
        return s

    @field_validator("google_client_id", "google_client_secret", "smtp_user", "smtp_password",
                     "brevo_api_key", "cookie_domain", mode="before")
    @classmethod
    def _blank_to_none(cls, v: object) -> object:
        if not isinstance(v, str):
            return v
        stripped = v.strip()
        return stripped or None

    @field_validator("redis_url", "web_origin", "s3_endpoint", "s3_access_key",
                     "s3_secret_key", "s3_bucket", "s3_region", "mail_from", mode="before")
    @classmethod
    def _strip_env(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v

    @property
    def city(self) -> CityConfig:
        return get_city(self.city_slug)

    @property
    def allowed_origins(self) -> list[str]:
        extra = [o.strip() for o in self.extra_allowed_origins.split(",") if o.strip()]
        return [self.web_origin.rstrip("/"), *extra]

    @property
    def google_enabled(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret)

    @property
    def is_test(self) -> bool:
        return self.app_env == "test"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]

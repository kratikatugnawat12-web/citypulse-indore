"""S3-compatible object storage (MinIO/Supabase S3/R2) with automatic PostgreSQL blob fallback.

When S3 credentials are valid, all media is stored in S3 as primary. If S3 is unreachable
or rejects credentials (e.g. ClientError on cloud free tiers), uploads and reads seamlessly
fall back to the PostgreSQL `media_blobs` table so photo uploads never fail.
"""

from __future__ import annotations

import logging
import time
from functools import lru_cache

import boto3
from botocore.client import Config
from botocore.exceptions import BotoCoreError, ClientError
from sqlalchemy import text

from app.core.config import get_settings
from app.core.db import engine

log = logging.getLogger(__name__)

_bucket_ready: set[str] = set()
_blob_table_checked = False
_s3_down_until: float = 0.0
_S3_COOLDOWN_SECONDS = 60.0


def _bucket_name() -> str:
    s = get_settings()
    return f"{s.s3_bucket}-test" if s.is_test else s.s3_bucket


@lru_cache
def _client():  # noqa: ANN202
    s = get_settings()
    return boto3.client(
        "s3",
        endpoint_url=s.s3_endpoint,
        aws_access_key_id=s.s3_access_key,
        aws_secret_access_key=s.s3_secret_key,
        region_name=s.s3_region,
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
            connect_timeout=4,
            read_timeout=10,
            retries={"max_attempts": 1},
        ),
    )


def _s3_configured() -> bool:
    s = get_settings()
    return bool(s.s3_endpoint and s.s3_access_key and s.s3_secret_key)


def _s3_in_cooldown() -> bool:
    return time.monotonic() < _s3_down_until


def _mark_s3_down(exc: Exception) -> None:
    global _s3_down_until
    _s3_down_until = time.monotonic() + _S3_COOLDOWN_SECONDS
    log.warning(
        "S3 storage unavailable (%s: %s); falling back to PostgreSQL media_blobs for %ds",
        type(exc).__name__,
        exc,
        int(_S3_COOLDOWN_SECONDS),
    )


def _ensure_blob_table() -> None:
    global _blob_table_checked
    if _blob_table_checked:
        return
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS media_blobs ("
                "storage_key VARCHAR(255) PRIMARY KEY, "
                "content_type VARCHAR(64) NOT NULL, "
                "data BYTEA NOT NULL, "
                "created_at TIMESTAMPTZ NOT NULL DEFAULT now()"
                ")"
            )
        )
    _blob_table_checked = True


def _db_put_blob(key: str, data: bytes, content_type: str) -> None:
    _ensure_blob_table()
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO media_blobs (storage_key, content_type, data) "
                "VALUES (:key, :ct, :data) "
                "ON CONFLICT (storage_key) DO UPDATE "
                "SET content_type = EXCLUDED.content_type, data = EXCLUDED.data"
            ),
            {"key": key, "ct": content_type, "data": data},
        )


def _db_get_blob(key: str) -> tuple[bytes, str] | None:
    _ensure_blob_table()
    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT data, content_type FROM media_blobs WHERE storage_key = :key"),
            {"key": key},
        ).first()
    if row is None:
        return None
    raw_bytes = bytes(row[0]) if isinstance(row[0], memoryview | bytearray) else row[0]
    return raw_bytes, str(row[1])


def _db_delete_blob(key: str) -> None:
    _ensure_blob_table()
    with engine.begin() as conn:
        conn.execute(
            text("DELETE FROM media_blobs WHERE storage_key = :key"),
            {"key": key},
        )


def ensure_bucket() -> str:
    bucket = _bucket_name()
    if bucket in _bucket_ready:
        return bucket
    client = _client()
    try:
        client.head_bucket(Bucket=bucket)
    except ClientError as exc:
        code = str(exc.response.get("Error", {}).get("Code", ""))
        if code in {"404", "NoSuchBucket", "NotFound"}:
            log.info("Creating S3 bucket %s", bucket)
            try:
                client.create_bucket(Bucket=bucket)
            except ClientError as create_exc:
                c_code = str(create_exc.response.get("Error", {}).get("Code", ""))
                if c_code not in {"BucketAlreadyOwnedByYou", "BucketAlreadyExists"}:
                    raise
        else:
            raise
    _bucket_ready.add(bucket)
    return bucket


def check_health() -> None:
    """Verify object storage health: S3 primary, or PostgreSQL media_blobs fallback."""
    if _s3_configured() and not _s3_in_cooldown():
        try:
            bucket = _bucket_name()
            _client().head_bucket(Bucket=bucket)
            return
        except (ClientError, BotoCoreError, OSError) as exc:
            _mark_s3_down(exc)
    _ensure_blob_table()
    with engine.connect() as conn:
        conn.execute(text("SELECT 1 FROM media_blobs LIMIT 1"))


def put_object(key: str, data: bytes, content_type: str) -> None:
    if _s3_configured() and not _s3_in_cooldown():
        try:
            bucket = ensure_bucket()
            _client().put_object(
                Bucket=bucket,
                Key=key,
                Body=data,
                ContentType=content_type,
            )
            return
        except (ClientError, BotoCoreError, OSError) as exc:
            _mark_s3_down(exc)
    _db_put_blob(key, data, content_type)


def get_object(key: str) -> tuple[bytes, str] | None:
    if _s3_configured() and not _s3_in_cooldown():
        try:
            bucket = ensure_bucket()
            resp = _client().get_object(Bucket=bucket, Key=key)
            body = resp["Body"].read()
            content_type = resp.get("ContentType", "application/octet-stream")
            return body, content_type
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code")
            if code not in {"NoSuchKey", "404"}:
                _mark_s3_down(exc)
        except (BotoCoreError, OSError) as exc:
            _mark_s3_down(exc)
    return _db_get_blob(key)


def delete_object(key: str) -> None:
    if _s3_configured() and not _s3_in_cooldown():
        try:
            bucket = ensure_bucket()
            _client().delete_object(Bucket=bucket, Key=key)
        except (ClientError, BotoCoreError, OSError) as exc:
            _mark_s3_down(exc)
    try:
        _db_delete_blob(key)
    except Exception:  # noqa: BLE001
        log.debug("Could not delete %s from media_blobs", key)

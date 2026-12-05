"""S3-compatible object storage (MinIO in local development)."""

from __future__ import annotations

import logging
from functools import lru_cache

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError

from app.core.config import get_settings

log = logging.getLogger(__name__)

_bucket_ready: set[str] = set()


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
            connect_timeout=5,
            read_timeout=15,
            retries={"max_attempts": 2},
        ),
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
    """Provider-agnostic S3 reachability check (MinIO, Supabase S3, Cloudflare R2, AWS S3)."""
    bucket = _bucket_name()
    _client().head_bucket(Bucket=bucket)


def put_object(key: str, data: bytes, content_type: str) -> None:
    bucket = ensure_bucket()
    _client().put_object(
        Bucket=bucket,
        Key=key,
        Body=data,
        ContentType=content_type,
    )


def get_object(key: str) -> tuple[bytes, str] | None:
    bucket = ensure_bucket()
    try:
        resp = _client().get_object(Bucket=bucket, Key=key)
        body = resp["Body"].read()
        content_type = resp.get("ContentType", "application/octet-stream")
        return body, content_type
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code")
        if code in {"NoSuchKey", "404"}:
            return None
        raise


def delete_object(key: str) -> None:
    bucket = ensure_bucket()
    _client().delete_object(Bucket=bucket, Key=key)

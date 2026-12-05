"""Fixed-window rate limiting backed by Redis."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from functools import lru_cache

import redis

from app.core.config import get_settings

log = logging.getLogger(__name__)


@lru_cache
def get_redis() -> redis.Redis:
    return redis.Redis.from_url(get_settings().redis_url, decode_responses=True,
                                socket_timeout=2, socket_connect_timeout=2)


@dataclass
class RateResult:
    allowed: bool
    retry_after: int


def hit(key: str, limit: int, window_seconds: int) -> RateResult:
    """Count one event under `key`. Fails open if Redis is unreachable; the database
    lockout counter still protects accounts in that case."""
    full_key = f"rl:{key}"
    try:
        r = get_redis()
        pipe = r.pipeline()
        pipe.incr(full_key)
        pipe.ttl(full_key)
        count, ttl = pipe.execute()
        if ttl == -1:
            r.expire(full_key, window_seconds)
            ttl = window_seconds
        if int(count) > limit:
            return RateResult(False, max(int(ttl), 1))
        return RateResult(True, 0)
    except (redis.RedisError, ValueError) as exc:
        log.warning("rate limiter unavailable, failing open: %s", exc)
        return RateResult(True, 0)

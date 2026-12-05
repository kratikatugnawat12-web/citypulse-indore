"""ARQ background worker (Redis) for scheduled and on-demand geospatial ingestion jobs.

Run with:
  cd api
  .venv/Scripts/arq.exe app.worker.WorkerSettings
"""

from __future__ import annotations

import logging
from typing import Any

from arq.connections import RedisSettings
from arq.cron import cron

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.services import ingestion, riskcast

log = logging.getLogger(__name__)


async def job_ingest_open_meteo(_ctx: dict[str, Any]) -> dict[str, Any]:
    with SessionLocal() as db:
        ds = ingestion.ingest_open_meteo(db)
        return {"source": ds.source_key, "status": ds.status, "records": ds.record_count}


async def job_ingest_osm_overpass(_ctx: dict[str, Any]) -> dict[str, Any]:
    with SessionLocal() as db:
        ds = ingestion.ingest_osm_overpass(db)
        return {"source": ds.source_key, "status": ds.status, "records": ds.record_count}


async def job_ingest_elevation_dem(_ctx: dict[str, Any]) -> dict[str, Any]:
    with SessionLocal() as db:
        ds = ingestion.ingest_elevation_dem(db)
        return {"source": ds.source_key, "status": ds.status, "records": ds.record_count}


async def job_run_riskcast(_ctx: dict[str, Any]) -> dict[str, Any]:
    with SessionLocal() as db:
        return riskcast.run_riskcast_inference(db)


class WorkerSettings:
    functions = [
        job_ingest_open_meteo,
        job_ingest_osm_overpass,
        job_ingest_elevation_dem,
        job_run_riskcast,
    ]
    cron_jobs = [
        # Refresh Open-Meteo hourly rainfall every hour at :05
        cron(job_ingest_open_meteo, minute=5),
        # Refresh RiskCast 48h & 7d H3 predictions every 6 hours at :15 (no-op if not trained)
        cron(job_run_riskcast, hour={0, 6, 12, 18}, minute=15),
        # Refresh OSM Indore features weekly (Sunday 02:00 UTC)
        cron(job_ingest_osm_overpass, weekday=6, hour=2, minute=0),
    ]
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
    job_timeout = 300

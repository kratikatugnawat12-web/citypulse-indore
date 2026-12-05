"""Geospatial layers, GeoPulse hotspots, data-source freshness and admin ingestion triggers."""

from __future__ import annotations

import json
import time
from typing import Any

import h3
from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import api_error, require_admin
from app.core.config import get_settings
from app.core.db import get_db
from app.models import DataSource, H3Terrain, OsmFeature, User, Ward
from app.services import clip_embed, geopulse, ingestion

router = APIRouter(prefix="/api", tags=["layers"])

_LAYER_CACHE_TTL = 300.0
_layer_cache: dict[str, tuple[float, Any]] = {}


def _cache_get(key: str) -> Any | None:
    if get_settings().is_test:
        return None
    entry = _layer_cache.get(key)
    if entry and (time.monotonic() - entry[0]) < _LAYER_CACHE_TTL:
        return entry[1]
    return None


def _cache_set(key: str, val: Any) -> Any:
    if not get_settings().is_test:
        _layer_cache[key] = (time.monotonic(), val)
    return val


def _cache_clear() -> None:
    _layer_cache.clear()


class DataSourceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    source_key: str
    source_name: str
    status: str
    last_updated_at: str | None
    record_count: int
    detail: dict[str, Any] | None
    error_message: str | None


def _source_out(ds: DataSource) -> DataSourceOut:
    return DataSourceOut(
        source_key=ds.source_key,
        source_name=ds.source_name,
        status=ds.status,
        last_updated_at=ds.last_updated_at.isoformat() if ds.last_updated_at else None,
        record_count=ds.record_count,
        detail=ds.detail,
        error_message=ds.error_message,
    )


@router.get("/layers/sources", response_model=list[DataSourceOut])
def list_data_sources(db: Session = Depends(get_db)) -> list[DataSourceOut]:
    cached = _cache_get("sources")
    if cached is not None:
        return cached
    rows = ingestion.ensure_data_sources(db)
    return _cache_set("sources", [_source_out(r) for r in rows])


@router.get("/layers/weather")
def weather_layer(db: Session = Depends(get_db)) -> dict[str, Any]:
    cached = _cache_get("weather")
    if cached is not None:
        return cached
    return _cache_set("weather", ingestion.get_weather_summary(db))


@router.get("/layers/waterways")
def waterways_layer(db: Session = Depends(get_db)) -> dict[str, Any]:
    cached = _cache_get("waterways")
    if cached is not None:
        return cached
    city = get_settings().city
    ds = db.get(DataSource, "osm_overpass")
    rows = db.execute(
        select(
            OsmFeature.osm_id,
            OsmFeature.feature_type,
            OsmFeature.name,
            OsmFeature.is_priority_waterway,
            func.ST_AsGeoJSON(OsmFeature.geom).label("geojson"),
        ).where(
            OsmFeature.city_slug == city.slug,
            OsmFeature.feature_type.in_(["waterway", "drain"]),
        )
    ).all()

    features = [
        {
            "type": "Feature",
            "properties": {
                "osm_id": r.osm_id,
                "feature_type": r.feature_type,
                "name": r.name,
                "is_priority_waterway": r.is_priority_waterway,
            },
            "geometry": json.loads(r.geojson),
        }
        for r in rows
    ]
    return _cache_set(
        "waterways",
        {
            "source_name": ds.source_name if ds else ingestion.SOURCE_DEFINITIONS["osm_overpass"],
            "last_updated_at": (
                ds.last_updated_at.isoformat() if ds and ds.last_updated_at else None
            ),
            "type": "FeatureCollection",
            "features": features,
        },
    )


@router.get("/layers/low-lying")
def low_lying_layer(db: Session = Depends(get_db)) -> dict[str, Any]:
    city = get_settings().city
    ds = db.get(DataSource, "elevation_dem")
    rows = list(
        db.scalars(
            select(H3Terrain).where(
                H3Terrain.city_slug == city.slug,
                H3Terrain.is_low_lying.is_(True),
            )
        ).all()
    )
    features = []
    for row in rows:
        boundary = h3.cell_to_boundary(row.h3_index)
        ring = [[lon, lat] for lat, lon in boundary]
        ring.append(ring[0])
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "h3_index": row.h3_index,
                    "elevation_m": row.elevation_m,
                    "slope_deg": row.slope_deg,
                    "relative_elevation_m": row.relative_elevation_m,
                    "waterway_count": row.waterway_count,
                    "drain_count": row.drain_count,
                },
                "geometry": {"type": "Polygon", "coordinates": [ring]},
            }
        )
    return {
        "source_name": ds.source_name if ds else ingestion.SOURCE_DEFINITIONS["elevation_dem"],
        "last_updated_at": ds.last_updated_at.isoformat() if ds and ds.last_updated_at else None,
        "type": "FeatureCollection",
        "features": features,
    }


@router.get("/layers/wards")
def wards_layer(db: Session = Depends(get_db)) -> dict[str, Any]:
    city = get_settings().city
    ds = db.get(DataSource, "wards_indore")
    rows = db.execute(
        select(
            Ward.id,
            Ward.ward_code,
            Ward.name,
            func.ST_AsGeoJSON(Ward.geom).label("geojson"),
        ).where(Ward.city_slug == city.slug)
    ).all()

    features = [
        {
            "type": "Feature",
            "properties": {"id": r.id, "ward_code": r.ward_code, "name": r.name},
            "geometry": json.loads(r.geojson),
        }
        for r in rows
    ]
    return {
        "source_name": ds.source_name if ds else ingestion.SOURCE_DEFINITIONS["wards_indore"],
        "last_updated_at": ds.last_updated_at.isoformat() if ds and ds.last_updated_at else None,
        "imported": len(features) > 0,
        "import_instruction": (
            "python -m app.cli import-wards --file <indore_wards.geojson|indore_wards.shp>"
        ),
        "type": "FeatureCollection",
        "features": features,
    }


@router.get("/geopulse/hotspots")
def geopulse_hotspots(
    eps_meters: float = Query(default=150.0, ge=30.0, le=2000.0),
    min_samples: int = Query(default=2, ge=2, le=20),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    city = get_settings().city
    result = geopulse.compute_hotspots(
        db=db, city_slug=city.slug, eps_meters=eps_meters, min_samples=min_samples
    )
    result["clip_status"] = clip_embed.clip_status()
    return result


@router.post("/admin/ingest/{source_key}", response_model=list[DataSourceOut])
def trigger_ingestion(
    source_key: str,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[DataSourceOut]:
    valid = {"open_meteo", "osm_overpass", "elevation_dem", "all"}
    if source_key not in valid:
        raise api_error(400, "invalid_source", f"Unknown source '{source_key}'.")

    updated: list[DataSource] = []
    if source_key in {"open_meteo", "all"}:
        updated.append(ingestion.ingest_open_meteo(db))
    if source_key in {"osm_overpass", "all"}:
        updated.append(ingestion.ingest_osm_overpass(db))
    if source_key in {"elevation_dem", "all"}:
        updated.append(ingestion.ingest_elevation_dem(db))
    _cache_clear()
    return [_source_out(ds) for ds in updated]


@router.post("/admin/wards/import", response_model=DataSourceOut)
async def upload_wards_geojson(
    file: UploadFile = File(...),
    name_field: str | None = Form(None),
    code_field: str | None = Form(None),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> DataSourceOut:
    raw = await file.read()
    try:
        parsed = json.loads(raw.decode("utf-8"))
        ds = ingestion.import_wards_geojson(
            db, parsed, name_field=name_field, code_field=code_field
        )
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise api_error(
            400, "invalid_geojson", "Uploaded file is not valid UTF-8 GeoJSON."
        ) from exc
    except ValueError as exc:
        raise api_error(422, "invalid_wards", str(exc)) from exc
    _cache_clear()
    return _source_out(ds)

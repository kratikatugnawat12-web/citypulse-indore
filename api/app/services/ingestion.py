"""Real external geospatial & weather ingestion pipelines + Indore ward importer.

All queries are bounded strictly to the active city's bbox in app/city.py.
Every run updates the data_sources table with status, last_updated_at (UTC), and real counts.
"""

from __future__ import annotations

import json
import logging
import math
import time
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import h3
import httpx
import shapefile
from geoalchemy2.elements import WKTElement
from shapely.geometry import MultiPolygon, Polygon, shape
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import utcnow
from app.models import DataSource, H3Terrain, OsmFeature, Ward, WeatherHourly

log = logging.getLogger(__name__)

SOURCE_DEFINITIONS: dict[str, str] = {
    "osm_overpass": "OpenStreetMap (Overpass API)",
    "open_meteo": "Open-Meteo (Historical & Forecast)",
    "elevation_dem": "Copernicus DEM 90m (Elevation)",
    "wards_indore": "Indore Ward Boundaries",
}

OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_ELEVATION_URL = "https://api.open-meteo.com/v1/elevation"
OVERPASS_FALLBACK_URL = "https://overpass.kumi.systems/api/interpreter"


def ensure_data_sources(db: Session) -> list[DataSource]:
    city = get_settings().city
    existing = {
        ds.source_key: ds
        for ds in db.scalars(select(DataSource).where(DataSource.city_slug == city.slug)).all()
    }
    created = False
    for key, name in SOURCE_DEFINITIONS.items():
        if key not in existing:
            ds = DataSource(
                source_key=key,
                city_slug=city.slug,
                source_name=name,
                status="never_run",
                record_count=0,
            )
            db.add(ds)
            existing[key] = ds
            created = True
    if created:
        db.commit()
    return [existing[k] for k in SOURCE_DEFINITIONS]


def _mark_source(
    db: Session,
    source_key: str,
    status: str,
    record_count: int | None = None,
    detail: dict | None = None,
    error_message: str | None = None,
    mark_updated: bool = False,
) -> DataSource:
    ensure_data_sources(db)
    ds = db.get(DataSource, source_key)
    assert ds is not None
    ds.status = status
    ds.error_message = error_message
    ds.updated_at = utcnow()
    if record_count is not None:
        ds.record_count = record_count
    if detail is not None:
        ds.detail = detail
    if mark_updated:
        ds.last_updated_at = utcnow()
    db.commit()
    db.refresh(ds)
    return ds


def ingest_open_meteo(db: Session) -> DataSource:
    """Fetch 7 days of historical + 7 days of forecast hourly weather for Indore."""
    city = get_settings().city
    _mark_source(db, "open_meteo", "running")
    try:
        resp = httpx.get(
            OPEN_METEO_FORECAST_URL,
            params={
                "latitude": city.center_lat,
                "longitude": city.center_lon,
                "hourly": "precipitation,rain,temperature_2m,relative_humidity_2m",
                "past_days": 7,
                "forecast_days": 7,
                "timezone": "UTC",
            },
            timeout=30,
        )
        resp.raise_for_status()
        payload = resp.json()
        hourly = payload.get("hourly") or {}
        times = hourly.get("time") or []
        precip = hourly.get("precipitation") or []
        rain = hourly.get("rain") or []
        temp = hourly.get("temperature_2m") or []
        humid = hourly.get("relative_humidity_2m") or []

        now = utcnow()
        rows = []
        for idx, ts in enumerate(times):
            dt = datetime.fromisoformat(ts).replace(tzinfo=UTC)
            rows.append(
                {
                    "city_slug": city.slug,
                    "observed_at": dt,
                    "precipitation_mm": float(precip[idx] or 0.0) if idx < len(precip) else 0.0,
                    "rain_mm": float(rain[idx] or 0.0) if idx < len(rain) else 0.0,
                    "temperature_c": (
                        float(temp[idx]) if idx < len(temp) and temp[idx] is not None else None
                    ),
                    "humidity_pct": (
                        float(humid[idx]) if idx < len(humid) and humid[idx] is not None else None
                    ),
                    "is_forecast": dt > now,
                    "ingested_at": now,
                }
            )

        if rows:
            stmt = pg_insert(WeatherHourly).values(rows)
            stmt = stmt.on_conflict_do_update(
                constraint="uq_weather_city_time",
                set_={
                    "precipitation_mm": stmt.excluded.precipitation_mm,
                    "rain_mm": stmt.excluded.rain_mm,
                    "temperature_c": stmt.excluded.temperature_c,
                    "humidity_pct": stmt.excluded.humidity_pct,
                    "is_forecast": stmt.excluded.is_forecast,
                    "ingested_at": stmt.excluded.ingested_at,
                },
            )
            db.execute(stmt)
            db.commit()

        _mark_source(db, "open_meteo", "ok", record_count=len(rows), mark_updated=True)
        summary = get_weather_summary(db)
        total_rows = int(
            db.scalar(
                select(func.count(WeatherHourly.id)).where(WeatherHourly.city_slug == city.slug)
            )
            or 0
        )
        return _mark_source(
            db,
            "open_meteo",
            "ok",
            record_count=total_rows,
            detail={
                "rain_24h_mm": summary["rain_24h_mm"],
                "rain_72h_mm": summary["rain_72h_mm"],
                "forecast_48h_mm": summary["forecast_48h_mm"],
                "temperature_c": summary["temperature_c"],
                "monsoon_season": summary["is_monsoon_season"],
            },
            mark_updated=True,
        )
    except Exception as exc:  # noqa: BLE001
        log.exception("Open-Meteo ingestion failed")
        return _mark_source(db, "open_meteo", "error", error_message=str(exc))


def get_weather_summary(db: Session) -> dict[str, Any]:
    city = get_settings().city
    now = utcnow()
    ist_now = now.astimezone(ZoneInfo(city.timezone))
    is_monsoon = ist_now.month in city.monsoon_months

    ds = db.get(DataSource, "open_meteo")
    if ds is None or ds.last_updated_at is None:
        return {
            "source_name": SOURCE_DEFINITIONS["open_meteo"],
            "last_updated_at": None,
            "is_monsoon_season": is_monsoon,
            "rain_24h_mm": None,
            "rain_72h_mm": None,
            "forecast_48h_mm": None,
            "temperature_c": None,
            "humidity_pct": None,
        }

    def _sum_rain(start: datetime, end: datetime) -> float:
        val = db.scalar(
            select(func.coalesce(func.sum(WeatherHourly.precipitation_mm), 0.0)).where(
                WeatherHourly.city_slug == city.slug,
                WeatherHourly.observed_at >= start,
                WeatherHourly.observed_at <= end,
            )
        )
        return round(float(val or 0.0), 2)

    latest_obs = db.scalar(
        select(WeatherHourly)
        .where(WeatherHourly.city_slug == city.slug, WeatherHourly.observed_at <= now)
        .order_by(WeatherHourly.observed_at.desc())
        .limit(1)
    )

    return {
        "source_name": ds.source_name,
        "last_updated_at": ds.last_updated_at.isoformat(),
        "is_monsoon_season": is_monsoon,
        "rain_24h_mm": _sum_rain(now - timedelta(hours=24), now),
        "rain_72h_mm": _sum_rain(now - timedelta(hours=72), now),
        "forecast_48h_mm": _sum_rain(now, now + timedelta(hours=48)),
        "temperature_c": round(latest_obs.temperature_c, 1)
        if latest_obs and latest_obs.temperature_c is not None
        else None,
        "humidity_pct": round(latest_obs.humidity_pct, 0)
        if latest_obs and latest_obs.humidity_pct is not None
        else None,
    }


def _classify_osm_element(el: dict[str, Any]) -> str | None:
    tags = el.get("tags") or {}
    if tags.get("waterway") in {"drain", "ditch"}:
        return "drain"
    if tags.get("waterway") in {"stream", "river", "canal"}:
        return "waterway"
    if tags.get("amenity") == "hospital":
        return "hospital"
    if tags.get("amenity") == "school":
        return "school"
    if tags.get("highway") == "street_lamp":
        return "street_lamp"
    if tags.get("highway") in {"trunk", "primary", "secondary", "tertiary"}:
        return "road"
    return None


def _element_wkt_and_center(
    el: dict[str, Any], feature_type: str
) -> tuple[str | None, float | None, float | None]:
    geom_pts = [
        (float(p["lon"]), float(p["lat"]))
        for p in (el.get("geometry") or [])
        if "lat" in p and "lon" in p
    ]
    # Preserve LineString geometry for waterways/drains so CityTwin can draw nullah corridors.
    if feature_type in {"waterway", "drain"} and len(geom_pts) >= 2:
        coords_str = ", ".join(f"{lon:.6f} {lat:.6f}" for lon, lat in geom_pts)
        mid = geom_pts[len(geom_pts) // 2]
        return f"LINESTRING({coords_str})", mid[1], mid[0]
    if "lat" in el and "lon" in el:
        lat, lon = float(el["lat"]), float(el["lon"])
        return f"POINT({lon:.6f} {lat:.6f})", lat, lon
    center = el.get("center")
    if center and "lat" in center and "lon" in center:
        lat, lon = float(center["lat"]), float(center["lon"])
        return f"POINT({lon:.6f} {lat:.6f})", lat, lon
    if geom_pts:
        mid = geom_pts[len(geom_pts) // 2]
        return f"POINT({mid[0]:.6f} {mid[1]:.6f})", mid[1], mid[0]
    return None, None, None


def ingest_osm_overpass(db: Session) -> DataSource:
    """Ingest Indore roads, waterways/drains, hospitals, schools and street lamps from OSM."""
    s = get_settings()
    city = s.city
    bbox = city.bbox.as_overpass()
    _mark_source(db, "osm_overpass", "running")

    query = f"""
    [out:json][timeout:60];
    (
      way["waterway"~"^(drain|ditch|stream|river|canal)$"]({bbox});
      nwr["amenity"="hospital"]({bbox});
      nwr["amenity"="school"]({bbox});
      node["highway"="street_lamp"]({bbox});
      way["highway"~"^(trunk|primary|secondary|tertiary)$"]({bbox});
    );
    out center geom;
    """

    try:
        resp = None
        last_exc: Exception | None = None
        for endpoint in (s.overpass_url, OVERPASS_FALLBACK_URL):
            try:
                resp = httpx.post(
                    endpoint,
                    data={"data": query},
                    headers={"User-Agent": "CityPulse-Indore/0.1 (urban infrastructure research)"},
                    timeout=75,
                )
                resp.raise_for_status()
                break
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
                resp = None
        if resp is None:
            raise RuntimeError(f"All Overpass endpoints failed: {last_exc}")

        elements = resp.json().get("elements") or []
        now = utcnow()
        priority_tokens = tuple(w.lower() for w in city.priority_waterways)
        rows = []
        counts: Counter[str] = Counter()
        priority_count = 0
        seen_keys: set[tuple[str, int, str]] = set()

        for el in elements:
            ftype = _classify_osm_element(el)
            if not ftype:
                continue
            osm_type = str(el.get("type", "node"))
            osm_id = int(el["id"])
            dedupe_key = (osm_type, osm_id, ftype)
            if dedupe_key in seen_keys:
                continue
            seen_keys.add(dedupe_key)

            wkt, lat, lon = _element_wkt_and_center(el, ftype)
            if not wkt or lat is None or lon is None:
                continue
            if not city.bbox.contains(lat, lon):
                continue

            tags = el.get("tags") or {}
            name = tags.get("name") or tags.get("name:en") or tags.get("name:hi")
            is_priority = False
            if ftype in {"waterway", "drain"} and name:
                low = str(name).lower()
                is_priority = any(tok in low for tok in priority_tokens)
                if is_priority:
                    priority_count += 1

            h3_cell = h3.latlng_to_cell(lat, lon, city.h3_resolution)
            rows.append(
                {
                    "city_slug": city.slug,
                    "osm_type": osm_type,
                    "osm_id": osm_id,
                    "feature_type": ftype,
                    "name": str(name)[:240] if name else None,
                    "is_priority_waterway": is_priority,
                    "tags": tags,
                    "h3_index": h3_cell,
                    "geom": WKTElement(wkt, srid=4326),
                    "ingested_at": now,
                }
            )
            counts[ftype] += 1

        # Upsert in chunks so parameter count stays well below psycopg limits.
        chunk_size = 500
        for i in range(0, len(rows), chunk_size):
            batch = rows[i : i + chunk_size]
            stmt = pg_insert(OsmFeature).values(batch)
            stmt = stmt.on_conflict_do_update(
                constraint="uq_osm_feature",
                set_={
                    "name": stmt.excluded.name,
                    "is_priority_waterway": stmt.excluded.is_priority_waterway,
                    "tags": stmt.excluded.tags,
                    "h3_index": stmt.excluded.h3_index,
                    "geom": stmt.excluded.geom,
                    "ingested_at": stmt.excluded.ingested_at,
                },
            )
            db.execute(stmt)
        db.commit()

        _sync_osm_counts_to_h3_terrain(db, city.slug)
        total = int(
            db.scalar(select(func.count(OsmFeature.id)).where(OsmFeature.city_slug == city.slug))
            or 0
        )
        return _mark_source(
            db,
            "osm_overpass",
            "ok",
            record_count=total,
            detail={
                "by_type": dict(counts),
                "priority_waterway_segments": priority_count,
                "bbox": city.bbox.as_overpass(),
            },
            mark_updated=True,
        )
    except Exception as exc:  # noqa: BLE001
        log.exception("OSM Overpass ingestion failed")
        return _mark_source(db, "osm_overpass", "error", error_message=str(exc))


def _sync_osm_counts_to_h3_terrain(db: Session, city_slug: str) -> None:
    """Aggregate OSM feature counts onto existing H3Terrain cells."""
    terrain_exists = db.scalar(
        select(H3Terrain.h3_index).where(H3Terrain.city_slug == city_slug).limit(1)
    )
    if terrain_exists is None:
        return
    rows = db.execute(
        select(OsmFeature.h3_index, OsmFeature.feature_type, func.count(OsmFeature.id))
        .where(OsmFeature.city_slug == city_slug, OsmFeature.h3_index.is_not(None))
        .group_by(OsmFeature.h3_index, OsmFeature.feature_type)
    ).all()
    by_hex: dict[str, dict[str, int]] = {}
    for cell, ftype, cnt in rows:
        if cell:
            by_hex.setdefault(cell, {})[ftype] = int(cnt)

    # Reset all counts to 0 then apply real counts
    db.execute(
        update(H3Terrain)
        .where(H3Terrain.city_slug == city_slug)
        .values(
            road_count=0,
            waterway_count=0,
            drain_count=0,
            hospital_count=0,
            school_count=0,
            street_lamp_count=0,
        )
    )
    for cell, cmap in by_hex.items():
        db.execute(
            update(H3Terrain)
            .where(H3Terrain.h3_index == cell, H3Terrain.city_slug == city_slug)
            .values(
                road_count=cmap.get("road", 0),
                waterway_count=cmap.get("waterway", 0),
                drain_count=cmap.get("drain", 0),
                hospital_count=cmap.get("hospital", 0),
                school_count=cmap.get("school", 0),
                street_lamp_count=cmap.get("street_lamp", 0),
            )
        )
    db.commit()


def ingest_elevation_dem(db: Session) -> DataSource:
    """Fetch Copernicus DEM 90m elevation per H3 res-8 hex in Indore and compute slope/low-lying."""
    city = get_settings().city
    _mark_source(db, "elevation_dem", "running")
    try:
        b = city.bbox
        poly = h3.LatLngPoly(
            [
                (b.south, b.west),
                (b.south, b.east),
                (b.north, b.east),
                (b.north, b.west),
            ]
        )
        cells = sorted(h3.polygon_to_cells(poly, city.h3_resolution))
        centroids = {c: h3.cell_to_latlng(c) for c in cells}

        elevations: dict[str, float] = {}
        batch_size = 100
        for i in range(0, len(cells), batch_size):
            batch = cells[i : i + batch_size]
            lats = ",".join(f"{centroids[c][0]:.5f}" for c in batch)
            lons = ",".join(f"{centroids[c][1]:.5f}" for c in batch)
            vals: list[float] | None = None
            for attempt in range(4):
                resp = httpx.get(
                    OPEN_METEO_ELEVATION_URL,
                    params={"latitude": lats, "longitude": lons},
                    timeout=30,
                )
                if resp.status_code == 429:
                    time.sleep(2.5 * (attempt + 1))
                    continue
                resp.raise_for_status()
                vals = resp.json().get("elevation") or []
                break
            if vals is None:
                # Fallback to SRTM Open-Elevation batch POST if Open-Meteo rate-limits.
                locations = [
                    {"latitude": round(centroids[c][0], 5), "longitude": round(centroids[c][1], 5)}
                    for c in batch
                ]
                fb = httpx.post(
                    "https://api.open-elevation.com/api/v1/lookup",
                    json={"locations": locations},
                    timeout=45,
                )
                fb.raise_for_status()
                vals = [float(r["elevation"]) for r in fb.json().get("results", [])]
            for cell, val in zip(batch, vals, strict=True):
                elevations[cell] = float(val)
            if i + batch_size < len(cells):
                time.sleep(1.2)

        # Compute local slope (degrees) and relative elevation (m vs 1-ring neighbors)
        now = utcnow()
        hex_spacing_m = h3.average_hexagon_edge_length(city.h3_resolution, unit="m") * math.sqrt(3)
        rows = []
        low_lying_count = 0

        for cell in cells:
            elev = elevations[cell]
            neighbors = [
                n for n in h3.grid_disk(cell, 1) if n != cell and n in elevations
            ]
            if neighbors:
                mean_nb = sum(elevations[n] for n in neighbors) / len(neighbors)
                rel_elev = elev - mean_nb
                max_dz = max(abs(elev - elevations[n]) for n in neighbors)
                slope_deg = math.degrees(math.atan2(max_dz, hex_spacing_m))
            else:
                rel_elev = 0.0
                slope_deg = 0.0

            is_low = rel_elev <= -2.5
            if is_low:
                low_lying_count += 1
            lat, lon = centroids[cell]
            rows.append(
                {
                    "h3_index": cell,
                    "city_slug": city.slug,
                    "center_lat": round(lat, 6),
                    "center_lon": round(lon, 6),
                    "elevation_m": round(elev, 2),
                    "slope_deg": round(slope_deg, 2),
                    "relative_elevation_m": round(rel_elev, 2),
                    "is_low_lying": is_low,
                    "updated_at": now,
                }
            )

        chunk_size = 400
        for i in range(0, len(rows), chunk_size):
            batch = rows[i : i + chunk_size]
            stmt = pg_insert(H3Terrain).values(batch)
            stmt = stmt.on_conflict_do_update(
                index_elements=["h3_index"],
                set_={
                    "center_lat": stmt.excluded.center_lat,
                    "center_lon": stmt.excluded.center_lon,
                    "elevation_m": stmt.excluded.elevation_m,
                    "slope_deg": stmt.excluded.slope_deg,
                    "relative_elevation_m": stmt.excluded.relative_elevation_m,
                    "is_low_lying": stmt.excluded.is_low_lying,
                    "updated_at": stmt.excluded.updated_at,
                },
            )
            db.execute(stmt)
        db.commit()

        _sync_osm_counts_to_h3_terrain(db, city.slug)
        vals_list = list(elevations.values())
        return _mark_source(
            db,
            "elevation_dem",
            "ok",
            record_count=len(rows),
            detail={
                "h3_resolution": city.h3_resolution,
                "min_elevation_m": round(min(vals_list), 1) if vals_list else None,
                "max_elevation_m": round(max(vals_list), 1) if vals_list else None,
                "low_lying_hex_count": low_lying_count,
            },
            mark_updated=True,
        )
    except Exception as exc:  # noqa: BLE001
        log.exception("Elevation DEM ingestion failed")
        return _mark_source(db, "elevation_dem", "error", error_message=str(exc))


def _normalize_multipolygon(geom_obj: Any) -> MultiPolygon | None:
    geom = shape(geom_obj)
    if not geom.is_valid:
        geom = geom.buffer(0)
    if geom.is_empty:
        return None
    if isinstance(geom, Polygon):
        return MultiPolygon([geom])
    if isinstance(geom, MultiPolygon):
        return geom
    return None


def _pick_prop(
    props: dict[str, Any], preferred: str | None, fallbacks: tuple[str, ...]
) -> str | None:
    keys = ([preferred] if preferred else []) + list(fallbacks)
    lower_map = {str(k).lower(): v for k, v in props.items()}
    for k in keys:
        if k in props and props[k] is not None and str(props[k]).strip():
            return str(props[k]).strip()
        lk = k.lower()
        if lk in lower_map and lower_map[lk] is not None and str(lower_map[lk]).strip():
            return str(lower_map[lk]).strip()
    return None


def import_wards_geojson(
    db: Session,
    geojson_data: dict[str, Any],
    name_field: str | None = None,
    code_field: str | None = None,
) -> DataSource:
    """Import ward boundary polygons from a parsed GeoJSON FeatureCollection into PostGIS."""
    city = get_settings().city
    features = geojson_data.get("features")
    if not isinstance(features, list) or len(features) == 0:
        raise ValueError("GeoJSON must be a FeatureCollection containing at least one feature.")

    ward_rows: list[Ward] = []
    now = utcnow()
    for idx, feat in enumerate(features, start=1):
        geom_raw = feat.get("geometry")
        if not geom_raw:
            continue
        mp = _normalize_multipolygon(geom_raw)
        if mp is None:
            continue
        props = feat.get("properties") or {}
        name = (
            _pick_prop(props, name_field, ("name", "ward_name", "WARD_NAME", "WardName", "NAME"))
            or f"Ward {idx}"
        )
        code = _pick_prop(
            props, code_field, ("ward_no", "WARD_NO", "ward_code", "ward_id", "code", "id")
        )
        ward_rows.append(
            Ward(
                city_slug=city.slug,
                ward_code=code[:64] if code else None,
                name=name[:160],
                properties=props,
                geom=WKTElement(mp.wkt, srid=4326),
                imported_at=now,
            )
        )

    if not ward_rows:
        raise ValueError("No valid Polygon or MultiPolygon features found in the uploaded file.")

    db.execute(delete(Ward).where(Ward.city_slug == city.slug))
    db.add_all(ward_rows)
    db.commit()

    return _mark_source(
        db,
        "wards_indore",
        "ok",
        record_count=len(ward_rows),
        detail={"ward_count": len(ward_rows)},
        mark_updated=True,
    )


def import_wards_file(
    db: Session,
    file_path: Path,
    name_field: str | None = None,
    code_field: str | None = None,
) -> DataSource:
    """Import Indore wards from a local .geojson/.json or .shp Shapefile."""
    if not file_path.exists():
        raise FileNotFoundError(f"Ward file not found: {file_path}")
    suffix = file_path.suffix.lower()
    if suffix in {".geojson", ".json"}:
        data = json.loads(file_path.read_text(encoding="utf-8"))
        return import_wards_geojson(db, data, name_field=name_field, code_field=code_field)
    if suffix == ".shp":
        reader = shapefile.Reader(str(file_path))
        fields = [f[0] for f in reader.fields[1:]]
        features = []
        for sr in reader.iterShapeRecords():
            props = dict(zip(fields, sr.record, strict=False))
            features.append(
                {"type": "Feature", "properties": props, "geometry": sr.shape.__geo_interface__}
            )
        return import_wards_geojson(
            db,
            {"type": "FeatureCollection", "features": features},
            name_field=name_field,
            code_field=code_field,
        )
    raise ValueError(f"Unsupported ward file format '{suffix}'. Provide .geojson, .json, or .shp.")

"""External geospatial data layers: OSM features, Open-Meteo weather, DEM terrain, wards."""

from __future__ import annotations

from datetime import datetime

from geoalchemy2 import Geometry
from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, utcnow


class DataSource(Base):
    __tablename__ = "data_sources"

    source_key: Mapped[str] = mapped_column(String(40), primary_key=True)
    city_slug: Mapped[str] = mapped_column(String(32), nullable=False, default="indore", index=True)
    source_name: Mapped[str] = mapped_column(String(120), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="never_run")
    last_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    record_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    detail: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class OsmFeature(Base):
    __tablename__ = "osm_features"
    __table_args__ = (
        UniqueConstraint("city_slug", "osm_type", "osm_id", "feature_type", name="uq_osm_feature"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    city_slug: Mapped[str] = mapped_column(String(32), nullable=False, default="indore", index=True)
    osm_type: Mapped[str] = mapped_column(String(16), nullable=False)
    osm_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    feature_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    name: Mapped[str | None] = mapped_column(String(240), nullable=True)
    is_priority_waterway: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    tags: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    h3_index: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)
    geom: Mapped[object] = mapped_column(
        Geometry(geometry_type="GEOMETRY", srid=4326, spatial_index=True), nullable=False
    )
    ingested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )


class WeatherHourly(Base):
    __tablename__ = "weather_hourly"
    __table_args__ = (
        UniqueConstraint("city_slug", "observed_at", name="uq_weather_city_time"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    city_slug: Mapped[str] = mapped_column(String(32), nullable=False, default="indore", index=True)
    observed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    precipitation_mm: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    rain_mm: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    temperature_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    humidity_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_forecast: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    ingested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )


class H3Terrain(Base):
    """Per-H3-cell elevation, slope, low-lying indicator and OSM feature density."""

    __tablename__ = "h3_terrain"

    h3_index: Mapped[str] = mapped_column(String(20), primary_key=True)
    city_slug: Mapped[str] = mapped_column(String(32), nullable=False, default="indore", index=True)
    center_lat: Mapped[float] = mapped_column(Float, nullable=False)
    center_lon: Mapped[float] = mapped_column(Float, nullable=False)
    elevation_m: Mapped[float] = mapped_column(Float, nullable=False)
    slope_deg: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    relative_elevation_m: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    is_low_lying: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    road_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    waterway_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    drain_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    hospital_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    school_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    street_lamp_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class Ward(Base):
    __tablename__ = "wards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    city_slug: Mapped[str] = mapped_column(String(32), nullable=False, default="indore", index=True)
    ward_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    properties: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    geom: Mapped[object] = mapped_column(
        Geometry(geometry_type="MULTIPOLYGON", srid=4326, spatial_index=True), nullable=False
    )
    imported_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

"""GeoPulse embeddings/merge metadata and external geospatial data layers.

Revision ID: 0003_geopulse_and_layers
Revises: 0002_incidents
Create Date: 2026-12-03
"""

from __future__ import annotations

from collections.abc import Sequence

import geoalchemy2
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_geopulse_and_layers"
down_revision: str | None = "0002_incidents"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("incident_reports", sa.Column("merge_distance_m", sa.Float(), nullable=True))
    op.add_column("incident_reports", sa.Column("clip_similarity", sa.Float(), nullable=True))
    op.add_column(
        "incident_photos",
        sa.Column("clip_embedding", postgresql.ARRAY(sa.Float()), nullable=True),
    )

    op.create_table(
        "data_sources",
        sa.Column("source_key", sa.String(length=40), primary_key=True, nullable=False),
        sa.Column("city_slug", sa.String(length=32), nullable=False, server_default="indore"),
        sa.Column("source_name", sa.String(length=120), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="never_run"),
        sa.Column("last_updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("record_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("detail", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
        ),
    )
    op.create_index("ix_data_sources_city_slug", "data_sources", ["city_slug"])

    op.create_table(
        "osm_features",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True, nullable=False),
        sa.Column("city_slug", sa.String(length=32), nullable=False, server_default="indore"),
        sa.Column("osm_type", sa.String(length=16), nullable=False),
        sa.Column("osm_id", sa.BigInteger(), nullable=False),
        sa.Column("feature_type", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=240), nullable=True),
        sa.Column(
            "is_priority_waterway", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
        sa.Column("tags", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("h3_index", sa.String(length=20), nullable=True),
        sa.Column(
            "geom",
            geoalchemy2.Geometry(geometry_type="GEOMETRY", srid=4326, spatial_index=False),
            nullable=False,
        ),
        sa.Column(
            "ingested_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint(
            "city_slug", "osm_type", "osm_id", "feature_type", name="uq_osm_feature"
        ),
    )
    op.create_index("ix_osm_features_city_slug", "osm_features", ["city_slug"])
    op.create_index("ix_osm_features_feature_type", "osm_features", ["feature_type"])
    op.create_index("ix_osm_features_h3_index", "osm_features", ["h3_index"])
    op.execute("CREATE INDEX ix_osm_features_geom ON osm_features USING GIST (geom)")

    op.create_table(
        "weather_hourly",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True, nullable=False),
        sa.Column("city_slug", sa.String(length=32), nullable=False, server_default="indore"),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("precipitation_mm", sa.Float(), nullable=False, server_default="0"),
        sa.Column("rain_mm", sa.Float(), nullable=False, server_default="0"),
        sa.Column("temperature_c", sa.Float(), nullable=True),
        sa.Column("humidity_pct", sa.Float(), nullable=True),
        sa.Column("is_forecast", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column(
            "ingested_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint("city_slug", "observed_at", name="uq_weather_city_time"),
    )
    op.create_index("ix_weather_hourly_city_slug", "weather_hourly", ["city_slug"])
    op.create_index("ix_weather_hourly_observed_at", "weather_hourly", ["observed_at"])

    op.create_table(
        "h3_terrain",
        sa.Column("h3_index", sa.String(length=20), primary_key=True, nullable=False),
        sa.Column("city_slug", sa.String(length=32), nullable=False, server_default="indore"),
        sa.Column("center_lat", sa.Float(), nullable=False),
        sa.Column("center_lon", sa.Float(), nullable=False),
        sa.Column("elevation_m", sa.Float(), nullable=False),
        sa.Column("slope_deg", sa.Float(), nullable=False, server_default="0"),
        sa.Column("relative_elevation_m", sa.Float(), nullable=False, server_default="0"),
        sa.Column("is_low_lying", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("road_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("waterway_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("drain_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("hospital_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("school_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("street_lamp_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
        ),
    )
    op.create_index("ix_h3_terrain_city_slug", "h3_terrain", ["city_slug"])
    op.create_index("ix_h3_terrain_is_low_lying", "h3_terrain", ["is_low_lying"])

    op.create_table(
        "wards",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True, nullable=False),
        sa.Column("city_slug", sa.String(length=32), nullable=False, server_default="indore"),
        sa.Column("ward_code", sa.String(length=64), nullable=True),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("properties", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "geom",
            geoalchemy2.Geometry(geometry_type="MULTIPOLYGON", srid=4326, spatial_index=False),
            nullable=False,
        ),
        sa.Column(
            "imported_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_wards_city_slug", "wards", ["city_slug"])
    op.execute("CREATE INDEX ix_wards_geom ON wards USING GIST (geom)")


def downgrade() -> None:
    op.drop_table("wards")
    op.drop_table("h3_terrain")
    op.drop_table("weather_hourly")
    op.drop_table("osm_features")
    op.drop_table("data_sources")
    op.drop_column("incident_photos", "clip_embedding")
    op.drop_column("incident_reports", "clip_similarity")
    op.drop_column("incident_reports", "merge_distance_m")

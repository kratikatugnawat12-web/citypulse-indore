"""Incidents, citizen reports, photos and workflow status history tables.

Revision ID: 0002_incidents
Revises: 0001_initial_auth
Create Date: 2026-12-03
"""

from __future__ import annotations

from collections.abc import Sequence

import geoalchemy2
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002_incidents"
down_revision: str | None = "0001_initial_auth"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()

    incident_category = postgresql.ENUM(
        "PTH", "GAR", "WTR", "LGT", "INF", name="incident_category", create_type=False
    )
    incident_status = postgresql.ENUM(
        "reported", "verified", "assigned", "in_progress", "resolved",
        name="incident_status", create_type=False
    )
    location_source = postgresql.ENUM(
        "exif", "gps", "pin", name="location_source", create_type=False
    )
    photo_kind = postgresql.ENUM(
        "evidence", "before", "after", name="photo_kind", create_type=False
    )
    for enum_type in (incident_category, incident_status, location_source, photo_kind):
        enum_type.create(bind, checkfirst=True)

    op.execute("CREATE SEQUENCE IF NOT EXISTS incident_short_code_seq START WITH 1 INCREMENT BY 1")

    op.create_table(
        "incidents",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("short_code", sa.String(length=20), nullable=False, unique=True),
        sa.Column("city_slug", sa.String(length=32), nullable=False, server_default="indore"),
        sa.Column("category", incident_category, nullable=False),
        sa.Column("status", incident_status, nullable=False, server_default="reported"),
        sa.Column("severity", sa.SmallInteger(), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("address_hint", sa.String(length=240), nullable=True),
        sa.Column("lat", sa.Float(), nullable=False),
        sa.Column("lon", sa.Float(), nullable=False),
        sa.Column(
            "geom",
            geoalchemy2.Geometry(geometry_type="POINT", srid=4326, spatial_index=False),
            nullable=False,
        ),
        sa.Column("h3_index", sa.String(length=20), nullable=True),
        sa.Column("location_source", location_source, nullable=False),
        sa.Column("reporter_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column(
            "created_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "assigned_to_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
        ),
    )
    op.create_index("ix_incidents_short_code", "incidents", ["short_code"], unique=True)
    op.create_index("ix_incidents_city_slug", "incidents", ["city_slug"])
    op.create_index("ix_incidents_category", "incidents", ["category"])
    op.create_index("ix_incidents_status", "incidents", ["status"])
    op.create_index("ix_incidents_h3_index", "incidents", ["h3_index"])
    op.create_index("ix_incidents_created_by_id", "incidents", ["created_by_id"])
    op.create_index("ix_incidents_assigned_to_id", "incidents", ["assigned_to_id"])
    op.create_index("ix_incidents_created_at", "incidents", ["created_at"])
    op.execute("CREATE INDEX ix_incidents_geom ON incidents USING GIST (geom)")

    op.create_table(
        "incident_reports",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "incident_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("incidents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "reporter_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("location_source", location_source, nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
        ),
    )
    op.create_index("ix_incident_reports_incident_id", "incident_reports", ["incident_id"])
    op.create_index("ix_incident_reports_reporter_id", "incident_reports", ["reporter_id"])
    op.create_index("ix_incident_reports_created_at", "incident_reports", ["created_at"])

    op.create_table(
        "incident_photos",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "incident_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("incidents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "report_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("incident_reports.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "uploaded_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("kind", photo_kind, nullable=False, server_default="evidence"),
        sa.Column("storage_key", sa.String(length=320), nullable=False, unique=True),
        sa.Column("content_type", sa.String(length=64), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=True),
        sa.Column("height", sa.Integer(), nullable=True),
        sa.Column("exif_lat", sa.Float(), nullable=True),
        sa.Column("exif_lon", sa.Float(), nullable=True),
        sa.Column("exif_taken_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
        ),
    )
    op.create_index("ix_incident_photos_incident_id", "incident_photos", ["incident_id"])

    op.create_table(
        "incident_status_events",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True, nullable=False),
        sa.Column(
            "incident_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("incidents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("from_status", incident_status, nullable=True),
        sa.Column("to_status", incident_status, nullable=False),
        sa.Column(
            "changed_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
        ),
    )
    op.create_index("ix_incident_status_events_incident_id", "incident_status_events", ["incident_id"])
    op.create_index("ix_incident_status_events_created_at", "incident_status_events", ["created_at"])


def downgrade() -> None:
    op.drop_table("incident_status_events")
    op.drop_table("incident_photos")
    op.drop_table("incident_reports")
    op.drop_table("incidents")
    op.execute("DROP SEQUENCE IF EXISTS incident_short_code_seq")
    op.execute("DROP TYPE IF EXISTS photo_kind")
    op.execute("DROP TYPE IF EXISTS location_source")
    op.execute("DROP TYPE IF EXISTS incident_status")
    op.execute("DROP TYPE IF EXISTS incident_category")

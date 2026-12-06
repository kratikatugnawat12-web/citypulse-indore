"""Incident, report, photo and status-history models (PostGIS + H3)."""

from __future__ import annotations

import enum
import uuid
from datetime import datetime

from geoalchemy2 import Geometry
from sqlalchemy import (
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    Sequence,
    SmallInteger,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base, utcnow


class IncidentCategory(str, enum.Enum):
    PTH = "PTH"
    GAR = "GAR"
    WTR = "WTR"
    LGT = "LGT"
    INF = "INF"


class IncidentStatus(str, enum.Enum):
    reported = "reported"
    verified = "verified"
    assigned = "assigned"
    in_progress = "in_progress"
    resolved = "resolved"


class ModerationStatus(str, enum.Enum):
    pending_review = "pending_review"
    approved = "approved"
    rejected = "rejected"


class LocationSource(str, enum.Enum):
    exif = "exif"
    gps = "gps"
    pin = "pin"


class PhotoKind(str, enum.Enum):
    evidence = "evidence"
    before = "before"
    after = "after"


incident_code_seq = Sequence("incident_short_code_seq")


class Incident(Base):
    __tablename__ = "incidents"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    short_code: Mapped[str] = mapped_column(String(20), unique=True, nullable=False, index=True)
    city_slug: Mapped[str] = mapped_column(String(32), nullable=False, default="indore", index=True)
    category: Mapped[IncidentCategory] = mapped_column(
        Enum(
            IncidentCategory,
            name="incident_category",
            values_callable=lambda e: [m.value for m in e],
        ),
        nullable=False,
        index=True,
    )
    status: Mapped[IncidentStatus] = mapped_column(
        Enum(
            IncidentStatus,
            name="incident_status",
            values_callable=lambda e: [m.value for m in e],
        ),
        nullable=False,
        default=IncidentStatus.reported,
        index=True,
    )
    severity: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    address_hint: Mapped[str | None] = mapped_column(String(240), nullable=True)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lon: Mapped[float] = mapped_column(Float, nullable=False)
    geom: Mapped[object] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=True),
        nullable=False,
    )
    h3_index: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)
    location_source: Mapped[LocationSource] = mapped_column(
        Enum(
            LocationSource,
            name="location_source",
            values_callable=lambda e: [m.value for m in e],
        ),
        nullable=False,
    )
    reporter_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    assigned_to_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    moderation_status: Mapped[ModerationStatus] = mapped_column(
        Enum(
            ModerationStatus,
            name="moderation_status",
            values_callable=lambda e: [m.value for m in e],
        ),
        nullable=False,
        default=ModerationStatus.pending_review,
        index=True,
    )
    moderated_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    moderated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    moderation_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    ai_suggested_category: Mapped[str | None] = mapped_column(String(8), nullable=True)
    ai_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    ai_model_status: Mapped[str] = mapped_column(String(32), nullable=False, default="not_trained")
    ai_severity_cues: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    ai_boxes: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    department: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    work_order_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    sla_due_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    inspection_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    closure_verified_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    closure_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    reports: Mapped[list[IncidentReport]] = relationship(
        back_populates="incident",
        cascade="all, delete-orphan",
        order_by="IncidentReport.created_at",
    )
    photos: Mapped[list[IncidentPhoto]] = relationship(
        back_populates="incident", cascade="all, delete-orphan", order_by="IncidentPhoto.created_at"
    )
    status_events: Mapped[list[IncidentStatusEvent]] = relationship(
        back_populates="incident",
        cascade="all, delete-orphan",
        order_by="IncidentStatusEvent.created_at",
    )


class IncidentReport(Base):
    """Individual citizen report linked to an incident (enables duplicate merging)."""

    __tablename__ = "incident_reports"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("incidents.id", ondelete="CASCADE"), index=True, nullable=False
    )
    reporter_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    location_source: Mapped[LocationSource] = mapped_column(
        Enum(
            LocationSource,
            name="location_source",
            values_callable=lambda e: [m.value for m in e],
            create_type=False,
        ),
        nullable=False,
    )
    merge_distance_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    clip_similarity: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )

    incident: Mapped[Incident] = relationship(back_populates="reports")


class IncidentPhoto(Base):
    __tablename__ = "incident_photos"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("incidents.id", ondelete="CASCADE"), index=True, nullable=False
    )
    report_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("incident_reports.id", ondelete="SET NULL"), nullable=True
    )
    uploaded_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    kind: Mapped[PhotoKind] = mapped_column(
        Enum(
            PhotoKind,
            name="photo_kind",
            values_callable=lambda e: [m.value for m in e],
        ),
        nullable=False,
        default=PhotoKind.evidence,
    )
    storage_key: Mapped[str] = mapped_column(String(320), unique=True, nullable=False)
    content_type: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    exif_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    exif_lon: Mapped[float | None] = mapped_column(Float, nullable=True)
    exif_taken_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    faces_blurred: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    plates_blurred: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    clip_embedding: Mapped[list[float] | None] = mapped_column(ARRAY(Float), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    incident: Mapped[Incident] = relationship(back_populates="photos")


class IncidentStatusEvent(Base):
    """Immutable audit log of every incident workflow transition."""

    __tablename__ = "incident_status_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    incident_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("incidents.id", ondelete="CASCADE"), index=True, nullable=False
    )
    from_status: Mapped[IncidentStatus | None] = mapped_column(
        Enum(
            IncidentStatus,
            name="incident_status",
            values_callable=lambda e: [m.value for m in e],
            create_type=False,
        ),
        nullable=True,
    )
    to_status: Mapped[IncidentStatus] = mapped_column(
        Enum(
            IncidentStatus,
            name="incident_status",
            values_callable=lambda e: [m.value for m in e],
            create_type=False,
        ),
        nullable=False,
    )
    changed_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )

    incident: Mapped[Incident] = relationship(back_populates="status_events")

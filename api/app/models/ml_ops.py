"""Phase 4 ML operations models: local Indore labelled training photos and model registry."""

from __future__ import annotations

import enum
import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, utcnow
from app.models.incident import IncidentCategory


class TrainingImageSource(str, enum.Enum):
    bulk_upload = "bulk_upload"
    officer_correction = "officer_correction"
    moderator_verified = "moderator_verified"


class LocalTrainingImage(Base):
    """Privacy-blurred local Indore photo labelled for UrbanEye fine-tuning."""

    __tablename__ = "local_training_images"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    city_slug: Mapped[str] = mapped_column(String(32), nullable=False, default="indore", index=True)
    source: Mapped[TrainingImageSource] = mapped_column(
        Enum(
            TrainingImageSource,
            name="training_image_source",
            values_callable=lambda e: [m.value for m in e],
        ),
        nullable=False,
        index=True,
    )
    incident_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True, index=True
    )
    storage_key: Mapped[str] = mapped_column(String(320), unique=True, nullable=False)
    content_type: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    faces_blurred: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    plates_blurred: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    label: Mapped[IncidentCategory] = mapped_column(
        Enum(
            IncidentCategory,
            name="incident_category",
            values_callable=lambda e: [m.value for m in e],
            create_type=False,
        ),
        nullable=False,
        index=True,
    )
    previous_ai_label: Mapped[str | None] = mapped_column(String(8), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    labelled_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )


class ModelRegistry(Base):
    """Audit record of trained ML model artifacts and held-out evaluation metrics."""

    __tablename__ = "model_registry"
    __table_args__ = (UniqueConstraint("module", "version", name="uq_model_module_version"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    module: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    version: Mapped[str] = mapped_column(String(48), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="not_trained")
    is_baseline: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    dataset_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    trained_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    metrics: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    artifact_path: Mapped[str | None] = mapped_column(String(320), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

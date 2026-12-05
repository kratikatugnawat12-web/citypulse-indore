"""Phase 5 models: RiskCast H3 predictions (48h & 7d) and configurable PriorityAI weights."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, utcnow
from app.models.incident import IncidentCategory


class H3RiskPrediction(Base):
    """Per-H3-cell RiskCast probability prediction and plain-language TreeSHAP factors."""

    __tablename__ = "h3_risk_predictions"
    __table_args__ = (
        UniqueConstraint(
            "city_slug",
            "h3_index",
            "category",
            "horizon_hours",
            name="uq_h3_risk_city_cell_cat_horizon",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    city_slug: Mapped[str] = mapped_column(String(32), nullable=False, default="indore", index=True)
    h3_index: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    category: Mapped[IncidentCategory] = mapped_column(
        Enum(
            IncidentCategory,
            name="incident_category",
            values_callable=lambda e: [m.value for m in e],
            create_type=False,
        ),
        nullable=False,
        index=True,
    )
    horizon_hours: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    probability: Mapped[float] = mapped_column(Float, nullable=False)
    risk_band: Mapped[str] = mapped_column(String(16), nullable=False)
    model_version: Mapped[str] = mapped_column(String(48), nullable=False)
    is_baseline: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    top_factors: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    computed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )


class PriorityConfig(Base):
    """Admin-configurable PriorityAI factor weights per city."""

    __tablename__ = "priority_config"

    city_slug: Mapped[str] = mapped_column(String(32), primary_key=True, default="indore")
    w_severity: Mapped[float] = mapped_column(Float, nullable=False, default=0.30)
    w_reporters: Mapped[float] = mapped_column(Float, nullable=False, default=0.20)
    w_criticality: Mapped[float] = mapped_column(Float, nullable=False, default=0.20)
    w_age: Mapped[float] = mapped_column(Float, nullable=False, default=0.15)
    w_hex_risk: Mapped[float] = mapped_column(Float, nullable=False, default=0.15)
    updated_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

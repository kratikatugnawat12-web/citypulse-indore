"""Phase 5 tables: RiskCast H3 predictions (48h/7d + SHAP factors) and PriorityAI weight config.

Revision ID: 0005_riskcast_and_priority
Revises: 0004_ml_and_moderation
Create Date: 2026-12-04
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005_riskcast_and_priority"
down_revision: str | None = "0004_ml_and_moderation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    category_enum = postgresql.ENUM(
        "PTH", "GAR", "WTR", "LGT", "INF", name="incident_category", create_type=False
    )

    op.create_table(
        "h3_risk_predictions",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True, nullable=False),
        sa.Column("city_slug", sa.String(length=32), nullable=False, server_default="indore"),
        sa.Column("h3_index", sa.String(length=20), nullable=False),
        sa.Column("category", category_enum, nullable=False),
        sa.Column("horizon_hours", sa.Integer(), nullable=False),
        sa.Column("probability", sa.Float(), nullable=False),
        sa.Column("risk_band", sa.String(length=16), nullable=False),
        sa.Column("model_version", sa.String(length=48), nullable=False),
        sa.Column("is_baseline", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("top_factors", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "computed_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint(
            "city_slug",
            "h3_index",
            "category",
            "horizon_hours",
            name="uq_h3_risk_city_cell_cat_horizon",
        ),
    )
    op.create_index("ix_h3_risk_predictions_city_slug", "h3_risk_predictions", ["city_slug"])
    op.create_index("ix_h3_risk_predictions_h3_index", "h3_risk_predictions", ["h3_index"])
    op.create_index("ix_h3_risk_predictions_category", "h3_risk_predictions", ["category"])
    op.create_index(
        "ix_h3_risk_predictions_horizon_hours", "h3_risk_predictions", ["horizon_hours"]
    )
    op.create_index("ix_h3_risk_predictions_computed_at", "h3_risk_predictions", ["computed_at"])

    op.create_table(
        "priority_config",
        sa.Column("city_slug", sa.String(length=32), primary_key=True, nullable=False),
        sa.Column("w_severity", sa.Float(), nullable=False, server_default="0.30"),
        sa.Column("w_reporters", sa.Float(), nullable=False, server_default="0.20"),
        sa.Column("w_criticality", sa.Float(), nullable=False, server_default="0.20"),
        sa.Column("w_age", sa.Float(), nullable=False, server_default="0.15"),
        sa.Column("w_hex_risk", sa.Float(), nullable=False, server_default="0.15"),
        sa.Column(
            "updated_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )


def downgrade() -> None:
    op.drop_table("priority_config")
    op.drop_table("h3_risk_predictions")

"""Phase 4 ML moderation metadata, privacy redaction counts, local training images and model registry.

Revision ID: 0004_ml_and_moderation
Revises: 0003_geopulse_and_layers
Create Date: 2026-12-04
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004_ml_and_moderation"
down_revision: str | None = "0003_geopulse_and_layers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    moderation_enum = postgresql.ENUM(
        "pending_review", "approved", "rejected", name="moderation_status", create_type=False
    )
    training_source_enum = postgresql.ENUM(
        "bulk_upload",
        "officer_correction",
        "moderator_verified",
        name="training_image_source",
        create_type=False,
    )
    category_enum = postgresql.ENUM(
        "PTH", "GAR", "WTR", "LGT", "INF", name="incident_category", create_type=False
    )

    moderation_enum.create(op.get_bind(), checkfirst=True)
    training_source_enum.create(op.get_bind(), checkfirst=True)

    # Backfill pre-Phase-4 incidents as approved so existing reports remain live on CityTwin,
    # then switch server default to pending_review for newly submitted reports.
    op.add_column(
        "incidents",
        sa.Column(
            "moderation_status",
            moderation_enum,
            nullable=False,
            server_default="approved",
        ),
    )
    op.alter_column("incidents", "moderation_status", server_default="pending_review")
    op.create_index("ix_incidents_moderation_status", "incidents", ["moderation_status"])

    op.add_column(
        "incidents",
        sa.Column(
            "moderated_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_incidents_moderated_by_id", "incidents", ["moderated_by_id"])
    op.add_column(
        "incidents", sa.Column("moderated_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("incidents", sa.Column("moderation_note", sa.Text(), nullable=True))
    op.add_column(
        "incidents", sa.Column("ai_suggested_category", sa.String(length=8), nullable=True)
    )
    op.add_column("incidents", sa.Column("ai_confidence", sa.Float(), nullable=True))
    op.add_column(
        "incidents",
        sa.Column(
            "ai_model_status", sa.String(length=32), nullable=False, server_default="not_trained"
        ),
    )
    op.add_column(
        "incidents",
        sa.Column("ai_severity_cues", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "incidents",
        sa.Column("ai_boxes", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )

    op.add_column(
        "incident_photos",
        sa.Column("faces_blurred", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "incident_photos",
        sa.Column("plates_blurred", sa.Integer(), nullable=False, server_default="0"),
    )

    op.create_table(
        "local_training_images",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("city_slug", sa.String(length=32), nullable=False, server_default="indore"),
        sa.Column("source", training_source_enum, nullable=False),
        sa.Column(
            "incident_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("incidents.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("storage_key", sa.String(length=320), unique=True, nullable=False),
        sa.Column("content_type", sa.String(length=64), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=True),
        sa.Column("height", sa.Integer(), nullable=True),
        sa.Column("faces_blurred", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("plates_blurred", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("label", category_enum, nullable=False),
        sa.Column("previous_ai_label", sa.String(length=8), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "labelled_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_local_training_images_city_slug", "local_training_images", ["city_slug"])
    op.create_index("ix_local_training_images_source", "local_training_images", ["source"])
    op.create_index("ix_local_training_images_incident_id", "local_training_images", ["incident_id"])
    op.create_index("ix_local_training_images_label", "local_training_images", ["label"])
    op.create_index(
        "ix_local_training_images_labelled_by_id", "local_training_images", ["labelled_by_id"]
    )
    op.create_index("ix_local_training_images_created_at", "local_training_images", ["created_at"])

    op.create_table(
        "model_registry",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True, nullable=False),
        sa.Column("module", sa.String(length=32), nullable=False),
        sa.Column("version", sa.String(length=48), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="not_trained"),
        sa.Column("is_baseline", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("dataset_name", sa.String(length=160), nullable=True),
        sa.Column("trained_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("metrics", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("artifact_path", sa.String(length=320), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint("module", "version", name="uq_model_module_version"),
    )
    op.create_index("ix_model_registry_module", "model_registry", ["module"])


def downgrade() -> None:
    op.drop_table("model_registry")
    op.drop_table("local_training_images")
    op.drop_column("incident_photos", "plates_blurred")
    op.drop_column("incident_photos", "faces_blurred")
    op.drop_column("incidents", "ai_boxes")
    op.drop_column("incidents", "ai_severity_cues")
    op.drop_column("incidents", "ai_model_status")
    op.drop_column("incidents", "ai_confidence")
    op.drop_column("incidents", "ai_suggested_category")
    op.drop_column("incidents", "moderation_note")
    op.drop_column("incidents", "moderated_at")
    op.drop_index("ix_incidents_moderated_by_id", table_name="incidents")
    op.drop_column("incidents", "moderated_by_id")
    op.drop_index("ix_incidents_moderation_status", table_name="incidents")
    op.drop_column("incidents", "moderation_status")
    op.execute("DROP TYPE IF EXISTS training_image_source")
    op.execute("DROP TYPE IF EXISTS moderation_status")

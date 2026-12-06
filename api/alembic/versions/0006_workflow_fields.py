"""Additive municipal workflow columns on incidents (department, work order, SLA, closure verification).

Revision ID: 0006_workflow_fields
Revises: 0005_riskcast_and_priority
Create Date: 2026-12-06
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006_workflow_fields"
down_revision: str | None = "0005_riskcast_and_priority"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("incidents", sa.Column("department", sa.String(length=64), nullable=True))
    op.add_column("incidents", sa.Column("work_order_ref", sa.String(length=64), nullable=True))
    op.add_column("incidents", sa.Column("sla_due_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("incidents", sa.Column("inspection_notes", sa.Text(), nullable=True))
    op.add_column(
        "incidents",
        sa.Column(
            "closure_verified_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "incidents",
        sa.Column("closure_verified_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_incidents_department", "incidents", ["department"])
    op.create_index("ix_incidents_sla_due_at", "incidents", ["sla_due_at"])


def downgrade() -> None:
    op.drop_index("ix_incidents_sla_due_at", table_name="incidents")
    op.drop_index("ix_incidents_department", table_name="incidents")
    op.drop_column("incidents", "closure_verified_at")
    op.drop_column("incidents", "closure_verified_by_id")
    op.drop_column("incidents", "inspection_notes")
    op.drop_column("incidents", "sla_due_at")
    op.drop_column("incidents", "work_order_ref")
    op.drop_column("incidents", "department")

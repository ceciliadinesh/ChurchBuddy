"""add whole-day freeze scope

Revision ID: e81f4a2b9c10
Revises: cbaa61da3052
"""
from alembic import op
import sqlalchemy as sa

revision = "e81f4a2b9c10"
down_revision = "cbaa61da3052"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "frozen_dates",
        sa.Column(
            "freeze_scope",
            sa.String(length=10),
            nullable=False,
            server_default="time",
        ),
    )
    op.alter_column(
        "frozen_dates",
        "frozen_time",
        existing_type=sa.String(length=20),
        nullable=True,
    )


def downgrade() -> None:
    op.alter_column(
        "frozen_dates",
        "frozen_time",
        existing_type=sa.String(length=20),
        nullable=False,
    )
    op.drop_column("frozen_dates", "freeze_scope")

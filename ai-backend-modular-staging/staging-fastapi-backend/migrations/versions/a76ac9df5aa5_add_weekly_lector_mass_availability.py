"""add weekly lector mass availability

Revision ID: a76ac9df5aa5
Revises: 88222c436c37
"""
from alembic import op
import sqlalchemy as sa

revision = "a76ac9df5aa5"
down_revision = "88222c436c37"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "lector_weekly_mass_availability",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("submission_id", sa.Integer(), nullable=False),
        sa.Column("day_name", sa.String(length=15), nullable=False),
        sa.Column("mass_time", sa.Time(), nullable=False),
        sa.ForeignKeyConstraint(
            ["submission_id"],
            ["availability_submissions.id"],
        ),
        sa.UniqueConstraint(
            "submission_id",
            "day_name",
            "mass_time",
            name="uq_lector_weekly_mass_slot",
        ),
        sa.CheckConstraint(
            "day_name IN ('Monday', 'Tuesday', 'Wednesday', "
            "'Thursday', 'Friday', 'Saturday', 'Sunday')",
            name="ck_weekly_mass_day",
        ),
    )

    op.create_index(
        "ix_lector_weekly_mass_availability_id",
        "lector_weekly_mass_availability",
        ["id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_lector_weekly_mass_availability_id",
        table_name="lector_weekly_mass_availability",
    )
    op.drop_table("lector_weekly_mass_availability")

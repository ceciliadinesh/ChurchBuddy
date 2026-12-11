"""add date-specific lector availability

Revision ID: 88222c436c37
Revises: e81f4a2b9c10
"""
from alembic import op
import sqlalchemy as sa

revision = "88222c436c37"
down_revision = "e81f4a2b9c10"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "lector_date_availability",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column(
            "submission_id",
            sa.Integer(),
            sa.ForeignKey("availability_submissions.id"),
            nullable=False,
        ),
        sa.Column("availability_date", sa.Date(), nullable=False),
        sa.Column("is_available", sa.Boolean(), nullable=False),
        sa.Column("mass_preference", sa.String(length=20), nullable=True),
        sa.UniqueConstraint(
            "submission_id",
            "availability_date",
            name="uq_lector_date_availability",
        ),
        sa.CheckConstraint(
            "mass_preference IS NULL OR "
            "mass_preference IN ('Morning', 'Evening', 'Both')",
            name="ck_date_availability_mass_preference",
        ),
    )
    op.create_index(
        "ix_lector_date_availability_id",
        "lector_date_availability",
        ["id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_lector_date_availability_id",
        table_name="lector_date_availability",
    )
    op.drop_table("lector_date_availability")

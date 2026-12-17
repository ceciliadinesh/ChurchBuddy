from sqlalchemy import (
    Column,
    Integer,
    Date,
    Boolean,
    String,
    ForeignKey,
    UniqueConstraint,
    CheckConstraint,
)

from app.database import Base


class LectorDateAvailability(Base):
    __tablename__ = "lector_date_availability"

    id = Column(Integer, primary_key=True, index=True)

    submission_id = Column(
        Integer,
        ForeignKey("availability_submissions.id"),
        nullable=False
    )

    availability_date = Column(Date, nullable=False)

    is_available = Column(
        Boolean,
        nullable=False,
        default=True
    )

    mass_preference = Column(
        String(20),
        nullable=True
    )

    __table_args__ = (
        UniqueConstraint(
            "submission_id",
            "availability_date",
            name="uq_lector_date_availability"
        ),
        CheckConstraint(
            "mass_preference IS NULL OR "
            "mass_preference IN ('Morning', 'Evening', 'Both')",
            name="ck_date_availability_mass_preference"
        ),
    )

from sqlalchemy import (
    Column,
    Integer,
    String,
    Time,
    ForeignKey,
    UniqueConstraint,
    CheckConstraint,
)

from app.database import Base


class LectorWeeklyMassAvailability(Base):
    __tablename__ = "lector_weekly_mass_availability"

    id = Column(Integer, primary_key=True, index=True)

    submission_id = Column(
        Integer,
        ForeignKey("availability_submissions.id"),
        nullable=False
    )

    day_name = Column(String(15), nullable=False)
    mass_time = Column(Time, nullable=False)

    __table_args__ = (
        UniqueConstraint(
            "submission_id",
            "day_name",
            "mass_time",
            name="uq_lector_weekly_mass_slot"
        ),
        CheckConstraint(
            "day_name IN ('Monday', 'Tuesday', 'Wednesday', "
            "'Thursday', 'Friday', 'Saturday', 'Sunday')",
            name="ck_weekly_mass_day"
        ),
    )

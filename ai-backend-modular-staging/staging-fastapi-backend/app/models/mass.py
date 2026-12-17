from sqlalchemy import (
    Column,
    Integer,
    String,
    Time,
    Boolean,
    ForeignKey,
    UniqueConstraint,
)
from app.database import Base


class MassSlot(Base):
    __tablename__ = "mass_slots"

    id = Column(Integer, primary_key=True, index=True)
    monthly_form_id = Column(
        Integer,
        ForeignKey('monthly_forms.id'),
        nullable=False
    )
    mass_time = Column(Time, nullable=False)
    mass_type = Column(String(20), nullable=False)
    is_sunday = Column(Boolean, default=False, nullable=False)
    is_manual_only = Column(Boolean, default=False, nullable=False)

    __table_args__ = (
        UniqueConstraint(
            "monthly_form_id",
            "mass_time",
            "mass_type",
            name="uq_monthly_mass_slot"
        ),
    )
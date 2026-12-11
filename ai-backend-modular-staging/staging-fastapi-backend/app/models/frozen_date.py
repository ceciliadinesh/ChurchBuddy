from sqlalchemy import (
    Column,
    Integer,
    String,
    Date,
    ForeignKey,
    Text,
    DateTime,
    func,
    UniqueConstraint,
)

from app.database import Base


class FrozenDate(Base):
    """A frozen Mass time or an entire frozen calendar day."""

    __tablename__ = "frozen_dates"

    id = Column(Integer, primary_key=True, index=True)

    monthly_form_id = Column(
        Integer,
        ForeignKey("monthly_forms.id"),
        nullable=False
    )

    frozen_date = Column(Date, nullable=False)

    # NULL when freeze_scope is "day".
    frozen_time = Column(String(20), nullable=True, default="7:00 AM")

    # "time" preserves one Mass time; "day" freezes the entire date.
    freeze_scope = Column(
        String(10),
        nullable=False,
        default="time",
        server_default="time"
    )

    reason = Column(Text, nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint(
            "monthly_form_id",
            "frozen_date",
            "frozen_time",
            name="uq_frozen_date_time_per_month"
        ),
    )

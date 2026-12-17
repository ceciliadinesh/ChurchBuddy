from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, field_validator, model_validator
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import MonthlyForm, FrozenDate
from app.routers.auth import get_current_admin


router = APIRouter(prefix="/frozen-dates", tags=["Frozen Dates"])

ALLOWED_FROZEN_TIMES = {"7:00 AM", "7:30 AM", "9:45 AM", "6:00 PM"}
DEFAULT_FROZEN_TIME = "7:00 AM"
MAX_NOTE_LENGTH = 100
ALREADY_FROZEN_MESSAGE = "That date or time has already been frozen."


def clean_note(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    if len(value) > MAX_NOTE_LENGTH:
        raise ValueError(
            f"Frozen date note cannot exceed {MAX_NOTE_LENGTH} characters."
        )
    return value


def clean_time(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip().upper()
    if value.startswith("0"):
        value = value[1:]
    if value not in ALLOWED_FROZEN_TIMES:
        raise ValueError(
            "Frozen time must be 7:00 AM, 7:30 AM, 9:45 AM or 6:00 PM."
        )
    return value


class FrozenDateCreate(BaseModel):
    monthly_form_id: int
    frozen_date: date
    freeze_scope: str = "time"
    frozen_time: str | None = None
    reason: str | None = None

    @field_validator("freeze_scope")
    @classmethod
    def validate_scope(cls, value):
        value = value.strip().lower()
        if value not in {"time", "day"}:
            raise ValueError("Freeze scope must be 'time' or 'day'.")
        return value

    @field_validator("frozen_time")
    @classmethod
    def validate_time(cls, value):
        return clean_time(value)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value):
        return clean_note(value)

    @model_validator(mode="after")
    def validate_scope_time(self):
        if self.freeze_scope == "day" and self.frozen_time is not None:
            raise ValueError("A whole-day freeze must not specify a time.")
        return self


class FrozenDateUpdate(BaseModel):
    freeze_scope: str | None = None
    frozen_time: str | None = None
    reason: str | None = None

    @field_validator("freeze_scope")
    @classmethod
    def validate_scope(cls, value):
        if value is None:
            return value
        value = value.strip().lower()
        if value not in {"time", "day"}:
            raise ValueError("Freeze scope must be 'time' or 'day'.")
        return value

    @field_validator("frozen_time")
    @classmethod
    def validate_time(cls, value):
        return clean_time(value)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value):
        return clean_note(value)


def serialize_frozen_date(item: FrozenDate) -> dict:
    scope = getattr(item, "freeze_scope", "time") or "time"
    return {
        "id": item.id,
        "monthly_form_id": item.monthly_form_id,
        "frozen_date": item.frozen_date,
        "freeze_scope": scope,
        "frozen_time": item.frozen_time if scope == "time" else None,
        "reason": item.reason,
    }


def check_date_conflicts(
    db: Session,
    monthly_form_id: int,
    frozen_date: date,
    scope: str,
    frozen_time: str | None,
    exclude_id: int | None = None,
):
    query = db.query(FrozenDate).filter(
        FrozenDate.monthly_form_id == monthly_form_id,
        FrozenDate.frozen_date == frozen_date,
    )
    if exclude_id is not None:
        query = query.filter(FrozenDate.id != exclude_id)

    existing = query.all()

    if scope == "day":
        conflict = bool(existing)
    else:
        conflict = any(
            (getattr(item, "freeze_scope", "time") or "time") == "day"
            or item.frozen_time == frozen_time
            for item in existing
        )

    if conflict:
        raise HTTPException(status_code=400, detail=ALREADY_FROZEN_MESSAGE)


@router.post("/", status_code=status.HTTP_201_CREATED)
def create_frozen_date(
    frozen_data: FrozenDateCreate,
    db: Session = Depends(get_db),
    _admin=Depends(get_current_admin),
):
    monthly_form = db.query(MonthlyForm).filter(
        MonthlyForm.id == frozen_data.monthly_form_id
    ).first()

    if not monthly_form:
        raise HTTPException(status_code=404, detail="Monthly form not found.")

    if (
        frozen_data.frozen_date.month != monthly_form.month
        or frozen_data.frozen_date.year != monthly_form.year
    ):
        raise HTTPException(
            status_code=400,
            detail="Frozen date must belong to the selected monthly form.",
        )

    scope = frozen_data.freeze_scope
    frozen_time = (
        None if scope == "day"
        else frozen_data.frozen_time or DEFAULT_FROZEN_TIME
    )

    check_date_conflicts(
        db,
        frozen_data.monthly_form_id,
        frozen_data.frozen_date,
        scope,
        frozen_time,
    )

    new_item = FrozenDate(
        monthly_form_id=frozen_data.monthly_form_id,
        frozen_date=frozen_data.frozen_date,
        freeze_scope=scope,
        frozen_time=frozen_time,
        reason=frozen_data.reason,
    )

    try:
        db.add(new_item)
        db.commit()
        db.refresh(new_item)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail=ALREADY_FROZEN_MESSAGE)
    except Exception:
        db.rollback()
        raise

    return {
        "message": "Date frozen successfully.",
        "frozen_date_id": new_item.id,
        **serialize_frozen_date(new_item),
    }


@router.get("/{monthly_form_id}")
def get_frozen_dates(
    monthly_form_id: int,
    db: Session = Depends(get_db),
):
    items = db.query(FrozenDate).filter(
        FrozenDate.monthly_form_id == monthly_form_id
    ).order_by(FrozenDate.frozen_date, FrozenDate.id).all()

    return [serialize_frozen_date(item) for item in items]


@router.patch("/{frozen_date_id}")
def update_frozen_date(
    frozen_date_id: int,
    frozen_data: FrozenDateUpdate,
    db: Session = Depends(get_db),
    _admin=Depends(get_current_admin),
):
    item = db.query(FrozenDate).filter(
        FrozenDate.id == frozen_date_id
    ).first()

    if not item:
        raise HTTPException(status_code=404, detail="Frozen date not found.")

    scope = (
        frozen_data.freeze_scope
        if frozen_data.freeze_scope is not None
        else (getattr(item, "freeze_scope", "time") or "time")
    )

    if scope == "day":
        if (
            "frozen_time" in frozen_data.model_fields_set
            and frozen_data.frozen_time is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="A whole-day freeze must not specify a time.",
            )
        new_time = None
    else:
        new_time = (
            frozen_data.frozen_time
            if "frozen_time" in frozen_data.model_fields_set
            and frozen_data.frozen_time is not None
            else item.frozen_time or DEFAULT_FROZEN_TIME
        )

    check_date_conflicts(
        db,
        item.monthly_form_id,
        item.frozen_date,
        scope,
        new_time,
        exclude_id=item.id,
    )

    item.freeze_scope = scope
    item.frozen_time = new_time

    if "reason" in frozen_data.model_fields_set:
        item.reason = frozen_data.reason

    try:
        db.commit()
        db.refresh(item)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail=ALREADY_FROZEN_MESSAGE)
    except Exception:
        db.rollback()
        raise

    return {
        "message": "Frozen date updated successfully.",
        **serialize_frozen_date(item),
    }


@router.delete("/{frozen_date_id}")
def delete_frozen_date(
    frozen_date_id: int,
    db: Session = Depends(get_db),
    _admin=Depends(get_current_admin),
):
    item = db.query(FrozenDate).filter(
        FrozenDate.id == frozen_date_id
    ).first()

    if not item:
        raise HTTPException(status_code=404, detail="Frozen date not found.")

    try:
        db.delete(item)
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {"message": "Frozen date removed successfully."}

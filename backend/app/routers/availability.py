from app.routers.auth import get_current_admin
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app import schemas
from app.models import (
    Lector,
    MonthlyForm,
    AvailabilitySubmission,
    LectorAvailableDay,
    LectorResponsibility,
    UnavailableDate,
)

router = APIRouter(
    prefix="/availability",
    tags=["Availability"]
)


@router.post(
    "/",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(get_current_admin)]
)
def submit_availability(
    submission: schemas.AvailabilitySubmissionCreate,
    db: Session = Depends(get_db)
):
    # Check whether the lector exists and is active
    lector = db.query(Lector).filter(
        Lector.id == submission.lector_id,
        Lector.is_active == True
    ).first()

    if not lector:
        raise HTTPException(
            status_code=404,
            detail="Active lector not found."
        )

    # Check whether the monthly form exists and is open
    monthly_form = db.query(MonthlyForm).filter(
        MonthlyForm.id == submission.monthly_form_id
    ).first()

    if not monthly_form:
        raise HTTPException(
            status_code=404,
            detail="Monthly form not found."
        )

    if not monthly_form.is_open:
        raise HTTPException(
            status_code=400,
            detail="This monthly availability form is closed."
        )

    # Prevent duplicate submissions
    existing_submission = db.query(AvailabilitySubmission).filter(
        AvailabilitySubmission.lector_id == submission.lector_id,
        AvailabilitySubmission.monthly_form_id == submission.monthly_form_id
    ).first()

    if existing_submission:
        raise HTTPException(
            status_code=400,
            detail="You have already submitted availability for this month."
        )

    # Validate unavailable dates belong to the monthly form
    for unavailable in submission.unavailable_dates:
        for date_value in (unavailable.start_date, unavailable.end_date):
            if date_value.month != monthly_form.month or date_value.year != monthly_form.year:
                raise HTTPException(
                    status_code=400,
                    detail="Unavailable dates must belong to the selected form month."
                )

    # Save the main availability submission
    new_submission = AvailabilitySubmission(
        lector_id=submission.lector_id,
        monthly_form_id=submission.monthly_form_id,
        day_availability=submission.day_availability,
        mass_preference=submission.mass_preference,
        additional_requests=submission.additional_requests
    )

    try:
        db.add(new_submission)
        db.flush()

        # Save selected weekdays
        for day in submission.available_days:
            db.add(
                LectorAvailableDay(
                    submission_id=new_submission.id,
                    day_name=day
                )
            )

        # Save responsibilities
        for responsibility in submission.responsibilities:
            db.add(
                LectorResponsibility(
                    submission_id=new_submission.id,
                    responsibility=responsibility
                )
            )

        # Save unavailable dates and date ranges
        for unavailable in submission.unavailable_dates:
            db.add(
                UnavailableDate(
                    submission_id=new_submission.id,
                    start_date=unavailable.start_date,
                    end_date=unavailable.end_date,
                    reason=unavailable.reason
                )
            )

        db.commit()
        db.refresh(new_submission)

    except Exception:
        db.rollback()
        raise

    return {
        "message": "Availability submitted successfully.",
        "submission_id": new_submission.id,
        "lector_id": new_submission.lector_id,
        "monthly_form_id": new_submission.monthly_form_id
    }

@router.post(
    "/bulk",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(get_current_admin)]
)
def submit_availability_bulk(
    submissions: list[schemas.AvailabilitySubmissionCreate],
    db: Session = Depends(get_db)
):
    # Validate the complete batch before making any database changes.
    if not submissions or len(submissions) > 100:
        raise HTTPException(
            status_code=400,
            detail="Submit between 1 and 100 availability entries."
        )

    form_ids = {item.monthly_form_id for item in submissions}
    if len(form_ids) != 1:
        raise HTTPException(
            status_code=400,
            detail="All entries must belong to the same monthly form."
        )

    lector_ids = [item.lector_id for item in submissions]
    if len(set(lector_ids)) != len(lector_ids):
        raise HTTPException(
            status_code=400,
            detail="A lector can appear only once in a submission batch."
        )

    monthly_form_id = next(iter(form_ids))
    monthly_form = db.query(MonthlyForm).filter(
        MonthlyForm.id == monthly_form_id
    ).first()

    if not monthly_form:
        raise HTTPException(status_code=404, detail="Monthly form not found.")

    if not monthly_form.is_open:
        raise HTTPException(
            status_code=400,
            detail="This monthly availability form is closed."
        )

    for item in submissions:
        lector = db.query(Lector).filter(
            Lector.id == item.lector_id,
            Lector.is_active == True
        ).first()

        if not lector:
            raise HTTPException(
                status_code=404,
                detail=f"Active lector {item.lector_id} not found."
            )

        existing = db.query(AvailabilitySubmission).filter(
            AvailabilitySubmission.lector_id == item.lector_id,
            AvailabilitySubmission.monthly_form_id == monthly_form_id
        ).first()

        if existing:
            raise HTTPException(
                status_code=409,
                detail=f"Lector {item.lector_id} has already submitted availability."
            )

        for unavailable in item.unavailable_dates:
            for date_value in (unavailable.start_date, unavailable.end_date):
                if (
                    date_value.month != monthly_form.month or
                    date_value.year != monthly_form.year
                ):
                    raise HTTPException(
                        status_code=400,
                        detail=f"Unavailable dates for lector {item.lector_id} must belong to the selected form month."
                    )

    created = []

    try:
        for item in submissions:
            new_submission = AvailabilitySubmission(
                lector_id=item.lector_id,
                monthly_form_id=monthly_form_id,
                day_availability=item.day_availability,
                mass_preference=item.mass_preference,
                additional_requests=item.additional_requests
            )
            db.add(new_submission)
            db.flush()

            for day in item.available_days:
                db.add(LectorAvailableDay(
                    submission_id=new_submission.id,
                    day_name=day
                ))

            for responsibility in item.responsibilities:
                db.add(LectorResponsibility(
                    submission_id=new_submission.id,
                    responsibility=responsibility
                ))

            for unavailable in item.unavailable_dates:
                db.add(UnavailableDate(
                    submission_id=new_submission.id,
                    start_date=unavailable.start_date,
                    end_date=unavailable.end_date,
                    reason=unavailable.reason
                ))

            created.append({
                "submission_id": new_submission.id,
                "lector_id": item.lector_id,
                "monthly_form_id": monthly_form_id
            })

        # One commit: either the entire batch is saved or none of it is.
        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "message": "All availability entries submitted successfully.",
        "submitted_count": len(created),
        "submissions": created
    }


@router.get(
    "/monthly-form/{monthly_form_id}",
    dependencies=[Depends(get_current_admin)]
)
def get_monthly_availability(
    monthly_form_id: int,
    db: Session = Depends(get_db)
):
    submissions = db.query(AvailabilitySubmission).filter(
        AvailabilitySubmission.monthly_form_id == monthly_form_id
    ).all()

    result = []

    for submission in submissions:
        lector = db.query(Lector).filter(
            Lector.id == submission.lector_id
        ).first()

        available_days = db.query(LectorAvailableDay).filter(
            LectorAvailableDay.submission_id == submission.id
        ).all()

        responsibilities = db.query(LectorResponsibility).filter(
            LectorResponsibility.submission_id == submission.id
        ).all()

        unavailable_dates = db.query(UnavailableDate).filter(
            UnavailableDate.submission_id == submission.id
        ).all()

        result.append({
            "submission_id": submission.id,
            "lector_id": submission.lector_id,
            "lector": lector,
            "day_availability": submission.day_availability,
            "mass_preference": submission.mass_preference,
            "available_days": [
                day.day_name for day in available_days
            ],
            "responsibilities": [
                item.responsibility for item in responsibilities
            ],
            "unavailable_dates": [
                {
                    "start_date": item.start_date,
                    "end_date": item.end_date,
                    "reason": item.reason
                }
                for item in unavailable_dates
            ],
            "additional_requests": submission.additional_requests
        })

    return result
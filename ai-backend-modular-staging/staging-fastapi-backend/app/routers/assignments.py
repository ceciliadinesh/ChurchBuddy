import calendar
import math
import json
from collections import defaultdict
from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.routers.auth import get_current_admin
from app.models import (
    MonthlyForm,
    MassSlot,
    FrozenDate,
    Assignment,
    Lector,
    AvailabilitySubmission,
    LectorAvailableDay,
    LectorResponsibility,
    UnavailableDate,
    LectorDateAvailability,
    LectorWeeklyMassAvailability,
    SundaySlotNote,
)


router = APIRouter(
    prefix="/assignments",
    tags=["Assignments"],
    dependencies=[Depends(get_current_admin)]
)


# --------------------------------------------------
# SUNDAY FROZEN MASS TIMES
# --------------------------------------------------

SUNDAY_FROZEN_TIMES = {
    time(7, 30),
    time(9, 45),
}

def is_frozen_sunday_slot(assignment, mass_slot):
    """
    Automatically freeze only:
    - Sunday at 7:30 AM
    - Sunday at 9:45 AM

    All other Sunday Mass times remain unaffected.
    """

    return (
        assignment.assignment_date.weekday() == 6
        and mass_slot.mass_time in SUNDAY_FROZEN_TIMES
    )


# --------------------------------------------------
# FROZEN DATE + TIME HELPERS
# --------------------------------------------------

def normalize_time(value) -> str:
    """'7:00 AM', '07:00:00', '07:00', datetime.time -> '07:00'"""

    if value is None:
        return "07:00"

    if hasattr(value, "strftime"):
        return value.strftime("%H:%M")

    raw = str(value).strip().upper()

    for fmt in ("%I:%M %p", "%I:%M%p", "%H:%M:%S", "%H:%M"):
        try:
            return datetime.strptime(raw, fmt).strftime("%H:%M")
        except ValueError:
            continue

    return raw


def load_frozen_slots(db: Session, monthly_form_id: int) -> set:
    """
    Contains (date, 'HH:MM') pairs for time freezes and plain dates
    for whole-day freezes.
    """

    rows = db.query(FrozenDate).filter(
        FrozenDate.monthly_form_id == monthly_form_id
    ).all()

    frozen = set()

    for row in rows:
        scope = getattr(row, "freeze_scope", "time") or "time"

        if scope == "day":
            frozen.add(row.frozen_date)
        else:
            frozen.add((
                row.frozen_date,
                normalize_time(row.frozen_time or "7:00 AM")
            ))

    return frozen


def is_position_frozen(assignment, mass_slot, frozen_slots: set) -> bool:
    """Check whether a position's date or exact date/time is frozen."""

    if mass_slot is None:
        return False

    assignment_date = assignment.assignment_date

    if assignment_date in frozen_slots:
        return True

    return (
        assignment_date,
        normalize_time(mass_slot.mass_time),
    ) in frozen_slots


def migrate_frozen_sunday_assignments(
    db: Session,
    monthly_form_id: int
):
    """
    Transfer legacy special_text values into SundaySlotNote.

    Existing notes are preserved.
    Distinct old text is appended.
    All legacy assignment positions for Sunday 7:30 AM
    and 9:45 AM are deleted, including lector assignments.

    This function flushes but does not commit.
    The calling route must commit the transaction.
    """

    legacy_rows = db.query(
        Assignment,
        MassSlot
    ).join(
        MassSlot,
        Assignment.mass_slot_id == MassSlot.id
    ).filter(
        Assignment.monthly_form_id == monthly_form_id,
        MassSlot.mass_time.in_(SUNDAY_FROZEN_TIMES)
    ).all()

    deleted_count = 0
    transferred_text_count = 0

    for assignment, mass_slot in legacy_rows:

        # Only migrate Sunday assignments.
        if not is_frozen_sunday_slot(assignment, mass_slot):
            continue

        existing_note = db.query(SundaySlotNote).filter(
            SundaySlotNote.monthly_form_id == monthly_form_id,
            SundaySlotNote.mass_slot_id == assignment.mass_slot_id,
            SundaySlotNote.slot_date == assignment.assignment_date
        ).first()

        old_text = (
            assignment.special_text.strip()
            if assignment.special_text
            else None
        )

        if old_text:

            if not existing_note:
                existing_note = SundaySlotNote(
                    monthly_form_id=monthly_form_id,
                    mass_slot_id=assignment.mass_slot_id,
                    slot_date=assignment.assignment_date,
                    note=None
                )

                db.add(existing_note)
                db.flush()

            current_note = existing_note.note or ""

            existing_blocks = [
                block.strip()
                for block in current_note.split("\n\n")
                if block.strip()
            ]

            # Preserve existing note content.
            # Append only if the old text is not already present.
            if old_text not in existing_blocks:

                existing_note.note = (
                    f"{current_note.rstrip()}\n\n{old_text}"
                    if current_note.strip()
                    else old_text
                )

                transferred_text_count += 1

        # Delete all legacy positions.
        # Old lector assignments are intentionally not retained.
        db.delete(assignment)
        deleted_count += 1

    db.flush()

    return {
        "deleted_positions": deleted_count,
        "special_text_entries_transferred": transferred_text_count
    }


# --------------------------------------------------
# REQUEST SCHEMAS
# --------------------------------------------------

class ManualAssignmentUpdate(BaseModel):
    lector_id: int
    override_availability: bool = False


class SpecialTextUpdate(BaseModel):
    special_text: str | None = None


# --------------------------------------------------
# VALIDATE MONTHLY FORM
# --------------------------------------------------

def ensure_monthly_form_exists(
    db: Session,
    monthly_form_id: int
):
    """
    The monthly form only needs to exist.

    Closing a form stops availability collection.
    Scheduling can continue after the form is closed.
    """

    monthly_form = db.query(MonthlyForm).filter(
        MonthlyForm.id == monthly_form_id
    ).first()

    if not monthly_form:
        raise HTTPException(
            status_code=404,
            detail="Monthly form not found."
        )

    return monthly_form


# --------------------------------------------------
# CHECK HARD SCHEDULING RESTRICTIONS (DB VERSION)
# Used by the manual assignment route.
# --------------------------------------------------

def find_lector_assignment_conflict(
    db: Session,
    lector_id: int,
    assignment: Assignment
):
    """
    A lector:
    - Can serve at only one Mass per calendar day.
    - Must have at least one complete calendar day
      without an assignment between serving days.

    These restrictions cannot be overridden.
    """

    previous_date = assignment.assignment_date - timedelta(days=1)
    next_date = assignment.assignment_date + timedelta(days=1)

    return db.query(Assignment).filter(
        Assignment.lector_id == lector_id,
        Assignment.assignment_date >= previous_date,
        Assignment.assignment_date <= next_date,
        Assignment.id != assignment.id
    ).order_by(
        Assignment.assignment_date,
        Assignment.mass_slot_id
    ).first()


# --------------------------------------------------
# DETERMINE REQUIRED POSITIONS FOR EACH MASS
# --------------------------------------------------

def get_responsibility_positions(
    mass_slot,
    assignment_date
):
    weekday = assignment_date.weekday()
    hour = mass_slot.mass_time.hour

    is_evening = hour >= 12
    is_saturday = weekday == 5
    is_sunday = weekday == 6

    # Sunday morning Masses.
    # Sunday 7:30 AM and 9:45 AM are skipped
    # before this function is called.
    if is_sunday and not is_evening:
        return {
            "Angelus": 1,
            "Reading": 2,
            "POF": 1,
        }

    # Saturday and Sunday evening Masses.
    if is_evening and (is_saturday or is_sunday):
        return {
            "Angelus": 1,
            "Reading": 2,
            "POF": 1,
        }

    # Weekday Masses and Saturday morning.
    return {
        "Angelus": 1,
        "Reading": 1,
    }


# --------------------------------------------------
# GET AVAILABILITY WARNINGS (DB VERSION)
# Used by the manual assignment route.
# --------------------------------------------------

def get_availability_warnings(
    db: Session,
    submission: AvailabilitySubmission,
    assignment: Assignment,
    mass_slot: MassSlot
):
    """
    Return availability warnings for manual assignment.

    Empty responsibilities mean all duties are permitted.
    Date-specific availability overrides weekly day availability.
    Unavailable date ranges remain restrictions.
    Mass-time preferences are soft preferences.
    """

    warnings = []
    target = assignment.assignment_date

    # An empty responsibility list means unrestricted duties.
    selected_responsibilities = {
        row.responsibility
        for row in db.query(LectorResponsibility).filter(
            LectorResponsibility.submission_id == submission.id
        ).all()
    }

    if (
        selected_responsibilities
        and assignment.responsibility not in selected_responsibilities
    ):
        warnings.append(
            "This lector did not select this responsibility."
        )

    # Check for a date-specific availability override.
    date_override = db.query(LectorDateAvailability).filter(
        LectorDateAvailability.submission_id == submission.id,
        LectorDateAvailability.availability_date == target
    ).first()

    if date_override is not None:
        if not date_override.is_available:
            warnings.append(
                "This lector marked this date as unavailable."
            )
    else:
        weekday = target.weekday()

        if submission.day_availability == "weekdays" and weekday > 4:
            warnings.append(
                "This lector selected weekdays only."
            )

        elif submission.day_availability == "weekends" and weekday < 5:
            warnings.append(
                "This lector selected weekends only."
            )

        elif submission.day_availability == "specific_days":
            day_name = target.strftime("%A")

            available_day = db.query(LectorAvailableDay).filter(
                LectorAvailableDay.submission_id == submission.id,
                LectorAvailableDay.day_name == day_name
            ).first()

            if not available_day:
                warnings.append(
                    f"This lector did not select {day_name} as an available day."
                )

    # Explicit unavailable date ranges always apply.
    unavailable = db.query(UnavailableDate).filter(
        UnavailableDate.submission_id == submission.id,
        UnavailableDate.start_date <= target,
        UnavailableDate.end_date >= target
    ).first()

    if unavailable and not any(
        "marked this date as unavailable" in warning
        for warning in warnings
    ):
        warnings.append(
            "This lector marked this date as unavailable."
        )

    # Exact weekly Mass-time allowlist. If this weekday has entries,
    # only the listed exact Mass times are permitted.
    day_name = target.strftime("%A")
    weekly_slots = db.query(LectorWeeklyMassAvailability).filter(
        LectorWeeklyMassAvailability.submission_id == submission.id,
        LectorWeeklyMassAvailability.day_name == day_name,
    ).all()

    if (
        weekly_slots
        and mass_slot.mass_time not in {row.mass_time for row in weekly_slots}
    ):
        warnings.append(
            f"This lector is not available for the {day_name} "
            "Mass at this exact time."
        )

    # Mass-time preference is a preference, not an exclusive rule.
    preferred_time = (
        date_override.mass_preference
        if date_override is not None
        and date_override.mass_preference is not None
        else submission.mass_preference
    )

    is_morning = mass_slot.mass_time.hour < 12

    if preferred_time == "Morning" and not is_morning:
        warnings.append(
            "This assignment does not match the lector's morning Mass preference."
        )

    elif preferred_time == "Evening" and is_morning:
        warnings.append(
            "This assignment does not match the lector's evening Mass preference."
        )

    return warnings


# --------------------------------------------------
# AUTO-ASSIGN FILL STRATEGY
# --------------------------------------------------

SOFT_RULES = frozenset({"time"})

# There is NO maximum per lector and NO fair-share cap.
#
# Fairness comes from always choosing the lector with the FEWEST
# assignments, followed by a rebalancing step that evens out counts.
# Slots are filled by relaxing time preferences and then including non-submitters.\n# Hard responsibility, day and unavailable-date restrictions are never relaxed.\n#\n# Slots are filled by relaxing preferences pass by pass until every
# position is covered. EVERY pass still enforces the hard rules:
# one Mass per day + one full rest day between serving days.
#
# (label, ignored_rules, include_non_submitters)
FILL_PASSES = [
    ("preferences_met", frozenset(), False),
    ("ignore_time_preference", SOFT_RULES, False),
    ("include_non_submitters", SOFT_RULES, True),
]

# Optional last pass (only with ?allow_unavailable=true).
UNAVAILABLE_PASS = (
    "include_non_submitters",
    SOFT_RULES,
    True,
)

RULE_DESCRIPTIONS = {
    "responsibility": "Did not select this responsibility",
    "day": "Not one of the selected days",
    "weekly_mass_time": "Not an allowed exact Mass time for this weekday",
    "time": "Outside morning/evening preference",
    "unavailable": "Marked this date as unavailable",
}


def load_availability_cache(db: Session, submissions):
    """Preload availability rules for all monthly submissions."""

    submission_ids = [s.id for s in submissions]

    responsibilities = defaultdict(set)
    available_days = defaultdict(set)
    unavailable_ranges = defaultdict(list)
    date_availability = defaultdict(dict)
    weekly_mass_availability = defaultdict(lambda: defaultdict(set))

    if submission_ids:
        for row in db.query(LectorResponsibility).filter(
            LectorResponsibility.submission_id.in_(submission_ids)
        ):
            responsibilities[row.submission_id].add(row.responsibility)

        for row in db.query(LectorAvailableDay).filter(
            LectorAvailableDay.submission_id.in_(submission_ids)
        ):
            available_days[row.submission_id].add(row.day_name)

        for row in db.query(UnavailableDate).filter(
            UnavailableDate.submission_id.in_(submission_ids)
        ):
            unavailable_ranges[row.submission_id].append(
                (row.start_date, row.end_date)
            )

        for row in db.query(LectorDateAvailability).filter(
            LectorDateAvailability.submission_id.in_(submission_ids)
        ):
            date_availability[row.submission_id][row.availability_date] = row

        for row in db.query(LectorWeeklyMassAvailability).filter(
            LectorWeeklyMassAvailability.submission_id.in_(submission_ids)
        ):
            weekly_mass_availability[row.submission_id][row.day_name].add(
                row.mass_time
            )

    return (
        responsibilities,
        available_days,
        unavailable_ranges,
        date_availability,
        weekly_mass_availability,
    )


def broken_availability_rules(
    submission,
    assignment,
    mass_slot,
    cache
) -> set:
    """Return hard-rule violations and soft preference mismatches."""

    (
        responsibilities,
        available_days,
        unavailable_ranges,
        date_availability,
        weekly_mass_availability,
    ) = cache

    broken = set()
    target = assignment.assignment_date
    weekday = target.weekday()

    # An empty responsibility selection means unrestricted duties.
    selected_responsibilities = responsibilities[submission.id]

    if (
        selected_responsibilities
        and assignment.responsibility not in selected_responsibilities
    ):
        broken.add("responsibility")

    # A date-specific record takes precedence over weekly day rules.
    date_override = date_availability[submission.id].get(target)

    if date_override is not None:
        if not date_override.is_available:
            broken.add("unavailable")
    else:
        if submission.day_availability == "weekdays" and weekday > 4:
            broken.add("day")

        elif submission.day_availability == "weekends" and weekday < 5:
            broken.add("day")

        elif (
            submission.day_availability == "specific_days"
            and target.strftime("%A") not in available_days[submission.id]
        ):
            broken.add("day")

    # Explicit unavailable ranges remain in force, even with a
    # positive date-specific availability record.
    for start, end in unavailable_ranges[submission.id]:
        if start <= target <= end:
            broken.add("unavailable")
            break

    # Exact weekly Mass-time allowlist is a HARD restriction.
    # A weekday with no entries has no additional time restriction.
    day_name = target.strftime("%A")
    allowed_times = weekly_mass_availability[submission.id].get(day_name)

    if allowed_times and mass_slot.mass_time not in allowed_times:
        broken.add("weekly_mass_time")

    # Mass time is a preference, not an eligibility restriction.
    preferred_time = (
        date_override.mass_preference
        if date_override is not None
        and date_override.mass_preference is not None
        else submission.mass_preference
    )

    is_morning = mass_slot.mass_time.hour < 12

    if (
        (preferred_time == "Morning" and not is_morning)
        or (preferred_time == "Evening" and is_morning)
    ):
        broken.add("time")

    return broken


def conflicting_ids(schedule, lector_id, target_date, ignore=()):
    """Hard rules: serving on the same day or an adjacent day = conflict."""

    return [
        assignment_id
        for assignment_id, served_date in schedule[lector_id].items()
        if assignment_id not in ignore
        and abs((served_date - target_date).days) <= 1
    ]


def format_mass_time(mass_slot) -> str | None:
    if mass_slot is None or mass_slot.mass_time is None:
        return None

    return mass_slot.mass_time.strftime("%I:%M %p").lstrip("0")


# --------------------------------------------------
# GENERATE ASSIGNMENT POSITIONS FOR THE MONTH
# --------------------------------------------------

@router.post("/generate/{monthly_form_id}")
def generate_assignments(
    monthly_form_id: int,
    db: Session = Depends(get_db)
):
    """
    Creates positions for every date in the month.

    Sunday 7:30 AM and 9:45 AM:
    - Have no assignment positions.
    - Have separate SundaySlotNote records.

    All other Masses follow normal scheduling rules.
    """

    monthly_form = ensure_monthly_form_exists(
        db,
        monthly_form_id
    )

    mass_slots = db.query(MassSlot).filter(
        MassSlot.monthly_form_id == monthly_form_id
    ).order_by(MassSlot.mass_time).all()

    if not mass_slots:
        raise HTTPException(
            status_code=400,
            detail="No Mass slots have been configured."
        )

    days_in_month = calendar.monthrange(
        monthly_form.year,
        monthly_form.month
    )[1]

    created_count = 0
    skipped_count = 0
    protection_updated_count = 0

    try:

        # Migrate legacy Sunday positions first.
        migration_result = migrate_frozen_sunday_assignments(
            db,
            monthly_form_id
        )

        for day_number in range(1, days_in_month + 1):

            assignment_date = date(
                monthly_form.year,
                monthly_form.month,
                day_number
            )

            weekday = assignment_date.weekday()

            if weekday <= 4:
                day_type = "Weekday"
            elif weekday == 5:
                day_type = "Saturday"
            else:
                day_type = "Sunday"

            daily_slots = [
                slot for slot in mass_slots
                if slot.mass_type == day_type
            ]

            for mass_slot in daily_slots:

                # Completely skip Sunday 7:30 AM and 9:45 AM.
                # No Angelus, Reading, POF, or dummy positions.
                if (
                    weekday == 6
                    and mass_slot.mass_time in SUNDAY_FROZEN_TIMES
                ):
                    continue

                required_positions = get_responsibility_positions(
                    mass_slot,
                    assignment_date
                )

                requires_manual_assignment = mass_slot.is_manual_only

                for responsibility, number_of_positions in (
                    required_positions.items()
                ):

                    for position in range(1, number_of_positions + 1):

                        existing = db.query(Assignment).filter(
                            Assignment.monthly_form_id == monthly_form_id,
                            Assignment.mass_slot_id == mass_slot.id,
                            Assignment.assignment_date == assignment_date,
                            Assignment.responsibility == responsibility,
                            Assignment.position_number == position
                        ).first()

                        if existing:

                            # Correct old generated protection settings.
                            # Do not alter manual assignments, special text,
                            # or existing lector assignments.

                            if (
                                not existing.is_manual
                                and existing.lector_id is None
                                and not existing.special_text
                                and existing.is_protected
                                != requires_manual_assignment
                            ):
                                existing.is_protected = (
                                    requires_manual_assignment
                                )
                                protection_updated_count += 1

                            skipped_count += 1
                            continue

                        db.add(Assignment(
                            monthly_form_id=monthly_form_id,
                            mass_slot_id=mass_slot.id,
                            assignment_date=assignment_date,
                            responsibility=responsibility,
                            position_number=position,
                            lector_id=None,
                            special_text=None,
                            is_manual=False,
                            is_protected=requires_manual_assignment
                        ))

                        created_count += 1

        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "message": "Assignment positions generated successfully.",
        "monthly_form_id": monthly_form_id,
        "year": monthly_form.year,
        "month": monthly_form.month,
        "positions_created": created_count,
        "existing_positions_skipped": skipped_count,
        "existing_protection_updated": protection_updated_count,
        "legacy_positions_deleted": migration_result["deleted_positions"],
        "special_text_entries_transferred": migration_result[
            "special_text_entries_transferred"
        ]
    }


# --------------------------------------------------
# DELETE EVERYTHING FOR THE MONTH
# --------------------------------------------------

@router.delete("/delete-all/{monthly_form_id}")
def delete_all_assignments(
    monthly_form_id: int,
    db: Session = Depends(get_db)
):
    """
    Full reset of the month's schedule:

    1. Deletes EVERY assignment position: normal, manual, protected,
       custom text, and positions inside frozen slots.
    2. Deletes every FrozenDate row (date, time and note).
    3. Clears the text of every SundaySlotNote. The rows are kept so
       the Sunday 7:30 AM / 9:45 AM "+ Add note" buttons still appear.
    """

    ensure_monthly_form_exists(db, monthly_form_id)

    try:

        deleted_assignments = db.query(Assignment).filter(
            Assignment.monthly_form_id == monthly_form_id
        ).delete(synchronize_session=False)

        deleted_frozen = db.query(FrozenDate).filter(
            FrozenDate.monthly_form_id == monthly_form_id
        ).delete(synchronize_session=False)

        cleared_notes = db.query(SundaySlotNote).filter(
            SundaySlotNote.monthly_form_id == monthly_form_id,
            SundaySlotNote.note.isnot(None)
        ).update(
            {SundaySlotNote.note: None},
            synchronize_session=False
        )

        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "message": (
            f"Deleted {deleted_assignments} assignment positions, "
            f"{deleted_frozen} frozen dates and cleared "
            f"{cleared_notes} Sunday notes."
        ),
        "monthly_form_id": monthly_form_id,
        "deleted": deleted_assignments,
        "deleted_frozen_dates": deleted_frozen,
        "cleared_sunday_notes": cleared_notes
    }


# --------------------------------------------------
# CLEAR ALL LECTORS - KEEP POSITIONS
# RESTRICTED TO JANUARY 2027
# --------------------------------------------------

@router.delete("/clear-all/{monthly_form_id}")
def clear_all_monthly_assignments(
    monthly_form_id: int,
    db: Session = Depends(get_db)
):
    monthly_form = ensure_monthly_form_exists(
        db,
        monthly_form_id
    )

    # SAFETY: Restrict this operation to January 2027,
    # monthly form ID 2.

    if (
        monthly_form_id != 2
        or monthly_form.year != 2027
        or monthly_form.month != 1
    ):
        raise HTTPException(
            status_code=400,
            detail="Bulk clearing is currently allowed only for January 2027."
        )

    frozen_slots = load_frozen_slots(db, monthly_form_id)

    mass_slot_map = {
        slot.id: slot
        for slot in db.query(MassSlot).all()
    }

    manual_only_slot_ids = {
        slot.id
        for slot in mass_slot_map.values()
        if slot.is_manual_only
    }

    assignments = db.query(Assignment).filter(
        Assignment.monthly_form_id == monthly_form_id
    ).all()

    cleared_count = 0
    frozen_count = 0
    special_text_count = 0

    try:

        for assignment in assignments:

            mass_slot = mass_slot_map.get(assignment.mass_slot_id)

            # Preserve positions in a frozen date + time.
            if is_position_frozen(assignment, mass_slot, frozen_slots):
                frozen_count += 1
                continue

            # Preserve legacy Sunday frozen rows.
            # The generation route migrates these to SundaySlotNote.
            if (
                mass_slot is not None
                and is_frozen_sunday_slot(assignment, mass_slot)
            ):
                frozen_count += 1
                continue

            # Preserve manually entered special labels.
            if assignment.special_text:
                special_text_count += 1
                continue

            # Clear ordinary lector assignments.
            # Keep manual-only Mass positions protected.
            if assignment.lector_id is not None:
                cleared_count += 1

            assignment.lector_id = None
            assignment.is_manual = False
            assignment.is_protected = (
                assignment.mass_slot_id in manual_only_slot_ids
            )

        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "message": "January 2027 lector assignments cleared successfully.",
        "monthly_form_id": monthly_form_id,
        "assignments_cleared": cleared_count,
        "positions_preserved": len(assignments),
        "frozen_positions_skipped": frozen_count,
        "special_text_positions_preserved": special_text_count
    }


# --------------------------------------------------
# AUTOMATICALLY ASSIGN LECTORS FOR THE MONTH
# --------------------------------------------------

@router.post("/auto-assign/{monthly_form_id}")
def auto_assign_lectors(
    monthly_form_id: int,
    allow_unavailable: bool = False,
    preview_only: bool = False,
    preview_frozen_time_slots: str | None = None,
    preview_whole_day_dates: str | None = None,
    db: Session = Depends(get_db)
):
    """
    Fills every open, unfrozen position.

    There is NO maximum per lector. Fairness comes from always
    picking the lector with the fewest assignments, then rebalancing.

    Positions are filled in passes. Each pass sweeps the whole month
    before the next one relaxes another rule:

    1. preferences_met         - all preferences met
    2. ignore_responsibility
    3. ignore_day_and_time
    4. include_non_submitters
    5. include_unavailable     - only with ?allow_unavailable=true

    Then:
    - Swap repair frees a lector for any position still empty.
    - Rebalancing moves assignments from the busiest lectors to the
      least busy ones (never making preferences worse) until counts
      are as even as possible.

    Never broken: one Mass per day, one full rest day between
    serving days. Frozen slots, Sunday 7:30 / 9:45, manual-only
    Masses, protected, manual and already-filled positions are
    never touched.
    """

    monthly_form = ensure_monthly_form_exists(db, monthly_form_id)

    mass_slots = db.query(MassSlot).filter(
        MassSlot.monthly_form_id == monthly_form_id
    ).order_by(MassSlot.mass_time).all()

    if not mass_slots:
        raise HTTPException(
            status_code=400,
            detail="No Mass slots configured."
        )

    mass_slot_map = {slot.id: slot for slot in mass_slots}

    frozen_slots = load_frozen_slots(db, monthly_form_id)

    # Document-derived freezes are supplied only to preview.
    if preview_only:
        try:
            for item in json.loads(preview_frozen_time_slots or "[]"):
                frozen_slots.add((
                    date.fromisoformat(item["date"]),
                    normalize_time(item["time"])
                ))

            for item in json.loads(preview_whole_day_dates or "[]"):
                frozen_slots.add(date.fromisoformat(item))
        except (ValueError, TypeError, KeyError, json.JSONDecodeError):
            raise HTTPException(
                status_code=422,
                detail="Invalid preview freeze data."
            )

    active_lectors = db.query(Lector).filter(
        Lector.is_active.is_(True)
    ).order_by(Lector.id).all()

    if not active_lectors:
        raise HTTPException(
            status_code=400,
            detail="No active lectors."
        )

    submissions = db.query(AvailabilitySubmission).filter(
        AvailabilitySubmission.monthly_form_id == monthly_form_id
    ).all()

    submission_map = {s.lector_id: s for s in submissions}
    lector_by_id = {lector.id: lector for lector in active_lectors}

    submitters = [
        lector for lector in active_lectors
        if lector.id in submission_map
    ]

    non_submitters = [
        lector for lector in active_lectors
        if lector.id not in submission_map
    ]

    availability_cache = load_availability_cache(db, submissions)

    # Workload counters (all active lectors).

    assignment_counts = {lector.id: 0 for lector in active_lectors}

    responsibility_counts = {
        lector.id: {"Angelus": 0, "Reading": 0, "POF": 0}
        for lector in active_lectors
    }

    responsibility_order = {"Angelus": 1, "Reading": 2, "POF": 3}
    rotation_cursor = {"Angelus": 0, "Reading": 0, "POF": 0}

    lector_positions = {
        lector.id: index
        for index, lector in enumerate(active_lectors)
    }

    pool_size = len(active_lectors)

    passes = list(FILL_PASSES)

    if allow_unavailable:
        passes.append(UNAVAILABLE_PASS)

    protected_count = 0
    frozen_date_skipped_count = 0
    sunday_frozen_skipped_count = 0
    already_filled_count = 0
    swap_count = 0

    placed_ids = set()  # positions filled by THIS run (movable by repair)
    filled_in_pass = defaultdict(int)

    try:

        # Never migrate or delete legacy rows during a preview.
        migration_result = {
            "deleted_positions": 0,
            "special_text_entries_transferred": 0
        }

        if not preview_only:
            migration_result = migrate_frozen_sunday_assignments(
                db,
                monthly_form_id
            )

        days_in_month = calendar.monthrange(
            monthly_form.year,
            monthly_form.month
        )[1]

        month_start = date(monthly_form.year, monthly_form.month, 1)
        month_end = date(monthly_form.year, monthly_form.month, days_in_month)

        # Every lector's serving dates, including the last day of the
        # previous month and the first day of the next month, so the
        # rest-day rule works across month boundaries.

        schedule = defaultdict(dict)

        nearby_assignments = db.query(Assignment).filter(
            Assignment.lector_id.isnot(None),
            Assignment.assignment_date >= month_start - timedelta(days=1),
            Assignment.assignment_date <= month_end + timedelta(days=1)
        ).all()

        for item in nearby_assignments:

            schedule[item.lector_id][item.id] = item.assignment_date

            # Workload counts are for this month only.
            if (
                item.monthly_form_id != monthly_form_id
                or item.lector_id not in assignment_counts
            ):
                continue

            item_slot = mass_slot_map.get(item.mass_slot_id)

            if (
                item_slot is not None
                and is_frozen_sunday_slot(item, item_slot)
            ):
                continue

            assignment_counts[item.lector_id] += 1

            if item.responsibility in responsibility_counts[item.lector_id]:
                responsibility_counts[item.lector_id][item.responsibility] += 1

        # Load positions and sort chronologically.

        assignments = [
            assignment
            for assignment in db.query(Assignment).filter(
                Assignment.monthly_form_id == monthly_form_id
            ).all()
            if assignment.mass_slot_id in mass_slot_map
        ]

        assignments.sort(
            key=lambda item: (
                item.assignment_date,
                mass_slot_map[item.mass_slot_id].mass_time,
                responsibility_order.get(item.responsibility, 99),
                item.position_number
            )
        )

        # Collect the open, fillable positions.

        open_positions = []

        for assignment in assignments:

            mass_slot = mass_slot_map[assignment.mass_slot_id]

            if is_position_frozen(assignment, mass_slot, frozen_slots):
                frozen_date_skipped_count += 1

            elif is_frozen_sunday_slot(assignment, mass_slot):
                sunday_frozen_skipped_count += 1

            elif (
                mass_slot.is_manual_only
                or assignment.is_protected
                or assignment.is_manual
            ):
                protected_count += 1

            elif (
                assignment.lector_id is not None
                or assignment.special_text is not None
            ):
                already_filled_count += 1

            else:
                open_positions.append(assignment)

        position_by_id = {
            assignment.id: assignment
            for assignment in open_positions
        }

        # Even-share reference (informational only, NOT a limit):
        # every position this month divided by the submitting lectors.

        share_pool = submitters or active_lectors

        total_positions = len(open_positions) + sum(
            assignment_counts[lector.id] for lector in active_lectors
        )

        fair_share = max(1, math.ceil(total_positions / len(share_pool)))

        # ---------- helpers ----------

        def candidates_for(assignment, fill_pass, exclude=()):
            """Lectors passing this pass's soft rules, best candidate first."""

            _, ignored, include_non = fill_pass

            pool = (
                submitters + non_submitters
                if include_non
                else submitters
            )

            mass_slot = mass_slot_map[assignment.mass_slot_id]
            result = []

            for lector in pool:

                if lector.id in exclude:
                    continue

                submission = submission_map.get(lector.id)

                if submission is not None:

                    broken = broken_availability_rules(
                        submission,
                        assignment,
                        mass_slot,
                        availability_cache
                    )

                    if broken - ignored:
                        continue

                result.append(lector)

            responsibility = assignment.responsibility
            cursor = rotation_cursor.get(responsibility, 0)

            # Fair workload selection:
            # 1. Fewest total assignments.
            # 2. Fewest assignments of this responsibility.
            # 3. Best match to the lector's time preference.
            # 4. Rotating tie-break.
            result.sort(
                key=lambda lector: (
                    assignment_counts[lector.id],
                    responsibility_counts[lector.id].get(responsibility, 0),
                    preference_cost(lector.id, assignment),
                    (lector_positions[lector.id] - cursor) % pool_size
                )
            )

            return result

        def preference_cost(lector_id, assignment) -> int:
            """How many preferences this lector would break (non-submitter = 1)."""

            submission = submission_map.get(lector_id)

            if submission is None:
                return 1

            return len(
                broken_availability_rules(
                    submission,
                    assignment,
                    mass_slot_map[assignment.mass_slot_id],
                    availability_cache
                )
            )

        def place(assignment, lector):
            assignment.lector_id = lector.id
            assignment.is_manual = False
            assignment.is_protected = False

            schedule[lector.id][assignment.id] = assignment.assignment_date

            assignment_counts[lector.id] += 1

            responsibility_counts[lector.id][assignment.responsibility] = (
                responsibility_counts[lector.id].get(
                    assignment.responsibility, 0
                ) + 1
            )

            rotation_cursor[assignment.responsibility] = (
                lector_positions[lector.id] + 1
            ) % pool_size

            placed_ids.add(assignment.id)

        def unplace(assignment):
            lector_id = assignment.lector_id

            schedule[lector_id].pop(assignment.id, None)

            assignment_counts[lector_id] -= 1
            responsibility_counts[lector_id][assignment.responsibility] -= 1

            assignment.lector_id = None
            placed_ids.discard(assignment.id)

        # ---------- fill passes ----------

        for fill_pass in passes:

            for assignment in open_positions:

                if assignment.lector_id is not None:
                    continue

                for lector in candidates_for(assignment, fill_pass):

                    if not conflicting_ids(
                        schedule,
                        lector.id,
                        assignment.assignment_date
                    ):
                        place(assignment, lector)
                        filled_in_pass[fill_pass[0]] += 1
                        break

        # ---------- swap repair ----------
        # For a still-empty position, find a lector blocked by exactly
        # one assignment made in this run, give that assignment to
        # someone else, and use the freed lector here.

        most_relaxed = passes[-1]

        for assignment in open_positions:

            if assignment.lector_id is not None:
                continue

            for lector in candidates_for(assignment, most_relaxed):

                blocking = conflicting_ids(
                    schedule,
                    lector.id,
                    assignment.assignment_date
                )

                if len(blocking) != 1 or blocking[0] not in placed_ids:
                    continue

                blocked = position_by_id[blocking[0]]

                replacement = next(
                    (
                        candidate
                        for candidate in candidates_for(
                            blocked,
                            most_relaxed,
                            exclude={lector.id}
                        )
                        if not conflicting_ids(
                            schedule,
                            candidate.id,
                            blocked.assignment_date
                        )
                    ),
                    None
                )

                if replacement is None:
                    continue

                unplace(blocked)
                place(blocked, replacement)
                place(assignment, lector)

                swap_count += 1
                break

        # ---------- rebalance for fairness ----------
        # Move an assignment from a busier lector to a lector with at
        # least 2 fewer assignments, as long as the move does not break
        # MORE preferences than the current owner already does and the
        # hard rules hold. Every move lowers the spread, so this ends.

        rebalance_pass = (
            "rebalance",
            SOFT_RULES,
            True,
        )

        rebalance_moves = 0

        for _ in range(500):

            moved = False

            movable = sorted(
                (position_by_id[i] for i in placed_ids),
                key=lambda a: -assignment_counts[a.lector_id]
            )

            for assignment in movable:

                owner_id = assignment.lector_id
                owner_cost = preference_cost(owner_id, assignment)

                for candidate in candidates_for(
                    assignment,
                    rebalance_pass,
                    exclude={owner_id}
                ):
                    # Candidates are sorted by fewest assignments.
                    if (
                        assignment_counts[candidate.id]
                        >= assignment_counts[owner_id] - 1
                    ):
                        break

                    if preference_cost(candidate.id, assignment) > owner_cost:
                        continue

                    if conflicting_ids(
                        schedule,
                        candidate.id,
                        assignment.assignment_date
                    ):
                        continue

                    unplace(assignment)
                    place(assignment, candidate)
                    rebalance_moves += 1
                    moved = True
                    break

            if not moved:
                break

        # ---------- report ----------

        relaxed_assignments = []

        for assignment in open_positions:

            if assignment.id not in placed_ids:
                continue

            mass_slot = mass_slot_map[assignment.mass_slot_id]
            submission = submission_map.get(assignment.lector_id)

            if submission is None:
                notes = ["Did not submit availability this month"]
            else:
                notes = [
                    RULE_DESCRIPTIONS[rule]
                    for rule in sorted(
                        broken_availability_rules(
                            submission,
                            assignment,
                            mass_slot,
                            availability_cache
                        )
                    )
                ]

            if notes:
                lector = lector_by_id[assignment.lector_id]

                relaxed_assignments.append({
                    "assignment_id": assignment.id,
                    "date": assignment.assignment_date.isoformat(),
                    "mass_time": format_mass_time(mass_slot),
                    "responsibility": assignment.responsibility,
                    "lector_id": lector.id,
                    "lector_name": f"{lector.first_name} {lector.last_name}",
                    "preferences_not_met": notes
                })

        unfilled_positions = [
            {
                "assignment_id": assignment.id,
                "date": assignment.assignment_date.isoformat(),
                "mass_time": format_mass_time(
                    mass_slot_map[assignment.mass_slot_id]
                ),
                "responsibility": assignment.responsibility,
                "position_number": assignment.position_number
            }
            for assignment in open_positions
            if assignment.lector_id is None
        ]

        # Build the complete proposed schedule before ending the transaction.
        preview_assignments = [
            {
                "assignment_id": item.id,
                "date": item.assignment_date.isoformat(),
                "mass_time": format_mass_time(mass_slot_map[item.mass_slot_id]),
                "mass_type": mass_slot_map[item.mass_slot_id].mass_type,
                "responsibility": item.responsibility,
                "position_number": item.position_number,
                "lector_id": item.lector_id,
                "lector_name": (
                    f"{lector_by_id[item.lector_id].first_name} "
                    f"{lector_by_id[item.lector_id].last_name}"
                    if item.lector_id in lector_by_id else None
                ),
                "special_text": item.special_text,
                "is_frozen": is_position_frozen(
                    item, mass_slot_map[item.mass_slot_id], frozen_slots
                ),
                "is_sunday_frozen": is_frozen_sunday_slot(
                    item, mass_slot_map[item.mass_slot_id]
                )
            }
            for item in assignments
        ]

        if preview_only:
            db.rollback()
        else:
            db.commit()

    except Exception:
        db.rollback()
        raise

    distribution = {
        lector.id: {
            "lector_name": f"{lector.first_name} {lector.last_name}",
            "submitted_availability": lector.id in submission_map,
            "total_assignments": assignment_counts[lector.id],
            "above_even_share": assignment_counts[lector.id] > fair_share,
            "Angelus": responsibility_counts[lector.id]["Angelus"],
            "Reading": responsibility_counts[lector.id]["Reading"],
            "POF": responsibility_counts[lector.id]["POF"]
        }
        for lector in active_lectors
        if lector.id in submission_map or assignment_counts[lector.id] > 0
    }

    all_counts = [
        assignment_counts[lector.id]
        for lector in active_lectors
        if lector.id in submission_map or assignment_counts[lector.id] > 0
    ]

    if unfilled_positions:
        message = (
            f"{len(unfilled_positions)} positions could not be filled "
            "without breaking the one-Mass-per-day / rest-day rules."
        )
    else:
        message = "All open positions filled."

    return {
        "message": (
            "Read-only assignment preview generated."
            if preview_only else message
        ),
        "preview_only": preview_only,
        "preview_assignments": preview_assignments if preview_only else [],
        "monthly_form_id": monthly_form_id,
        "active_lectors": pool_size,
        "lectors_with_availability": len(submitters),
        "even_share_reference": fair_share,
        "fewest_assignments": min(all_counts, default=0),
        "most_assignments": max(all_counts, default=0),
        "allow_unavailable": allow_unavailable,
        "assignments_created": len(placed_ids),
        "filled_per_pass": dict(filled_in_pass),
        "repair_swaps": swap_count,
        "rebalance_moves": rebalance_moves,
        "frozen_date_positions_skipped": frozen_date_skipped_count,
        "sunday_frozen_slots_skipped": sunday_frozen_skipped_count,
        "frozen_positions_skipped": (
            frozen_date_skipped_count + sunday_frozen_skipped_count
        ),
        "protected_positions_skipped": protected_count,
        "already_filled_positions_skipped": already_filled_count,
        "positions_left_unfilled": len(unfilled_positions),
        "unfilled_positions": unfilled_positions,
        "assignments_with_relaxed_preferences": relaxed_assignments,
        "legacy_positions_deleted": migration_result["deleted_positions"],
        "special_text_entries_transferred": migration_result[
            "special_text_entries_transferred"
        ],
        "lector_distribution": distribution
    }


# --------------------------------------------------
# VIEW ALL ASSIGNMENTS FOR A MONTH
# --------------------------------------------------

@router.get("/{monthly_form_id}")
def get_assignments(
    monthly_form_id: int,
    db: Session = Depends(get_db)
):

    ensure_monthly_form_exists(db, monthly_form_id)

    results = db.query(
        Assignment,
        Lector,
        MassSlot
    ).outerjoin(
        Lector,
        Assignment.lector_id == Lector.id
    ).join(
        MassSlot,
        Assignment.mass_slot_id == MassSlot.id
    ).filter(
        Assignment.monthly_form_id == monthly_form_id
    ).order_by(
        Assignment.assignment_date,
        MassSlot.mass_time,
        Assignment.responsibility,
        Assignment.position_number
    ).all()

    return [
        {
            "id": assignment.id,
            "assignment_date": assignment.assignment_date,
            "mass_slot_id": assignment.mass_slot_id,
            "mass_time": format_mass_time(mass_slot),
            "mass_type": mass_slot.mass_type,
            "responsibility": assignment.responsibility,
            "position_number": assignment.position_number,
            "lector_id": assignment.lector_id,
            "special_text": assignment.special_text,
            "lector_name": (
                f"{lector.first_name} {lector.last_name}"
                if lector else None
            ),
            "is_manual": assignment.is_manual,
            "is_protected": assignment.is_protected,
            "is_sunday_frozen": is_frozen_sunday_slot(
                assignment,
                mass_slot
            )
        }
        for assignment, lector, mass_slot in results
    ]


# --------------------------------------------------
# MANUALLY ASSIGN OR REPLACE A LECTOR
# --------------------------------------------------

@router.patch("/{assignment_id}/manual")
def manually_assign_lector(
    assignment_id: int,
    assignment_data: ManualAssignmentUpdate,
    db: Session = Depends(get_db)
):

    assignment = db.query(Assignment).filter(
        Assignment.id == assignment_id
    ).first()

    if not assignment:
        raise HTTPException(
            status_code=404,
            detail="Assignment position not found."
        )

    ensure_monthly_form_exists(db, assignment.monthly_form_id)

    # Special Sunday Masses cannot have lector assignments.

    mass_slot = db.query(MassSlot).filter(
        MassSlot.id == assignment.mass_slot_id,
        MassSlot.monthly_form_id == assignment.monthly_form_id
    ).first()

    if mass_slot and is_frozen_sunday_slot(assignment, mass_slot):
        raise HTTPException(
            status_code=409,
            detail=(
                "Sunday 7:30 AM and 9:45 AM are special Masses "
                "and cannot have lector assignments."
            )
        )

    lector = db.query(Lector).filter(
        Lector.id == assignment_data.lector_id,
        Lector.is_active.is_(True)
    ).first()

    if not lector:
        raise HTTPException(
            status_code=404,
            detail="Active lector not found."
        )

    # Hard rules cannot be overridden.

    conflict = find_lector_assignment_conflict(db, lector.id, assignment)

    if conflict:

        if conflict.assignment_date == assignment.assignment_date:
            message = (
                "This lector is already assigned to another "
                "Mass on this date. A lector can serve at only "
                "one Mass per day."
            )
        else:
            message = (
                "This lector has an assignment on an adjacent "
                "calendar day. At least one full calendar day "
                "of rest is required between assignments."
            )

        raise HTTPException(
            status_code=409,
            detail={
                "message": message,
                "conflicting_assignment_id": conflict.id,
                "conflicting_date": conflict.assignment_date.isoformat(),
                "requires_confirmation": False,
                "can_override": False
            }
        )

    # Availability rules can be overridden manually.

    warnings = []

    submission = db.query(AvailabilitySubmission).filter(
        AvailabilitySubmission.lector_id == lector.id,
        AvailabilitySubmission.monthly_form_id == assignment.monthly_form_id
    ).first()

    if not submission:
        warnings.append(
            "This lector has not submitted availability for this month."
        )

    elif mass_slot:
        warnings = get_availability_warnings(
            db,
            submission,
            assignment,
            mass_slot
        )

    if warnings and not assignment_data.override_availability:
        raise HTTPException(
            status_code=409,
            detail={
                "message": (
                    "Availability warning. "
                    "Tick the override box to confirm."
                ),
                "warnings": warnings,
                "requires_confirmation": True
            }
        )

    # Save manual assignment and protect it.

    assignment.lector_id = lector.id
    assignment.special_text = None
    assignment.is_manual = True
    assignment.is_protected = True

    try:
        db.commit()
        db.refresh(assignment)

    except Exception:
        db.rollback()
        raise

    return {
        "message": "Lector assigned manually and protected successfully.",
        "assignment_id": assignment.id,
        "lector_id": assignment.lector_id,
        "is_manual": assignment.is_manual,
        "is_protected": assignment.is_protected,
        "warnings_overridden": (
            warnings if assignment_data.override_availability else []
        )
    }


# --------------------------------------------------
# DELETE ONE ASSIGNMENT POSITION FROM THE CALENDAR
# --------------------------------------------------

@router.delete("/{assignment_id}/manual")
def clear_manual_assignment(
    assignment_id: int,
    db: Session = Depends(get_db)
):

    assignment = db.query(Assignment).filter(
        Assignment.id == assignment_id
    ).first()

    if not assignment:
        raise HTTPException(
            status_code=404,
            detail="Assignment position not found."
        )

    ensure_monthly_form_exists(db, assignment.monthly_form_id)

    try:
        db.delete(assignment)
        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "message": "Assignment position removed from the calendar.",
        "assignment_id": assignment_id,
        "deleted": True
    }


# --------------------------------------------------
# UPDATE SPECIAL TEXT
# --------------------------------------------------

@router.patch("/{assignment_id}/special-text")
def update_special_text(
    assignment_id: int,
    data: SpecialTextUpdate,
    db: Session = Depends(get_db)
):

    assignment = db.query(Assignment).filter(
        Assignment.id == assignment_id
    ).first()

    if not assignment:
        raise HTTPException(
            status_code=404,
            detail="Assignment position not found."
        )

    ensure_monthly_form_exists(db, assignment.monthly_form_id)

    mass_slot = db.query(MassSlot).filter(
        MassSlot.id == assignment.mass_slot_id,
        MassSlot.monthly_form_id == assignment.monthly_form_id
    ).first()

    if not mass_slot:
        raise HTTPException(
            status_code=404,
            detail="Mass slot not found."
        )

    # Sunday special notes must use SundaySlotNote instead.

    if is_frozen_sunday_slot(assignment, mass_slot):
        raise HTTPException(
            status_code=409,
            detail=(
                "Sunday 7:30 AM and 9:45 AM notes must be "
                "edited through the Sunday slot notes endpoint."
            )
        )

    # Trim whitespace. Empty text means clear this position.

    special_text = (
        data.special_text.strip()
        if data.special_text
        else None
    ) or None

    if special_text and len(special_text) > 100:
        raise HTTPException(
            status_code=422,
            detail="Special text cannot exceed 100 characters."
        )

    try:

        # Special text replaces any lector in this position.

        assignment.special_text = special_text
        assignment.lector_id = None
        assignment.is_manual = special_text is not None

        # Protect positions with special text and manual-only Mass slots.

        assignment.is_protected = (
            special_text is not None
            or mass_slot.is_manual_only
        )

        db.commit()
        db.refresh(assignment)

    except Exception:
        db.rollback()
        raise

    return {
        "message": (
            "Special text saved successfully."
            if special_text
            else "Special text cleared successfully."
        ),
        "assignment_id": assignment.id,
        "special_text": assignment.special_text,
        "lector_id": assignment.lector_id,
        "is_manual": assignment.is_manual,
        "is_protected": assignment.is_protected,
        "is_sunday_frozen": False
    }
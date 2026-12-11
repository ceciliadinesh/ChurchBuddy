
const VALID_DAY_TYPES = [
    "weekdays",
    "weekends",
    "all_days",
    "specific_days"
];

const VALID_MASS_PREFERENCES = [
    "Morning",
    "Evening",
    "Both"
];

const VALID_RESPONSIBILITIES = [
    "Angelus",
    "Reading",
    "POF"
];

function isValidSelectedMonthDate(value, month, year) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");

    if (!match) {
        return false;
    }

    const dateYear = Number(match[1]);
    const dateMonth = Number(match[2]);
    const dateDay = Number(match[3]);

    const date = new Date(Date.UTC(
        dateYear,
        dateMonth - 1,
        dateDay
    ));

    return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === dateDay
    );
}

function createAvailabilitySubmissionPreview(
    results,
    { monthlyFormId, month, year } = {}
) {
    if (!Array.isArray(results)) {
        throw new Error("Parser results must be an array.");
    }

    if (!Number.isInteger(monthlyFormId) || monthlyFormId <= 0) {
        throw new Error("A valid monthly form ID is required.");
    }

    if (
        !Number.isInteger(month) ||
        month < 1 ||
        month > 12 ||
        !Number.isInteger(year) ||
        year < 2000 ||
        year > 2100
    ) {
        throw new Error("A valid monthly form month and year are required.");
    }

    return results.map(item => {
        // Preserve every warning from the original parser.
        const warnings = Array.isArray(item.warnings)
            ? [...item.warnings]
            : [];

        const detail = item.additional_requests || "";

        const hasMorning = /\b7\s*am\b/i.test(detail);
        const hasEvening = /\b6\s*pm\b/i.test(detail);

        let massPreference = item.mass_preference;

        // Both means no morning/evening restriction.
        if (!massPreference && hasMorning && hasEvening) {
            massPreference = "Both";
        }

        if (
            !massPreference ||
            !VALID_MASS_PREFERENCES.includes(massPreference)
        ) {
            warnings.push(
                "A valid Mass preference must be confirmed."
            );
        }

        const dayAvailability = item.day_availability;

        const availableDays = Array.isArray(item.available_days)
            ? item.available_days
            : [];

        if (!VALID_DAY_TYPES.includes(dayAvailability)) {
            warnings.push(
                "Day availability must be confirmed."
            );
        } else if (
            dayAvailability === "specific_days" &&
            availableDays.length === 0
        ) {
            warnings.push(
                "At least one specific available day is required."
            );
        } else if (
            dayAvailability !== "specific_days" &&
            availableDays.length > 0
        ) {
            warnings.push(
                "Specific days must be cleared for this availability type."
            );
        }

        let responsibilities = (
            Array.isArray(item.responsibilities)
                ? item.responsibilities
                : []
        ).filter(value =>
            VALID_RESPONSIBILITIES.includes(value)
        );

        // Apply the same default at the submission-preview boundary so
        // records created by other parser paths receive the same rule.
        const responsibilitiesDefaulted = responsibilities.length === 0;
        if (responsibilitiesDefaulted) {
            responsibilities = [...VALID_RESPONSIBILITIES];
        }

        const unavailableDates = Array.isArray(item.unavailable_dates)
            ? item.unavailable_dates
            : [];

        for (const unavailable of unavailableDates) {
            const startValue = unavailable.start_date;
            const endValue = unavailable.end_date;

            const validStart = isValidSelectedMonthDate(
                startValue,
                month,
                year
            );

            const validEnd = isValidSelectedMonthDate(
                endValue,
                month,
                year
            );

            if (!validStart) {
                warnings.push(
                    `Invalid unavailable start date: ${startValue || "(missing)"}.`
                );
            }

            if (!validEnd) {
                warnings.push(
                    `Invalid unavailable end date: ${endValue || "(missing)"}.`
                );
            }

            if (
                validStart &&
                validEnd &&
                startValue > endValue
            ) {
                warnings.push(
                    `Unavailable date range ends before it starts: ${startValue} to ${endValue}.`
                );
            }
        }

        if (
            !Number.isInteger(item.lector_id) ||
            item.lector_id <= 0
        ) {
            warnings.push(
                "An active lector match is required."
            );
        }

        const submissionPayload = {
            lector_id: item.lector_id,
            monthly_form_id: monthlyFormId,
            day_availability: dayAvailability,
            mass_preference: massPreference,
            available_days: availableDays,
            responsibilities,
            unavailable_dates: unavailableDates,
            additional_requests: item.additional_requests || null
        };

        const uniqueWarnings = [...new Set(warnings)];

        const fieldsValid =
            Number.isInteger(submissionPayload.lector_id) &&
            submissionPayload.lector_id > 0 &&
            VALID_DAY_TYPES.includes(dayAvailability) &&
            VALID_MASS_PREFERENCES.includes(massPreference) &&
            responsibilities.length > 0 &&
            (
                dayAvailability === "specific_days"
                    ? availableDays.length > 0
                    : availableDays.length === 0
            ) &&
            unavailableDates.every(unavailable =>
                isValidSelectedMonthDate(
                    unavailable.start_date,
                    month,
                    year
                ) &&
                isValidSelectedMonthDate(
                    unavailable.end_date,
                    month,
                    year
                ) &&
                unavailable.start_date <= unavailable.end_date
            );

        return {
            source_number: item.source_number,
            source_name: item.source_name,
            matched_name: item.matched_name,
            responsibilities_defaulted: responsibilitiesDefaulted,

            submission_payload: submissionPayload,

            ready_for_submission:
                fieldsValid && uniqueWarnings.length === 0,

            requires_manual_review:
                uniqueWarnings.length > 0,

            warnings: uniqueWarnings
        };
    });
}

module.exports = {
    createAvailabilitySubmissionPreview
};
const {
    monthNames,
    weekdayNames,
    capitalize,
    isoDate,
    prettyDate,
    todayParts
} = require("../utils/date");

const {
    normalizeName,
    fullNameOf
} = require("../utils/text");

function buildPhoneReply(lector) {
    const fullName = fullNameOf(lector);

    if (!lector.phone) {
        return `I couldn't find a saved phone number for ${fullName}.`;
    }

    return `${fullName}'s registered phone number is ${lector.phone}.`;
}

function buildDuplicateNamesReply(lectors) {
    const groups = {};

    for (const lector of lectors) {
        const firstName = normalizeName(lector.first_name);

        if (!firstName) continue;

        if (!groups[firstName]) groups[firstName] = [];
        groups[firstName].push(fullNameOf(lector));
    }

    const duplicates = Object.values(groups).filter(group => group.length > 1);

    if (!duplicates.length) {
        return "There are no duplicate first names in the current lector list.";
    }

    return "I found these duplicate first names:\n\n" +
        duplicates.map(group => `• ${group.join(", ")}`).join("\n");
}

function buildFormStatusReply(form) {
    const open =
        form.is_open ??
        form.isOpen ??
        (form.status ? String(form.status).toLowerCase() === "open" : undefined);

    const deadline = form.closes_at || form.deadline || form.close_date;

    const status = open === undefined
        ? "I couldn't tell whether it is open or closed."
        : open ? "It is currently open." : "It is currently closed.";

    const deadlineText = deadline
        ? ` It is set to close on ${String(deadline).slice(0, 10)}.`
        : "";

    return `${form.title}: ${status}${deadlineText}`;
}

// Any saved field that holds a web link (public Google Form link, etc.)
function findFormLinks(form) {
    return Object.entries(form)
        .filter(([, value]) => typeof value === "string" && /^https?:\/\//i.test(value.trim()))
        .map(([key, value]) => ({
            label: capitalize(key.replace(/_/g, " ")),
            url: value.trim()
        }));
}

function buildFormInfoReply(form) {
    const links = findFormLinks(form);

    const linkText = links.length
        ? links.map((link, index) => `${index + 1}. ${link.label}: ${link.url}`).join("\n")
        : "1. I couldn't find a saved link for this form in ChurchBuddy.";

    return `${buildFormStatusReply(form)}\n\n${linkText}`;
}

// ====================================================================
// AVAILABILITY
// ====================================================================

function getLectorsAvailableOnDate(date, availability, lectors) {
    const requestedDate = new Date(Date.UTC(date.year, date.month - 1, date.day));
    const weekday = capitalize(weekdayNames[requestedDate.getUTCDay()]);
    const isWeekend = weekday === "Saturday" || weekday === "Sunday";
    const dateString = isoDate(date.year, date.month, date.day);

    const eligible = [];

    for (const record of availability) {
        const dayType = String(record.day_availability || "").toLowerCase();

        let dayMatches = false;

        if (dayType === "all_days") {
            dayMatches = true;
        } else if (dayType === "weekdays") {
            dayMatches = !isWeekend;
        } else if (dayType === "weekends") {
            dayMatches = isWeekend;
        } else if (dayType === "specific_days") {
            dayMatches = (record.available_days || []).some(
                day => String(day).toLowerCase() === weekday.toLowerCase()
            );
        }

        if (!dayMatches) continue;

        const isUnavailable = (record.unavailable_dates || []).some(item => {
            const start = String(item.start_date || "").slice(0, 10);
            const end = String(item.end_date || "").slice(0, 10);
            return dateString >= start && dateString <= end;
        });

        if (isUnavailable) continue;

        const lector = lectors.find(person => Number(person.id) === Number(record.lector_id));

        if (!lector) continue;

        eligible.push({
            lectorId: lector.id,
            name: fullNameOf(lector),
            preferredTiming: record.mass_preference || "Not specified",
            responsibilities: record.responsibilities || []
        });
    }

    return { weekday, lectors: eligible };
}

function buildAvailabilityReply(lector, records, formTitle) {
    const fullName = fullNameOf(lector);

    if (!records.length) {
        return `I couldn't find an availability submission for ${fullName} in ${formTitle}.`;
    }

    const paragraphs = records.map(record => {
        const days = record.day_availability || "unspecified days";

        const specificDays = record.available_days?.length
            ? ` Their selected specific days are ${record.available_days.join(", ")}.`
            : "";

        const preference = record.mass_preference || "not specified";

        const responsibilities = record.responsibilities?.length
            ? record.responsibilities.join(", ")
            : "not specified";

        const unavailableDates = record.unavailable_dates?.length
            ? " They have listed these unavailable dates: " +
              record.unavailable_dates.map(item =>
                  `${String(item.start_date).slice(0, 10)} to ${String(item.end_date).slice(0, 10)}${item.reason ? ` (${item.reason})` : ""}`
              ).join("; ") + "."
            : " They have not listed any unavailable dates.";

        const requests = record.additional_requests
            ? ` Additional requests: ${record.additional_requests}.`
            : "";

        return `They are available on ${days}.${specificDays} Their preferred Mass timing is ${preference}. They are willing to serve in ${responsibilities}.${unavailableDates}${requests}`;
    });

    return `${fullName} has submitted their availability for ${formTitle}. ${paragraphs.join(" ")} This is their submitted availability, not their final Mass assignment schedule.`;
}

function buildNotSubmittedReply(activeLectors, availability, formTitle) {
    const submitted = new Set(availability.map(record => Number(record.lector_id)));
    const missing = activeLectors.filter(lector => !submitted.has(Number(lector.id)));

    if (!missing.length) {
        return `All ${activeLectors.length} active lectors have submitted availability for ${formTitle}.`;
    }

    return `${missing.length} of ${activeLectors.length} active lectors have not submitted availability for ${formTitle}:\n\n` +
        missing.map((lector, index) => `${index + 1}. ${fullNameOf(lector)}`).join("\n");
}

// ====================================================================
// ASSIGNMENTS
// ====================================================================

function buildAssignmentReply(lector, assignments, formTitle) {
    const fullName = fullNameOf(lector);

    const records = assignments
        .filter(item => Number(item.lector_id) === Number(lector.id))
        .sort((a, b) =>
            String(a.assignment_date).localeCompare(String(b.assignment_date)) ||
            String(a.mass_time).localeCompare(String(b.mass_time))
        );

    if (!records.length) {
        return `${fullName} has no assigned Masses in ${formTitle}.`;
    }

    const details = records.map((item, index) => {
        const [year, month, day] = String(item.assignment_date).split("-");
        const date = `${Number(day)} ${capitalize(monthNames[Number(month) - 1])} ${year}`;
        return `${index + 1}. ${date} - ${item.mass_time} - ${item.responsibility}`;
    });

    return `${fullName} is assigned to ${records.length} Masses in ${formTitle}:\n\n${details.join("\n")}`;
}

function buildNextAssignmentReply(lector, assignments, formTitle) {
    const fullName = fullNameOf(lector);
    const today = todayParts();
    const todayString = isoDate(today.year, today.month, today.day);

    const upcoming = assignments
        .filter(item =>
            Number(item.lector_id) === Number(lector.id) &&
            String(item.assignment_date) >= todayString
        )
        .sort((a, b) =>
            String(a.assignment_date).localeCompare(String(b.assignment_date)) ||
            String(a.mass_time).localeCompare(String(b.mass_time))
        );

    if (!upcoming.length) {
        return `${fullName} has no upcoming assignments left in ${formTitle}.`;
    }

    const next = upcoming[0];
    const [year, month, day] = String(next.assignment_date).split("-");

    return `${fullName}'s next assignment in ${formTitle} is on ${Number(day)} ${capitalize(monthNames[Number(month) - 1])} ${year} at ${next.mass_time} (${next.responsibility}).`;
}

function buildResponsibilityCountReply(lector, assignments, formTitle, requestedResponsibility = null) {
    const fullName = fullNameOf(lector);

    const records = assignments.filter(item =>
        Number(item.lector_id) === Number(lector.id)
    );

    const counts = {
        Reading: 0,
        FirstReading: 0,
        SecondReading: 0,
        Angelus: 0,
        POF: 0
    };

    for (const item of records) {
        const responsibility = normalizeName(item.responsibility);
        const position = Number(item.position_number);

        if (responsibility.includes("reading")) {
            counts.Reading++;

            if (
                responsibility === "first reading" ||
                (responsibility === "reading" && position === 1)
            ) {
                counts.FirstReading++;
            }

            if (
                responsibility === "second reading" ||
                (responsibility === "reading" && position === 2)
            ) {
                counts.SecondReading++;
            }
        }

        if (responsibility.includes("angelus")) counts.Angelus++;
        if (responsibility === "pof" || responsibility.includes("prayer of the faithful")) {
            counts.POF++;
        }
    }

    const requested = normalizeName(requestedResponsibility || "");

    if (requested) {
        let label;
        let count;

        if (requested.includes("angelus")) {
            label = "Angelus";
            count = counts.Angelus;
        } else if (
            requested === "pof" ||
            requested.includes("prayer of the faithful")
        ) {
            label = "Prayer of the Faithful (POF)";
            count = counts.POF;
        } else if (requested.includes("first reading")) {
            label = "First Reading";
            count = counts.FirstReading;
        } else if (requested.includes("second reading")) {
            label = "Second Reading";
            count = counts.SecondReading;
        } else if (requested.includes("reading")) {
            label = "Reading";
            count = counts.Reading;
        } else {
            return `${fullName} has ${records.length} total assignments for ${formTitle}.`;
        }

        return `${fullName} has ${count} ${label} assignment${count === 1 ? "" : "s"} for ${formTitle}.`;
    }

    return `${fullName}'s assignments for ${formTitle}:\n\n` +
        `Total assignments: ${records.length}\n` +
        `Reading: ${counts.Reading}\n` +
        `Angelus: ${counts.Angelus}\n` +
        `POF: ${counts.POF}`;
}

function buildDailyAssignmentReply(date, assignments, lectors, onlyLector = null, requestedResponsibility = null) {
    const dateString = isoDate(date.year, date.month, date.day);
    const requested = String(requestedResponsibility || "").trim().toLowerCase();

    const dailyAssignments = assignments
        .filter(item => item.assignment_date === dateString)
        .filter(item => !onlyLector || Number(item.lector_id) === Number(onlyLector.id))
        .filter(item => {
            const responsibility = String(item.responsibility || "").trim().toLowerCase();
            const position = Number(item.position_number);

            if (requested === "first reading") {
                return responsibility === "first reading" ||
                    (responsibility === "reading" && position === 1);
            }

            if (requested === "second reading") {
                return responsibility === "second reading" ||
                    (responsibility === "reading" && position === 2);
            }

            return !requested || responsibility === requested;
        })
        .sort((a, b) => String(a.mass_time).localeCompare(String(b.mass_time)));

    if (!dailyAssignments.length) {
        const detail = requestedResponsibility
            ? `${requestedResponsibility} assignments`
            : "assignments";

        return onlyLector
            ? `${fullNameOf(onlyLector)} has no ${detail} on ${prettyDate(date)}.`
            : `I couldn't find any ${detail} for ${prettyDate(date)}.`;
    }

    const rows = dailyAssignments.map(item => {
        const lector = lectors.find(person => Number(person.id) === Number(item.lector_id));
        const lectorName = lector ? fullNameOf(lector) : "Lector name not found";
        return `| ${item.mass_time} | ${lectorName} | ${item.responsibility} |`;
    });

    return `Assignments for ${prettyDate(date)}:\n\n` +
        `| Mass time | Lector | Responsibility |\n` +
        `|---|---|---|\n` +
        rows.join("\n");
}

function buildWorkloadReply(activeLectors, assignments, formTitle) {
    const counts = new Map(activeLectors.map(lector => [Number(lector.id), 0]));

    for (const item of assignments) {
        const id = Number(item.lector_id);
        if (counts.has(id)) counts.set(id, counts.get(id) + 1);
    }

    const rows = activeLectors
        .map(lector => ({ name: fullNameOf(lector), count: counts.get(Number(lector.id)) }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    if (!rows.length) return "There are no active lectors.";

    return `Assignments per active lector in ${formTitle}:\n\n` +
        `| Lector | Assignments |\n|---|---|\n` +
        rows.map(row => `| ${row.name} | ${row.count} |`).join("\n") +
        `\n\nMost: ${rows[0].name} (${rows[0].count}). Fewest: ${rows[rows.length - 1].name} (${rows[rows.length - 1].count}).`;
}

// ====================================================================
// EXPORT REQUESTS AND REFUSAL OF CHANGES
// ====================================================================


module.exports = {
    buildPhoneReply,
    buildDuplicateNamesReply,
    buildFormStatusReply,
    findFormLinks,
    buildFormInfoReply,
    getLectorsAvailableOnDate,
    buildAvailabilityReply,
    buildNotSubmittedReply,
    buildAssignmentReply,
    buildNextAssignmentReply,
    buildResponsibilityCountReply,
    buildDailyAssignmentReply,
    buildWorkloadReply
};

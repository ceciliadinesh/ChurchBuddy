const { normalizeName, isActive } = require("../utils/text");

const DAYS = [
    "Monday", "Tuesday", "Wednesday", "Thursday",
    "Friday", "Saturday", "Sunday"
];

const MONTHS = {
    january: 1, february: 2, march: 3, april: 4,
    may: 5, june: 6, july: 7, august: 8,
    september: 9, october: 10, november: 11, december: 12
};

function splitNameAndDetails(value) {
    const markers = [
        /\b(?:7\s*am|6\s*pm)\b/i,
        /\bmass\b/i,
        /\bangelus\b/i,
        /\breading\b/i,
        /\bpof\b/i,
        /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b/i,
        /\bnot\s+available\b/i,
        /\bavailable\b/i
    ];

    let firstIndex = -1;

    for (const marker of markers) {
        const match = marker.exec(value);

        if (match && (firstIndex === -1 || match.index < firstIndex)) {
            firstIndex = match.index;
        }
    }

    if (firstIndex === -1) {
        return { name: value.trim(), detail: "" };
    }

    return {
        name: value.slice(0, firstIndex).trim().replace(/[.,;:/-]+$/, ""),
        detail: value.slice(firstIndex).trim()
    };
}

function parseDays(text) {
    let value = text.toLowerCase()
        .replace(/\bexcept\s+(?:on\s+)?(?:mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?)\b/gi, "")
        .replace(/\bone\s+saturday\b[^,;]*/gi, "");

    if (/monday\s+to\s+sunday/.test(value)) {
        return { day_availability: "all_days", available_days: [] };
    }

   if (
    /\bweekdays?\b/.test(value) ||
    (
        /monday\s+to\s+friday/.test(value) &&
        !/saturday|sunday/.test(value)
    )
) {
    return { day_availability: "weekdays", available_days: [] };
}

    const found = new Set();

    if (/\bweekends?\b/.test(value)) {
        found.add("Saturday");
        found.add("Sunday");
    }

    const dayPattern = DAYS.join("|");

    const rangePattern = new RegExp(
        `\\b(${dayPattern})\\s*(?:to|-)\\s*(${dayPattern})\\b`,
        "gi"
    );

    for (const match of value.matchAll(rangePattern)) {
        const first = DAYS.findIndex(
            d => d.toLowerCase() === match[1].toLowerCase()
        );

        const last = DAYS.findIndex(
            d => d.toLowerCase() === match[2].toLowerCase()
        );

        if (first <= last) {
            for (let i = first; i <= last; i++) {
                found.add(DAYS[i]);
            }
        }
    }

    for (const day of DAYS) {
        if (new RegExp(`\\b${day.toLowerCase()}s?\\b`, "i").test(value)) {
            found.add(day);
        }
    }

    if (found.size) {
        return {
            day_availability: "specific_days",
            available_days: DAYS.filter(day => found.has(day))
        };
    }

    return {
        day_availability: null,
        available_days: [],
        warning: "Availability days could not be interpreted."
    };
}

function parseTiming(text) {
    const value = text.toLowerCase();

    const hasMorning = /\b7\s*am\b/.test(value);
    const hasEvening = /\b6\s*pm\b/.test(value);

    if (hasMorning && hasEvening) {
        return {
            mass_preference: null,
            warning: "Both 7 am and 6 pm appear; confirm which days each timing applies to."
        };
    }

    if (hasMorning) {
        return { mass_preference: "Morning" };
    }

    if (hasEvening) {
        return { mass_preference: "Evening" };
    }

    return {
        mass_preference: null,
        warning: "Mass timing needs confirmation."
    };
}

function parseResponsibilities(text) {
    const responsibilities = [];

    if (/\bangelus\b/i.test(text)) {
        responsibilities.push("Angelus");
    }

    if (/\breading\b/i.test(text)) {
        responsibilities.push("Reading");
    }

    if (/\bpof\b/i.test(text)) {
        responsibilities.push("POF");
    }

    return responsibilities;
}

function makeISODate(year, month, day) {
    const candidate = new Date(Date.UTC(year, month - 1, day));

    if (
        candidate.getUTCFullYear() !== year ||
        candidate.getUTCMonth() !== month - 1 ||
        candidate.getUTCDate() !== day
    ) {
        return null;
    }

    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseUnavailableDates(text, year) {
    const dates = [];
    const seen = new Set();

    function addDate(day, month, dateYear = year) {
        const iso = makeISODate(dateYear, month, day);

        if (!iso || seen.has(iso)) return;

        seen.add(iso);

        dates.push({
            start_date: iso,
            end_date: iso,
            reason: "Not available (from image)"
        });
    }

    const numericPattern =
        /\b(?:not available|unavailable)\s+(?:on\s+)?(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})?\b/gi;

    for (const match of text.matchAll(numericPattern)) {
        addDate(
            Number(match[1]),
            Number(match[2]),
            match[3] ? Number(match[3]) : year
        );
    }

    const writtenPattern =
        /\b(?:not available|unavailable)\s+(?:on\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)\b/gi;

    for (const match of text.matchAll(writtenPattern)) {
        addDate(
            Number(match[1]),
            MONTHS[match[2].toLowerCase()]
        );
    }

    return dates;
}

function findConditionalAvailability(text) {
    const value = text.toLowerCase();
    const notes = [];

    if (
        /\bfrom\s+(?:december|january|february|march|april|may|june|july|august|september|october|november)\b/.test(value) ||
        /\bfrom\s+\d{1,2}\b/.test(value)
    ) {
        notes.push("Availability has a start-date condition.");
    }

    if (/\bafter\s+/.test(value)) {
        notes.push("Availability changes after a stated date.");
    }

    if (/\bexcept\b/.test(value)) {
        notes.push("Availability contains an exception.");
    }

    if (/\bone\s+saturday\b|\bonce\b/.test(value)) {
        notes.push("Availability includes a one-time or limited occurrence.");
    }

    return notes;
}

function matchLector(name, lectors) {
    const normalized = normalizeName(name);

    const matches = lectors.filter(lector =>
        isActive(lector) &&
        normalizeName(`${lector.first_name} ${lector.last_name}`) === normalized
    );

    if (matches.length === 1) {
        return {
            lector_id: matches[0].id,
            matchedName: `${matches[0].first_name} ${matches[0].last_name}`
        };
    }

    return {
        lector_id: null,
        warning: matches.length > 1
            ? "Multiple exact lector matches found."
            : "No exact active lector match found."
    };
}

function parseAvailabilityImageText(text, { lectors = [], year } = {}) {
    if (typeof text !== "string" || !text.trim()) {
        throw new Error("OCR text is required.");
    }

    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        throw new Error("A valid monthly-form year is required.");
    }

    // OCR can occasionally join two numbered entries onto one line
    // (for example, "Monday to Sunday19. Pramila Pinto 6 pm").
    // Split those boundaries before parsing the numbered list.
    const normalizedText = text.replace(
        /([^\n])\s+(\d{1,2})[.)]\s+(?=[A-Z])/g,
        "$1\n$2. "
    );

    const lines = normalizedText
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);

    const entries = [];
    let current = null;

    for (const line of lines) {
        const numbered = line.match(/^(\d{1,2})[.)]\s*(.+)$/);

        if (numbered) {
            if (current) entries.push(current);

            const split = splitNameAndDetails(numbered[2]);

            current = {
                source_number: Number(numbered[1]),
                source_name: split.name,
                detail_lines: split.detail ? [split.detail] : []
            };
        } else if (
            current &&
            !/^lectors?\s+availability/i.test(line)
        ) {
            current.detail_lines.push(line);
        }
    }

    if (current) entries.push(current);

    return entries.map(entry => {
        const detail = entry.detail_lines
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();

        const identity = matchLector(entry.source_name, lectors);

        const changesMidMonth =
            /\bafter\s+(?:december|january|february|march|april|may|june|july|august|september|october|november|\d{1,2})\b/i.test(detail) ||
            /\bfrom\s+(?:december|january|february|march|april|may|june|july|august|september|october|november)\s+\d{1,2}\b/i.test(detail) ||
            /\bfrom\s+\d{1,2}\s+(?:december|january|february|march|april|may|june|july|august|september|october|november)\b/i.test(detail);

        const days = changesMidMonth
            ? {
                day_availability: null,
                available_days: [],
                warning: "Availability changes during the month and cannot be represented as one weekly pattern."
            }
            : parseDays(detail);

        const timing = parseTiming(detail);
        let responsibilities = parseResponsibilities(detail);
        const responsibilitiesDefaulted = responsibilities.length === 0;

        // If no duty restriction is stated, allow every supported duty on
        // the lector's available days/times. Explicit duties (including
        // "Angelus only") remain unchanged.
        if (responsibilitiesDefaulted) {
            responsibilities = ["Angelus", "Reading", "POF"];
        }

        const conditionalWarnings = findConditionalAvailability(detail);

        const warnings = [
            identity.warning,
            days.warning,
            timing.warning,
            ...conditionalWarnings
        ].filter(Boolean);

        return {
            source_number: entry.source_number,
            source_name: entry.source_name,
            lector_id: identity.lector_id,
            matched_name: identity.matchedName || null,
            day_availability: days.day_availability,
            available_days: days.available_days,
            mass_preference: timing.mass_preference,
            responsibilities,
            responsibilities_defaulted: responsibilitiesDefaulted,
            unavailable_dates: parseUnavailableDates(detail, year),
            additional_requests: detail || null,
            requires_manual_review: warnings.length > 0,
            warnings
        };
    });
}

module.exports = { parseAvailabilityImageText };
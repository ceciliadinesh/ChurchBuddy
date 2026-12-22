const { parseAvailabilityImageText } = require("./availability-image-parser");
const SUPPORTED_SPECIAL_TIMES = new Set([
    "07:00",
    "07:30",
    "09:45",
    "18:00"
]);

const MONTHS = {
    january: 1, february: 2, march: 3, april: 4,
    may: 5, june: 6, july: 7, august: 8,
    september: 9, october: 10, november: 11, december: 12
};

function detectMonthYear(text, fallbackMonth, fallbackYear) {
    const match = text.match(
        /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(20\d{2})\b/i
    );

    if (match) {
        return {
            month: MONTHS[match[1].toLowerCase()],
            year: Number(match[2])
        };
    }

    return { month: fallbackMonth, year: fallbackYear };
}

function splitSections(text) {
    const lines = text.split(/\r?\n/);
    const specialLines = [];
    const lectorLines = [];
    let section = "unknown";

    for (const line of lines) {
        const value = line.trim();
        if (!value) continue;

        
if (/special\s+(?:masses|services|sessions)|community\s+services/i.test(value)) {           
 section = "special";
            continue;
        }

        if (/lectors?\s+availability|availability\s+(?:of\s+)?lectors?/i.test(value)) {
            section = "lectors";
            continue;
        }

        if (section === "special") specialLines.push(value);
        if (section === "lectors") lectorLines.push(value);
    }

    // If no headings exist, retain the text for the existing numbered parser.
    if (section === "unknown" && !specialLines.length && !lectorLines.length) {
        return { specialText: "", lectorText: text.trim() };
    }

    return {
        specialText: specialLines.join("\n"),
        lectorText: lectorLines.join("\n")
    };
}

function parseSpecialServices(text, month, year) {
    const entries = [];
    const warnings = [];
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);

    let currentDate = null;

    for (const line of lines) {
        const dateMatch = line.match(
            /\b(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)[,]?\s+(?:(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?))(?:[,]?\s+(20\d{2}))?/i
        );

        if (dateMatch) {
            const day = Number(dateMatch[2] || dateMatch[3]);
            const monthToken = (dateMatch[1] || dateMatch[4]).toLowerCase();
            const monthName = Object.keys(MONTHS).find(name => name.startsWith(monthToken));
            const dateMonth = MONTHS[monthName];
            const dateYear = dateMatch[5]
                ? Number(dateMatch[5])
                : (dateMonth < month ? year + 1 : year);

            if (dateMonth !== month || dateYear !== year) {
                warnings.push(`Date outside selected month: ${line}`);
                currentDate = null;
                continue;
            }

            const date = new Date(Date.UTC(dateYear, dateMonth - 1, day));
            if (
                date.getUTCFullYear() !== dateYear ||
                date.getUTCMonth() !== dateMonth - 1 ||
                date.getUTCDate() !== day
            ) {
                warnings.push(`Invalid calendar date: ${line}`);
                currentDate = null;
                continue;
            }

            currentDate = `${dateYear}-${String(dateMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

            const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][date.getUTCDay()];
            const statedWeekday = dateMatch[0].split(/\s+/)[0].replace(",", "");
            if (!weekday.toLowerCase().startsWith(statedWeekday.slice(0, 3).toLowerCase())) {
                warnings.push(`Weekday does not match calendar date: ${line}`);
            }

            const remainder = line.slice(dateMatch.index + dateMatch[0].length).replace(/^[:,-]\s*/, "");
if (remainder && /(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b\d{1,2}:\d{2}\b)/i.test(remainder)) {
    addServicesFromLine(remainder, currentDate, entries, warnings);
}            continue;
        }

        if (currentDate) {
            addServicesFromLine(line, currentDate, entries, warnings);
        } else {
            warnings.push(`Could not identify service date: ${line}`);
        }
    }

    return { entries, warnings };
}

function addServicesFromLine(line, date, entries, warnings) {
    const timePattern = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/gi;
    const matches = [...line.matchAll(timePattern)];

    if (!matches.length) {
        warnings.push(`Could not identify Mass time: ${line}`);
        return;
    }

    for (let i = 0; i < matches.length; i++) {
        const match = matches[i];
        const hour = Number(match[1]);
        const minute = Number(match[2] || 0);
        const meridiem = (match[3] || "").toLowerCase();
        const is24Hour = !meridiem && match[2] !== undefined;

        if (
            minute > 59 ||
            (is24Hour ? hour > 23 : hour < 1 || hour > 12)
        ) {
            warnings.push(`Invalid Mass time: ${match[0]}`);
            continue;
        }

        const normalizedHour = is24Hour
            ? hour
            : hour % 12 + (meridiem === "pm" ? 12 : 0);
        const time = `${String(normalizedHour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

        const start = match.index + match[0].length;
        const end = i + 1 < matches.length ? matches[i + 1].index : line.length;
        let serviceName = line.slice(start, end)
    .replace(/^[\s,:;&–—•·]+|[\s,:;&–—•·]+$/g, "")
    .replace(/^(and|&)\s*/i, "");

        if (!serviceName) {
            serviceName = line.slice(0, match.index)
                .replace(/^[\s,:;&–—•·]+|[\s,:;&–—•·]+$/g, "");
        }

        if (!serviceName) {
            const trailingServiceName = line.slice(matches[matches.length - 1].index + matches[matches.length - 1][0].length)
                .replace(/^[\s,:;&–—•·]+|[\s,:;&–—•·]+$/g, "");

            if (trailingServiceName && matches.length > 1) {
                serviceName = trailingServiceName;
            } else {
                warnings.push(`Service name missing for ${date} ${match[0]}`);
                continue;
            }
        }

        serviceName = serviceName.trim();

        entries.push({
            date,
            time,
            service_name: serviceName,
            freeze_scope: SUPPORTED_SPECIAL_TIMES.has(time) ? "time" : "day",
is_special_frozen: true,
is_frozen_sunday_slot:
    new Date(`${date}T00:00:00Z`).getUTCDay() === 0 &&
    ["07:30", "09:45"].includes(time),
requires_manual_dashboard_entry: !SUPPORTED_SPECIAL_TIMES.has(time),
exclude_from_ai_assignments: !SUPPORTED_SPECIAL_TIMES.has(time)
        });
    }
}

function parseMonthlyInput(text, options = {}) {
    if (typeof text !== "string" || !text.trim()) {
        throw new Error("Monthly planning text is empty.");
    }

    const selectedMonth = Number(options.month);
    const selectedYear = Number(options.year);

    if (!Number.isInteger(selectedMonth) || selectedMonth < 1 || selectedMonth > 12 ||
        !Number.isInteger(selectedYear) || selectedYear < 2000 || selectedYear > 2100) {
        throw new Error("A valid selected month and year are required.");
    }

    const detected = detectMonthYear(text, selectedMonth, selectedYear);
    const sections = splitSections(text);
    const special = parseSpecialServices(sections.specialText, detected.month, detected.year);

    const lectors = sections.lectorText
        ? parseAvailabilityImageText(sections.lectorText, {
            lectors: options.lectors || [],
            year: detected.year
        })
        : [];

    const warnings = [...special.warnings];

    const wholeDayFrozenDates = [
    ...new Set(
        special.entries
            .filter(entry => entry.freeze_scope === "day")
            .map(entry => entry.date)
    )
];

const frozenTimeSlotMap = new Map();

for (const entry of special.entries) {
    if (entry.freeze_scope === "time") {
        frozenTimeSlotMap.set(`${entry.date}|${entry.time}`, {
            date: entry.date,
            time: entry.time,
            service_name: entry.service_name,
            freeze_reason: "special_service"
        });
    }
}

// Every Sunday has two permanently frozen slots,
// even when no special service is listed.
const daysInMonth = new Date(
    Date.UTC(detected.year, detected.month, 0)
).getUTCDate();

for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(
        Date.UTC(detected.year, detected.month - 1, day)
    );

    if (date.getUTCDay() !== 0) continue;

    const dateString =
        `${detected.year}-${String(detected.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

    for (const time of ["07:30", "09:45"]) {
        const key = `${dateString}|${time}`;

        if (!frozenTimeSlotMap.has(key)) {
            frozenTimeSlotMap.set(key, {
                date: dateString,
                time,
                service_name: "",
                freeze_reason: "default_sunday_slot"
            });
        }
    }
}

const frozenTimeSlots = [...frozenTimeSlotMap.values()]
    .sort((a, b) =>
        a.date.localeCompare(b.date) || a.time.localeCompare(b.time)
    );

const manualSpecialServices = special.entries
    .filter(entry => entry.requires_manual_dashboard_entry);

    if (!sections.specialText) {
        warnings.push("Special Masses and Community Services section was not found.");
    }

    if (!sections.lectorText) {
        warnings.push("Lector Availability section was not found.");
    }

    return {
        month: detected.month,
        year: detected.year,
        special_services: special.entries,
        lector_availability: lectors,
        frozen_time_slots: frozenTimeSlots,
        whole_day_frozen_dates: wholeDayFrozenDates,
        manual_special_services: manualSpecialServices,
        warnings,
        requires_manual_review: warnings.length > 0 ||
            lectors.some(entry => entry.requires_manual_review)
    };
}

module.exports = {
    parseMonthlyInput,
    splitSections,
    parseSpecialServices
};

// --------------------------------------------------
// CONSTANTS
// --------------------------------------------------

export const ROSTER_SLOTS = ["7:00 AM", "7:30 AM", "9:45 AM", "6:00 PM"];
export const READING_ORDER = ["Ang.", "Rdng.1", "Rdng.2", "P.S.", "POF"];
export const RESPONSIBILITY_ORDER = { Angelus: 1, Reading: 2, POF: 3 };
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const SUNDAY_SPECIAL_TIMES = ["7:30 AM", "9:45 AM"];

// --------------------------------------------------
// GENERAL HELPERS
// --------------------------------------------------

export function getList(data) {
    return Array.isArray(data) ? data : data?.items || [];
}

export function getLectorName(lector, lectorId) {
    if (!lector) {
        return lectorId != null ? `Lector #${lectorId}` : "Unassigned";
    }

    const firstName = lector.first_name || lector.firstname || "";
    const lastName = lector.last_name || lector.lastname || "";
    const combined = `${firstName} ${lastName}`.trim();

    return (
        lector.full_name ||
        lector.name ||
        combined ||
        lector.email ||
        `Lector #${lectorId}`
    );
}

export function getAssignmentName(item) {
    return (
        item.special_text ||
        item.lector_name ||
        getLectorName(item.lector, item.lector_id)
    );
}

export function getMassTime(item) {
    return (
        item.mass_slot?.mass_time ||
        item.mass_slot?.time ||
        item.mass_time ||
        item.slot_time ||
        ""
    );
}

export function parseMassTime(value) {
    const raw = String(value || "").trim().toUpperCase();
    const match = raw.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/);

    if (!match) return null;

    let hour = Number(match[1]);
    const minute = Number(match[2]);

    if (match[3] === "PM" && hour < 12) hour += 12;
    if (match[3] === "AM" && hour === 12) hour = 0;

    return { hour, minute };
}

export function getMassMinutes(item) {
    const t = parseMassTime(getMassTime(item));
    return t ? t.hour * 60 + t.minute : 0;
}

export function formatMassTime(value) {
    if (!value) return "Time unavailable";

    const t = parseMassTime(value);
    if (!t) return value;

    const period = t.hour >= 12 ? "PM" : "AM";
    const displayHour = t.hour % 12 || 12;

    return `${displayHour}:${String(t.minute).padStart(2, "0")} ${period}`;
}

export function getReadingLabel(item) {
    if (item.responsibility === "Reading" && item.position_number) {
        return `Rdng.${item.position_number}`;
    }

    const value = String(
        item.reading ||
        item.reading_type ||
        item.responsibility ||
        item.position_name ||
        item.position ||
        ""
    ).trim();

    if (!value) return "";

    const normalized = value.toLowerCase().replace(/\s+/g, "");

    const aliases = {
        ang: "Ang.",
        angelus: "Ang.",
        "rdng.1": "Rdng.1",
        reading1: "Rdng.1",
        "rdng.2": "Rdng.2",
        reading2: "Rdng.2",
        ps: "P.S.",
        "p.s.": "P.S.",
        pof: "POF",
    };

    return aliases[normalized] || value;
}

export function formatRosterDate(dateValue) {
    if (!dateValue) return { date: "", day: "" };

    const date = new Date(`${String(dateValue).slice(0, 10)}T12:00:00`);

    if (Number.isNaN(date.getTime())) {
        return { date: String(dateValue), day: "" };
    }

    return {
        date: date
            .toLocaleDateString("en-GB", {
                day: "2-digit",
                month: "short",
            })
            .toUpperCase(),
        day: date
            .toLocaleDateString("en-US", {
                weekday: "short",
            })
            .toUpperCase(),
    };
}

export function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

export function getDateOnly(value) {
    return String(value || "").slice(0, 10);
}

// Time chosen when the date was frozen (defaults to 7:00 AM for old records)
export function getFrozenTime(item) {
    const raw = String(item?.frozen_time || "7:00 AM").trim().toUpperCase();
    return raw === "ALL DAY" ? "ALL DAY" : formatMassTime(raw);
}

// All frozen date+time entries for one calendar date
export function getFrozenForDate(frozenDates, dateStr) {
    return frozenDates.filter(
        (item) => getDateOnly(item.frozen_date) === dateStr
    );
}

// Is this exact date + Mass time frozen?
export function isSlotFrozen(frozenDates, dateStr, timeLabel) {
    return frozenDates.some(
        (item) =>
            getDateOnly(item.frozen_date) === dateStr &&
            (getFrozenTime(item) === "ALL DAY" ||
                getFrozenTime(item) === timeLabel)
    );
}

// --------------------------------------------------
// SUNDAY NOTE HELPERS
// --------------------------------------------------

export function getSundaySlotDate(slot) {
    return getDateOnly(slot.slot_date || slot.date || slot.assignment_date);
}

export function getSundaySlotTime(slot) {
    return formatMassTime(
        slot.mass_time ||
        slot.mass_slot?.mass_time ||
        slot.mass_slot?.time ||
        slot.slot_time ||
        ""
    );
}

export function isSundaySlot(slot, time) {
    return (
        getSundaySlotTime(slot) === time && Boolean(getSundaySlotDate(slot))
    );
}

export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";

        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        textarea.remove();
    }
}

// --------------------------------------------------
// CALENDAR (MON-SUN GRID)
// --------------------------------------------------

export function buildCalendarWeeks(month, year, assignments, sundaySlots) {
    if (!month || !year) return [];

    const m = Number(month);
    const y = Number(year);
    const pad = (n) => String(n).padStart(2, "0");

    const byDate = new Map();
    const sundaySlotsByDate = new Map();

    assignments.forEach((item) => {
        const d = getDateOnly(item.assignment_date || item.date);
        if (!d) return;

        if (!byDate.has(d)) byDate.set(d, []);
        byDate.get(d).push(item);
    });

    sundaySlots.forEach((slot) => {
        const d = getSundaySlotDate(slot);
        if (!d) return;

        if (!sundaySlotsByDate.has(d)) {
            sundaySlotsByDate.set(d, []);
        }

        sundaySlotsByDate.get(d).push(slot);
    });

    byDate.forEach((list) =>
        list.sort((a, b) => {
            const diff = getMassMinutes(a) - getMassMinutes(b);
            if (diff !== 0) return diff;

            const ra = RESPONSIBILITY_ORDER[a.responsibility] || 99;
            const rb = RESPONSIBILITY_ORDER[b.responsibility] || 99;

            if (ra !== rb) return ra - rb;

            return (a.position_number || 0) - (b.position_number || 0);
        })
    );

    const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(y, m, 0).getDate();

    const cells = [
        ...Array(offset).fill(null),
        ...Array.from({ length: daysInMonth }, (_, i) => {
            const dateStr = `${y}-${pad(m)}-${pad(i + 1)}`;
            const date = new Date(`${dateStr}T12:00:00`);
            const isSunday = date.getDay() === 0;

            return {
                dateStr,
                dayNumber: i + 1,
                items: byDate.get(dateStr) || [],
                sundaySlots: isSunday
                    ? sundaySlotsByDate.get(dateStr) || []
                    : [],
            };
        }),
    ];

    while (cells.length % 7 !== 0) cells.push(null);

    const weeks = [];

    for (let i = 0; i < cells.length; i += 7) {
        weeks.push(cells.slice(i, i + 7));
    }

    return weeks;
}

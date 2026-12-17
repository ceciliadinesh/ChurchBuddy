const monthNames = [
    "january", "february", "march", "april",
    "may", "june", "july", "august",
    "september", "october", "november", "december"
];

const weekdayNames = [
    "sunday", "monday", "tuesday", "wednesday",
    "thursday", "friday", "saturday"
];

const monthAliases = [
    /\bjan(?:uary)?\b/i,
    /\bfeb(?:ruary)?\b/i,
    /\bmar(?:ch)?\b/i,
    /\bapr(?:il)?\b/i,
    /\bmay\b/i,
    /\bjun(?:e)?\b/i,
    /\bjul(?:y)?\b/i,
    /\baug(?:ust)?\b/i,
    /\bsep(?:t(?:ember)?)?\b/i,
    /\boct(?:ober)?\b/i,
    /\bnov(?:ember)?\b/i,
    /\bdec(?:ember)?\b/i
];

function capitalize(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function isoDate(year, month, day) {
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function prettyDate(date) {
    return `${date.day} ${capitalize(monthNames[date.month - 1])} ${date.year}`;
}

function isRealDate(year, month, day) {
    const check = new Date(Date.UTC(year, month - 1, day));
    return (
        check.getUTCFullYear() === year &&
        check.getUTCMonth() === month - 1 &&
        check.getUTCDate() === day
    );
}

function todayParts() {
    const now = new Date();
    return {
        year: now.getFullYear(),
        month: now.getMonth() + 1,
        day: now.getDate()
    };
}

function looksLikeMonthMay(message) {
    return (
        /\b(?:in|for|of|during|this|next|last|from|till|until|by|on)\s+may\b/i.test(message) ||
        /\bmay\s+(?:\d{1,2}|20\d{2})\b/i.test(message) ||
        /\b\d{1,2}(?:st|nd|rd|th)?\s+may\b/i.test(message) ||
        /^\s*may\s*[?.!]*\s*$/i.test(message)
    );
}

function getRequestedMonth(message) {
    let best = null;

    monthAliases.forEach((regex, index) => {
        const match = regex.exec(message);

        if (!match) return;
        if (index === 4 && !looksLikeMonthMay(message)) return;

        if (!best || match.index < best.index) {
            best = { index: match.index, month: index + 1 };
        }
    });

    return best ? best.month : null;
}

function getRequestedYear(message) {
    const match = message.match(/\b20\d{2}\b/);
    return match ? Number(match[0]) : null;
}

function getRelativeDate(message) {
    const today = todayParts();
    const base = new Date(Date.UTC(today.year, today.month - 1, today.day));
    let target = null;

    if (/\btoday\b/i.test(message)) {
        target = base;
    } else if (/\btomorrow\b/i.test(message)) {
        target = new Date(base.getTime() + 24 * 60 * 60 * 1000);
    } else if (/\byesterday\b/i.test(message)) {
        target = new Date(base.getTime() - 24 * 60 * 60 * 1000);
    } else {
        const match = message.match(
            /\b(this|next|on)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i
        );

        if (match) {
            const weekday = weekdayNames.indexOf(match[2].toLowerCase());
            let diff = (weekday - base.getUTCDay() + 7) % 7;

            if (match[1].toLowerCase() === "next" && diff === 0) diff = 7;

            target = new Date(base.getTime() + diff * 24 * 60 * 60 * 1000);
        }
    }

    if (!target) return null;

    return {
        day: target.getUTCDate(),
        month: target.getUTCMonth() + 1,
        year: target.getUTCFullYear()
    };
}

function getRequestedDate(message) {
    const monthPattern =
        "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

    const patterns = [
        new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${monthPattern}(?:\\s+(20\\d{2}))?\\b`, "i"),
        new RegExp(`\\b${monthPattern}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?\\b`, "i")
    ];

    for (const pattern of patterns) {
        const match = message.match(pattern);

        if (!match) continue;

        let day;
        let monthText;
        let year;

        if (/^\d/.test(match[1])) {
            day = Number(match[1]);
            monthText = match[2];
            year = match[3] ? Number(match[3]) : null;
        } else {
            monthText = match[1];
            day = Number(match[2]);
            year = match[3] ? Number(match[3]) : null;
        }

        const monthIndex = monthNames.findIndex(month =>
            month.startsWith(monthText.toLowerCase().slice(0, 3))
        );

        if (monthIndex < 0 || day < 1 || day > 31) continue;

        return { day, month: monthIndex + 1, year };
    }

    return getRelativeDate(message);
}

function defaultForm(forms) {
    if (!forms.length) return null;

    const today = todayParts();
    const key = form => Number(form.year) * 100 + Number(form.month);
    const sorted = [...forms].sort((a, b) => key(a) - key(b));
    const current = today.year * 100 + today.month;

    return (
        sorted.find(form => key(form) === current) ||
        sorted.find(form => key(form) > current) ||
        sorted[sorted.length - 1]
    );
}

module.exports = {
    monthNames,
    weekdayNames,
    capitalize,
    isoDate,
    prettyDate,
    isRealDate,
    todayParts,
    looksLikeMonthMay,
    getRequestedMonth,
    getRequestedYear,
    getRelativeDate,
    getRequestedDate,
    defaultForm
};

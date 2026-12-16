const { distance } = require("fastest-levenshtein");
const { monthNames } = require("../utils/date");
const { normalizeName } = require("../utils/text");

const STOP_WORDS = new Set([
    "many", "may", "who", "what", "when", "where", "which", "show", "list", "tell",
    "all", "the", "for", "are", "how", "does", "has", "have", "with", "from", "that",
    "this", "next", "mass", "masses", "reading", "readings", "angelus", "assignments",
    "assigned", "assignment", "available", "availability", "schedule", "scheduled",
    "month", "form", "forms", "lector", "lectors", "reader", "readers", "phone",
    "number", "total", "count", "swap", "swaps", "pending", "status", "open", "closed",
    "today", "tomorrow", "sunday", "monday", "tuesday", "wednesday", "thursday",
    "friday", "saturday", "week", "year", "date", "time", "morning", "evening",
    "there", "these", "those", "their", "then", "than", "them", "about", "would",
    "could", "should", "where", "while", "after", "before", "other", "every", "each"
]);

function findLectorMatches(message, lectors, { allowFuzzy = true } = {}) {
    const question = normalizeName(message);
    const padded = ` ${question} `;
    const words = question.split(" ").filter(Boolean);

    const fullMatches = [];
    const firstNameMatches = [];

    for (const lector of lectors) {
        const firstName = normalizeName(lector.first_name);
        const lastName = normalizeName(lector.last_name);
        const fullName = `${firstName} ${lastName}`.trim();

        if (!firstName) continue;

        if (lastName && padded.includes(` ${fullName} `)) {
            fullMatches.push(lector);
            continue;
        }

        if (words.includes(firstName)) {
            firstNameMatches.push(lector);
        }
    }

    if (fullMatches.length === 1) return { lector: fullMatches[0], ambiguous: false };
    if (fullMatches.length > 1) return { candidates: fullMatches, ambiguous: true };

    if (firstNameMatches.length === 1) return { lector: firstNameMatches[0], ambiguous: false };
    if (firstNameMatches.length > 1) return { candidates: firstNameMatches, ambiguous: true };

    if (!allowFuzzy) return null;

    const fuzzyMatches = [];

    for (const lector of lectors) {
        const firstName = normalizeName(lector.first_name);

        if (!firstName) continue;

        let bestDistance = Infinity;

        for (const word of words) {
            if (word.length < 4) continue;
            if (STOP_WORDS.has(word)) continue;
            if (monthNames.some(month => month === word || month.slice(0, 3) === word || (month === "september" && word === "sept"))) continue;
            if (word[0] !== firstName[0]) continue;
            if (Math.abs(word.length - firstName.length) > 1) continue;

            const difference = distance(word, firstName);

            if (difference < bestDistance) bestDistance = difference;
        }

        const allowedDistance = firstName.length <= 7 ? 1 : 2;

        if (bestDistance <= allowedDistance) {
            fuzzyMatches.push({ lector, score: bestDistance });
        }
    }

    if (!fuzzyMatches.length) return null;

    fuzzyMatches.sort((a, b) => a.score - b.score);

    const bestScore = fuzzyMatches[0].score;
    const bestMatches = fuzzyMatches.filter(item => item.score === bestScore);

    if (bestMatches.length > 1) {
        return { candidates: bestMatches.map(item => item.lector), ambiguous: true };
    }

    return { suggestion: bestMatches[0].lector };
}

module.exports = { findLectorMatches };

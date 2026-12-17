const { MAX_MESSAGE_LENGTH } = require("../config");

function normalizeName(value) {
    return String(value || "")
        .toLowerCase()
        .replace(/[^a-z\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function fullNameOf(lector) {
    return `${lector.first_name} ${lector.last_name}`.trim();
}

function isActive(lector) {
    return lector.is_active !== false;
}

function sanitizeHistory(history) {
    if (!Array.isArray(history)) return [];

    return history
        .slice(-6)
        .filter(item =>
            item &&
            (item.role === "user" || item.role === "assistant") &&
            typeof item.content === "string"
        )
        .map(item => ({
            role: item.role,
            content: item.content.slice(0, MAX_MESSAGE_LENGTH)
        }));
}

module.exports = {
    normalizeName,
    fullNameOf,
    isActive,
    sanitizeHistory
};

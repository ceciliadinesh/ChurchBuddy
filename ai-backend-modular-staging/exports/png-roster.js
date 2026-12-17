const sharp = require("sharp");

const ROSTER_SLOTS = [
    "7:00 AM",
    "7:30 AM",
    "9:45 AM",
    "6:00 PM"
];

const READING_ORDER = ["Ang.", "Reading 1", "Reading 2", "P.S.", "POF"];

const WIDTH = 1600;
const COLUMN_WIDTHS = [120, 110, 130, 310, 310, 310, 310];
const HEADER_HEIGHT = 54;
const TITLE_HEIGHT = 90;
const MIN_ROW_HEIGHT = 42;
const FONT_SIZE = 16;
const LINE_HEIGHT = 19;

function escapeXml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

function getDateOnly(value) {
    return String(value || "").slice(0, 10);
}

function getMassTime(item) {
    return (
        item.mass_slot?.mass_time ||
        item.mass_slot?.time ||
        item.mass_time ||
        item.slot_time ||
        ""
    );
}

function getReadingLabel(item) {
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

    // The database stores both readings as "Reading".
    // position_number distinguishes the first and second reader.
    if (normalized === "reading" || normalized === "rdng.") {
        const position = Number(item.position_number);

        if (position === 1) return "Reading 1";
        if (position === 2) return "Reading 2";
    }

    const aliases = {
        ang: "Ang.",
        angelus: "Ang.",
        "rdng.1": "Reading 1",
        reading1: "Reading 1",
        "rdng.2": "Reading 2",
        reading2: "Reading 2",
        ps: "P.S.",
        "p.s.": "P.S.",
        pof: "POF"
    };

    return aliases[normalized] || value;
}

function getLectorName(item, lectorMap) {
    if (item.lector_name) return String(item.lector_name);

    if (item.lector) {
        const lector = item.lector;
        const combined = `${lector.first_name || lector.firstname || ""} ${lector.last_name || lector.lastname || ""}`.trim();

        return (
            lector.full_name ||
            lector.name ||
            combined ||
            lector.email ||
            (item.lector_id != null ? `Lector #${item.lector_id}` : "Unassigned")
        );
    }

    const lector = lectorMap.get(Number(item.lector_id));

    if (!lector) {
        return item.lector_id != null
            ? `Lector #${item.lector_id}`
            : "Unassigned";
    }

    const combined = `${lector.first_name || lector.firstname || ""} ${lector.last_name || lector.lastname || ""}`.trim();

    return (
        lector.full_name ||
        lector.name ||
        combined ||
        lector.email ||
        `Lector #${item.lector_id}`
    );
}

function getSlotIndex(item) {
    const raw = String(getMassTime(item))
        .toLowerCase()
        .replace(/\s+/g, "");

    const compact = raw.replace(/[^a-z0-9]/g, "");

    if (compact.includes("700am") || compact.includes("7am") || compact.includes("0700")) return 0;
    if (compact.includes("730am") || compact.includes("730") || compact.includes("0730")) return 1;
    if (compact.includes("945am") || compact.includes("945") || compact.includes("0945")) return 2;
    if (compact.includes("600pm") || compact.includes("6pm") || compact.includes("1800")) return 3;

    return ROSTER_SLOTS.findIndex(
        slot => raw === slot.toLowerCase().replace(/\s+/g, "")
    );
}

function formatRosterDate(value) {
    const date = new Date(`${value}T12:00:00Z`);

    if (Number.isNaN(date.getTime())) {
        return { date: value, day: "" };
    }

    return {
        date: date.toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            timeZone: "UTC"
        }).toUpperCase(),
        day: date.toLocaleDateString("en-US", {
            weekday: "short",
            timeZone: "UTC"
        }).toUpperCase()
    };
}

function wrapText(value, maxWidth, fontSize = FONT_SIZE) {
    const text = String(value ?? "");
    if (!text) return [""];

    const maxChars = Math.max(1, Math.floor(maxWidth / (fontSize * 0.58)));
    const words = text.split(/\s+/);
    const lines = [];
    let line = "";

    for (const word of words) {
        if (word.length > maxChars) {
            if (line) {
                lines.push(line);
                line = "";
            }

            for (let i = 0; i < word.length; i += maxChars) {
                lines.push(word.slice(i, i + maxChars));
            }

            continue;
        }

        const candidate = line ? `${line} ${word}` : word;

        if (candidate.length > maxChars && line) {
            lines.push(line);
            line = word;
        } else {
            line = candidate;
        }
    }

    if (line) lines.push(line);

    return lines.length ? lines : [""];
}

function buildGroups(assignments, lectorMap) {
    const byDate = new Map();

    for (const item of assignments) {
        const date = getDateOnly(item.assignment_date || item.date);
        if (!date) continue;

        if (!byDate.has(date)) byDate.set(date, []);
        byDate.get(date).push(item);
    }

    return [...byDate.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([dateValue, items]) => {
            const slotItems = [[], [], [], []];
            const readingLabels = new Set();

            for (const item of items) {
                const label = getReadingLabel(item);
                if (label) readingLabels.add(label);

                const slot = getSlotIndex(item);
                if (slot >= 0) slotItems[slot].push(item);
            }

            const labels = [...readingLabels].sort((a, b) => {
                const ai = READING_ORDER.indexOf(a);
                const bi = READING_ORDER.indexOf(b);

                if (ai === -1 && bi === -1) return a.localeCompare(b);
                if (ai === -1) return 1;
                if (bi === -1) return -1;

                return ai - bi;
            });

            const rowCount = Math.max(
                1,
                labels.length,
                ...slotItems.map(slot => slot.length)
            );

            const rows = Array.from({ length: rowCount }, (_, index) => ({
                reading: labels[index] || "",
                slots: slotItems.map(slot =>
                    slot[index] ? getLectorName(slot[index], lectorMap) : ""
                )
            }));

            const unknownItems = items.filter(item => getSlotIndex(item) < 0);

            unknownItems.forEach((item, index) => {
                const rowIndex = index % rows.length;
                const extra = [
                    getReadingLabel(item),
                    getLectorName(item, lectorMap)
                ].filter(Boolean).join(" — ");

                rows[rowIndex].slots[0] = [
                    rows[rowIndex].slots[0],
                    extra
                ].filter(Boolean).join("; ");
            });

            return {
                dateValue,
                ...formatRosterDate(dateValue),
                rows
            };
        });
}

function cellText(value, x, y, width, height, options = {}) {
    const fontSize = options.fontSize || FONT_SIZE;
    const align = options.align || "start";
    const weight = options.weight || 400;
    const padding = options.padding ?? 9;
    const availableWidth = width - padding * 2;
    const lines = wrapText(value, availableWidth, fontSize);
    const totalTextHeight = lines.length * LINE_HEIGHT;
    const firstY = y + (height - totalTextHeight) / 2 + fontSize;

    const textX = align === "middle"
        ? x + width / 2
        : x + padding;

    const anchor = align === "middle" ? "middle" : "start";

    return `<text x="${textX}" y="${firstY}" text-anchor="${anchor}" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="${weight}" fill="#111">${lines.map((line, index) =>
        `<tspan x="${textX}" dy="${index === 0 ? 0 : LINE_HEIGHT}">${escapeXml(line)}</tspan>`
    ).join("")}</text>`;
}

function renderCell(x, y, width, height, value, options = {}) {
    const fill = options.fill || "#ffffff";
    const strokeWidth = options.strokeWidth || 1;

    return [
        `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}" stroke="#222" stroke-width="${strokeWidth}"/>`,
        cellText(value, x, y, width, height, options)
    ].join("");
}

function renderRosterSvg(form, groups, part) {
    const monthYear = form?.title || `${form?.month || ""} ${form?.year || ""}`.trim() || "MONTH YEAR";
    const title = `LECTORS LIST FOR ${monthYear.toUpperCase()}`;

    const visibleGroups = groups.filter(group => {
        const day = Number(group.dateValue.slice(8, 10));
        return part === 1 ? day >= 1 && day <= 15 : day >= 16;
    });

    const preparedGroups = visibleGroups.map(group => {
        const rowHeights = group.rows.map(row => {
            const values = [row.reading, ...row.slots];
            const maxLines = Math.max(
                1,
                ...values.map(value => wrapText(value, 285).length)
            );

            return Math.max(MIN_ROW_HEIGHT, maxLines * LINE_HEIGHT + 16);
        });

        return { ...group, rowHeights };
    });

    const tableHeight = preparedGroups.reduce(
        (total, group) => total + group.rowHeights.reduce((a, b) => a + b, 0),
        0
    );

    const height = TITLE_HEIGHT + HEADER_HEIGHT + tableHeight + 45;

    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">`;
    svg += `<rect width="100%" height="100%" fill="#ffffff"/>`;
    svg += `<text x="${WIDTH / 2}" y="52" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="27" font-weight="700" fill="#111">${escapeXml(title)}</text>`;
    svg += `<text x="${WIDTH / 2}" y="77" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="14" fill="#555">PART ${part} · DAYS ${part === 1 ? "1–15" : "16–END"}</text>`;

    let y = TITLE_HEIGHT;
    let x = 0;

    const headers = ["Date", "Day", "Readings", ...ROSTER_SLOTS];

    headers.forEach((header, index) => {
        const width = COLUMN_WIDTHS[index];
        svg += renderCell(x, y, width, HEADER_HEIGHT, header, {
            fill: "#dedede",
            align: "middle",
            weight: 700,
            fontSize: 17,
            strokeWidth: 2
        });
        x += width;
    });

    y += HEADER_HEIGHT;

    if (preparedGroups.length === 0) {
        svg += renderCell(0, y, WIDTH, 54, "No assignments for this part of the month.", {
            align: "middle",
            fontSize: 17
        });
    }

    for (const group of preparedGroups) {
        const groupHeight = group.rowHeights.reduce((a, b) => a + b, 0);

        svg += renderCell(0, y, COLUMN_WIDTHS[0], groupHeight, group.date, {
            fill: "#f1f1f1",
            align: "middle",
            weight: 700,
            strokeWidth: 1.5
        });

        svg += renderCell(COLUMN_WIDTHS[0], y, COLUMN_WIDTHS[1], groupHeight, group.day, {
            fill: "#f1f1f1",
            align: "middle",
            weight: 700,
            strokeWidth: 1.5
        });

        let rowY = y;

        group.rows.forEach((row, rowIndex) => {
            const rowHeight = group.rowHeights[rowIndex];
            const topBorder = rowIndex === 0 ? 2 : 1;
            let cellX = COLUMN_WIDTHS[0] + COLUMN_WIDTHS[1];

            svg += renderCell(cellX, rowY, COLUMN_WIDTHS[2], rowHeight, row.reading, {
                strokeWidth: topBorder
            });
            cellX += COLUMN_WIDTHS[2];

            row.slots.forEach((name, slotIndex) => {
                const special = /community|school|liturgy team|youth|sodality/i.test(name);

                svg += renderCell(
                    cellX,
                    rowY,
                    COLUMN_WIDTHS[slotIndex + 3],
                    rowHeight,
                    name,
                    {
                        align: special ? "middle" : "start",
                        weight: special ? 700 : 400,
                        strokeWidth: topBorder
                    }
                );

                cellX += COLUMN_WIDTHS[slotIndex + 3];
            });

            rowY += rowHeight;
        });

        // Bold horizontal separator after each day's roster.
        const separatorY = y + groupHeight;
        svg += `<line x1="0" y1="${separatorY}" x2="${WIDTH}" y2="${separatorY}" stroke="#111" stroke-width="3"/>`;

        y += groupHeight;
    }

    svg += "</svg>";
    return svg;
}

async function createRosterPngs(form, assignments, lectors = []) {
    const lectorMap = new Map(
        lectors.map(lector => [Number(lector.id), lector])
    );

    const groups = buildGroups(assignments, lectorMap);

    const baseName = `schedule-${form.year}-${String(form.month).padStart(2, "0")}`;

    const outputs = [];

    for (const part of [1, 2]) {
        const svg = renderRosterSvg(form, groups, part);

        const buffer = await sharp(Buffer.from(svg))
            .png()
            .toBuffer();

        outputs.push({
            part,
            filename: `${baseName}-part${part}.png`,
            contentType: "image/png",
            buffer
        });
    }

    return outputs;
}

module.exports = { createRosterPngs, buildGroups, ROSTER_SLOTS };

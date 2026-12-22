import {
    ROSTER_SLOTS,
    READING_ORDER,
    parseMassTime,
    getMassTime,
    getReadingLabel,
    getAssignmentName,
    getDateOnly,
    getFrozenTime,
    getFrozenForDate,
    getSundaySlotDate,
    getSundaySlotTime,
    formatRosterDate,
    escapeHtml,
} from "./schedulingHelpers";

// --------------------------------------------------
// DOWNLOAD ROSTER GROUPING
// --------------------------------------------------

function getRosterSlotIndex(item) {
    const t = parseMassTime(getMassTime(item));
    if (!t) return -1;

    const key = `${t.hour}:${String(t.minute).padStart(2, "0")}`;

    const map = {
        "7:00": 0,
        "7:30": 1,
        "9:45": 2,
        "18:00": 3,
    };

    return key in map ? map[key] : -1;
}

export function buildRosterGroups(
    assignments,
    sundaySlots = [],
    frozenDates = []
) {
    const byDate = new Map();

    // Normal assignments
    assignments.forEach((item) => {
        const date = getDateOnly(item.assignment_date || item.date);
        if (!date) return;

        if (!byDate.has(date)) byDate.set(date, []);
        byDate.get(date).push(item);
    });

    // Include Sunday note dates
    sundaySlots.forEach((slot) => {
        const date = getSundaySlotDate(slot);
        if (date && !byDate.has(date)) byDate.set(date, []);
    });

    // Include frozen dates
    frozenDates.forEach((item) => {
        const date = getDateOnly(item.frozen_date);
        if (date && !byDate.has(date)) byDate.set(date, []);
    });

    return [...byDate.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([dateValue, items]) => {
            const slotItems = [[], [], [], []];
            const readingLabels = new Set();

            items.forEach((item) => {
                const label = getReadingLabel(item);
                if (label) readingLabels.add(label);

                const slot = getRosterSlotIndex(item);

                if (slot >= 0) {
                    slotItems[slot].push(item);
                }
            });

            const labels = [...readingLabels].sort((a, b) => {
                const ai = READING_ORDER.indexOf(a);
                const bi = READING_ORDER.indexOf(b);

                if (ai === -1 && bi === -1) return a.localeCompare(b);
                if (ai === -1) return 1;
                if (bi === -1) return -1;

                return ai - bi;
            });

            const rows = labels.map((label) => ({
                reading: label,
                slots: slotItems.map((slot) =>
                    slot
                        .filter(
                            (item) =>
                                getReadingLabel(item) === label &&
                                (item.lector_id != null ||
                                    Boolean(item.special_text))
                        )
                        .map((item) => ({
                            text: getAssignmentName(item),
                            special: Boolean(item.special_text),
                        }))
                ),
            }));

            // Sunday 7:30 AM and 9:45 AM notes go into the existing Rdng.1 row
            const dateSundaySlots = sundaySlots.filter(
                (slot) => getSundaySlotDate(slot) === dateValue
            );

            dateSundaySlots.forEach((slot) => {
                const note = String(slot.note || "").trim();
                if (!note) return;

                const time = getSundaySlotTime(slot);
                const columnIndex = ROSTER_SLOTS.indexOf(time);

                if (columnIndex === -1) return;

                let readingRow = rows.find((row) => row.reading === "Rdng.1");

                if (!readingRow) {
                    readingRow = {
                        reading: "Rdng.1",
                        slots: [[], [], [], []],
                    };

                    rows.push(readingRow);
                }

                readingRow.slots[columnIndex].push({
                    text: note,
                    special: true,
                });
            });

            // Frozen notes (one per frozen time) go into the matching
            // time column of an existing row
            const frozenForDate = getFrozenForDate(frozenDates, dateValue);

            frozenForDate.forEach((frozenDate) => {
                const frozenNote = frozenDate.reason?.trim();
                if (!frozenNote) return;

                const columnIndex = ROSTER_SLOTS.indexOf(
                    getFrozenTime(frozenDate)
                );

                if (columnIndex === -1) return;

                let readingRow =
                    rows.find((row) => row.reading === "Rdng.1") || rows[0];

                if (!readingRow) {
                    readingRow = {
                        reading: "Rdng.1",
                        slots: [[], [], [], []],
                    };

                    rows.push(readingRow);
                }

                readingRow.slots[columnIndex].push({
                    text: frozenNote,
                    special: true,
                });
            });

            // An ALL DAY freeze replaces every lector and Sunday note
            // with one full-width special-service entry in the export.
            const allDayServices = frozenForDate
                .filter((item) => getFrozenTime(item) === "ALL DAY")
                .map((item) => String(item.reason || "").trim())
                .filter(Boolean);

            if (allDayServices.length) {
                rows.length = 0;
                rows.push({
                    reading: "",
                    slots: [[], [], [], []],
                });
            }

            // Keep one row for dates that have no assignments or notes
            if (rows.length === 0) {
                rows.push({
                    reading: "",
                    slots: [[], [], [], []],
                });
            }

            return {
                dateValue,
                ...formatRosterDate(dateValue),
                rows,
                allDayServices,
            };
        });
}

// --------------------------------------------------
// DOWNLOAD DOCUMENT
// --------------------------------------------------

export function buildRosterDocument(
    form,
    assignments,
    sundaySlots = [],
    frozenDates = []
) {
    const groups = buildRosterGroups(assignments, sundaySlots, frozenDates);

    const monthYear =
        form?.title ||
        (form?.month && form?.year
            ? `${new Date(
                Number(form.year),
                Number(form.month) - 1,
                1
            ).toLocaleDateString("en-US", {
                month: "long",
            })} ${form.year}`
            : "MONTH YEAR");

    const bodyRows = groups
        .map((group) =>
            group.rows
                .map((row, index) => {
                    const dateCells =
                        index === 0
                            ? `
                                <td class="date" rowspan="${group.rows.length}">
                                    ${escapeHtml(group.date)}
                                </td>
                                <td class="day" rowspan="${group.rows.length}">
                                    ${escapeHtml(group.day)}
                                </td>
                            `
                            : "";

                    const allDayCell = index === 0 && group.allDayServices?.length
                        ? `<td class="special all-day-service" colspan="4">${
                            group.allDayServices.map((service) =>
                                `<div class="special-text">${escapeHtml(service)}</div>`
                            ).join("")
                        }</td>`
                        : "";

                    const slotCells = group.allDayServices?.length
                        ? ""
                        : row.slots
                        .map((slotItems) => {
                            const content = slotItems
                                .map(
                                    (item) => `
                                        <div class="${item.special
                                            ? "special-text"
                                            : "person-text"
                                        }">
                                            ${escapeHtml(item.text)}
                                        </div>
                                    `
                                )
                                .join("");

                            return `
                                <td class="${slotItems.some((item) => item.special)
                                    ? "special"
                                    : "person"
                                }">
                                    ${content}
                                </td>
                            `;
                        })
                        .join("");

                    return `
                        <tr class="${index === 0 ? "date-start" : ""}">
                            ${dateCells}

                            <td class="reading">
                                ${escapeHtml(row.reading)}
                            </td>

                            ${allDayCell || slotCells}
                        </tr>
                    `;
                })
                .join("")
        )
        .join("");

    return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Lectors List - ${escapeHtml(monthYear)}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 18px;
    color: #111;
    background: #fff;
    font-family: Arial, Helvetica, sans-serif;
  }
  h1 {
    margin: 0 0 18px;
    text-align: center;
    font-size: 21px;
    font-weight: 700;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-size: 12px;
    background: #fff;
  }
  th, td {
    border: 1px solid #222;
    padding: 5px 6px;
    height: 27px;
    vertical-align: middle;
  }
  th {
    background: #dedede;
    text-align: center;
    font-weight: 700;
    border: 2px solid #111;
  }
  td.date, td.day {
    text-align: center;
    vertical-align: middle;
    background: #f1f1f1;
  }
  td.reading { text-align: left; width: 8%; }
  td.person { text-align: left; overflow-wrap: anywhere; }
  td.special {
    text-align: center;
    vertical-align: middle;
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  td.all-day-service {
    padding: 9px 12px;
    background: #f1f1f1;
  }
  td.all-day-service .special-text + .special-text {
    margin-top: 5px;
  }
  .special-text {
    text-align: center;
    font-weight: 700;
    width: 100%;
  }
  .person-text {
    text-align: left;
    font-weight: 400;
    width: 100%;
  }
  tr.date-start td { border-top: 2px solid #111; }
  th:nth-child(1) { width: 8%; }
  th:nth-child(2) { width: 7%; }
  th:nth-child(3) { width: 8%; }
  th:nth-child(4), th:nth-child(5), th:nth-child(6), th:nth-child(7) {
    width: 19.25%;
  }
  @media print {
    body { padding: 0; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
  }
</style>
</head>
<body>
<h1>LECTORS LIST FOR ${escapeHtml(monthYear).toUpperCase()}</h1>
<table>
  <thead>
    <tr>
      <th>Date</th>
      <th>Day</th>
      <th>Readings</th>
      ${ROSTER_SLOTS.map((slot) => `<th>${slot}</th>`).join("")}
    </tr>
  </thead>
  <tbody>${bodyRows}</tbody>
</table>
</body>
</html>`;
}

// --------------------------------------------------
// DOWNLOAD TRIGGER (Word / PDF)
// Returns an error string, or "" on success.
// --------------------------------------------------

export function downloadRosterFile(
    format,
    form,
    assignments,
    sundaySlots,
    frozenDates
) {
    const html = buildRosterDocument(
        form,
        assignments,
        sundaySlots,
        frozenDates
    );

    const monthLabel =
        form.title || `${form.month || "month"}-${form.year || ""}`;

    const safeName = String(monthLabel).trim().replace(/[^a-z0-9-_]+/gi, "-");

    if (format === "word") {
        const blob = new Blob(["\ufeff", html], {
            type: "application/msword;charset=utf-8",
        });

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = url;
        link.download = `Lectors-List-${safeName}.doc`;

        document.body.appendChild(link);
        link.click();
        link.remove();

        URL.revokeObjectURL(url);
        return "";
    }

    const printWindow = window.open("", "_blank");

    if (!printWindow) {
        return "Allow pop-ups for this site to create the PDF.";
    }

    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();

    printWindow.onload = () => {
        printWindow.focus();
        printWindow.print();
    };

    return "";
}

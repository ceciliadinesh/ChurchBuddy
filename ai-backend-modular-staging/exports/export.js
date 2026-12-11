const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");
const sharp = require("sharp");

const { getMonthlyForms, getLectors, getAssignments } = require("../services/fastapi");

const {
    monthNames,
    capitalize,
    getRequestedMonth,
    getRequestedYear,
    defaultForm
} = require("../utils/date");

const { buildGroups, createRosterPngs } = require("./png-roster");

const PDF_COLUMNS = [0.075, 0.069, 0.081, 0.19375, 0.19375, 0.19375, 0.19375];
const HEADERS = ["Date", "Day", "Readings", "7:00 AM", "7:30 AM", "9:45 AM", "6:00 PM"];

function parseExportRequest(message, forms) {
    if (!/^(?:(?:please|pls|kindly|can you|could you)\s+)*(export|download)\b/i.test(message)) {
        return null;
    }

    const month = getRequestedMonth(message);
    const year = getRequestedYear(message);
    const format = /\b(excel|xlsx)\b/i.test(message) ? "xlsx" : "pdf";

    let form;

    if (month) {
        const matches = forms.filter(item =>
            Number(item.month) === month && (!year || Number(item.year) === year)
        );

        const label = `${capitalize(monthNames[month - 1])}${year ? ` ${year}` : ""}`;

        if (matches.length === 0) return { error: `I couldn't find a monthly form for ${label}.` };
        if (matches.length > 1) return { error: `I found more than one ${label} form. Which year do you mean?` };

        form = matches[0];
    } else {
        form = defaultForm(forms);
        if (!form) return { error: "There are no monthly forms yet." };
    }

    return { form, format };
}

function getRowHeight(row) {
    const values = [row.reading, ...row.slots].map(value => String(value || ""));
    const longest = Math.max(1, ...values.map(value => Math.ceil(value.length / 32)));
    return Math.max(28, longest * 13 + 12);
}

function isSpecial(value) {
    return /community|school|liturgy team|youth|sodality/i.test(String(value || ""));
}

function makeExcel(groups, form, res, fileBase) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(String(form.title).slice(0, 31));

    sheet.columns = [
        { width: 12 },
        { width: 10 },
        { width: 15 },
        { width: 25 },
        { width: 25 },
        { width: 25 },
        { width: 25 }
    ];

    sheet.mergeCells("A1:G1");
    sheet.getCell("A1").value = `LECTORS LIST FOR ${String(form.title).toUpperCase()}`;
    sheet.getCell("A1").font = { name: "Arial", size: 16, bold: true };
    sheet.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
    sheet.getRow(1).height = 30;

    sheet.mergeCells("A2:G2");
    sheet.getCell("A2").value = "MONTHLY LECTOR ROSTER";
    sheet.getCell("A2").font = { name: "Arial", size: 10, color: { argb: "FF555555" } };
    sheet.getCell("A2").alignment = { horizontal: "center" };
    sheet.getRow(2).height = 22;

    const header = sheet.addRow(HEADERS);
    header.height = 28;

    header.eachCell(cell => {
        cell.font = { name: "Arial", size: 10, bold: true };
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDEDEDE" } };
        cell.border = {
            top: { style: "medium", color: { argb: "FF222222" } },
            bottom: { style: "medium", color: { argb: "FF222222" } },
            left: { style: "thin", color: { argb: "FF222222" } },
            right: { style: "thin", color: { argb: "FF222222" } }
        };
    });

    for (const group of groups) {
        const firstRow = sheet.rowCount + 1;
        const groupStart = firstRow;

        for (const rosterRow of group.rows) {
            const row = sheet.addRow([
                group.date,
                group.day,
                rosterRow.reading,
                ...rosterRow.slots
            ]);

            row.height = getRowHeight(rosterRow);

            row.eachCell((cell, column) => {
                cell.font = { name: "Arial", size: 10 };
                cell.alignment = {
                    horizontal: column <= 3 || isSpecial(cell.value) ? "center" : "left",
                    vertical: "middle",
                    wrapText: true
                };

                cell.border = {
                    top: { style: "thin", color: { argb: "FF222222" } },
                    bottom: { style: "thin", color: { argb: "FF222222" } },
                    left: { style: "thin", color: { argb: "FF222222" } },
                    right: { style: "thin", color: { argb: "FF222222" } }
                };

                if (column <= 2) {
                    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F1F1" } };
                    cell.font = { name: "Arial", size: 10, bold: true };
                }

                if (isSpecial(cell.value)) {
                    cell.font = { name: "Arial", size: 10, bold: true };
                    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
                }
            });
        }

        const lastRow = sheet.rowCount;

        if (lastRow >= groupStart) {
            sheet.mergeCells(`A${groupStart}:A${lastRow}`);
            sheet.mergeCells(`B${groupStart}:B${lastRow}`);

            for (let column = 1; column <= 7; column++) {
                const cell = sheet.getRow(lastRow).getCell(column);
                cell.border = {
                    top: cell.border.top,
                    left: cell.border.left,
                    right: cell.border.right,
                    bottom: { style: "thick", color: { argb: "FF111111" } }
                };
            }
        }
    }

    sheet.views = [{ state: "frozen", ySplit: 3 }];
    sheet.pageSetup = {
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        paperSize: 9,
        printTitlesRow: "1:3"
    };
    sheet.pageSetup.margins = {
        left: 0.2, right: 0.2, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2
    };

    return workbook.xlsx.write(res).then(() => res.end());
}



async function makePdf(images, form, res, fileBase) {
    if (!Array.isArray(images) || images.length !== 2) {
        throw new Error("Expected exactly two roster PNG pages.");
    }

    const pages = await Promise.all(images.map(async item => {
        const metadata = await sharp(item.buffer).metadata();

        if (!metadata.width || !metadata.height) {
            throw new Error("Unable to read roster PNG dimensions.");
        }

        return {
            buffer: item.buffer,
            width: metadata.width,
            height: metadata.height
        };
    }));

    const doc = new PDFDocument({
        size: "A4",
        layout: "portrait",
        margin: 0
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename=${fileBase}.pdf`);
    doc.pipe(res);

    pages.forEach((page, index) => {
        if (index > 0) doc.addPage();

        const pageWidth = doc.page.width;
        const pageHeight = doc.page.height;
        const sideMargin = 18;
        const topMargin = 72;

        const scale = Math.min(
            (pageWidth - sideMargin * 2) / page.width,
            (pageHeight - topMargin - 8) / page.height
        );

        const width = page.width * scale;
        const height = page.height * scale;
        const x = sideMargin;
        const y = topMargin;

        doc.image(page.buffer, x, y, { width, height });
    });

    doc.end();
}

async function sendExport(res, authorization, formId, format) {
    const [forms, lectors, assignments] = await Promise.all([
        getMonthlyForms(authorization),
        getLectors(authorization),
        getAssignments(authorization, formId)
    ]);

    const form = forms.find(item => Number(item.id) === Number(formId));

    if (!form) {
        return res.status(404).json({ error: "Form not found." });
    }

    const lectorMap = new Map(lectors.map(lector => [Number(lector.id), lector]));
    const groups = buildGroups(assignments, lectorMap);

    const fileBase = `schedule-${form.year}-${String(form.month).padStart(2, "0")}`;

    if (format === "xlsx") {
        return makeExcel(groups, form, res, fileBase);
    }

    const images = await createRosterPngs(form, assignments, lectors);
    return makePdf(images, form, res, fileBase);
}

module.exports = {
    parseExportRequest,
    sendExport
};

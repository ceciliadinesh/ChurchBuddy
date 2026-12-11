const ExcelJS = require("exceljs");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const { extractImageText } = require("./image-ocr");

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_PDF_PAGES = 20;

function runCommand(command, args, { input, timeoutMs = 30000 } = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args);
        let stdout = Buffer.alloc(0);
        let stderr = "";

        const timer = setTimeout(() => {
            child.kill("SIGKILL");
            reject(new Error("File extraction timed out."));
        }, timeoutMs);

        child.stdout.on("data", chunk => {
            stdout = Buffer.concat([stdout, chunk]);

            if (stdout.length > MAX_TEXT_BYTES) {
                child.kill("SIGKILL");
                clearTimeout(timer);
                reject(new Error("Extracted content exceeds the 1 MB limit."));
            }
        });

        child.stderr.on("data", chunk => {
            stderr += chunk.toString().slice(0, 2000);
        });

        child.on("error", () => {
            clearTimeout(timer);
            reject(new Error("A required local extraction tool could not start."));
        });

        child.on("close", code => {
            clearTimeout(timer);

            if (code !== 0) {
                return reject(new Error("File extraction failed."));
            }

            resolve(stdout.toString("utf8"));
        });

        if (input) child.stdin.end(input);
        else child.stdin.end();
    });
}

function validateBuffer(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new Error("A file is required.");
    }

    if (buffer.length > MAX_FILE_BYTES) {
        throw new Error("File exceeds the 10 MB limit.");
    }
}

async function extractPdfText(buffer) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "churchbuddy-pdf-"));
    const pdfPath = path.join(directory, "upload.pdf");
    const prefix = path.join(directory, "page");

    try {
        await fs.writeFile(pdfPath, buffer);

        const info = await runCommand("pdfinfo", [pdfPath]);
        const pageMatch = info.match(/^Pages:\s+(\d+)/m);
        const pageCount = pageMatch ? Number(pageMatch[1]) : 0;

        if (!pageCount || pageCount > MAX_PDF_PAGES) {
            throw new Error(`PDF must contain between 1 and ${MAX_PDF_PAGES} pages.`);
        }

        const selectableText = await runCommand(
            "pdftotext",
            ["-layout", pdfPath, "-"]
        );

        if (selectableText.trim().length >= 40) {
            return {
                text: selectableText.trim(),
                engine: "pdftotext",
                pageCount
            };
        }

        await runCommand("pdftoppm", [
            "-f", "1",
            "-l", String(pageCount),
            "-r", "180",
            "-png",
            pdfPath,
            prefix
        ], { timeoutMs: 60000 });

        const pages = [];

        for (let page = 1; page <= pageCount; page++) {
            const imagePath = `${prefix}-${page}.png`;
            let imageBuffer;

            try {
                imageBuffer = await fs.readFile(imagePath);
            } catch {
                throw new Error(`Could not render PDF page ${page}.`);
            }

            const result = await extractImageText(imageBuffer);
            pages.push(`Page ${page}\n${result.text}`);
        }

        const text = pages.join("\n\n");

        if (Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES) {
            throw new Error("Extracted content exceeds the 1 MB limit.");
        }

        return {
            text,
            engine: "pdftotext+tesseract",
            pageCount
        };

    } finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
}

function cellText(cell) {
    if (!cell || cell.value == null) return "";
    return String(cell.text || cell.value).trim();
}

async function extractExcelText(buffer) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);

    const output = [];
    let recordNumber = 0;

    for (const sheet of workbook.worksheets) {
        if (sheet.rowCount === 0) continue;

        const firstRow = sheet.getRow(1);
        const headers = [];

        firstRow.eachCell({ includeEmpty: false }, (cell, column) => {
            headers[column] = cellText(cell).toLowerCase();
        });

        const nameColumn = headers.findIndex(header =>
            /\b(name|lector|reader)\b/i.test(header || "")
        );

        const hasHeader = nameColumn >= 0;
        const firstDataRow = hasHeader ? 2 : 1;
        const selectedNameColumn = hasHeader ? nameColumn : 1;

        for (let rowNumber = firstDataRow; rowNumber <= sheet.rowCount; rowNumber++) {
            const row = sheet.getRow(rowNumber);
            const name = cellText(row.getCell(selectedNameColumn));

            if (!name) continue;

            const details = [];

            row.eachCell({ includeEmpty: false }, (cell, column) => {
                if (column === selectedNameColumn) return;

                const value = cellText(cell);
                if (!value) return;

                const heading = hasHeader ? headers[column] : "";
                details.push(heading ? `${heading}: ${value}` : value);
            });

            recordNumber++;
            output.push([`${recordNumber}. ${name}`, ...details].join("\n"));
        }
    }

    const text = output.join("\n");

    if (!text.trim()) {
        throw new Error("No lector rows could be read from the Excel workbook.");
    }

    if (Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES) {
        throw new Error("Extracted content exceeds the 1 MB limit.");
    }

    return {
        text,
        engine: "exceljs",
        recordCount: recordNumber
    };
}

async function extractFileText(buffer, fileType) {
    validateBuffer(buffer);

    if (fileType === "image") {
        const result = await extractImageText(buffer);
        return { ...result, fileType: "image" };
    }

    if (fileType === "pdf") {
        const result = await extractPdfText(buffer);
        return { ...result, fileType: "pdf" };
    }

    if (fileType === "xlsx") {
        const result = await extractExcelText(buffer);
        return { ...result, fileType: "xlsx" };
    }

    throw new Error("Unsupported file type. Upload an image, PDF, or .xlsx file.");
}

module.exports = {
    extractFileText,
    MAX_FILE_BYTES,
    MAX_PDF_PAGES,
    MAX_TEXT_BYTES
};

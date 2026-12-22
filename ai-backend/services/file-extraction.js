const XLSX = require("xlsx");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { extractImageText } = require("./image-ocr");

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_PDF_PAGES = 20;

function runCommand(command, args, { timeoutMs = 30000 } = {}) {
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
        child.stderr.on("data", chunk => { stderr += chunk.toString().slice(0, 2000); });
        child.on("error", () => {
            clearTimeout(timer);
            reject(new Error("A required local extraction tool could not start."));
        });
        child.on("close", code => {
            clearTimeout(timer);
            if (code !== 0) return reject(new Error("File extraction failed."));
            resolve(stdout.toString("utf8"));
        });
    });
}

function validateBuffer(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new Error("A file is required.");
    if (buffer.length > MAX_FILE_BYTES) throw new Error("File exceeds the 10 MB limit.");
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

        const selectableText = await runCommand("pdftotext", ["-layout", pdfPath, "-"]);
        if (selectableText.trim().length >= 40) {
            return { text: selectableText.trim(), engine: "pdftotext", pageCount };
        }

        await runCommand("pdftoppm", [
            "-f", "1", "-l", String(pageCount), "-r", "180", "-png", pdfPath, prefix
        ], { timeoutMs: 60000 });

        const pages = [];
        for (let page = 1; page <= pageCount; page++) {
            const imageBuffer = await fs.readFile(`${prefix}-${page}.png`)
                .catch(() => { throw new Error(`Could not render PDF page ${page}.`); });
            const result = await extractImageText(imageBuffer);
            pages.push(`Page ${page}\n${result.text}`);
        }
        const text = pages.join("\n\n");
        if (Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES) {
            throw new Error("Extracted content exceeds the 1 MB limit.");
        }
        return { text, engine: "pdftotext+tesseract", pageCount };
    } finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
}

async function extractExcelText(buffer) {
    let workbook;
    try {
        workbook = XLSX.read(buffer, { type: "buffer", cellDates: true, raw: false });
    } catch {
        throw new Error("Could not read the Excel workbook.");
    }

    const output = [];
    let rowCount = 0;

    for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(sheet, {
            header: 1, raw: false, defval: "", blankrows: false
        });

        rows.forEach((row, index) => {
            const cells = row.map(value => String(value ?? "").trim());
            if (!cells.some(Boolean)) return;
            rowCount++;
            output.push(`[${sheetName} — Row ${index + 1}] ${cells.join(" | ")}`);
        });
    }

    const text = output.join("\n");
    if (!text.trim()) throw new Error("No readable rows were found in the Excel workbook.");
    if (Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES) {
        throw new Error("Extracted content exceeds the 1 MB limit.");
    }
    return { text, engine: "xlsx", sheetCount: workbook.SheetNames.length, rowCount };
}

function decodeXml(text) {
    return text
        .replace(/<w:tab\b[^>]*\/>/g, "\t")
        .replace(/<\/w:tc>/g, " | ")
        .replace(/<\/w:tr>/g, "\n")
        .replace(/<\/w:p>/g, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

async function extractDocxText(buffer) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "churchbuddy-docx-"));
    const docxPath = path.join(directory, "upload.docx");
    try {
        await fs.writeFile(docxPath, buffer);
        const xml = await runCommand("unzip", ["-p", docxPath, "word/document.xml"]);
        const text = decodeXml(xml);
        if (!text) throw new Error("No readable text was found in the Word document.");
        if (Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES) {
            throw new Error("Extracted content exceeds the 1 MB limit.");
        }
        return { text, engine: "docx-xml" };
    } finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
}

async function extractFileText(buffer, fileType) {
    validateBuffer(buffer);
    if (fileType === "image") return { ...(await extractImageText(buffer)), fileType };
    if (fileType === "pdf") return { ...(await extractPdfText(buffer)), fileType };
    if (fileType === "xlsx" || fileType === "xls") {
        return { ...(await extractExcelText(buffer)), fileType };
    }
    if (fileType === "docx") return { ...(await extractDocxText(buffer)), fileType };
    throw new Error("Unsupported file type. Upload an image, PDF, XLS, XLSX, or DOCX file.");
}

module.exports = { extractFileText, MAX_FILE_BYTES, MAX_PDF_PAGES, MAX_TEXT_BYTES };

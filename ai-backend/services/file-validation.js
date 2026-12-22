function detectFileType(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 8) {
        throw new Error("The uploaded file is empty or invalid.");
    }

    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image";
    if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image";
    if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image";
    if (buffer.toString("ascii", 0, 4) === "II*\0" || buffer.toString("ascii", 0, 4) === "MM\0*") return "image";
    if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") return "pdf";

    // Legacy Excel binary workbook (OLE Compound File).
    if (buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) {
        return "xls";
    }

    // Office Open XML files are ZIP containers. Identify their internal folder.
    if (buffer[0] === 0x50 && buffer[1] === 0x4b &&
        [0x03, 0x05, 0x07].includes(buffer[2]) &&
        [0x04, 0x06, 0x08].includes(buffer[3])) {
        const contents = buffer.toString("latin1");
        if (contents.includes("word/document.xml")) return "docx";
        if (contents.includes("xl/workbook.xml")) return "xlsx";
    }

    throw new Error("Unsupported file content. Upload an image, PDF, XLS, XLSX, or DOCX file.");
}

module.exports = { detectFileType };

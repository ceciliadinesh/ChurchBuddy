function detectFileType(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 8) {
        throw new Error("The uploaded file is empty or invalid.");
    }

    // JPEG
    if (
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
    ) return "image";

    // PNG
    if (buffer.subarray(0, 8).equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    )) return "image";

    // WebP
    if (
        buffer.toString("ascii", 0, 4) === "RIFF" &&
        buffer.toString("ascii", 8, 12) === "WEBP"
    ) return "image";

    // TIFF
    if (
        buffer.toString("ascii", 0, 4) === "II*\0" ||
        buffer.toString("ascii", 0, 4) === "MM\0*"
    ) return "image";

    // PDF
    if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
        return "pdf";
    }

    // XLSX is a ZIP-based Office Open XML file.
    if (
        buffer[0] === 0x50 &&
        buffer[1] === 0x4b &&
        [0x03, 0x05, 0x07].includes(buffer[2]) &&
        [0x04, 0x06, 0x08].includes(buffer[3])
    ) return "xlsx";

    throw new Error("File content does not match a supported image, PDF, or .xlsx format.");
}

module.exports = { detectFileType };

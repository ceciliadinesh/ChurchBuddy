const multer = require("multer");

const MAX_FILE_BYTES = 10 * 1024 * 1024;

const uploadAvailabilityFile = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 2, parts: 3 },
    fileFilter: (req, file, callback) => {
        const allowedTypes = new Set([
            "image/jpeg", "image/png", "image/webp", "image/tiff",
            "application/pdf",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "application/vnd.ms-excel",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ]);

        if (!allowedTypes.has(file.mimetype)) {
            return callback(new Error("Upload an image, PDF, XLS, XLSX, or DOCX file only."));
        }
        callback(null, true);
    }
}).single("file");

module.exports = { uploadAvailabilityFile, MAX_FILE_BYTES };

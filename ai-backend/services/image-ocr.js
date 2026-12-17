const sharp = require("sharp");
const { spawn } = require("child_process");

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_OCR_TEXT = 1024 * 1024;

async function extractImageText(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new Error("An image is required.");
    }

    if (buffer.length > MAX_IMAGE_BYTES) {
        throw new Error("Image exceeds the 8 MB limit.");
    }

    let normalizedImage;

    try {
        const image = sharp(buffer, {
            limitInputPixels: 25_000_000
        });

        const metadata = await image.metadata();

        if (!["jpeg", "png", "webp", "tiff"].includes(metadata.format)) {
            throw new Error("Unsupported image format.");
        }

        normalizedImage = await image
            .rotate()
            .resize({
                width: 3000,
                height: 3000,
                fit: "inside",
                withoutEnlargement: true
            })
            .png()
            .toBuffer();

    } catch (error) {
        if (error.message === "Unsupported image format.") {
            throw error;
        }

        throw new Error("The uploaded image is invalid or cannot be processed.");
    }

    return new Promise((resolve, reject) => {
        const process = spawn("tesseract", [
            "stdin",
            "stdout",
            "--psm",
            "11",
            "-l",
            "eng"
        ]);

        let output = "";
        let errorOutput = "";
        let settled = false;

        const finish = (error, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);

            if (error) reject(error);
            else resolve(result);
        };

        const timeout = setTimeout(() => {
            process.kill("SIGKILL");
            finish(new Error("Image OCR timed out."));
        }, 30000);

        process.stdout.setEncoding("utf8");
        process.stdout.on("data", chunk => {
            output += chunk;

            if (Buffer.byteLength(output, "utf8") > MAX_OCR_TEXT) {
                process.kill("SIGKILL");
                finish(new Error("Extracted text exceeds the allowed limit."));
            }
        });

        process.stderr.setEncoding("utf8");
        process.stderr.on("data", chunk => {
            errorOutput += chunk.slice(0, 2000);
        });

        process.on("error", () => {
            finish(new Error("Local OCR service could not start."));
        });

        process.on("close", code => {
            if (settled) return;

            if (code !== 0) {
                return finish(new Error("Image text extraction failed."));
            }

            const text = output.trim();

            if (!text) {
                return finish(new Error("No readable text was found in the image."));
            }

            finish(null, {
                text,
                characterCount: text.length,
                engine: "tesseract"
            });
        });

        process.stdin.on("error", () => {
            finish(new Error("Unable to send image to OCR."));
        });

        process.stdin.end(normalizedImage);
    });
}

module.exports = {
    extractImageText,
    MAX_IMAGE_BYTES
};

const assert = require("node:assert/strict");
const path = require("node:path");
const { once } = require("node:events");
const express = require("express");

const root = __dirname;

function mockModule(relativePath, exports) {
    const filename = path.join(root, relativePath);

    require.cache[filename] = {
        id: filename,
        filename,
        loaded: true,
        exports
    };
}

const forms = [
    {
        id: 999,
        month: 12,
        year: 2026,
        title: "December 2026"
    }
];

// Fictional data only. No database or real authentication.
mockModule("services/fastapi.js", {
    getMonthlyForms: async () => forms,
    getLectors: async () => [],
    getAssignments: async () => []
});

const { parseExportRequest, sendExport } = require("./exports/export");
const { createRosterPngs } = require("./exports/png-roster");

async function main() {
    const parsed = parseExportRequest(
        "Export December 2026 to Excel",
        forms
    );

    assert.equal(parsed?.form.id, 999);
    assert.equal(parsed?.format, "xlsx");
    console.log("PASS: Excel export request parsing");

    const pngs = await createRosterPngs(forms[0], [], []);

    assert.equal(pngs.length, 2);
    for (const png of pngs) {
        assert.equal(png.contentType, "image/png");
        assert.deepEqual(
            [...png.buffer.subarray(0, 8)],
            [137, 80, 78, 71, 13, 10, 26, 10]
        );
    }
    console.log("PASS: Two valid PNG roster pages generated");

    const app = express();

    app.get("/export/:format", async (req, res) => {
        try {
            await sendExport(res, "offline-test", 999, req.params.format);
        } catch (error) {
            console.error("Export test route error:", error.message);
            if (!res.headersSent) {
                res.status(500).send("Export test failed");
            }
        }
    });

    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");

    try {
        const address = server.address();
        const baseUrl = `http://127.0.0.1:${address.port}`;

        const excelResponse = await fetch(`${baseUrl}/export/xlsx`);
        const excelBytes = Buffer.from(await excelResponse.arrayBuffer());

        assert.equal(excelResponse.status, 200);
        assert.deepEqual(
            [...excelBytes.subarray(0, 2)],
            [0x50, 0x4b]
        );
        console.log("PASS: Excel endpoint returns a valid XLSX ZIP stream");

        const pdfResponse = await fetch(`${baseUrl}/export/pdf`);
        const pdfBytes = Buffer.from(await pdfResponse.arrayBuffer());

        assert.equal(pdfResponse.status, 200);
        assert.equal(pdfBytes.subarray(0, 4).toString(), "%PDF");
        assert.match(
            pdfResponse.headers.get("content-disposition") || "",
            /schedule-2026-12\.pdf/
        );
        console.log("PASS: PDF endpoint returns a valid PDF attachment");

        console.log("\nExport tests passed: 4/4");
    } finally {
        server.close();
        await once(server, "close");
    }
}

main().catch(error => {
    console.error("\nExport tests failed:", error);
    process.exitCode = 1;
});

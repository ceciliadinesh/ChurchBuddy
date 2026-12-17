const assert = require("node:assert/strict");

const { parseMonthlyInput } = require("./services/monthly-input-parser");
const {
    createAvailabilitySubmissionPreview
} = require("./services/availability-submission-preview");
const { createRosterPngs } = require("./exports-png-roster");

async function main() {
    // Monthly input parser: selected month and year are respected.
    const monthly = parseMonthlyInput(
        "Monthly schedule: December 2026\nSpecial Services:\n25 December 2026 - Christmas",
        { month: 12, year: 2026 }
    );
    assert.equal(monthly.month, 12);
    assert.equal(monthly.year, 2026);
    assert.ok(Array.isArray(monthly.special_services));
    console.log("PASS: Monthly input parser");

    // Missing responsibilities and Mass preference must never be guessed.
    const incomplete = createAvailabilitySubmissionPreview(
        [{
            lector_id: 101,
            day_availability: "all_days",
            available_days: [],
            responsibilities: [],
            unavailable_dates: []
        }],
        { monthlyFormId: 1, month: 12, year: 2026 }
    );

    assert.equal(incomplete[0].ready_for_submission, false);
    assert.ok(
        incomplete[0].warnings.some(w => w.includes("Responsibilities"))
    );
    assert.ok(
        incomplete[0].warnings.some(w => w.includes("Mass preference"))
    );
    console.log("PASS: Incomplete availability requires confirmation");

    // A complete, explicit entry can be marked ready.
    const complete = createAvailabilitySubmissionPreview(
        [{
            lector_id: 102,
            mass_preference: "Both",
            day_availability: "all_days",
            available_days: [],
            responsibilities: ["Angelus", "Reading", "POF"],
            unavailable_dates: [],
            warnings: []
        }],
        { monthlyFormId: 1, month: 12, year: 2026 }
    );

    assert.equal(complete[0].ready_for_submission, true);
    console.log("PASS: Complete availability preview");

    // Generate two PNG pages entirely in memory using fictional data.
    const pages = await createRosterPngs(
        { year: 2026, month: 12 },
        [{
            assignment_date: "2026-12-06",
            mass_time: "7:00 AM",
            responsibility: "Angelus",
            lector_id: 103,
            lector_name: "Test Lector"
        }],
        [{ id: 103, first_name: "Test", last_name: "Lector" }]
    );

    assert.equal(pages.length, 2);
    for (const page of pages) {
        assert.equal(page.contentType, "image/png");
        assert.ok(Buffer.isBuffer(page.buffer));
        assert.ok(page.buffer.length > 0);
        assert.deepEqual(page.buffer.subarray(1, 4), Buffer.from("PNG"));
    }
    console.log("PASS: Two PNG roster pages generated");

    console.log("\nAll offline integration checks passed.");
}

main().catch(error => {
    console.error("Offline integration test failed:", error);
    process.exitCode = 1;
});

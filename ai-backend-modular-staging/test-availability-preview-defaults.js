const assert = require("assert");
const { createAvailabilitySubmissionPreview } = require("./services/availability-submission-preview");

const [preview] = createAvailabilitySubmissionPreview([{
    source_number: 1,
    source_name: "Example Lector",
    matched_name: "Example Lector",
    lector_id: 42,
    day_availability: "weekdays",
    available_days: [],
    mass_preference: "Morning",
    responsibilities: [],
    unavailable_dates: [],
    warnings: []
}], { monthlyFormId: 10, month: 12, year: 2026 });

assert.deepStrictEqual(
    preview.submission_payload.responsibilities,
    ["Angelus", "Reading", "POF"]
);
assert.strictEqual(preview.responsibilities_defaulted, true);
assert.strictEqual(preview.ready_for_submission, true);
assert(!Object.prototype.hasOwnProperty.call(
    preview.submission_payload,
    "responsibilities_defaulted"
));

console.log("Availability submission-preview default tests passed.");

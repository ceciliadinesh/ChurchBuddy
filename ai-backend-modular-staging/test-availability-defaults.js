const assert = require("assert");
const { parseAvailabilityImageText } = require("./services/availability-image-parser");

const lectors = [
    { id: 1, first_name: "Rubina", last_name: "D'mello", is_active: true },
    { id: 2, first_name: "Varghese", last_name: "Paulose", is_active: true },
    { id: 3, first_name: "Pramila", last_name: "Pinto", is_active: true }
];

const input = [
    "1. Rubina D'mello 7 am mass Monday to Saturday",
    "2. Varghese Paulose 7 am only Angelus Monday to Saturday 3. Pramila Pinto 6 pm Monday to Sunday"
].join("\n");

const parsed = parseAvailabilityImageText(input, { lectors, year: 2026 });

assert.strictEqual(parsed.length, 3, "Should split joined numbered entries");

const rubina = parsed.find(item => item.source_name === "Rubina D'mello");
assert.deepStrictEqual(
    rubina.responsibilities,
    ["Angelus", "Reading", "POF"],
    "Unspecified duties should default to all supported responsibilities"
);
assert.strictEqual(rubina.responsibilities_defaulted, true);
assert(!rubina.warnings.some(warning => warning.includes("responsibilities")));

const varghese = parsed.find(item => item.source_name === "Varghese Paulose");
assert.deepStrictEqual(
    varghese.responsibilities,
    ["Angelus"],
    "An explicit Angelus-only restriction must remain unchanged"
);
assert.strictEqual(varghese.responsibilities_defaulted, false);

const pramila = parsed.find(item => item.source_name === "Pramila Pinto");
assert.deepStrictEqual(
    pramila.responsibilities,
    ["Angelus", "Reading", "POF"],
    "A second entry joined to the previous line should also receive default duties"
);

console.log("Availability default-duty tests passed.");

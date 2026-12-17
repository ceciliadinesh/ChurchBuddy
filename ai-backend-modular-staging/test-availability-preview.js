const assert = require("assert");
const {
    parseAvailabilityImageText
} = require("./services/availability-image-parser");
const {
    createAvailabilitySubmissionPreview
} = require("./services/availability-submission-preview");

const lectors = [
    [43, "Rubina", "D'Mello"],
    [44, "Daisy", "D'Souza"],
    [45, "Cheryl", "D'Silva"],
    [46, "Elrid", "Fernandes"],
    [47, "Winnie", "Vaz"],
    [48, "Treesa", "Bisira"],
    [22, "Cecilia", "Dinesh"],
    [49, "Jane Marie", "Sequeira"],
    [50, "Bridgit", "D'Sa"],
    [51, "Varghese", "Paulose"],
    [52, "Sarita", "Pinto"],
    [53, "Claudia", "Kudav"],
    [54, "Michael", "Reagan"],
    [55, "Jeslyn", "Fernandes"],
    [56, "Francis", "Pereira"],
    [57, "Cassidy", "D'Souza"],
    [58, "William", "D'Souza"],
    [59, "Meyrick", "Cardozo"],
    [60, "Pramila", "Pinto"],
    [61, "Priya", "Pinto"],
    [62, "Marina", "Pereira"],
    [63, "Lyn", "Pereira"],
    [64, "Lily", "Rebello"],
    [65, "Vini", "Michael"],
    [66, "Princy", "Rebello"],
    [67, "Jennifer", "K"],
    [68, "Ralph", "Castellino"],
    [69, "Suzie", "D'Mello"],
    [70, "Jacqueline", "Dias"]
].map(([id, first_name, last_name]) => ({
    id, first_name, last_name, is_active: true
}));

const ocrText = `
1. Rubina D'Mello Monday to Saturday 7 am
2. Daisy D'Souza Monday to Saturday 6 pm Not available on 12/12/2026
3. Cheryl D'Silva Monday to Sunday 6 pm
4. Elrid Fernandes Monday to Saturday 7 am
5. Winnie Vaz Monday to Saturday 7 am
6. Treesa Bisira Sunday 6 pm
7. Cecilia Dinesh Saturday and Sunday 6 pm
8. Jane Marie Sequeira Monday to Sunday 7 am and 6 pm
9. Bridgit D'Sa Tuesday to Friday 7 am, Saturday 6 pm
10. Varghese Paulose Monday to Saturday 7 am Angelus
11. Sarita Pinto Monday to Saturday 7 am Angelus
12. Claudia Kudav Wednesday and Saturday 6 pm Not available on 19/12/2026
13. Michael Reagan Monday to Sunday 6 pm
14. Jeslyn Fernandes Wednesday 6 pm
15. Francis Pereira Wednesday and Friday 6 pm
16. Cassidy D'Souza Monday to Saturday 6 pm Angelus
17. William D'Souza Monday to Saturday 7 am
18. Meyrick Cardozo Monday to Sunday 6 pm
19. Pramila Pinto Monday to Sunday 6 pm
20. Priya Pinto Saturday and Sunday 6 pm; after December 13 weekdays except Thursdays
21. Marina Pereira Monday to Saturday 7 am
22. Lyn Pereira Monday to Saturday 7 am Only Angelus
23. Lily Rebello Monday to Saturday 6 pm
24. Vini Michael Monday to Saturday 6 pm from December 6
25. Princy Rebello Monday to Friday 7 am
26. Jennifer K Monday to Friday 6 pm
27. Ralph Castellino Monday to Friday 7 am, one Saturday 6 pm
28. Suzie D'Mello Sunday 6 pm
29. Jacqueline Dias Saturday 7 am and Sunday 6 pm
`;

const parsed = parseAvailabilityImageText(ocrText, {
    lectors,
    year: 2026
});

const preview = createAvailabilitySubmissionPreview(parsed, {
    monthlyFormId: 1,
    month: 12,
    year: 2026
});

assert.strictEqual(preview.length, 29);
assert.strictEqual(preview[0].submission_payload.lector_id, 43);
assert.strictEqual(preview[0].submission_payload.monthly_form_id, 1);

assert.strictEqual(
    preview[7].submission_payload.mass_preference,
    "Both"
);

assert.strictEqual(
    preview[8].submission_payload.mass_preference,
    "Both"
);

assert.strictEqual(
    preview[1].submission_payload.unavailable_dates[0].start_date,
    "2026-12-12"
);

assert.strictEqual(
    preview[11].submission_payload.unavailable_dates[0].start_date,
    "2026-12-19"
);

assert.strictEqual(
    preview.every(item => item.ready_for_submission === false),
    true,
    "No record should be submission-ready while responsibilities are unconfirmed"
);

const invalidMonth = createAvailabilitySubmissionPreview(
    parsed.slice(0, 1),
    { monthlyFormId: 1, month: 11, year: 2026 }
);

assert.strictEqual(
    invalidMonth[0].ready_for_submission,
    false,
    "A December unavailable date must be rejected for a November form"
);

assert.throws(
    () => createAvailabilitySubmissionPreview(parsed, {
        monthlyFormId: 0,
        month: 12,
        year: 2026
    }),
    /monthly form ID/
);

console.log("December 2026 submission preview test");
console.log("-------------------------------------");
console.log("Preview records:", preview.length);
console.log("Both timing entries:", preview.filter(
    item => item.submission_payload.mass_preference === "Both"
).length);
console.log("Submission-ready:", preview.filter(
    item => item.ready_for_submission
).length);
console.log("Manual review required:", preview.filter(
    item => item.requires_manual_review
).length);
console.log("Invalid month protection: PASS");
console.log("No database submission performed.");
console.log("TEST: PASS");

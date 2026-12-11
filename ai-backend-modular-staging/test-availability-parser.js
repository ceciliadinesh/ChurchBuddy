const assert = require("assert");
const { parseAvailabilityImageText } = require("./services/availability-image-parser");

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

const results = parseAvailabilityImageText(ocrText, {
    lectors,
    year: 2026
});

assert.strictEqual(results.length, 29, "Expected 29 entries");

const unmatched = results.filter(item => item.lector_id === null);
assert.strictEqual(unmatched.length, 0, "All names should match");

const reviewNumbers = [8, 9, 20, 24, 27, 29];
for (const number of reviewNumbers) {
    assert.strictEqual(
        results[number - 1].requires_manual_review,
        true,
        `Entry ${number} should require manual review`
    );
}

assert.strictEqual(results[1].unavailable_dates[0].start_date, "2026-12-12");
assert.strictEqual(results[11].unavailable_dates[0].start_date, "2026-12-19");

const inactiveDuplicate = [
    ...lectors,
    { id: 999, first_name: "Rubina", last_name: "D'Mello", is_active: false }
];

const duplicateTest = parseAvailabilityImageText(
    "1. Rubina D'Mello Monday to Saturday 7 am",
    { lectors: inactiveDuplicate, year: 2026 }
);

assert.strictEqual(duplicateTest[0].lector_id, 43);
assert.strictEqual(duplicateTest[0].requires_manual_review, true);

console.log("December 2026 parser test");
console.log("-------------------------");
console.log("Entries:", results.length);
console.log("Matched:", results.length - unmatched.length);
console.log("Unmatched:", unmatched.length);
const actualReview = results.filter(item => item.requires_manual_review);
assert.strictEqual(actualReview.length, 29, "All entries should require responsibility confirmation");

console.log("Entries requiring manual review:", actualReview.length);
for (const item of actualReview) {
    console.log(`  ${item.source_number}. ${item.source_name}: ${item.warnings.join(" | ")}`);
}
console.log("Daisy unavailable date:", results[1].unavailable_dates[0].start_date);
console.log("Claudia unavailable date:", results[11].unavailable_dates[0].start_date);
console.log("Inactive duplicate ignored:", duplicateTest[0].lector_id === 43);
console.log("TEST: PASS");

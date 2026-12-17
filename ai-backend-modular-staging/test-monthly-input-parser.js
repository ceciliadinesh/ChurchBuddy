const assert = require("assert");
const { parseMonthlyInput } = require("./services/monthly-input-parser");

const sample = `
DECEMBER 2026
SPECIAL MASSES AND COMMUNITY SERVICES
Thu Dec 3: 7:00 am Men's Sodality; 6:00 pm Men's Sodality
Fri Dec 4: 6:00 pm SSVP
Sun Dec 6: 7:30 am St. Luke Community; 9:45 am Sunday School
Tue Dec 8: 7:00 am and 6:00 pm Ladies Sodality
Sun Dec 13: 7:30 am St. Lucy Community; 9:45 am Parish Youth
Sun Dec 20: 7:30 am Family Service and Environment Team; 9:45 am Confirmand
Thu Dec 24: 10:00 pm Vigil Mass, Zone III
Fri Dec 25: 8:30 am Christmas Day Mass, Zone I
Sun Dec 27: 7:30 am Parish Pastoral Council; 9:45 am Parish Youth; 6:00 pm St. John Community
Thu Dec 31: 10:00 pm Vigil Mass, Zone II
Fri Jan 1, 2027: 7:30 am Zone III; 9:45 am Zone III
`;

const result = parseMonthlyInput(sample, { month: 12, year: 2026 });

assert.strictEqual(result.special_services.length, 17, "Should parse 17 December services");
assert.strictEqual(
    result.special_services.filter(x => x.is_frozen_sunday_slot).length,
    8,
    "Should identify 8 frozen Sunday slots"
);

const dec8 = result.special_services.filter(x => x.date === "2026-12-08");
assert.strictEqual(dec8.length, 2, "December 8 should have two services");
assert.deepStrictEqual(
    dec8.map(x => [x.time, x.service_name]),
    [
        ["07:00", "Ladies Sodality"],
        ["18:00", "Ladies Sodality"]
    ],
    "Both December 8 services should share the correct name"
);

assert(
    !result.special_services.some(x => x.date.startsWith("2027-01")),
    "January 1, 2027 must not be included"
);

assert(
    result.special_services.every(x =>
        !x.is_frozen_sunday_slot ||
        (new Date(`${x.date}T00:00:00Z`).getUTCDay() === 0 &&
         ["07:30", "09:45"].includes(x.time))
    ),
    "Frozen slots must only be Sunday 7:30 am or 9:45 am"
);

console.log("Monthly input parser tests passed.");
console.log("December services:", result.special_services.length);
console.log("Frozen Sunday slots:", result.special_services.filter(x => x.is_frozen_sunday_slot).length);
console.log("December 8 shared service names: PASS");
console.log("January 2027 exclusion: PASS");

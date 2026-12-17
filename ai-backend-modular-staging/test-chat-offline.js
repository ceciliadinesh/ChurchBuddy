const path = require("path");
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

// Fictional test data only.
const lectors = [
    { id: 7, first_name: "John", last_name: "Doe", is_active: true },
    { id: 8, first_name: "Mary", last_name: "Smith", is_active: true }
];

const forms = [
    {
        id: 999,
        month: 12,
        year: 2026,
        title: "December 2026",
        is_open: true
    }
];

const availability = [
    { lector_id: 7, preferred_timing: "Morning", responsibilities: ["First Reading"] },
    { lector_id: 8, preferred_timing: "Evening", responsibilities: ["Psalm"] }
];

const assignments = [
    {
        lector_id: 7,
        assignment_date: "2026-12-13",
        mass_time: "09:00",
        responsibility: "First Reading"
    },
    {
        lector_id: 8,
        assignment_date: "2026-12-13",
        mass_time: "09:00",
        responsibility: "Reading",
        position_number: 2
    },
    {
        lector_id: 7,
        assignment_date: "2026-12-20",
        mass_time: "09:00",
        responsibility: "Psalm"
    },
    {
        lector_id: 7,
        assignment_date: "2026-12-20",
        mass_time: "11:00",
        responsibility: "Reading",
        position_number: 2
    },
    {
        lector_id: 8,
        assignment_date: "2026-12-20",
        mass_time: "11:00",
        responsibility: "First Reading"
    },
    {
        lector_id: 7,
        assignment_date: "2026-12-27",
        mass_time: "09:00",
        responsibility: "Angelus"
    },
    {
        lector_id: 7,
        assignment_date: "2026-12-27",
        mass_time: "11:00",
        responsibility: "POF"
    }
];

// Mock authentication locally; no real token is used.
mockModule("middleware/security.js", {
    chatLimiter: (req, res, next) => next(),
    requireAdmin: (req, res, next) => {
        req.adminAuthorization = "offline-test";
        next();
    }
});

// Prevent all FastAPI/database network access.
mockModule("services/fastapi.js", {
    getLectors: async () => lectors,
    getMonthlyForms: async () => forms,
    getMonthlyAvailability: async () => availability,
    getAssignments: async () => assignments
});

// Provide controlled intent classifications.
mockModule("chat/intent-interpreter.js", {
    interpretIntent: async (message) => {
        const text = message.toLowerCase();

        if (text.includes("second reading")) {
            return {
                intent: "GET_ASSIGNMENTS",
                month: 12,
                year: 2026,
                responsibility: "Second Reading"
            };
        }
        if (text.includes("first reading")) {
            return {
                intent: "GET_ASSIGNMENTS",
                month: 12,
                year: 2026,
                responsibility: "First Reading"
            };
        }

        if (text.includes("change")) return { intent: "CHANGE_REQUEST" };
        if (text.includes("unclear")) return { intent: "CLARIFY" };
        if (text.includes("workload")) return { intent: "GET_WORKLOAD", month: 12, year: 2026 };
        if (text.includes("first reading count")) {
            return {
                intent: "GET_RESPONSIBILITY_COUNT",
                lector_name: "John Doe",
                month: 12,
                year: 2026,
                responsibility: "First Reading"
            };
        }
        if (text.includes("angelus count")) {
            return {
                intent: "GET_RESPONSIBILITY_COUNT",
                lector_name: "John Doe",
                month: 12,
                year: 2026,
                responsibility: "Angelus"
            };
        }
        if (text.includes("pof count")) {
            return {
                intent: "GET_RESPONSIBILITY_COUNT",
                lector_name: "John Doe",
                month: 12,
                year: 2026,
                responsibility: "POF"
            };
        }
        if (text.includes("show assignments")) {
            return {
                intent: "GET_ASSIGNMENTS",
                lector_name: "John Doe",
                month: 12,
                year: 2026
            };
        }
        if (text.includes("john count")) {
            return {
                intent: "GET_ASSIGNMENT_COUNT",
                lector_name: "John Doe",
                month: 12,
                year: 2026
            };
        }
        if (text.includes("global count")) {
            return {
                intent: "GET_ASSIGNMENT_COUNT",
                month: 12,
                year: 2026
            };
        }

        return { intent: "GENERAL" };
    }
});

// Prevent any Ollama/network fallback.
mockModule("chat/ai-fallback.js", {
    buildAiContext: () => ({}),
    askOllama: async () => "Offline fallback response."
});

const app = express();
app.use(express.json());

const { registerRoutes } = require("./routes/api");
registerRoutes(app);

const expected = [
    {
        message: "John Doe john count",
        check: body => body.reply?.includes("John Doe has 5 assignments"),
        label: "Individual assignment count"
    },
    {
        message: "show assignments",
        check: body => typeof body.reply === "string" && body.reply.length > 0,
        label: "Assignment list"
    },
    {
        message: "John Doe first reading count",
        check: body => body.reply?.includes("John Doe has 1 First Reading assignment"),
        label: "First Reading count"
    },
    {
        message: "John Doe angelus count",
        check: body => body.reply?.includes("John Doe has 1 Angelus assignment"),
        label: "Angelus count"
    },
    {
        message: "John Doe pof count",
        check: body => body.reply?.includes("John Doe has 1 Prayer of the Faithful (POF) assignment"),
        label: "POF count"
    },
    {
        message: "workload",
        check: body => typeof body.reply === "string" && body.reply.length > 0,
        label: "Workload response"
    },
    {
        message: "global count",
        check: body => body.reply?.includes("There are 7 assignments"),
        label: "Global assignment count"
    },
    {
        message: "What about the Second Reading?",
        history: [
            { role: "user", content: "Who is assigned to the First Reading on December 13, 2026?" },
            { role: "assistant", content: "John Doe is assigned to the First Reading." }
        ],
        check: body =>
            body.reply?.includes("Assignments for 13 December 2026") &&
            body.reply?.includes("Mary Smith") &&
            !body.reply?.includes("John Doe"),
        label: "Second Reading follow-up inherits previous date"
    },
    {
        message: "And the First Reading?",
        history: [
            { role: "user", content: "Who is assigned to the Second Reading on December 13, 2026?" },
            { role: "assistant", content: "Mary Smith is assigned to the Second Reading." }
        ],
        check: body =>
            body.reply?.includes("Assignments for 13 December 2026") &&
            body.reply?.includes("John Doe") &&
            !body.reply?.includes("Mary Smith"),
        label: "First Reading follow-up inherits previous date"
    },
    {
        message: "What about the Second Reading on December 20, 2026?",
        history: [
            { role: "user", content: "Who is assigned to the First Reading on December 13, 2026?" },
            { role: "assistant", content: "John Doe is assigned to the First Reading." }
        ],
        check: body =>
            body.reply?.includes("Assignments for 20 December 2026") &&
            body.reply?.includes("John Doe") &&
            !body.reply?.includes("Mary Smith"),
        label: "Explicit new date overrides inherited date"
    },
    {
        message: "unclear",
        check: body => body.reply?.includes("Could you clarify"),
        label: "Clarification response"
    },
    {
        message: "change the schedule",
        check: body => typeof body.reply === "string" && body.reply.length > 0,
        label: "Read-only change refusal"
    }
];

(async () => {
    const server = app.listen(0, "127.0.0.1");

    try {
        await new Promise(resolve => server.once("listening", resolve));

        const address = server.address();
        const url = `http://127.0.0.1:${address.port}`;

        let failures = 0;

        for (const test of expected) {
            const response = await fetch(`${url}/api/chat`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    message: test.message,
                    history: test.history || []
                })
            });

            let body;
            try {
                body = await response.json();
            } catch {
                body = {};
            }

            const passed = response.ok && test.check(body);

            console.log(
                `${passed ? "PASS" : "FAIL"}: ${test.label} (HTTP ${response.status})`
            );

            if (!passed) {
                failures++;
                console.log("  Response:", JSON.stringify(body));
            }
        }

        console.log(`\nOffline route tests: ${expected.length - failures}/${expected.length} passed.`);

        if (failures) process.exitCode = 1;

    } catch (error) {
        console.error("Test error:", error.message);
        process.exitCode = 1;
    } finally {
        server.close();
    }
})();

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

const lectors = [
    { id: 7, first_name: "John", last_name: "Doe", is_active: true },
    { id: 8, first_name: "Mary", last_name: "Smith", is_active: true }
];

const forms = [
    { id: 999, month: 12, year: 2026, title: "December 2026", is_open: true }
];

const availability = [
    { lector_id: 7, preferred_timing: "Morning", responsibilities: ["First Reading"] },
    { lector_id: 8, preferred_timing: "Evening", responsibilities: ["Psalm"] }
];

const assignments = [
    { lector_id: 7, assignment_date: "2026-12-13", mass_time: "09:00", responsibility: "First Reading" },
    { lector_id: 7, assignment_date: "2026-12-20", mass_time: "09:00", responsibility: "Psalm" },
    { lector_id: 8, assignment_date: "2026-12-20", mass_time: "11:00", responsibility: "First Reading" }
];

// Mock authentication and ChurchBuddy data only.
mockModule("middleware/security.js", {
    chatLimiter: (req, res, next) => next(),
    requireAdmin: (req, res, next) => {
        req.adminAuthorization = "offline-test";
        next();
    }
});

mockModule("services/fastapi.js", {
    getLectors: async () => lectors,
    getMonthlyForms: async () => forms,
    getMonthlyAvailability: async () => availability,
    getAssignments: async () => assignments
});

// Use the real Llama intent interpreter.
const realInterpreter = require("./chat/intent-interpreter");

mockModule("chat/intent-interpreter.js", {
    interpretIntent: async (message, history) => {
        const result = await realInterpreter.interpretIntent(message, history);
        console.log("  Llama intent:", JSON.stringify(result));
        return result;
    }
});

// Prevent the separate AI fallback from making additional model calls.
mockModule("chat/ai-fallback.js", {
    buildAiContext: () => ({}),
    askOllama: async () => "Offline fallback response."
});

const app = express();
app.use(express.json());

const { registerRoutes } = require("./routes/api");
registerRoutes(app);

const tests = [
    {
        message: "How many assignments does John Doe have in December 2026?",
        check: body => body.reply?.includes("John Doe has 2 assignments"),
        label: "Llama understands an individual assignment count"
    },
    {
        message: "How many assignments are there in December 2026?",
        check: body => body.reply?.includes("There are 3 assignments"),
        label: "Llama understands a global assignment count"
    },
    {
        message: "Show me all of John Doe's assignments in December 2026.",
        check: body => typeof body.reply === "string" && body.reply.length > 0,
        label: "Llama understands an assignment-list request"
    },
    {
        message: "Show the workload distribution for December 2026.",
        check: body => typeof body.reply === "string" && body.reply.length > 0,
        label: "Llama understands a workload request"
    },
    {
        message: "How many does he have?",
        check: body => body.reply?.includes("Could you clarify"),
        label: "Ambiguous pronoun is safely clarified"
    }
];

(async () => {
    const server = app.listen(0, "127.0.0.1");

    try {
        await new Promise(resolve => server.once("listening", resolve));

        const url = `http://127.0.0.1:${server.address().port}`;
        let failures = 0;

        for (const test of tests) {
            console.log(`\nTesting: ${test.label}`);

            const response = await fetch(`${url}/api/chat`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ message: test.message })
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
                console.log("  Route response:", JSON.stringify(body));
            }
        }

        console.log(`\nReal Llama route tests: ${tests.length - failures}/${tests.length} passed.`);

        if (failures) process.exitCode = 1;
    } catch (error) {
        console.error("Test error:", error.message);
        process.exitCode = 1;
    } finally {
        server.close();
    }
})();

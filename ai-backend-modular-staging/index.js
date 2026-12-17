const express = require("express");

const { PORT } = require("./config");

const {
    helmetMiddleware,
    corsMiddleware
} = require("./middleware/security");

const { registerRoutes } = require("./routes/api");

const app = express();

app.use(helmetMiddleware);
app.use(corsMiddleware);
app.use(express.json({ limit: "20kb" }));

registerRoutes(app);

app.listen(PORT, "127.0.0.1", () => {
    console.log(`ChurchBuddy AI staging backend running on http://127.0.0.1:${PORT}`);
});

const axios = require("axios");
const path = require("path");

// Load the Python service credentials without printing them.
// Existing environment variables take precedence.
require("dotenv").config({
    path: path.join(__dirname, "../../python-ai-service/.env")
});

const PYTHON_AI_URL = process.env.PYTHON_AI_URL || "http://127.0.0.1:8001";
const PYTHON_AI_TOKEN = process.env.PYTHON_AI_TOKEN;
const ALLOWED_MODELS = ["llama3.2:3b", "qwen2.5:3b"];

async function generateWithPythonAI(prompt, model = "llama3.2:3b") {
    if (typeof prompt !== "string" || !prompt.trim()) {
        throw new Error("Python AI prompt must not be empty");
    }
    if (!PYTHON_AI_TOKEN) {
        throw new Error("Python AI service token is not configured");
    }
    if (!ALLOWED_MODELS.includes(model)) {
        throw new Error("Python AI model is not allowed");
    }

    try {
        const response = await axios.post(
            `${PYTHON_AI_URL}/generate`,
            { model, prompt },
            {
                timeout: 125000,
                headers: { Authorization: `Bearer ${PYTHON_AI_TOKEN}` }
            }
        );
        return response.data?.response;
    } catch (error) {
        if (error.response) {
            throw new Error(`Python AI service returned HTTP ${error.response.status}`);
        }
        if (error.code === "ECONNABORTED") {
            throw new Error("Python AI service request timed out");
        }
        throw new Error("Cannot connect to Python AI service");
    }
}

module.exports = { generateWithPythonAI };

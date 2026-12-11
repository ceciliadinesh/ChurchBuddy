const axios = require("axios");

const { PYTHON_AI_URL, PYTHON_AI_TOKEN } = require("../config");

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
                headers: {
                    Authorization: `Bearer ${PYTHON_AI_TOKEN}`
                }
            }
        );

        return response.data;
    } catch (error) {
        if (error.response) {
            throw new Error(
                `Python AI service returned HTTP ${error.response.status}`
            );
        }

        if (error.code === "ECONNABORTED") {
            throw new Error("Python AI service request timed out");
        }

        throw new Error("Cannot connect to Python AI service");
    }
}

module.exports = {
    generateWithPythonAI
};

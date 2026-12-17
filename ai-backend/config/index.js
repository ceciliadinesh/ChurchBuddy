const PORT = Number(process.env.PORT || 3002);
const FASTAPI_URL = process.env.FASTAPI_URL || "http://127.0.0.1:8000";
const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434/api/generate";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3.2:3b";
const OLLAMA_NUM_CTX = Number(process.env.OLLAMA_NUM_CTX || 8192);
const FRONTEND_ORIGINS = (process.env.FRONTEND_ORIGIN || "http://localhost:5173")
    .split(",")
    .map(item => item.trim());
const MAX_MESSAGE_LENGTH = 500;

module.exports = {
    PORT,
    FASTAPI_URL,
    OLLAMA_URL,
    OLLAMA_MODEL,
    OLLAMA_NUM_CTX,
    FRONTEND_ORIGINS,
    MAX_MESSAGE_LENGTH
};

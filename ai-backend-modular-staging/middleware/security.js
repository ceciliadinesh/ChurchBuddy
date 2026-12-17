const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const axios = require("axios");

const { FASTAPI_URL, FRONTEND_ORIGINS } = require("../config");

// Preserve existing security headers and CORS configuration.
const helmetMiddleware = helmet();

const corsMiddleware = cors({
    origin: FRONTEND_ORIGINS
});

// Preserve existing chat rate limit.
const chatLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests. Please wait a minute." }
});

// Preserve existing admin token verification behavior.
const verifiedTokens = new Map();

async function requireAdmin(req, res, next) {
    const authorization = req.headers.authorization;

    if (!authorization || !authorization.startsWith("Bearer ")) {
        return res.status(401).json({
            error: "Admin authentication required."
        });
    }

    const expires = verifiedTokens.get(authorization);

    if (expires && expires > Date.now()) {
        req.adminAuthorization = authorization;
        return next();
    }

    try {
        await axios.get(`${FASTAPI_URL}/auth/admin/verify`, {
            headers: { Authorization: authorization },
            timeout: 10000
        });

        verifiedTokens.set(authorization, Date.now() + 60 * 1000);
        req.adminAuthorization = authorization;
        return next();

    } catch (error) {
        verifiedTokens.delete(authorization);
        return res.status(401).json({
            error: "Invalid or expired admin token."
        });
    }
}

// Preserve automatic cleanup of expired token entries.
setInterval(() => {
    const now = Date.now();

    for (const [token, expires] of verifiedTokens) {
        if (expires < now) {
            verifiedTokens.delete(token);
        }
    }
}, 60 * 1000).unref();

module.exports = {
    helmetMiddleware,
    corsMiddleware,
    chatLimiter,
    requireAdmin
};

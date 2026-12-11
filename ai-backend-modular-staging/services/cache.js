const cache = new Map();

async function cached(key, ttlMs, loader) {
    const hit = cache.get(key);

    if (hit && hit.expires > Date.now()) {
        return hit.value;
    }

    const value = await loader();
    cache.set(key, { value, expires: Date.now() + ttlMs });
    return value;
}

function clearCache() {
    cache.clear();
}

module.exports = {
    cached,
    clearCache
};

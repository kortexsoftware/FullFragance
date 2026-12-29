const { createTtlCache } = require("../utils/ttlCache");

const bestDealsCache = createTtlCache({ ttlMs: 3600000, maxEntries: 1 });
const historyCache = createTtlCache({ ttlMs: 300000, maxEntries: 100 });

function invalidatePriceCaches() {
  bestDealsCache.clear();
  historyCache.clear();
}

module.exports = { bestDealsCache, historyCache, invalidatePriceCaches };

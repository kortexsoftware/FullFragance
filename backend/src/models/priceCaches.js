const { createTtlCache } = require("../utils/ttlCache");

const bestDealsCache = createTtlCache({ ttlMs: 3600000, maxEntries: 1 });
// 3 presupuestos × 4 categorías × 4 públicos = 48 combinaciones de la ruleta.
const rouletteCache = createTtlCache({ ttlMs: 300000, maxEntries: 48 });
const affiliateCache = createTtlCache({ ttlMs: 300000, maxEntries: 1 });
const historyCache = createTtlCache({ ttlMs: 300000, maxEntries: 100 });

function invalidatePriceCaches() {
  bestDealsCache.clear();
  historyCache.clear();
  rouletteCache.clear();
  affiliateCache.clear();
}

module.exports = { bestDealsCache, historyCache, rouletteCache, affiliateCache, invalidatePriceCaches };

const { createTtlCache } = require("../utils/ttlCache");

const bestDealsCache = createTtlCache({ ttlMs: 3600000, maxEntries: 1 });
// Páginas y mezclas por filtros/semilla, con memoria acotada y TTL de 5 minutos.
const rouletteCache = createTtlCache({ ttlMs: 300000, maxEntries: 384, maxBytes: 16 * 1024 * 1024, sizeOf: value => Buffer.byteLength(JSON.stringify(value)) });
const rouletteDeckCache = createTtlCache({ ttlMs: 300000, maxEntries: 96, maxBytes: 24 * 1024 * 1024, sizeOf: value => value.candidates.length * 160 + value.byId.size * 48 });
// Una entrada por combinación de filtros y página de "En una sola tienda".
const singleStoreCache = createTtlCache({ ttlMs: 3600000, maxEntries: 200 });
const affiliateCache = createTtlCache({ ttlMs: 300000, maxEntries: 1 });
const historyCache = createTtlCache({ ttlMs: 300000, maxEntries: 100 });

function invalidatePriceCaches() {
  bestDealsCache.clear();
  historyCache.clear();
  rouletteCache.clear();
  rouletteDeckCache.clear();
  singleStoreCache.clear();
  affiliateCache.clear();
}

module.exports = { bestDealsCache, historyCache, rouletteCache, rouletteDeckCache, singleStoreCache, affiliateCache, invalidatePriceCaches };

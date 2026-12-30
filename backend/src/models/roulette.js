const { getProducts } = require("./catalogRepository");
const { getSearchIndex } = require("./catalogSearch");
const { pricesForProduct } = require("./priceService");
const { PERFUME_SEGMENTS } = require("./perfumeSegments");
const affiliateRepository = require("./affiliateRepository");
const { rouletteCache, rouletteDeckCache } = require("./priceCaches");

// Perfumes que viajan por combinación de filtros. El navegador elige dentro de
// este grupo, así que girar la ruleta no vuelve a consultar el backend.
const POOL_SIZE = 200;
const CACHE_WINDOW_MS = 300000;
const MAX_IMAGES = 3;
// Algunas tiendas publican precios de relleno (ej. $9.999.999).
const MAX_REALISTIC_PRICE = 3000000;
const BUDGETS = {
  low: (price) => price <= 30000,
  mid: (price) => price > 30000 && price <= 60000,
  any: () => true,
};
const GENDERS = new Set(["Masculino", "Femenino", "Unisex"]);

// Lo desconocido se ignora, igual que en la búsqueda del catálogo. Así también
// se acota la cantidad de claves posibles en el caché.
function parseRouletteParams(query = {}) {
  const integer = (value, fallback, max) => typeof value === "string" && /^\d{1,10}$/.test(value) && Number(value) <= max ? Number(value) : fallback;
  return {
    budget: Object.hasOwn(BUDGETS, String(query.budget)) ? String(query.budget) : "any",
    segment: PERFUME_SEGMENTS.includes(query.segment) ? query.segment : "",
    gender: GENDERS.has(query.gender) ? query.gender : "",
    seed: integer(query.seed, Math.floor(Date.now() / CACHE_WINDOW_MS), 4294967295),
    page: integer(query.page, 0, 1000000),
  };
}

// Una oferta por tienda (la más barata), sólo con stock y de menor a mayor.
function buyableOffers(prices) {
  const byStore = new Map();
  for (const price of prices) {
    if (!price.available || !(price.price > 0) || price.price >= MAX_REALISTIC_PRICE) continue;
    const current = byStore.get(price.storeId);
    if (!current || price.price < current.price) byStore.set(price.storeId, price);
  }
  return [...byStore.values()].sort((a, b) => a.price - b.price);
}

function shuffle(values, random) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

// Mezcla reproducible en memoria, sin ORDER BY random() ni consultas por giro.
function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let value = Math.imul(state ^ state >>> 15, 1 | state);
    value ^= value + Math.imul(value ^ value >>> 7, 61 | value);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

async function buildDeck({ budget, segment, gender, seed }) {
  const [index, products, links] = await Promise.all([getSearchIndex(), getProducts(), affiliateRepository.activeByProduct()]);
  const candidates = index.flatMap((entry) => {
    const { product, prices } = entry.item;
    if (entry.isSet || product.priceIsMock || !product.imageUrl) return [];
    if ((segment && entry.segment !== segment) || (gender && entry.gender !== gender)) return [];
    const best = buyableOffers(prices)[0];
    const affiliateLinks = [...new Set([product.id, ...(product.aliases || [])])].flatMap(id => links.get(id) || []);
    const knownPrices = [best?.price, ...affiliateLinks.map(link => link.manualPrice)]
      .filter(price => price > 0 && price < MAX_REALISTIC_PRICE);
    const minPrice = knownPrices.length ? Math.min(...knownPrices) : null;
    return (best || affiliateLinks.length) && (budget === "any" || (minPrice !== null && BUDGETS[budget](minPrice)))
      ? [{ entry, affiliateLinks, minPrice }] : [];
  });

  // El índice no guarda los enlaces a las tiendas: se completan sólo para los elegidos.
  const byId = new Map(products.map((product) => [product.id, product]));
  candidates.sort((a, b) => a.entry.item.product.id.localeCompare(b.entry.item.product.id));
  return { candidates: shuffle(candidates, seededRandom(seed)), byId, seed };
}

function buildPool(deck, page) {
  const { candidates, byId, seed } = deck;
  const items = candidates.slice(page * POOL_SIZE, (page + 1) * POOL_SIZE).map(({ entry, affiliateLinks, minPrice }) => {
    const product = byId.get(entry.item.product.id);
    const offers = buyableOffers(pricesForProduct(product));
    return {
      id: product.id,
      name: product.name,
      brand: product.brand,
      unit: product.unit,
      gender: entry.gender,
      segment: entry.segment,
      imageUrl: product.imageUrl,
      imageUrls: (product.imageUrls || []).slice(0, MAX_IMAGES),
      minPrice,
      offers: offers.map(({ storeId, storeName, price, productUrl }) => ({ storeId, storeName, price, productUrl })),
      affiliateLinks: affiliateLinks
        .map(({ id, affiliateUrl, manualPrice }) => ({ id, affiliateUrl, manualPrice })),
    };
  });
  return { total: candidates.length, items, seed, page, hasMore: (page + 1) * POOL_SIZE < candidates.length };
}

function getRoulettePool(query) {
  const filters = parseRouletteParams(query);
  const key = `${filters.budget}|${filters.segment}|${filters.gender}|${filters.seed}`;
  return rouletteCache.getOrLoad(`${key}|${filters.page}`, async () => {
    const deck = await rouletteDeckCache.getOrLoad(key, () => buildDeck(filters));
    return buildPool(deck, filters.page);
  });
}

module.exports = { getRoulettePool, parseRouletteParams, POOL_SIZE };

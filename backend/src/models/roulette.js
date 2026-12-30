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
  const window = Math.floor(Date.now() / CACHE_WINDOW_MS);
  const requestedSeed = typeof query.seed === "string" && /^\d{1,10}$/.test(query.seed) ? Number(query.seed) : NaN;
  const seed = requestedSeed === window || requestedSeed === window - 1 ? requestedSeed : window;
  const requestedPage = typeof query.page === "string" && /^\d+$/.test(query.page) && Number.isSafeInteger(Number(query.page))
    ? Number(query.page) : Number.MAX_SAFE_INTEGER;
  return {
    budget: Object.hasOwn(BUDGETS, String(query.budget)) ? String(query.budget) : "any",
    segment: PERFUME_SEGMENTS.includes(query.segment) ? query.segment : "",
    gender: GENDERS.has(query.gender) ? query.gender : "",
    seed,
    page: query.page === undefined ? 0 : requestedPage,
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

function candidate(entry, links, { budget, segment, gender }) {
  const { product, prices } = entry.item;
  if (entry.isSet || product.priceIsMock || !product.imageUrl) return null;
  if ((segment && entry.segment !== segment) || (gender && entry.gender !== gender)) return null;
  const best = buyableOffers(prices)[0];
  const affiliateLinks = [...new Set([product.id, ...(product.aliases || [])])].flatMap(id => links.get(id) || []);
  const knownPrices = [best?.price, ...affiliateLinks.map(link => link.manualPrice)]
    .filter(price => price > 0 && price < MAX_REALISTIC_PRICE);
  const minPrice = knownPrices.length ? Math.min(...knownPrices) : null;
  return (best || affiliateLinks.length) && (budget === "any" || (minPrice !== null && BUDGETS[budget](minPrice)))
    ? { affiliateLinks, minPrice } : null;
}

async function buildDeck(filters) {
  const [index, links] = await Promise.all([getSearchIndex(), affiliateRepository.activeByProduct()]);
  const ids = index.filter(entry => candidate(entry, links, filters)).map(entry => entry.item.product.id).sort();
  // El mazo sólo retiene identificadores, nunca productos ni el índice del catálogo.
  return { ids: shuffle(ids, seededRandom(filters.seed)), seed: filters.seed };
}

async function buildPool(deck, page, filters) {
  const { ids, seed } = deck;
  const pageIds = ids.slice(page * POOL_SIZE, (page + 1) * POOL_SIZE);
  const selected = new Set(pageIds);
  const [index, products, links] = await Promise.all([getSearchIndex(), getProducts(), affiliateRepository.activeByProduct()]);
  // Sólo la página en uso resuelve los productos y sus datos, hasta 200.
  const entries = new Map(index.filter(entry => selected.has(entry.item.product.id)).map(entry => [entry.item.product.id, entry]));
  const byId = new Map(products.filter(product => selected.has(product.id)).map(product => [product.id, product]));
  const items = pageIds.flatMap(id => {
    const entry = entries.get(id);
    const details = entry && candidate(entry, links, filters);
    const product = byId.get(id);
    if (!details || !product) return [];
    const { affiliateLinks, minPrice } = details;
    const offers = buyableOffers(pricesForProduct(product));
    return [{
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
    }];
  });
  return { total: ids.length, items, seed, page, hasMore: (page + 1) * POOL_SIZE < ids.length };
}

async function getRoulettePool(query) {
  const filters = parseRouletteParams(query);
  const key = `${filters.budget}|${filters.segment}|${filters.gender}|${filters.seed}`;
  const deck = await rouletteDeckCache.getOrLoad(key, () => buildDeck(filters));
  const page = Math.min(filters.page, Math.max(0, Math.ceil(deck.ids.length / POOL_SIZE) - 1));
  return rouletteCache.getOrLoad(`${key}|${page}`, () => buildPool(deck, page, filters));
}

module.exports = { getRoulettePool, parseRouletteParams, POOL_SIZE };

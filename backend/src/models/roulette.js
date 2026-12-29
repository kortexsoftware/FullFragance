const { getProducts } = require("./catalogRepository");
const { getSearchIndex } = require("./catalogSearch");
const { pricesForProduct } = require("./priceService");
const { PERFUME_SEGMENTS } = require("./perfumeSegments");
const { isComparable } = require("./comparable");
const affiliateRepository = require("./affiliateRepository");
const { rouletteCache } = require("./priceCaches");

// Perfumes que viajan por combinación de filtros. El navegador elige dentro de
// este grupo, así que girar la ruleta no vuelve a consultar el backend.
const POOL_SIZE = 60;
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
  return {
    budget: Object.hasOwn(BUDGETS, String(query.budget)) ? String(query.budget) : "any",
    segment: PERFUME_SEGMENTS.includes(query.segment) ? query.segment : "",
    gender: GENDERS.has(query.gender) ? query.gender : "",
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

async function buildPool({ budget, segment, gender }, random) {
  const [index, products, links] = await Promise.all([getSearchIndex(), getProducts(), affiliateRepository.activeByProduct()]);
  const candidates = index.flatMap((entry) => {
    const { product, prices } = entry.item;
    if (!isComparable(product) || entry.isSet || product.priceIsMock || !product.imageUrl) return [];
    if ((segment && entry.segment !== segment) || (gender && entry.gender !== gender)) return [];
    const best = buyableOffers(prices)[0];
    return best && BUDGETS[budget](best.price) ? [entry] : [];
  });

  // El índice no guarda los enlaces a las tiendas: se completan sólo para los elegidos.
  const byId = new Map(products.map((product) => [product.id, product]));
  const items = shuffle(candidates, random).slice(0, POOL_SIZE).map((entry) => {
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
      minPrice: offers[0].price,
      offers: offers.map(({ storeId, storeName, price, productUrl }) => ({ storeId, storeName, price, productUrl })),
      affiliateLinks: [...new Set([product.id, ...(product.aliases || [])])]
        .flatMap((id) => links.get(id) || [])
        .map(({ id, affiliateUrl, manualPrice }) => ({ id, affiliateUrl, manualPrice })),
    };
  });
  return { total: candidates.length, items };
}

function getRoulettePool(query, random = Math.random) {
  const filters = parseRouletteParams(query);
  return rouletteCache.getOrLoad(`${filters.budget}|${filters.segment}|${filters.gender}`, () => buildPool(filters, random));
}

module.exports = { getRoulettePool, parseRouletteParams, POOL_SIZE };

const catalogSearch = require("./catalogSearch");

// Una lista compartida viaja en la URL: tope alto para ser útil, corto para no
// abusar del endpoint ni generar enlaces interminables.
const MAX_IDS = 30;
const VALID_ID = /^[A-Za-z0-9_-]{1,120}$/;

function parseGiftListIds(raw) {
  const parts = Array.isArray(raw) ? raw : String(raw ?? "").split(",");
  const seen = new Set();
  for (const part of parts) {
    const id = String(part ?? "").trim();
    if (!VALID_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    if (seen.size === MAX_IDS) break;
  }
  return [...seen];
}

function buyablePrices(comparison) {
  return (comparison.prices ?? [])
    .filter(price => Number(price.price) > 0 && price.available !== false && !price.priceIsMock)
    .sort((first, second) => first.price - second.price)
    .map(({ storeId, storeName, price, productUrl }) => ({ storeId, storeName, price, productUrl }));
}

/**
 * Resume una lista de perfumes con ofertas vigentes: mejor precio por perfume,
 * total comprando cada uno donde más conviene y total comprando todo en una
 * sola tienda. No inventa precios: si no hay stock, el perfume queda sin precio.
 */
function computeGiftList(comparisons, requestedIds = []) {
  const byId = new Map();
  for (const comparison of comparisons) {
    const candidates = [comparison.product.id, ...(comparison.product.aliases ?? [])];
    for (const id of candidates) if (!byId.has(id)) byId.set(id, comparison);
  }
  const order = requestedIds.length ? requestedIds : comparisons.map(entry => entry.product.id);
  const chosen = [];
  const used = new Set();
  for (const id of order) {
    const comparison = byId.get(id);
    if (!comparison || used.has(comparison.product.id)) continue;
    used.add(comparison.product.id);
    const prices = buyablePrices(comparison);
    const best = prices[0] ?? null;
    const { product } = comparison;
    chosen.push({
      id: product.id,
      name: product.name,
      brand: product.brand,
      unit: product.unit,
      imageUrl: product.imageUrl ?? null,
      minPrice: best?.price ?? null,
      bestStore: best ? { storeId: best.storeId, storeName: best.storeName, price: best.price } : null,
      prices,
    });
  }

  const priced = chosen.filter(item => item.minPrice !== null);
  const cheapestTotal = priced.reduce((sum, item) => sum + item.minPrice, 0);
  const byStore = new Map();
  for (const item of chosen) {
    for (const price of item.prices) {
      if (!byStore.has(price.storeId)) {
        byStore.set(price.storeId, { storeId: price.storeId, storeName: price.storeName, total: 0, count: 0 });
      }
      const entry = byStore.get(price.storeId);
      entry.total += price.price;
      entry.count += 1;
    }
  }
  const complete = [...byStore.values()]
    .filter(entry => entry.count === chosen.length && chosen.length > 0)
    .sort((first, second) => first.total - second.total || first.storeName.localeCompare(second.storeName, "es"))[0] ?? null;

  return {
    items: chosen,
    summary: {
      count: chosen.length,
      pricedCount: priced.length,
      cheapestTotal,
      bestSingleStore: complete,
      savingsPct: complete?.total > 0 ? Math.round((1 - cheapestTotal / complete.total) * 1000) / 10 : null,
    },
  };
}

async function getGiftList(rawIds) {
  const ids = parseGiftListIds(rawIds);
  if (!ids.length) {
    return { ids: [], items: [], summary: { count: 0, pricedCount: 0, cheapestTotal: 0, bestSingleStore: null, savingsPct: null } };
  }
  const comparisons = await catalogSearch.comparisonsByIds(ids);
  return { ids, ...computeGiftList(comparisons, ids) };
}

module.exports = { computeGiftList, getGiftList, parseGiftListIds, MAX_IDS };

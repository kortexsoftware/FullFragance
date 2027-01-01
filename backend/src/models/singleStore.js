const { getSearchIndex } = require("./catalogSearch");
const { getProducts } = require("./catalogRepository");
const { listFirstPriceDates } = require("../data/catalogDatabase");
const { SOURCE_STORES } = require("./priceService");
const { PERFUME_SEGMENTS } = require("./perfumeSegments");
const affiliateRepository = require("./affiliateRepository");
const { countStores } = require("./storeCount");
const { singleStoreCache } = require("./priceCaches");

const PAGE_SIZE = 24;
const MIN_PRICE = 10000;
const MAX_RESULTS = 240;
const MAX_PAGE = MAX_RESULTS / PAGE_SIZE;
const MERCADO_LIBRE = "Mercado Libre";
const STORE_NAMES = new Set([...Object.values(SOURCE_STORES).map((store) => store.storeName), MERCADO_LIBRE]);
const DEFAULT_SORT = "price";
const SORT_MODES = new Set([DEFAULT_SORT, "price-desc", "newest"]);

// Lo desconocido se ignora, igual que en la búsqueda del catálogo. Así también
// se acota la cantidad de claves posibles en el caché.
function parseSingleStoreParams(query = {}) {
  const page = typeof query.page === "string" && /^\d{1,6}$/.test(query.page) ? Number(query.page) : 1;
  return {
    segment: PERFUME_SEGMENTS.includes(query.segment) ? query.segment : "",
    store: STORE_NAMES.has(query.store) ? query.store : "",
    sort: SORT_MODES.has(query.sort) ? query.sort : DEFAULT_SORT,
    page: Math.min(Math.max(page, 1), MAX_PAGE),
  };
}

// Nombre de la única tienda del perfume, o null si está en otra cantidad de
// tiendas o si la que lo vende no tiene stock.
function onlyStoreOf(prices, meliLinks) {
  if (countStores(prices, meliLinks) !== 1) return null;
  if (meliLinks.length) return MERCADO_LIBRE;
  const store = prices[0].storeName;
  // Los productos de muestra ("Precio referencial") no son de una tienda.
  return STORE_NAMES.has(store) && prices.some((price) => price.available) ? store : null;
}

// Una sola pasada por el catálogo que ya está en memoria: qué perfumes son "el
// mismo" en varias tiendas lo decide el agrupador, no la base, así que esta
// lista no se puede pedir con SQL.
async function loadSingles() {
  const [index, links] = await Promise.all([getSearchIndex(), affiliateRepository.activeByProduct()]);
  return index.flatMap(({ item, segment }) => {
    // La portada y el listado muestran sólo precios conocidos sobre $10.000.
    // Se filtra antes de contar, ordenar y paginar para no dejar huecos.
    if (!Number.isFinite(item.minPrice) || item.minPrice <= MIN_PRICE) return [];
    const { product, prices } = item;
    const meliLinks = [...new Set([product.id, ...(product.aliases || [])])].flatMap((id) => links.get(id) || []);
    const store = onlyStoreOf(prices, meliLinks);
    // matchedStores cuenta también ofertas sin precio; aquí debe decir 1.
    return store ? [{ item: { ...item, product: { ...product, matchedStores: 1 }, onlyStore: store }, segment, store }] : [];
  });
}

// Primer día con precio guardado de cada perfume: es la fecha en que apareció
// en el sitio. scraped_products.first_seen_at no sirve porque cada
// sincronización borra y vuelve a insertar las filas de la tienda.
async function loadFirstDates(singles) {
  const byId = new Map((await getProducts()).map((product) => [product.id, product]));
  const offers = singles.flatMap(({ item }) => (byId.get(item.product.id)?.offers || [])
    .filter((offer) => offer.price > 0 && offer.sku != null)
    .map((offer) => ({ id: item.product.id, source: offer.source, sku: String(offer.sku) })));
  if (!offers.length) return new Map();
  const dates = await listFirstPriceDates(offers);
  return new Map(offers.map(({ id, source, sku }) => [id, dates.get(`${source}\u0000${sku}`) || ""]));
}

const cached = (key, load) => singleStoreCache.getOrLoad(key, load);

// Sin precio (sólo Mercado Libre) van al final en ambos órdenes.
const byPrice = (direction) => (a, b) => {
  const [first, second] = [a.item.minPrice, b.item.minPrice];
  if (first == null || second == null) return Number(first == null) - Number(second == null);
  return direction * (first - second);
};
// El id desempata: sin él, dos páginas podrían repetir o saltarse perfumes.
const byId = (a, b) => (a.item.product.id < b.item.product.id ? -1 : 1);

async function comparatorFor(sort, singles) {
  if (sort !== "newest") {
    const compare = byPrice(sort === "price-desc" ? -1 : 1);
    return (a, b) => compare(a, b) || byId(a, b);
  }
  const dates = await cached("dates", () => loadFirstDates(singles));
  const dateOf = ({ item }) => dates.get(item.product.id) || "";
  return (a, b) => dateOf(b).localeCompare(dateOf(a)) || byPrice(1)(a, b) || byId(a, b);
}

async function buildPage({ segment, store, sort, page }) {
  const singles = await cached("singles", loadSingles);
  const inSegment = singles.filter((entry) => !segment || entry.segment === segment);
  const matched = inSegment.filter((entry) => !store || entry.store === store);
  const results = matched.sort(await comparatorFor(sort, singles)).slice(0, MAX_RESULTS);
  const start = (page - 1) * PAGE_SIZE;
  return {
    items: results.slice(start, start + PAGE_SIZE).map((entry) => entry.item),
    total: results.length,
    page,
    pageSize: PAGE_SIZE,
    totalPages: Math.max(1, Math.ceil(results.length / PAGE_SIZE)),
    // Hay más perfumes de los que esta lista muestra.
    limited: matched.length > MAX_RESULTS,
    // Tiendas con algún perfume en la categoría elegida, para el selector.
    stores: [...new Set(inSegment.map((entry) => entry.store))].sort((a, b) => a.localeCompare(b, "es")),
  };
}

function getSingleStorePage(query) {
  const filters = parseSingleStoreParams(query);
  return cached(`${filters.segment}|${filters.store}|${filters.sort}|${filters.page}`, () => buildPage(filters));
}

module.exports = { getSingleStorePage, parseSingleStoreParams, onlyStoreOf, PAGE_SIZE, MAX_RESULTS };

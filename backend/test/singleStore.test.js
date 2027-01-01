const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

// Catálogo, enlaces e historial de prueba: nada de esto toca una base de datos.
const db = require("../src/data/pgDatabase");
let links = [];
let firstDates = {};
let dateReads = [];
let failDates = false;
db.query = async (sql, params) => {
  if (sql.includes("FROM app_metadata WHERE starts_with")) {
    return { rows: links.map((link) => ({ key: `meli_affiliate:${link.id}`, value: JSON.stringify(link) })) };
  }
  if (sql.includes("unnest($1::text[], $2::text[])")) {
    dateReads.push(params);
    if (failDates) throw new Error("sin base");
    return { rows: params[1].flatMap((sku, index) => (firstDates[sku] ? [{ source: params[0][index], sku, firstDate: firstDates[sku] }] : [])) };
  }
  return { rows: [] };
};
const offer = (id, source, price = 20000, available = true) => ({ source, sku: `${id}-sku`, price, available, productUrl: `https://${source}.test/p` });
const product = (id, overrides = {}) => {
  const offers = overrides.offers || [offer(id, "silk-cl")];
  return {
    id, name: `${id} EDP 100 ml`, brand: "Lattafa", unit: "100 ml", category: "Perfumes", gender: "Unisex",
    source: offers.length > 1 ? "multi-store" : offers[0]?.source || "silk-cl", basePrice: 20000, available: true,
    matchedStores: offers.length, aliases: [id, `old-${id}`], imageUrl: `https://img.test/${id}.jpg`, imageUrls: [], ...overrides, offers,
  };
};
const link = (id, productId, overrides = {}) => ({ id, name: "x", affiliateUrl: "https://meli.la/abc", productId, manualPrice: null, active: true, ...overrides });

let products = [];
let catalogReads = 0;
const catalog = require("../src/models/catalogRepository");
catalog.getProducts = async () => { catalogReads += 1; return products; };
const { invalidatePriceCaches } = require("../src/models/priceCaches");
const { getSingleStorePage, parseSingleStoreParams, onlyStoreOf, MAX_RESULTS, PAGE_SIZE } = require("../src/models/singleStore");
const app = require("../src/app");

function reset(nextProducts, { nextLinks = [], dates = {} } = {}) {
  products = nextProducts;
  links = nextLinks;
  firstDates = dates;
  dateReads = [];
  failDates = false;
  invalidatePriceCaches();
}
const idsOf = (result) => result.items.map((item) => item.product.id);
const onlyStores = (result) => Object.fromEntries(result.items.map((item) => [item.product.id, item.onlyStore]));

test("cuenta las tiendas igual que la ficha: Mercado Libre suma una, con o sin precio", async () => {
  reset([
    product("una"),
    product("dos", { offers: [offer("dos", "silk-cl"), offer("dos", "paris-cl")] }),
    product("una-y-meli"),
    product("una-y-meli-alias"),
    product("solo-meli", { offers: [offer("solo-meli", "silk-cl", 0, false)] }),
    product("enlace-inactivo"),
    product("sin-nada", { offers: [offer("sin-nada", "silk-cl", 0)] }),
  ], {
    nextLinks: [
      link("1", "una-y-meli", { manualPrice: 9990 }), link("2", "old-una-y-meli-alias"),
      link("3", "solo-meli"), link("4", "solo-meli"), link("5", "enlace-inactivo", { active: false }),
    ],
  });
  assert.deepEqual(onlyStores(await getSingleStorePage({})), {
    una: "Silk Perfumes", "enlace-inactivo": "Silk Perfumes",
  });
  assert.equal(onlyStoreOf([], [link("3", "solo-meli")]), "Mercado Libre", "Mercado Libre sigue contando como tienda aunque no tenga precio conocido");
});

test("sólo muestra precios conocidos sobre $10.000 antes de contar, filtrar y paginar", async () => {
  reset([
    product("barato", { offers: [offer("barato", "paris-cl", 1990)] }),
    product("limite", { offers: [offer("limite", "paris-cl", 10000)] }),
    product("sobre-limite", { offers: [offer("sobre-limite", "silk-cl", 10001)] }),
    ...Array.from({ length: PAGE_SIZE }, (_, index) => product(`valido-${index}`)),
    product("sin-precio", { offers: [] }),
  ], { nextLinks: [link("1", "sin-precio")] });
  const first = await getSingleStorePage({});
  const second = await getSingleStorePage({ page: "2" });
  assert.equal(first.total, PAGE_SIZE + 1);
  assert.equal(first.items.length, PAGE_SIZE);
  assert.equal(first.totalPages, 2);
  assert.equal(second.items.length, 1);
  assert.equal(first.items[0].minPrice, 10001);
  assert.deepEqual(first.stores, ["Silk Perfumes"]);
  assert.ok([...first.items, ...second.items].every((item) => item.minPrice > 10000));
  assert.equal((await getSingleStorePage({ store: "Paris" })).total, 0);
  assert.equal((await getSingleStorePage({ sort: "price-desc" })).total, PAGE_SIZE + 1);
  assert.equal((await getSingleStorePage({ sort: "newest" })).total, PAGE_SIZE + 1);
});

test("la única tienda debe tener stock; una segunda tienda agotada igual cuenta", async () => {
  reset([
    product("agotado", { offers: [offer("agotado", "silk-cl", 20000, false)] }),
    product("otra-agotada", { offers: [offer("otra-agotada", "silk-cl"), offer("otra-agotada", "paris-cl", 20000, false)] }),
    // La segunda oferta no tiene precio: la ficha no la muestra ni la cuenta.
    product("otra-sin-precio", { offers: [offer("otra-sin-precio", "silk-cl"), offer("otra-sin-precio", "paris-cl", 0)] }),
    product("set", { name: "Set Yara EDP 100 ml + 10 ml" }),
  ]);
  const result = await getSingleStorePage({});
  assert.deepEqual(idsOf(result).sort(), ["otra-sin-precio", "set"]);
  assert.ok(result.items.every((item) => item.product.matchedStores === 1));
});

test("los productos de muestra no cuentan como perfumes de una tienda", async () => {
  reset([{ ...product("demo"), source: undefined, offers: undefined }]);
  assert.equal((await getSingleStorePage({})).total, 0);
});

test("filtra por categoría y tienda, y ofrece sólo las tiendas de la categoría", async () => {
  reset([
    product("arabe"),
    product("nicho", { brand: "Creed", offers: [offer("nicho", "paris-cl")] }),
    product("disenador", { brand: "Dior", offers: [offer("disenador", "falabella-cl")] }),
    product("meli", { brand: "Dior", offers: [] }),
  ], { nextLinks: [link("1", "meli")] });
  const all = await getSingleStorePage({});
  assert.deepEqual(all.stores, ["Falabella", "Paris", "Silk Perfumes"]);
  assert.deepEqual(idsOf(await getSingleStorePage({ segment: "niche" })), ["nicho"]);
  assert.deepEqual(idsOf(await getSingleStorePage({ store: "Mercado Libre" })), []);
  const designer = await getSingleStorePage({ segment: "designer", store: "Paris" });
  assert.deepEqual(designer.items, []);
  assert.equal(designer.total, 0);
  assert.deepEqual(designer.stores, ["Falabella"]);
});

test("ordena por precio y por novedad con una sola consulta de fechas", async () => {
  reset([
    product("a", { offers: [offer("a", "silk-cl", 30000)] }),
    product("b", { offers: [offer("b", "silk-cl", 10001)] }),
    product("c", { offers: [offer("c", "paris-cl", 20000)] }),
    product("meli", { offers: [] }),
  ], { nextLinks: [link("1", "meli")], dates: { "a-sku": "2026-12-20", "b-sku": "2026-12-01", "c-sku": "2026-12-20" } });
  assert.deepEqual(idsOf(await getSingleStorePage({})), ["b", "c", "a"], "por defecto, más baratos primero");
  assert.deepEqual(idsOf(await getSingleStorePage({ sort: "price-desc" })), ["a", "c", "b"]);
  assert.equal(dateReads.length, 0, "ordenar por precio no consulta la base");
  // Mismo día: primero el más barato. Sin fecha: al final.
  assert.deepEqual(idsOf(await getSingleStorePage({ sort: "newest" })), ["c", "a", "b"]);
  await getSingleStorePage({ segment: "arabic", sort: "newest" });
  assert.deepEqual(dateReads, [[["silk-cl", "silk-cl", "paris-cl"], ["a-sku", "b-sku", "c-sku"]]]);
});

test("pagina de 24 en 24 sin repetir y se detiene en 240", async () => {
  reset(Array.from({ length: 300 }, (_, index) => product(`p${String(index).padStart(3, "0")}`)));
  const pages = await Promise.all(Array.from({ length: 10 }, (_, index) => getSingleStorePage({ page: String(index + 1) })));
  assert.ok(pages.every((page) => page.items.length === PAGE_SIZE && page.total === MAX_RESULTS && page.totalPages === 10 && page.limited));
  assert.equal(new Set(pages.flatMap(idsOf)).size, MAX_RESULTS);
  assert.equal(await getSingleStorePage({ page: "999" }), pages[9], "más allá del límite se queda en la última página");
  reset([product("a")]);
  const beyond = await getSingleStorePage({ page: "2" });
  assert.deepEqual([beyond.items, beyond.total, beyond.limited], [[], 1, false]);
});

test("ignora parámetros desconocidos, repetidos o fuera de rango", () => {
  const defaults = { segment: "", store: "", sort: "price", page: 1 };
  assert.deepEqual(parseSingleStoreParams(), defaults);
  assert.deepEqual(parseSingleStoreParams({ segment: "constructor", store: "Otra", sort: "name", page: "-3" }), defaults);
  assert.deepEqual(parseSingleStoreParams({ segment: ["niche"], store: { a: "Paris" }, sort: ["price"], page: ["2"] }), defaults);
  for (const page of ["0", "1e9", "2.5", "x", ""]) assert.equal(parseSingleStoreParams({ page }).page, 1, page);
  assert.equal(parseSingleStoreParams({ page: "11" }).page, 10);
});

test("reutiliza cada combinación hasta que cambia el catálogo y no guarda errores", async () => {
  reset([product("a")]);
  const first = await getSingleStorePage({});
  const reads = catalogReads;
  assert.equal(await getSingleStorePage({ utm: "otra" }), first);
  assert.equal(catalogReads, reads);
  products = [product("b")];
  // Es lo que ejecuta cada sincronización de una tienda al terminar.
  catalog.invalidateCatalogCache("silk-cl");
  assert.deepEqual(idsOf(await getSingleStorePage({})), ["b"]);
  invalidatePriceCaches();
  failDates = true;
  await assert.rejects(getSingleStorePage({ sort: "newest" }));
  failDates = false;
  assert.deepEqual(idsOf(await getSingleStorePage({ sort: "newest" })), ["b"]);
});

test("GET /api/catalog/single-store es público y la CDN lo guarda una hora", async (t) => {
  reset([product("a")]);
  const previous = process.env.CLOUDFLARE_CACHE_ENABLED;
  process.env.CLOUDFLARE_CACHE_ENABLED = "true";
  t.after(() => { if (previous === undefined) delete process.env.CLOUDFLARE_CACHE_ENABLED; else process.env.CLOUDFLARE_CACHE_ENABLED = previous; });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/catalog/single-store?segment=arabic&store=Silk%20Perfumes&sort=price`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "public, max-age=300, s-maxage=3600, stale-while-revalidate=300");
    assert.equal(response.headers.get("cdn-cache-control"), "public, s-maxage=3600");
    assert.equal((await response.json()).items[0].onlyStore, "Silk Perfumes");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

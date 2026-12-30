const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

// Catálogo y enlaces de prueba: nada de esto toca una base de datos.
const db = require("../src/data/pgDatabase");
let linkReads = 0;
let links = [];
db.query = async (sql) => {
  if (!sql.includes("FROM app_metadata WHERE starts_with")) return { rows: [] };
  linkReads += 1;
  return { rows: links.map((link) => ({ key: `meli_affiliate:${link.id}`, value: JSON.stringify(link) })) };
};
const offer = (source, price, available = true) => ({ source, sku: `${source}-1`, price, available, productUrl: `https://${source}.test/p` });
const product = (id, overrides = {}) => ({
  id, name: `${id} EDP 100 ml`, brand: "Lattafa", unit: "100 ml", category: "Perfumes", gender: "Unisex",
  source: "multi-store", basePrice: 20000, available: true, aliases: [id, `old-${id}`],
  imageUrl: `https://img.test/${id}.jpg`, imageUrls: ["1", "2", "3", "4"], description: "texto largo", offers: [offer("silk-cl", 20000)], matchedStores: 2, ...overrides,
});
let products = [];
const catalog = require("../src/models/catalogRepository");
catalog.getProducts = async () => products;
const { invalidatePriceCaches } = require("../src/models/priceCaches");
const { getRoulettePool, parseRouletteParams, POOL_SIZE } = require("../src/models/roulette");
const { searchCatalog } = require("../src/models/catalogSearch");
const app = require("../src/app");

function reset(nextProducts, nextLinks = []) {
  products = nextProducts;
  links = nextLinks;
  linkReads = 0;
  invalidatePriceCaches();
}
const ids = (pool) => pool.items.map((item) => item.id).sort();

test("filtra por presupuesto sin repetir los bordes, por categoría y por público", async () => {
  reset([
    product("a30", { offers: [offer("silk-cl", 30000)] }),
    product("b30", { offers: [offer("silk-cl", 30001)] }),
    product("c60", { offers: [offer("silk-cl", 60000)] }),
    product("d90", { brand: "Creed", gender: "Masculino", offers: [offer("silk-cl", 90000)] }),
    product("e", { brand: "Dior", gender: "", name: "Miss Dior mujer 50 ml", unit: "50 ml", offers: [offer("silk-cl", 25000)] }),
  ]);
  assert.deepEqual(ids(await getRoulettePool({ budget: "low" })), ["a30", "e"]);
  assert.deepEqual(ids(await getRoulettePool({ budget: "mid" })), ["b30", "c60"]);
  assert.equal((await getRoulettePool({ budget: "any" })).total, 5);
  assert.deepEqual(ids(await getRoulettePool({ segment: "niche", gender: "Masculino" })), ["d90"]);
  // El público que falta en la tienda se deduce del nombre, como en el catálogo.
  assert.deepEqual(ids(await getRoulettePool({ segment: "designer", gender: "Femenino" })), ["e"]);
  assert.equal((await getRoulettePool({ segment: "niche", budget: "low" })).total, 0);
});

test("sólo ofrece perfumes con stock, foto y precio real, y sin sets", async () => {
  reset([
    product("ok", { offers: [offer("ripley-cl", 10000, false), offer("paris-cl", 28000), offer("silk-cl", 22000)] }),
    product("agotado", { offers: [offer("silk-cl", 20000, false)] }),
    product("sin-foto", { imageUrl: null }),
    product("demo", { priceIsMock: true }),
    product("una-tienda", { matchedStores: 1 }),
    product("relleno", { offers: [offer("silk-cl", 9999999)] }),
    product("set", { name: "Set Yara EDP 100 ml + 10 ml" }),
  ]);
  const { items } = await getRoulettePool({});
  assert.deepEqual(items.map((item) => item.id).sort(), ["ok", "una-tienda"]);
  const ok = items.find(item => item.id === "ok");
  // La tienda agotada más barata no define el precio ni aparece en la lista.
  assert.equal(ok.minPrice, 22000);
  assert.deepEqual(ok.offers.map((entry) => entry.storeName), ["Silk Perfumes", "Paris"]);
  assert.equal(ok.offers[0].productUrl, "https://silk-cl.test/p");
  assert.equal(ok.imageUrls.length, 3);
  assert.equal("description" in ok, false);
});

test("agrega los enlaces vigentes de Mercado Libre, también por id antiguo", async () => {
  const link = { id: "1", name: "x", affiliateUrl: "https://meli.la/abc", productId: "old-a", manualPrice: null, active: true };
  reset([product("a"), product("b")], [link, { ...link, id: "2", productId: "b", active: false }]);
  const { items } = await getRoulettePool({});
  assert.deepEqual(items.find((item) => item.id === "a").affiliateLinks, [{ id: "1", affiliateUrl: "https://meli.la/abc", manualPrice: null }]);
  assert.deepEqual(items.find((item) => item.id === "b").affiliateLinks, []);

  const search = await searchCatalog({ meli: "1" });
  assert.deepEqual(search.items.map((item) => item.product.id), ["a"]);
  assert.equal((await searchCatalog({})).total, 2);
  assert.equal(linkReads, 1, "la ruleta y el filtro comparten una sola lectura");
});

test("limita y baraja el grupo, y lo reutiliza hasta que cambia el catálogo", async () => {
  const many = Array.from({ length: 451 }, (_, index) => product(`p${index}`));
  reset(many);
  const first = await getRoulettePool({ budget: "low" });
  assert.equal(first.items.length, POOL_SIZE);
  assert.equal(first.total, 451);
  assert.equal(new Set(first.items.map((item) => item.id)).size, POOL_SIZE);
  assert.notDeepEqual(first.items.map((item) => item.id), many.slice(0, POOL_SIZE).map((item) => item.id));
  assert.equal(await getRoulettePool({ budget: "low", utm: "otra" }), first);
  invalidatePriceCaches();
  assert.notEqual(await getRoulettePool({ budget: "low" }), first);
});

test("ignora filtros desconocidos o repetidos", () => {
  const defaults = { budget: "any", segment: "", gender: "", seed: Math.floor(Date.now() / 300000), page: 0 };
  assert.deepEqual(parseRouletteParams({ budget: "constructor", segment: "x", gender: "x" }), defaults);
  assert.deepEqual(parseRouletteParams({ segment: ["niche", "arabic"] }), defaults);
  assert.deepEqual(parseRouletteParams(), defaults);
});

test("GET /api/catalog/roulette es público y cacheable por cinco minutos", async () => {
  reset([product("a")]);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/catalog/roulette?budget=low&segment=arabic&gender=Unisex`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "public, max-age=300, s-maxage=300, stale-while-revalidate=300");
    assert.equal((await response.json()).items[0].id, "a");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("todas las páginas de una semilla cubren cada id una sola vez y separan las claves de caché", async t => {
  t.mock.method(Date, "now", () => 42 * 300000);
  reset(Array.from({ length: 451 }, (_, i) => product(`p${i}`, { matchedStores: 1 })));
  const first = await getRoulettePool({ seed: "42" });
  const second = await getRoulettePool({ seed: "42", page: "1" });
  const third = await getRoulettePool({ seed: "42", page: "2" });
  assert.equal(first.hasMore, true);
  assert.equal(third.hasMore, false);
  assert.equal(third.items.length, 51);
  const reached = [...first.items, ...second.items, ...third.items].map(p => p.id);
  assert.equal(new Set(reached).size, 451);
  assert.deepEqual([...reached].sort(), products.map(p => p.id).sort());
  assert.equal(await getRoulettePool({ seed: "42", page: "1", utm: "x" }), second);
  assert.notDeepEqual((await getRoulettePool({ seed: "41" })).items, first.items);
  invalidatePriceCaches();
  assert.deepEqual(await getRoulettePool({ seed: "42", page: "1" }), second, "misma mezcla tras vencer caché");
  assert.equal(await getRoulettePool({ seed: "42", page: "999" }), await getRoulettePool({ seed: "42", page: "2" }));
});

test("sólo acepta ventanas actual y anterior y normaliza páginas antes de crear claves", async t => {
  t.mock.method(Date, "now", () => 100 * 300000);
  reset(Array.from({ length: 451 }, (_, i) => product(`p${i}`)));
  const { rouletteDeckCache, rouletteCache } = require("../src/models/priceCaches");
  const readDeck = rouletteDeckCache.getOrLoad;
  const readPage = rouletteCache.getOrLoad;
  let deckBuilds = 0;
  const pageKeys = new Set();
  t.mock.method(rouletteDeckCache, "getOrLoad", (key, load) => readDeck(key, async () => { deckBuilds++; return load(); }));
  t.mock.method(rouletteCache, "getOrLoad", (key, load) => { pageKeys.add(key); return readPage(key, load); });
  const current = await getRoulettePool({});
  const last = await getRoulettePool({ seed: "100", page: "2" });
  for (const seed of ["0", "42", "98", "101", "4294967295", "oops", ["99", "100"]]) {
    assert.equal(await getRoulettePool({ seed, page: "200" }), last);
    assert.equal(await getRoulettePool({ seed }), current);
  }
  assert.equal(deckBuilds, 1, "semillas arbitrarias comparten un único cálculo");
  for (const page of ["3", "1000000", "999999999999999999999999", "-1", "bad", ["1", "2"]]) {
    assert.equal(await getRoulettePool({ seed: "100", page }), last);
  }
  assert.equal(pageKeys.size, 2, "sólo páginas canónicas entran en el caché");
  const previous = await getRoulettePool({ seed: "99", page: "1" });
  assert.equal(previous.seed, 99);
  assert.equal(previous.page, 1);
  assert.equal(deckBuilds, 2);
  // El servidor conserva el límite real de página también al normalizar una semilla vencida.
  t.mock.method(Date, "now", () => 102 * 300000);
  const expired = await getRoulettePool({ seed: "100", page: "2" });
  assert.equal(expired.seed, 102);
  assert.equal(expired.page, 2);
  reset([]);
  assert.equal((await getRoulettePool({ page: "999" })).page, 0);
});

test("el mazo cacheado retiene sólo ids y las respuestas contienen sólo la página pedida", async t => {
  reset(Array.from({ length: 451 }, (_, i) => product(`p${i}`)));
  const { rouletteDeckCache } = require("../src/models/priceCaches");
  const read = rouletteDeckCache.getOrLoad;
  let cachedDeck;
  t.mock.method(rouletteDeckCache, "getOrLoad", async (key, load) => { cachedDeck = await read(key, load); return cachedDeck; });
  const first = await getRoulettePool({});
  assert.deepEqual(Object.keys(cachedDeck).sort(), ["ids", "seed"]);
  assert.equal(cachedDeck.ids.length, 451);
  assert.equal(cachedDeck.ids.every(id => typeof id === "string"), true);
  assert.equal(first.items.length, 200);
  assert.equal(JSON.stringify(cachedDeck).includes("description"), false);
  assert.equal(Buffer.byteLength(JSON.stringify(cachedDeck)) < 24 * 1024 * 1024, true);
  let oversizedLoads = 0;
  await read("oversized", async () => { oversizedLoads++; return { ids: ["x".repeat(24 * 1024 * 1024)], seed: 1 }; });
  await read("oversized", async () => { oversizedLoads++; return { ids: [], seed: 1 }; });
  assert.equal(oversizedLoads, 2, "el límite de bytes expulsa un mazo que no cabe");
});

test("Mercado Libre permite perfumes sin stock de tienda y sólo filtra presupuesto si conoce precio", async () => {
  reset([product("a", { offers: [offer("silk-cl", 20000, false)], matchedStores: 1 }), product("b", { offers: [] })], [
    { id: "ml-a", productId: "old-a", active: true, affiliateUrl: "https://meli.la/a", manualPrice: null },
    { id: "ml-b", productId: "b", active: true, affiliateUrl: "https://meli.la/b", manualPrice: 25000 },
  ]);
  const all = await getRoulettePool({});
  assert.deepEqual(ids(all), ["a", "b"]);
  assert.equal(all.items.find(p => p.id === "a").minPrice, null);
  assert.deepEqual(ids(await getRoulettePool({ budget: "low" })), ["b"]);
});

test("la semilla rota cada cinco minutos, valida cursores y separa filtros", async t => {
  reset([product("a"), product("b", { gender: "Femenino" })]);
  let now = 30000000;
  t.mock.method(Date, "now", () => now);
  const first = await getRoulettePool({});
  now += 300000;
  assert.notEqual((await getRoulettePool({})).seed, first.seed);
  assert.deepEqual(ids(await getRoulettePool({ gender: "Unisex" })), ["a"]);
  for (const bad of ["-1", "1.5", "1e3", "999999999999", ["1", "2"]]) {
    assert.equal((await getRoulettePool({ page: bad, seed: bad })).page, 0);
    assert.equal(parseRouletteParams({ page: bad, seed: bad }).seed, Math.floor(now / 300000));
  }
});

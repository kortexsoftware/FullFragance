/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-source.cjs");
const source = file => path.resolve(__dirname, "../src", file);
const { readFilters, readPage, singleStoreQuery, singleStoreHref, mergeItems } = load(source("features/single-store/domain/singleStore.ts"));
const { SingleStoreList } = load(source("features/single-store/components/SingleStoreExplorer.tsx"));

const item = (id, overrides = {}) => ({
  product: { id, name: `${id} EDP 100 ml`, brand: "Lattafa", unit: "100 ml", basePrice: 20000, category: "Perfumes", gender: "", notes: [], matchedStores: 1 },
  prices: [{ storeId: "silk-online", storeName: "Silk Perfumes", price: 20000, available: true }],
  minPrice: 20000, maxPrice: 20000, onlyStore: "Silk Perfumes", ...overrides,
});
const page = (items, overrides = {}) => ({ items, total: items.length, page: 1, pageSize: 24, totalPages: 1, limited: false, stores: ["Silk Perfumes"], ...overrides });
const render = (initial, query = "") => renderToStaticMarkup(React.createElement(SingleStoreList, { params: new URLSearchParams(query), initial }));

test("la URL se normaliza y la consulta omite los valores por defecto", () => {
  assert.deepEqual(readFilters(new URLSearchParams("segment=x&sort=constructor")), { segment: "", store: "", sort: "newest" });
  const filters = readFilters(new URLSearchParams("sort=price&store=L'Odoro&segment=niche&utm_source=x"));
  assert.equal(singleStoreQuery(filters), "segment=niche&store=L%27Odoro&sort=price");
  assert.equal(singleStoreHref(readFilters(new URLSearchParams())), "/solo-en-una-tienda");
  assert.equal(singleStoreHref(filters, 2), "/solo-en-una-tienda?segment=niche&store=L%27Odoro&sort=price&page=2");
  for (const [value, expected] of [["", 1], ["0", 1], ["-1", 1], ["2.5", 1], ["x", 1], ["3", 3], ["99", 10]]) {
    assert.equal(readPage(new URLSearchParams({ page: value })), expected, value);
  }
});

test("al unir páginas no se repite un perfume", () => {
  assert.deepEqual(mergeItems([page([item("a"), item("b")]), page([item("b"), item("c")])]).map(entry => entry.product.id), ["a", "b", "c"]);
});

test("cada tarjeta dice en qué tienda está y no muestra el conteo", () => {
  const html = render(page([item("a"), item("m", { prices: [], minPrice: null, onlyStore: "Mercado Libre" })]));
  assert.match(html, /Solo en Silk Perfumes/);
  assert.match(html, /Solo en Mercado Libre/);
  assert.match(html, /Ver precio/);
  assert.doesNotMatch(html, /1 tienda<|Comparar|afiliad/i);
});

test("ofrece cargar más mientras quedan páginas y avisa al llegar al límite", () => {
  const first = render(page([item("a")], { total: 48, totalPages: 2 }));
  assert.match(first, />Cargar más</);
  assert.match(first, /Mostrando 1 de 48 perfumes/);
  assert.doesNotMatch(first, /límite/);
  const complete = render(page([item("a")]));
  assert.doesNotMatch(complete, /Cargar más|límite/);
  assert.match(render(page([item("a")], { total: 240, limited: true })), /límite de 240 perfumes/);
});

test("sin resultados muestra un estado vacío", () => {
  const html = render(page([]));
  assert.match(html, /Hoy no hay perfumes disponibles en una sola tienda/);
  assert.doesNotMatch(html, /Cargar más|Mostrando/);
});

test("la consulta es pública, dura una hora y se renueva con el catálogo y los enlaces", async t => {
  const calls = [];
  t.mock.method(global, "fetch", async (url, init) => { calls.push({ url, ...init }); return Response.json(page([])); });
  const { api } = load(source("shared/api/client.ts"));
  await api.singleStore();
  await api.singleStore("segment=niche&page=2");
  assert.match(calls[0].url, /\/catalog\/single-store$/);
  assert.match(calls[1].url, /\/catalog\/single-store\?segment=niche&page=2$/);
  assert.deepEqual(calls[0].next, { revalidate: 3600, tags: ["catalog", "home"] });
});

test("sólo la página base se indexa: va en el sitemap y los filtros quedan fuera", async t => {
  t.mock.method(global, "fetch", async () => Response.json({ ids: [] }));
  const urls = (await load(source("app/sitemap.ts")).default()).map(entry => entry.url);
  assert.deepEqual(urls.filter(url => url.includes("solo-en-una-tienda")), ["https://fullfragance.cl/solo-en-una-tienda"]);
  assert.ok(load(source("app/robots.ts")).default().rules.disallow.includes("/*?*"));
  const headers = await load(path.resolve(__dirname, "../next.config.ts")).default.headers();
  const noindex = headers.filter(rule => rule.source === "/solo-en-una-tienda");
  assert.deepEqual(noindex.map(rule => rule.has[0].key), ["segment", "store", "sort", "page"]);
  assert.ok(noindex.every(rule => rule.headers[0].key === "X-Robots-Tag" && /noindex/.test(rule.headers[0].value)));
});

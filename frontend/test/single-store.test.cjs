/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-source.cjs");
const source = file => path.resolve(__dirname, "../src", file);
const { readFilters, readPage, singleStoreQuery, singleStoreHref, mergeItems, loadPages, changedHref } = load(source("features/single-store/domain/singleStore.ts"));
const { SingleStoreList } = load(source("features/single-store/components/SingleStoreExplorer.tsx"));

const item = (id, overrides = {}) => ({
  product: { id, name: `${id} EDP 100 ml`, brand: "Lattafa", unit: "100 ml", basePrice: 20000, category: "Perfumes", gender: "", notes: [], matchedStores: 1 },
  prices: [{ storeId: "silk-online", storeName: "Silk Perfumes", price: 20000, available: true }],
  minPrice: 20000, maxPrice: 20000, onlyStore: "Silk Perfumes", ...overrides,
});
const page = (items, overrides = {}) => ({ items, total: items.length, page: 1, pageSize: 24, totalPages: 1, limited: false, stores: ["Silk Perfumes"], ...overrides });
const render = (initial, query = "") => renderToStaticMarkup(React.createElement(SingleStoreList, { params: new URLSearchParams(query), initial }));

test("la URL se normaliza y la consulta omite los valores por defecto", () => {
  assert.deepEqual(readFilters(new URLSearchParams("segment=x&sort=constructor")), { segment: "", store: "", sort: "price" });
  const filters = readFilters(new URLSearchParams("sort=newest&store=L'Odoro&segment=niche&utm_source=x"));
  assert.equal(singleStoreQuery(filters), "segment=niche&store=L%27Odoro&sort=newest");
  assert.equal(singleStoreHref(readFilters(new URLSearchParams())), "/solo-en-una-tienda");
  assert.equal(singleStoreHref(filters, 2), "/solo-en-una-tienda?segment=niche&store=L%27Odoro&sort=newest&page=2");
  for (const [value, expected] of [["", 1], ["0", 1], ["-1", 1], ["2.5", 1], ["x", 1], ["3", 3], ["99", 10]]) {
    assert.equal(readPage(new URLSearchParams({ page: value })), expected, value);
  }
});

test("dos cambios de filtro seguidos se suman y vuelven a la primera página", () => {
  const first = changedHref("?page=3", { segment: "designer" });
  assert.equal(first, "/solo-en-una-tienda?segment=designer");
  assert.equal(changedHref(new URL(first, "https://x.test").search, { store: "Falabella" }), "/solo-en-una-tienda?segment=designer&store=Falabella");
  assert.equal(changedHref("?segment=designer&sort=newest", {}, 2), "/solo-en-una-tienda?segment=designer&sort=newest&page=2");
});

test("por defecto van los más baratos primero, sin parámetro en la URL", () => {
  assert.equal(changedHref("?sort=newest", { sort: "price" }), "/solo-en-una-tienda");
  const options = [...render(page([item("a")])).matchAll(/<option value="([^"]*)"( selected="")?>([^<]*)</g)].map(([, value, selected, label]) => [value, Boolean(selected), label]);
  assert.deepEqual(options.slice(-3), [["price", true, "Más baratos primero"], ["price-desc", false, "Más caros primero"], ["newest", false, "Más nuevos"]]);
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

test("cada filtro y cada \"Cargar más\" consulta sólo el endpoint, y sólo lo que falta", async () => {
  const queries = [];
  const fetchPage = async query => {
    queries.push(query);
    const number = Number(new URLSearchParams(query).get("page") ?? 1);
    return page([item(`p${number}`)], { page: number, totalPages: 3 });
  };
  const filters = readFilters(new URLSearchParams("segment=arabic&sort=newest"));
  const first = await loadPages(filters, 1, [], fetchPage);
  assert.deepEqual(queries.splice(0), ["segment=arabic&sort=newest"]);
  const second = await loadPages(filters, 2, first, fetchPage);
  assert.deepEqual(queries.splice(0), ["segment=arabic&sort=newest&page=2"]);
  assert.deepEqual(mergeItems(second).map(entry => entry.product.id), ["p1", "p2"]);
  // Entrar con ?page=9 a una lista de tres páginas no pide las que no existen.
  assert.equal((await loadPages(filters, 9, [], fetchPage)).length, 3);
  assert.deepEqual(queries, ["segment=arabic&sort=newest", "segment=arabic&sort=newest&page=2", "segment=arabic&sort=newest&page=3"]);
  await assert.rejects(loadPages(filters, 1, [], async () => { throw new Error("sin red"); }));
});

test("al entrar con filtros en la URL no se muestra la lista sin filtrar", () => {
  const initial = page([item("precargado")]);
  for (const query of ["segment=niche", "store=Paris", "sort=newest"]) {
    const html = render(initial, query);
    assert.doesNotMatch(html, /precargado|Mostrando/, query);
    assert.match(html, /Buscando perfumes/, query);
  }
  assert.match(render(initial, "page=2"), /precargado/);
});

test("el HTML estático se oculta antes de pintar sólo si la URL trae filtros", t => {
  // En el build, leer la URL deja la frontera de Suspense en su fallback.
  const original = Module._load;
  t.mock.method(Module, "_load", function (name, ...args) {
    return name === "next/navigation" ? { useSearchParams: () => { throw new Error("bailout"); } } : original.call(this, name, ...args);
  });
  const { SingleStoreExplorer } = load(source("features/single-store/components/SingleStoreExplorer.tsx"));
  const html = renderToStaticMarkup(React.createElement(SingleStoreExplorer, { initial: page([item("precargado")]) }));
  const script = html.match(/<script>(.*?)<\/script>/)[1];
  assert.ok(html.indexOf("<script>") < html.indexOf("precargado"));
  const hides = search => {
    let hidden = false;
    new Function("location", "document", script)({ search }, { documentElement: { setAttribute: () => { hidden = true; } } });
    return hidden;
  };
  assert.equal(hides("?segment=niche"), true);
  assert.equal(hides("?utm_source=x&store=Paris"), true);
  for (const search of ["", "?page=2", "?utm_source=x", "?segment="]) assert.equal(hides(search), false, search);
});

test("el backend cuenta las tiendas con la misma regla que la ficha", () => {
  const backend = require("../../backend/src/models/storeCount.js").countStores;
  const { countStores, mercadoLibreLinks } = load(source("features/catalog/domain/stores.ts"));
  const { offersByStore } = load(source("features/catalog/components/ProductDetail.tsx"));
  const price = (storeId, value = 1000, available = true) => ({ storeId, storeName: storeId, price: value, available });
  const link = (id, manualPrice = null) => ({ id, productId: "a", active: true, manualPrice, affiliateUrl: "https://meli.la/a" });
  for (const [prices, links, expected] of [
    [[], [], 0], [[price("silk")], [], 1], [[price("silk"), price("silk", 900)], [], 1],
    [[price("silk"), price("paris", 900, false)], [], 2], [[price("silk")], [link("1")], 2],
    [[], [link("1")], 1], [[], [link("1", 9990), link("2")], 1], [[price("silk")], [link("1"), link("2")], 2],
  ]) {
    assert.equal(countStores(offersByStore(prices), mercadoLibreLinks(links)), expected);
    assert.equal(backend(prices, links), expected);
  }
});

/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-source.cjs");
const source = file => path.resolve(__dirname, "../src", file);
const { pickPerfume, reelDecoys, rouletteQuery, rouletteStoreCount, whatsappShareUrl, DEFAULT_FILTERS } = load(source("features/roulette/domain/roulette.ts"));

const pool = (...ids) => ids.map(id => ({ id, imageUrl: `https://img.test/${id}.jpg` }));

test("cada combinación de filtros produce una sola consulta canónica", () => {
  assert.equal(rouletteQuery(DEFAULT_FILTERS), "budget=low&segment=arabic&gender=Unisex");
  assert.equal(rouletteQuery({ budget: "any", segment: "", gender: "" }), "budget=any");
  assert.equal(rouletteQuery({ gender: "Masculino", segment: "", budget: "mid" }), "budget=mid&gender=Masculino");
});

test("no repite perfumes hasta que salieron todos y nunca repite el último", () => {
  const items = pool("a", "b", "c");
  const seen = new Set();
  let last = null;
  for (let turn = 0; turn < 3; turn++) {
    const { item, exhausted } = pickPerfume(items, seen, last, () => 0.99);
    assert.equal(seen.has(item.id), false);
    assert.equal(exhausted, turn === 2);
    seen.add(item.id);
    last = item.id;
  }
  for (const value of [0, 0.5, 0.99]) assert.notEqual(pickPerfume(items, seen, last, () => value).item.id, last);
  assert.equal(pickPerfume(pool("a"), new Set(["a"]), "a").item.id, "a", "con un solo perfume no queda otra opción");
  assert.equal(pickPerfume([], new Set(), null), null);
});

test("el carrete usa pocas fotos, no adelanta el elegido y evita el proxy de Ripley", () => {
  const items = [...pool(...Array.from({ length: 20 }, (_, index) => `p${index}`)), { id: "r", imageUrl: "https://rimage.ripley.cl/r.jpg" }];
  const decoys = reelDecoys([items.at(-1), ...items.slice(0, -1)], "p0");
  assert.equal(decoys.length, 24);
  assert.equal(new Set(decoys.map(item => item.id)).size, 8);
  assert.equal(decoys.some(item => item.id === "p0" || item.id === "r"), false);
  assert.deepEqual(reelDecoys(pool("a"), "a"), []);
});

test("cuenta Mercado Libre entre las tiendas y arma el enlace de WhatsApp con la ficha", () => {
  assert.equal(rouletteStoreCount({ offers: [{}, {}], affiliateLinks: [{}] }), 3);
  assert.equal(rouletteStoreCount({ offers: [{}, {}], affiliateLinks: [{}, {}] }), 3);
  assert.equal(rouletteStoreCount({ offers: [{}, {}], affiliateLinks: [] }), 2);
  const url = new URL(whatsappShareUrl("Yara & Co · Lattafa", "silk-1", "$27.990"));
  assert.equal(url.origin, "https://wa.me");
  assert.match(url.searchParams.get("text"), /Yara & Co · Lattafa, desde \$27\.990.*https:\/\/fullfragance\.cl\/perfumes\/silk-1$/);
});

test("la consulta de la ruleta es pública y se renueva con el catálogo y los enlaces", async t => {
  const calls = [];
  t.mock.method(global, "fetch", async (url, init) => { calls.push({ url, ...init }); return Response.json({ total: 1, items: [{ id: "a" }] }); });
  const { api } = load(source("shared/api/client.ts"));
  assert.deepEqual(await api.roulettePool("budget=low"), [{ id: "a" }]);
  assert.match(calls[0].url, /\/catalog\/roulette\?budget=low$/);
  assert.deepEqual(calls[0].next, { revalidate: 300, tags: ["catalog", "home"] });
  // Next usa el menor plazo de la ruta: la página pide el suyo para durar una hora.
  await api.roulettePool("budget=low", 3600);
  assert.equal(calls[1].next.revalidate, 3600);
});

test("la lista de la ruleta pone Mercado Libre primero, sin etiqueta de afiliado", () => {
  const { OfferList, affiliateOffers } = load(source("features/catalog/components/OfferList.tsx"));
  const html = renderToStaticMarkup(React.createElement(OfferList, {
    productId: "a", productName: "Yara", total: 2, page: "listing",
    offers: [
      ...affiliateOffers([{ id: "1", affiliateUrl: "https://meli.la/abc", manualPrice: null }]),
      { key: "s", storeId: "silk-online", storeName: "Silk Perfumes", price: 20000, available: true, isBest: true, affiliate: false, href: "https://silk.test" },
    ],
  }));
  assert.ok(html.indexOf("Mercado Libre") < html.indexOf("Silk Perfumes"));
  assert.doesNotMatch(html, /afiliad|comisión|nos apoya/i);
  assert.equal((html.match(/Mejor precio/g) ?? []).length, 1);
});

test("el filtro de Mercado Libre llega a la búsqueda del catálogo", () => {
  const { catalogRequest } = load(source("features/catalog/domain/catalogRequest.ts"));
  assert.equal(catalogRequest(new URLSearchParams("meli=1")).get("meli"), "1");
});

test("el botón para ver más tiendas concuerda en singular y plural", () => {
  const { OfferList } = load(source("features/catalog/components/OfferList.tsx"));
  const render = count => renderToStaticMarkup(React.createElement(OfferList, {
    productId: "a", productName: "Yara", total: count,
    offers: Array.from({ length: count }, (_, index) => ({ key: `s${index}`, storeId: `s${index}`, storeName: `Tienda ${index}`, price: 1000, available: true, isBest: false, affiliate: false, href: "#" })),
  }));
  assert.doesNotMatch(render(5), /restante/);
  assert.match(render(6), />Ver la tienda restante<\/button>/);
  assert.match(render(7), /Ver las 2 tiendas restantes/);
});

/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-source.cjs");
const source = file => path.resolve(__dirname, "../src", file);
const { pickPerfume, nextRoulettePick, reelDecoys, rouletteQuery, rouletteStoreCount, whatsappShareUrl, DEFAULT_FILTERS } = load(source("features/roulette/domain/roulette.ts"));

const pool = (...ids) => ids.map(id => ({ id, imageUrl: `https://img.test/${id}.jpg` }));

test("cada combinación de filtros produce una sola consulta canónica", () => {
  assert.equal(rouletteQuery(DEFAULT_FILTERS), "budget=low&segment=arabic&gender=Unisex");
  assert.equal(rouletteQuery({ budget: "any", segment: "", gender: "" }), "budget=any");
  assert.equal(rouletteQuery({ gender: "Masculino", segment: "", budget: "mid" }), "budget=mid&gender=Masculino");
});

test("no repite perfumes y agotar una página no permite elegirlos otra vez", () => {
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
  assert.equal(pickPerfume(items, seen, last), null);
  assert.equal(pickPerfume(pool("a"), new Set(["a"]), "a"), null);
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
  assert.deepEqual(await api.roulettePool("budget=low"), { total: 1, items: [{ id: "a" }] });
  assert.match(calls[0].url, /\/catalog\/roulette\?budget=low$/);
  assert.deepEqual(calls[0].next, { revalidate: 300, tags: ["catalog", "home"] });
  await api.roulettePool("budget=low&seed=42&page=1");
  assert.equal(calls[1].next.revalidate, 300);
  assert.match(calls[1].url, /seed=42&page=1$/);
});

test("recorre todas las páginas sin repetir, conserva semilla y no consulta en cada giro", async () => {
  const items = pool(...Array.from({ length: 451 }, (_, i) => `p${i}`));
  const calls = [];
  const fetchPool = async (cursor = { seed: 42, page: 0 }) => {
    calls.push(cursor);
    return { total: 451, seed: cursor.seed, page: cursor.page, hasMore: cursor.page < 2, items: items.slice(cursor.page * 200, (cursor.page + 1) * 200) };
  };
  const session = { pool: await fetchPool(), completed: false };
  const seen = new Set();
  let last = null;
  for (let i = 0; i < 451; i++) {
    const picked = await nextRoulettePick(session, seen, last, fetchPool, () => 0.5);
    assert.notEqual(picked.item.id, last);
    assert.equal(seen.size, i + 1);
    assert.equal(picked.completed, i === 450);
    last = picked.item.id;
  }
  assert.deepEqual(calls, [{ seed: 42, page: 0 }, { seed: 42, page: 1 }, { seed: 42, page: 2 }]);
  assert.equal(await nextRoulettePick(session, seen, last, fetchPool), null);
  assert.equal(calls.length, 3);
  assert.equal(rouletteQuery(DEFAULT_FILTERS, { seed: 42, page: 1 }), "budget=low&segment=arabic&gender=Unisex&seed=42&page=1");
});

test("cambiar filtros conserva los vistos y un fallo al pedir página permite reintentar", async () => {
  const seen = new Set(["a", "b"]);
  const session = { pool: { total: 3, seed: 42, page: 0, hasMore: true, items: pool("a", "b") }, completed: false };
  await assert.rejects(nextRoulettePick(session, seen, "b", async () => { throw new Error("sin red"); }));
  assert.equal(session.pool.page, 0);
  const picked = await nextRoulettePick(session, seen, "b", async cursor => ({ total: 3, ...cursor, hasMore: false, items: pool("c") }));
  assert.equal(picked.item.id, "c");
  assert.equal(picked.completed, true);
  const empty = { pool: { total: 0, seed: 1, page: 0, hasMore: false, items: [] }, completed: false };
  assert.equal(await nextRoulettePick(empty, new Set(), null, async () => { throw new Error("no debe consultar"); }), null);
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

/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-source.cjs");
const source = file => path.resolve(__dirname, "../src", file);

const {
  MAX_GIFT_IDS,
  cleanGiftIds, cleanGiftText, giftListAddUrl, giftListShareUrl, giftListShareData,
} = load(source("features/gift-lists/domain/giftLists.ts"));
const { GiftListBuilder } = load(source("features/gift-lists/components/GiftListBuilder.tsx"));
const { ProductDetail } = load(source("features/catalog/components/ProductDetail.tsx"));
const { isPublicGet, publicCacheTags } = load(source("shared/api/cachePolicy.ts"));

const RESULT = {
  ids: ["sauvage", "avadon"],
  items: [
    { id: "sauvage", name: "Sauvage EDT", brand: "Dior", unit: "100 ml", imageUrl: null, minPrice: 80000, bestStore: { storeId: "paris-cl", storeName: "Paris", price: 80000 }, prices: [] },
    { id: "avadon", name: "Adonis EDP", brand: "Lattafa", unit: "100 ml", imageUrl: null, minPrice: 65000, bestStore: { storeId: "paris-cl", storeName: "Paris", price: 65000 }, prices: [] },
  ],
  summary: { count: 2, pricedCount: 2, cheapestTotal: 145000, bestSingleStore: { storeId: "paris-cl", storeName: "Paris", total: 145000, count: 2 }, savingsPct: 0 },
};

test("limpia y acota los ids y el texto que llegan por URL", () => {
  assert.deepEqual(cleanGiftIds(" sauvage , sauvage , ../secreto , avadon "), ["sauvage", "avadon"]);
  assert.equal(cleanGiftIds(Array.from({ length: 50 }, (_, i) => `p${i}`)).length, MAX_GIFT_IDS);
  assert.equal(cleanGiftText("  Hola\n  mamá  ", 60), "Hola mamá");
  assert.equal(cleanGiftText("x".repeat(100), 10), "x".repeat(10));
});

test("construye el enlace y el texto compartible con el total real", () => {
  const url = giftListShareUrl(["sauvage", "avadon"], "Regalo para mamá", "¡Ojalá te guste!");
  assert.match(url, /^https:\/\/fullfragance\.cl\/listas\?/);
  assert.ok(url.includes("ids=sauvage%2Cavadon"));
  assert.ok(url.includes("nombre=Regalo+para+mam%C3%A1"));
  const data = giftListShareData(["sauvage", "avadon"], "Regalo para mamá", "¡Ojalá te guste!", RESULT.summary);
  assert.equal(data.title, "Regalo para mamá | FullFragance");
  assert.match(data.text, /\$145\.000/);
  assert.match(data.text, /¡Ojalá te guste!/);
});

test("el enlace desde la ficha precarga un solo id válido en /listas", () => {
  assert.equal(giftListAddUrl("sauvage"), "/listas?add=sauvage");
  assert.equal(giftListAddUrl("  one-million  "), "/listas?add=one-million");
  assert.equal(giftListAddUrl("../secreto"), "/listas");
  assert.equal(giftListAddUrl(""), "/listas");
});

test("la ficha del perfume ofrece agregarlo a una lista de regalo junto a compartir", () => {
  const html = renderToStaticMarkup(React.createElement(ProductDetail, {
    productId: "sauvage",
    initialResult: {
      product: { id: "sauvage", name: "Sauvage EDT", brand: "Dior", unit: "100 ml" },
      prices: [{ storeId: "paris-cl", storeName: "Paris", price: 80000, available: true }],
      history: [],
    },
  }));
  assert.match(html, /href="\/listas\?add=sauvage"/);
  assert.match(html, /Agregar a lista de regalo/);
  assert.match(html, /Enviar por WhatsApp/);
});

test("el dominio no guarda listas en almacenamiento ni escribe en el servidor", () => {
  const domain = load(source("features/gift-lists/domain/giftLists.ts"));
  assert.equal(domain.GIFT_LISTS_KEY, undefined);
  assert.equal(domain.readSavedGiftLists, undefined);
  assert.equal(domain.upsertSavedGiftList, undefined);
});

test("la ruta del resumen es pública y usa las etiquetas de caché del catálogo", () => {
  assert.equal(isPublicGet("/catalog/gift-list?ids=sauvage,avadon"), true);
  assert.deepEqual(publicCacheTags("/catalog/gift-list"), ["catalog", "home"]);
});

test("el cliente pide el resumen con los ids codificados", async t => {
  const calls = [];
  t.mock.method(global, "fetch", async (url, init) => {
    calls.push({ url, next: init.next });
    return Response.json(RESULT);
  });
  const { api } = load(source("shared/api/client.ts"));
  assert.deepEqual(await api.giftList(["sauvage", "avadon"]), RESULT);
  assert.match(calls[0].url, /\/catalog\/gift-list\?ids=sauvage,avadon$/);
  assert.deepEqual(calls[0].next, { revalidate: 300, tags: ["catalog", "home"] });
});

test("muestra los perfumes, el total y los botones para compartir", () => {
  const html = renderToStaticMarkup(React.createElement(GiftListBuilder, {
    initialIds: RESULT.ids, initialName: "Regalo para mamá", initialMessage: "", initialResult: RESULT,
  }));
  assert.match(html, /Regalo para mamá/);
  assert.match(html, /\$145\.000/);
  assert.match(html, /Sauvage EDT/);
  assert.match(html, /wa\.me\/\?text=/);
  assert.match(html, /WhatsApp/);
});

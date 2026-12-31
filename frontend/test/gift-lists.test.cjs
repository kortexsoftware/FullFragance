/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-source.cjs");
const source = file => path.resolve(__dirname, "../src", file);

const {
  GIFT_LISTS_KEY, MAX_GIFT_IDS,
  cleanGiftIds, cleanGiftText, giftListShareUrl, giftListShareData,
  readSavedGiftLists, upsertSavedGiftList, deleteSavedGiftList,
} = load(source("features/gift-lists/domain/giftLists.ts"));
const { GiftListBuilder } = load(source("features/gift-lists/components/GiftListBuilder.tsx"));
const { isPublicGet, publicCacheTags } = load(source("shared/api/cachePolicy.ts"));

function memoryStorage() {
  const data = new Map();
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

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

test("guarda, reemplaza y borra listas en el navegador sin duplicados", () => {
  const storage = memoryStorage();
  assert.deepEqual(readSavedGiftLists(storage), []);
  let lists = upsertSavedGiftList(storage, { ids: ["sauvage"], name: "Para mamá", message: "" });
  assert.equal(lists.length, 1);
  assert.equal(lists[0].name, "Para mamá");
  lists = upsertSavedGiftList(storage, { ids: ["avadon"], name: "Para mamá", message: "" });
  assert.equal(lists.length, 1);
  assert.deepEqual(lists[0].ids, ["avadon"]);
  storage.setItem(GIFT_LISTS_KEY, JSON.stringify([{ basura: true }, ...lists]));
  assert.equal(readSavedGiftLists(storage).length, 1);
  lists = deleteSavedGiftList(storage, lists[0].id);
  assert.deepEqual(lists, []);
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
  assert.match(html, /Enviar por WhatsApp/);
});

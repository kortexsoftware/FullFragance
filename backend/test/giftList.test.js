const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const catalogSearch = require("../src/models/catalogSearch");
const { computeGiftList, parseGiftListIds, MAX_IDS } = require("../src/models/giftList");

const comparison = (id, prices, extra = {}) => ({
  product: { id, name: `Perfume ${id}`, brand: "Dior", unit: "100 ml", imageUrl: null, aliases: [], ...extra },
  prices,
  minPrice: prices.filter(price => price.available).map(price => price.price).sort((a, b) => a - b)[0] ?? null,
  maxPrice: null,
});
const price = (storeId, storeName, value, extra = {}) => ({ storeId, storeName, price: value, available: true, ...extra });

const CATALOG = [
  comparison("sauvage", [price("falabella-cl", "Falabella", 90000), price("paris-cl", "Paris", 80000)], { aliases: ["sauvage-edt"] }),
  comparison("avadon", [price("falabella-cl", "Falabella", 70000), price("paris-cl", "Paris", 65000)]),
  comparison("sola", [price("silk-cl", "Silk Perfumes", 40000)]),
];

const originalComparisonsByIds = catalogSearch.comparisonsByIds;
catalogSearch.comparisonsByIds = async ids => CATALOG.filter(entry =>
  ids.includes(entry.product.id) || (entry.product.aliases ?? []).some(alias => ids.includes(alias))
);

test("limpia, deduplica y acota los ids que llegan en la URL", () => {
  assert.deepEqual(parseGiftListIds(" sauvage , sauvage , ../secreto , avadon "), ["sauvage", "avadon"]);
  assert.deepEqual(parseGiftListIds(["avadon", "sauvage"]), ["avadon", "sauvage"]);
  assert.equal(parseGiftListIds("").length, 0);
  assert.equal(parseGiftListIds(Array.from({ length: 50 }, (_, i) => `p${i}`)).length, MAX_IDS);
});

test("respeta el orden elegido y calcula el total más barato frente a una sola tienda", () => {
  const result = computeGiftList(
    [CATALOG[0], CATALOG[1]],
    ["avadon", "sauvage"]
  );

  assert.deepEqual(result.items.map(item => item.id), ["avadon", "sauvage"]);
  assert.equal(result.summary.count, 2);
  assert.equal(result.summary.pricedCount, 2);
  assert.equal(result.summary.cheapestTotal, 145000);
  assert.deepEqual(result.summary.bestSingleStore, { storeId: "paris-cl", storeName: "Paris", total: 145000, count: 2 });
  assert.equal(result.summary.savingsPct, 0);
  assert.equal(result.items[1].bestStore.storeName, "Paris");
});

test("descarta agotados y precios simulados, y no inventa tienda única incompleta", () => {
  const withJunk = [
    comparison("a", [price("falabella-cl", "Falabella", 80000), price("paris-cl", "Paris", 10000, { available: false }), price("silk-cl", "Silk Perfumes", 90000, { priceIsMock: true })]),
    comparison("b", [price("falabella-cl", "Falabella", 60000), price("silk-cl", "Silk Perfumes", 70000)]),
    comparison("sin-stock", [price("paris-cl", "Paris", 50000, { available: false })]),
  ];

  const result = computeGiftList(withJunk, ["a", "b", "sin-stock"]);

  assert.equal(result.summary.count, 3);
  assert.equal(result.summary.pricedCount, 2);
  assert.equal(result.summary.cheapestTotal, 140000);
  assert.equal(result.summary.bestSingleStore, null);
  assert.equal(result.summary.savingsPct, null);
  assert.equal(result.items[0].minPrice, 80000);
  assert.equal(result.items[0].prices.length, 1);
  assert.equal(result.items[2].minPrice, null);
});

test("expone GET /api/catalog/gift-list con precios vigentes y caché pública", async () => {
  const app = require("../src/app");
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/catalog/gift-list`;
    const response = await fetch(`${base}?ids=avadon,sauvage-edt`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /public/);
    const data = await response.json();
    assert.deepEqual(data.ids, ["avadon", "sauvage-edt"]);
    assert.deepEqual(data.items.map(item => item.id), ["avadon", "sauvage"]);
    assert.equal(data.summary.cheapestTotal, 145000);

    const empty = await (await fetch(base)).json();
    assert.deepEqual(empty, {
      ids: [], items: [],
      summary: { count: 0, pricedCount: 0, cheapestTotal: 0, bestSingleStore: null, savingsPct: null },
    });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test.after(() => { catalogSearch.comparisonsByIds = originalComparisonsByIds; });

/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-source.cjs");
const source = file => path.resolve(__dirname, "../src", file);

const {
  giftListAddUrl, giftListShareUrl, giftListShareData, giftListPreview,
} = load(source("features/gift-lists/domain/giftLists.ts"));
const { ProductDetail } = load(source("features/catalog/components/ProductDetail.tsx"));
const { GiftListBuilder } = load(source("features/gift-lists/components/GiftListBuilder.tsx"));

const RESULT = {
  ids: ["sauvage"],
  items: [
    { id: "sauvage", name: "Sauvage EDT", brand: "Dior", unit: "100 ml", imageUrl: null, minPrice: 80000, bestStore: { storeId: "paris-cl", storeName: "Paris", price: 80000 }, prices: [] },
  ],
  summary: { count: 1, pricedCount: 1, cheapestTotal: 80000, bestSingleStore: { storeId: "paris-cl", storeName: "Paris", total: 80000, count: 1 }, savingsPct: 0 },
};

test("la ficha enlaza a /listas?add=<id> y la página precarga ese perfume", () => {
  const detail = renderToStaticMarkup(React.createElement(ProductDetail, {
    productId: "sauvage",
    initialResult: {
      product: { id: "sauvage", name: "Sauvage EDT", brand: "Dior", unit: "100 ml" },
      prices: [{ storeId: "paris-cl", storeName: "Paris", price: 80000, available: true }],
      history: [],
    },
  }));
  assert.ok(detail.includes(`href="${giftListAddUrl("sauvage")}"`));

  const page = fs.readFileSync(source("app/listas/page.tsx"), "utf8");
  assert.match(page, /cleanGiftIds\(first\(params\.add\)\)/);
  assert.match(page, /initialIds=\{initialIds\}/);

  const builder = renderToStaticMarkup(React.createElement(GiftListBuilder, {
    initialIds: ["sauvage"], initialName: "", initialMessage: "", initialResult: RESULT,
  }));
  assert.match(builder, /Sauvage EDT/);
  assert.match(builder, /\$80\.000/);
  assert.match(builder, /wa\.me\/\?text=/);
});

test("el enlace compartido, el mensaje de WhatsApp y la miniatura usan los mismos ids y el total real", () => {
  const ids = ["sauvage"];
  const name = "Regalo para mamá";
  const message = "¡Ojalá te guste!";
  const data = giftListShareData(ids, name, message, RESULT.summary);
  const preview = giftListPreview(ids, name, message, RESULT.summary);
  const url = giftListShareUrl(ids, name, message);

  assert.equal(data.url, url);
  assert.match(data.text, /\$80\.000/);
  assert.match(preview.description, /\$80\.000/);
  assert.equal(preview.title, data.title);
  assert.ok(preview.ogImage.startsWith("/api/og/lista?"));
  assert.ok(url.includes("ids=sauvage"));
  assert.ok(preview.ogImage.includes("ids=sauvage"));
});

test("la vista previa puntuada no pega el mensaje con el cierre", () => {
  const withDot = giftListPreview(["sauvage"], "Regalo", "Disfrútalo", RESULT.summary);
  assert.match(withDot.description, /Disfrútalo\. Compara precios y tiendas\./);
  const withBang = giftListPreview(["sauvage"], "Regalo", "¡Disfrútalo!", RESULT.summary);
  assert.match(withBang.description, /¡Disfrútalo! Compara precios y tiendas\./);
});

test("todo el flujo permanece de sólo lectura: sin tablas, localStorage ni escrituras", () => {
  for (const file of [
    "app/listas/page.tsx",
    "app/api/og/lista/route.tsx",
    "features/gift-lists/domain/giftLists.ts",
    "features/gift-lists/components/GiftListBuilder.tsx",
  ]) {
    const code = fs.readFileSync(source(file), "utf8");
    assert.doesNotMatch(code, /localStorage\.setItem|POST|PUT|DELETE|INSERT INTO/, file);
  }
});

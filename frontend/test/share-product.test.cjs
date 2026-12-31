/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-source.cjs");
const { productShareData, shareProduct } = load(path.resolve(__dirname, "../src/features/catalog/domain/shareProduct.ts"));

test("comparte la ficha pública canónica con nombre, presentación y precio CLP", () => {
  const data = productShareData("one/million?back=foo", "Rabanne One Million · 100 ml", 59990);
  assert.equal(data.url, "https://fullfragance.cl/perfumes/one%2Fmillion%3Fback%3Dfoo");
  assert.match(data.text, /Rabanne One Million · 100 ml desde \$59\.990/);
  for (const price of [undefined, 0, -1, NaN, Infinity]) {
    assert.doesNotMatch(productShareData("a", "Perfume", price).text, /desde|\$/);
  }
});

test("usa compartir nativo sin copiar y cancelar no dispara otra acción", async () => {
  const data = productShareData("one-million", "One Million", 59990);
  assert.equal(await shareProduct(data, { share: async received => assert.deepEqual(received, data) }), "shared");
  assert.equal(await shareProduct(data, {
    share: async () => { throw new DOMException("Cancelado", "AbortError"); },
    clipboard: { writeText: () => assert.fail("Cancelar no debe copiar") },
  }), "cancelled");
});

test("sin compartir nativo o si falla, copia sólo el enlace de FullFragance", async () => {
  const data = productShareData("one-million", "One Million");
  const copied = [];
  const clipboard = { writeText: async text => copied.push(text) };
  assert.equal(await shareProduct(data, { clipboard }), "copied");
  assert.equal(await shareProduct(data, { clipboard, share: async () => { throw new Error("No permitido"); } }), "copied");
  assert.deepEqual(copied, [data.url, data.url]);
});

test("sin permiso de portapapeles ofrece copia manual", async () => {
  const data = productShareData("one-million", "One Million");
  assert.equal(await shareProduct(data, {}), "manual");
  assert.equal(await shareProduct(data, { clipboard: { writeText: async () => { throw new Error("Denegado"); } } }), "manual");
});

test("WhatsApp recibe el mensaje y la ficha incluso sin precio ni sesión", () => {
  const { ShareProduct } = load(path.resolve(__dirname, "../src/features/catalog/components/ShareProduct.tsx"));
  const html = renderToStaticMarkup(React.createElement(ShareProduct, { productId: "one-million", name: "One Million & Co · 100 ml" }));
  assert.match(html, /Copiar enlace/);
  assert.match(html, /role="status"/);
  const url = new URL(html.match(/href="([^"]+)"/)[1].replaceAll("&amp;", "&"));
  assert.equal(url.origin, "https://wa.me");
  assert.equal(url.searchParams.get("text"), "Mira One Million & Co · 100 ml en FullFragance. Compara precios y tiendas.\nhttps://fullfragance.cl/perfumes/one-million");
});

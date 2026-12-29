const test = require("node:test");
const assert = require("node:assert/strict");
const { buildImportFile, validateImportFile } = require("../src/services/ripleyImportFile");

const NOW = Date.parse("2026-12-29T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const row = (overrides = {}) => ({
  source: "ripley-cl", sku: "2000378702900P", brand: "Dior", name: "Perfume Dior Homme EDT 100 ml", price: 148800,
  currency: "CLP", presentation: "100 ml", imageUrl: "https://rimage.ripley.cl/home.ripley/Attachment/WOP/1/1/full_image-1",
  available: true, url: "https://simple.ripley.cl/perfume-dior-homme-2000378702900p",
  raw: { collectionCard: true, seller: "RIPLEY", normalPrice: 180000, internetPrice: 148800 }, ...overrides,
});
const file = (products = [row()], overrides = {}) => ({ ...buildImportFile(products, new Date(NOW - HOUR)), ...overrides });
const reasons = (...rows) => validateImportFile(file([row({ sku: "OK" }), ...rows]), NOW).invalid.map((item) => item.reason);

test("acepta el archivo del scraper y deja sólo los campos que se guardan", () => {
  const { products, invalid, scrapedAt } = validateImportFile(JSON.parse(JSON.stringify(file([row({ extra: "x" })]))), NOW);
  assert.equal(scrapedAt, "2026-12-29T11:00:00.000Z");
  assert.deepEqual(invalid, []);
  assert.deepEqual(products[0], { ...row(), description: null, raw: { normalPrice: 180000, internetPrice: 148800 } });
});

test("rechaza archivos con otra forma", () => {
  for (const bad of [null, [], "x", {}, file([row()], { schemaVersion: 2 }), file([row()], { source: "paris" }),
    file([]), file([row()], { products: {} }), file([row()], { scraperVersion: 3 }), file([row()], { scrapedAt: "ayer" })]) {
    assert.throws(() => validateImportFile(bad, NOW), (error) => error.status === 400);
  }
});

test("rechaza archivos de más de 48 horas o con fecha futura", () => {
  const at = (ms) => file([row()], { scrapedAt: new Date(ms).toISOString() });
  assert.throws(() => validateImportFile(at(NOW - 48 * HOUR - 1), NOW), /48 horas/);
  assert.throws(() => validateImportFile(at(NOW + 10 * 60 * 1000), NOW), /futuro/);
  assert.equal(validateImportFile(at(NOW - 48 * HOUR), NOW).products.length, 1);
  assert.equal(validateImportFile(at(NOW + 60 * 1000), NOW).products.length, 1);
});

test("sólo acepta enlaces e imágenes de Ripley", () => {
  for (const url of ["https://ripley.cl.evil.test/p", "https://evilripley.cl/p", "http://simple.ripley.cl/p", "javascript:alert(1)",
    "https://simple.ripley.cl@evil.test/p", "https://user:clave@simple.ripley.cl/p", "https://simple.ripley.cl:8443/p", "https://ripley.scene7.com/p", null]) {
    assert.deepEqual(reasons(row({ url })), ["El enlace no es de ripley.cl."], String(url));
  }
  assert.deepEqual(reasons(row({ imageUrl: "https://evil.test/a.jpg" })), ["La imagen no es de Ripley."]);
  assert.deepEqual(reasons(row({ imageUrl: "https://ripley.scene7.com/is/image/Ripley/1" })), []);
  assert.deepEqual(reasons(row({ imageUrl: null })), []);
});

test("aparta filas con precio, stock o tipos incorrectos sin botar el resto", () => {
  for (const price of ["148800", 10, 3000001, 1000.5, -1, null]) assert.match(reasons(row({ price }))[0], /Precio/, String(price));
  assert.deepEqual(reasons(row({ price: null, available: false })), []);
  assert.match(reasons(row({ available: "true" }))[0], /stock/);
  assert.match(reasons(row({ source: "paris-cl" }))[0], /Ripley/);
  assert.match(reasons(row({ sku: 123 }))[0], /SKU/);
  assert.match(reasons(row({ name: " " }))[0], /Nombre/);
  assert.match(reasons(row({ name: "a\0b" }))[0], /Nombre/);
  assert.match(reasons(row({ brand: { name: "Dior" } }))[0], /Marca/);
  assert.match(reasons(row({ currency: "USD" }))[0], /CLP/);
  assert.match(reasons(row({ raw: { mockPrice: true } }))[0], /prueba/);
  assert.match(reasons(row({ sku: "OK" }))[0], /repetido/);
  assert.equal(reasons(null, 5, []).length, 3);
});

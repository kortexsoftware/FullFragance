const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { assertLocalDatabase } = require("../scripts/local-env");
const { buildCatalog, buildHistory, saveTotpSecret, STORES } = require("../scripts/seed-local");

test("la carga local solo acepta localhost o 127.0.0.1 y nunca producción", () => {
  for (const host of ["localhost", "127.0.0.1"]) assertLocalDatabase({ DATABASE_URL: `postgresql://u:p@${host}:5439/x` });
  for (const url of ["", undefined, "no es una url", "postgresql://u:secreto@db.example.test/x", "postgresql://localhost.example.test/x",
    "postgresql://u:p@localhost/x?host=db.example.test", "postgresql:///x"]) {
    assert.throws(() => assertLocalDatabase({ DATABASE_URL: url }), error => /Cancelado/.test(error.message) && !error.message.includes("secreto"));
  }
  assert.throws(() => assertLocalDatabase({ NODE_ENV: "production", DATABASE_URL: "postgresql://localhost/x" }), /production/);
});

test("el catálogo de prueba cubre las 14 tiendas, perfumes de una tienda, agotados e historial", () => {
  const { products, meliSkus } = buildCatalog();
  const bySku = Map.groupBy(products, product => product.sku);
  assert.equal(new Set(products.map(product => product.source)).size, 14);
  assert.equal(STORES.length, 14);
  assert.ok(bySku.size >= 300);
  assert.ok([...bySku.values()].some(offers => offers.length === 1 && offers[0].available));
  assert.ok([...bySku.values()].some(offers => offers.length > 1 && offers.every(offer => !offer.available)));
  assert.ok(meliSkus.length > 0);
  assert.equal(buildHistory(products).price.length, products.length * 29);
  assert.deepEqual(buildCatalog(), buildCatalog());
});

test("la clave del autenticador se guarda en .env.local sin tocar lo demás", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "seed-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir, ".env.local");
  fs.writeFileSync(file, "LOCAL_ADMIN_EMAIL=a@example.test\nLOCAL_ADMIN_TOTP_SECRET=\nDATABASE_URL=");
  saveTotpSecret(file, "ABC");
  assert.equal(fs.readFileSync(file, "utf8"), "LOCAL_ADMIN_EMAIL=a@example.test\nLOCAL_ADMIN_TOTP_SECRET=ABC\nDATABASE_URL=");
  fs.writeFileSync(file, "DATABASE_URL=");
  saveTotpSecret(file, "ABC");
  assert.equal(fs.readFileSync(file, "utf8"), "DATABASE_URL=\nLOCAL_ADMIN_TOTP_SECRET=ABC\n");
});

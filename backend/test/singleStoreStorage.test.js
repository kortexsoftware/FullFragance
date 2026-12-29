const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const path = require("node:path");

const backend = path.join(__dirname, "..");
const offer = (source, id) => ({ source, sku: `${id}-${source}`, price: 50000, available: true, productUrl: "https://tienda.test/p" });
const product = (id, sources) => ({
  id, name: `${id} EDP 100 ml`, brand: "Dior", unit: "100 ml", category: "Perfumes", gender: "", notes: [], aliases: [id],
  source: sources.length > 1 ? "multi-store" : sources[0], basePrice: 50000, available: true, priceIsMock: false,
  matchedStores: sources.length, offers: sources.map((source) => offer(source, id)),
});
const products = [product("fahrenheit", ["silk-cl"]), product("dos", ["silk-cl", "paris-cl"])];
const db = require("../src/data/pgDatabase");
const history = products.flatMap((item) => item.offers);
db.query = async (sql) => {
  if (sql.includes("PERCENTILE_CONT")) return { rows: history.map(({ source, sku }) => ({ source, sku, refPrice: 100000, minPrice: 100000, days: 30 })) };
  if (sql.includes("LAG(price)")) return { rows: history.map(({ source, sku, price }) => ({ source, sku, price, previous_price: 100000 })) };
  return { rows: [] };
};
const catalog = require("../src/models/catalogRepository");
catalog.getProducts = async () => products;

function minStoresWith(value) {
  const env = { ...process.env, CATALOG_MIN_STORES: value };
  return execFileSync(process.execPath, ["-e", 'process.stdout.write(String(require("./src/config/env").catalogMinStores))'], { cwd: backend, env, encoding: "utf8" });
}

test("sin configurar se guardan también los perfumes de una sola tienda; la variable manda", () => {
  assert.equal(minStoresWith(""), "1");
  assert.equal(minStoresWith("2"), "2");
});

test("el borrado de perfumes de una tienda no corre mientras el sitio los guarda", () => {
  const env = { ...process.env, CATALOG_MIN_STORES: "1", DATABASE_URL: "postgres://127.0.0.1:1/no-existe" };
  const run = spawnSync(process.execPath, ["scripts/prune-single-store.js", "--apply"], { cwd: backend, env, encoding: "utf8" });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /CATALOG_MIN_STORES es 1/);
});

test("las secciones de comparación siguen mostrando sólo perfumes en 2 o más tiendas", async () => {
  const ids = (items) => items.map((item) => (item.deal || item.product || item).id);
  assert.deepEqual(ids(await require("../src/models/priceDrops").getPriceDrops()), ["dos"]);
  assert.deepEqual(ids(await require("../src/services/telegramCatalog").drops()), ["dos"]);
  const { recommendations } = await require("../src/models/recommendationService").getRecommendationsForUser({ favorites: [] });
  assert.deepEqual(ids(recommendations), ["dos"]);
  const { searchCatalog, similarComparables, catalogIds } = require("../src/models/catalogSearch");
  assert.deepEqual(ids((await searchCatalog({ comparison: "multiple" })).items), ["dos"]);
  assert.deepEqual(ids(await similarComparables("dos")), []);
  assert.deepEqual(await catalogIds({ minStores: 7 }), []);
  // El catálogo general y la búsqueda sí los incluyen.
  assert.equal((await searchCatalog({})).total, 2);
  assert.deepEqual(ids((await searchCatalog({ q: "fahrenheit" })).items), ["fahrenheit"]);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

function stub(relativePath, exports) {
  const file = require.resolve(relativePath);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
let dbReads = 0;
let dbFails = false;
stub("../src/data/pgDatabase", { query: async () => {
  dbReads += 1;
  if (dbFails) throw new Error("private connection info");
  return { rows: [] };
} });
stub("../src/models/catalogRepository", { CATALOG_SOURCES: [], getProducts: async () => [] });
stub("../src/models/catalogSearch", { searchCatalog: async () => ({ products: [], total: 0 }) });
stub("../src/models/bestDeals", { getBestDeals: async () => [] });
stub("../src/models/priceDrops", { getPriceDrops: async () => [] });
stub("../src/models/roulette", { getRoulettePool: async () => ({ total: 0, items: [] }) });
stub("../src/models/singleStore", { getSingleStorePage: async () => ({ total: 0, items: [] }) });
stub("../src/models/priceService", { getComparisonForProduct: async () => ({ product: { id: "x" }, history: [] }) });
stub("../src/models/reviewRepository", { listApproved: async () => [] });
const app = require("../src/app");

test("public reads expose TTL and ETag; conditional reads return 304; private routes stay no-store", async () => {
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [path, age, stale = 300] of [
      ["/api/catalog/featured", 3600], ["/api/catalog/deals-of-day", 3600],
      ["/api/catalog/deal-of-day", 3600], ["/api/catalog/price-drops", 3600],
      ["/api/catalog/roulette?budget=low", 300],
      ["/api/reviews", 60, 60], ["/api/catalog/search", 60], ["/api/prices/x", 60, 60],
    ]) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200, path);
      const sharedAge = path.startsWith("/api/catalog/roulette") ? `, s-maxage=${age}` : "";
      assert.equal(response.headers.get("cache-control"), `public, max-age=${age}${sharedAge}, stale-while-revalidate=${stale}`, path);
      assert.ok(response.headers.get("etag"), path);
      // Native fetch adds Cache-Control: no-cache for conditional requests.
      const status = await new Promise((resolve, reject) => {
        http.get(base + path, { headers: { "If-None-Match": response.headers.get("etag") } }, incoming => {
          incoming.resume();
          resolve(incoming.statusCode);
        }).on("error", reject);
      });
      assert.equal(status, 304, path);
    }
    for (const path of ["/api/auth/me", "/api/reviews/admin", "/api/prices"]) {
      assert.match((await fetch(base + path)).headers.get("cache-control"), /no-store/, path);
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test("liveness makes no DB query; explicit DB check reports readiness without leaking errors", async () => {
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/health`;
  try {
    dbReads = 0;
    const live = await fetch(base);
    assert.deepEqual(await live.json(), { ok: true });
    assert.equal(dbReads, 0);
    assert.match(live.headers.get("cache-control"), /no-store/);
    assert.equal((await fetch(base + "/db")).status, 200);
    assert.equal(dbReads, 1);
    dbFails = true;
    const failed = await fetch(base + "/db");
    assert.equal(failed.status, 503);
    assert.doesNotMatch(await failed.text(), /private connection/);
  } finally { dbFails = false; await new Promise(resolve => server.close(resolve)); }
});

const test = require("node:test");
const assert = require("node:assert/strict");
const { createTtlCache } = require("../src/utils/ttlCache");

test("TTL shares work, expires, evicts least recently used entries and retries failures", async () => {
  let time = 0;
  let loads = 0;
  const cache = createTtlCache({ ttlMs: 10, maxEntries: 2, now: () => time });
  const load = async () => ++loads;
  assert.deepEqual(await Promise.all([cache.getOrLoad("a", load), cache.getOrLoad("a", load)]), [1, 1]);
  await cache.getOrLoad("b", load);
  await cache.getOrLoad("a", load);
  await cache.getOrLoad("c", load);
  assert.equal(await cache.getOrLoad("b", load), 4);
  time = 11;
  assert.equal(await cache.getOrLoad("b", load), 5);
  await assert.rejects(cache.getOrLoad("bad", () => { throw new Error("failed"); }));
  assert.equal(await cache.getOrLoad("bad", load), 6);
});

test("invalidation during an outstanding read cannot restore stale data", async () => {
  const cache = createTtlCache({ ttlMs: 100 });
  let finish;
  const pending = cache.getOrLoad("x", () => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  cache.clear();
  assert.equal(await cache.getOrLoad("x", () => "new"), "new");
  finish("old");
  assert.equal(await pending, "old");
  assert.equal(await cache.getOrLoad("x", () => "wrong"), "new");
});

test("byte limit evicts images even below the entry limit", async () => {
  const cache = createTtlCache({ ttlMs: 100, maxBytes: 3, sizeOf: value => value.length });
  await cache.getOrLoad("a", () => "aa");
  await cache.getOrLoad("b", () => "bb");
  assert.equal(await cache.getOrLoad("a", () => "new"), "new");
});

test("expired concurrent reads share the exact pending promise even under LRU pressure", async () => {
  let time = 0;
  let loads = 0;
  let finish;
  const cache = createTtlCache({ ttlMs: 10, maxEntries: 1, now: () => time });
  await cache.getOrLoad("a", () => "old");
  time = 11;
  const first = cache.getOrLoad("a", () => {
    loads++;
    return new Promise(resolve => { finish = resolve; });
  });
  await Promise.resolve();
  await cache.getOrLoad("b", () => "other");
  const second = cache.getOrLoad("a", () => { loads++; return "duplicate"; });
  assert.equal(first, second);
  assert.equal(loads, 1);
  finish("fresh");
  assert.deepEqual(await Promise.all([first, second]), ["fresh", "fresh"]);
});

test("catalog invalidation clears both price caches", async () => {
  const caches = require("../src/models/priceCaches");
  await caches.bestDealsCache.getOrLoad("deals", () => "old deals");
  await caches.historyCache.getOrLoad("product", () => "old history");
  require("../src/models/catalogRepository").invalidateCatalogCache("silk-cl");
  assert.equal(await caches.bestDealsCache.getOrLoad("deals", () => "new deals"), "new deals");
  assert.equal(await caches.historyCache.getOrLoad("product", () => "new history"), "new history");
});

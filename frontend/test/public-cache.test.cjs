/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const load = require("./load-source.cjs");
const source = file => path.resolve(__dirname, "../src", file);

test("home previews only serialize the fields used by cards and photos", () => {
  const { productPreview } = load(source("features/catalog/domain/productPreview.ts"));
  const preview = productPreview({ id: "a", name: "Yara", brand: "Lattafa", imageUrl: "https://example.test/image.webp", description: "unused", offers: [{ price: 1 }] });
  assert.deepEqual(Object.keys(preview), ["id", "name", "brand", "imageUrl", "imageUrls"]);
  assert.equal(preview.description, undefined);
  assert.equal(preview.offers, undefined);
});

test("legacy catalog return URLs remain local and preserve remembered filters", t => {
  const previousWindow = global.window;
  const previousStorage = global.sessionStorage;
  global.window = { location: { search: "?back=%2Fdashboard%3Fbrand%3DDior" } };
  global.sessionStorage = { getItem: () => "/dashboard?gender=Unisex" };
  t.after(() => {
    if (previousWindow === undefined) delete global.window; else global.window = previousWindow;
    if (previousStorage === undefined) delete global.sessionStorage; else global.sessionStorage = previousStorage;
  });
  const { readCatalogReturn } = load(source("shared/navigation/catalogReturn.ts"));
  assert.equal(readCatalogReturn("/dashboard"), "/dashboard?brand=Dior");
  global.window.location.search = "?back=https%3A%2F%2Fevil.test";
  assert.equal(readCatalogReturn("/dashboard"), "/dashboard");
  global.window.location.search = "?back=%25";
  assert.equal(readCatalogReturn("/dashboard"), "/dashboard?gender=Unisex");
  global.window.location.search = "";
  assert.equal(readCatalogReturn("/dashboard"), "/dashboard?gender=Unisex");
});

test("public caching is opt-in and excludes writes, session and admin paths", () => {
  const { isPublicGet } = load(source("shared/api/cachePolicy.ts"));
  for (const route of ["/catalog/search?q=yara", "/catalog/dupes/a", "/prices/a", "/prices?ids=a,b", "/reviews", "/season"]) {
    assert.equal(isPublicGet(route), true, route);
    assert.equal(isPublicGet(route, "POST"), false, route);
  }
  for (const route of ["/auth/me", "/users/me", "/reviews/admin", "/season/admin", "/dupes", "/prices?q=", "/prices?ids=a&q=b", "/unknown"]) {
    assert.equal(isPublicGet(route), false, route);
  }
});

test("API caches public server data and always isolates authenticated data", async t => {
  const calls = [];
  t.mock.method(global, "fetch", async (url, init) => { calls.push({ url, ...init }); return Response.json({ products: [], reviews: [], user: {} }); });
  const { api } = load(source("shared/api/client.ts"));
  await api.productPrices("a", { headers: { "X-Internal-Client-IP": "198.51.100.5" } });
  await api.featuredProducts();
  await api.reviews();
  await api.me();
  await api.productPrices("a", { headers: { Authorization: "Bearer test" }, next: { revalidate: 3600 } });
  await api.productPrices("a", { headers: { Cookie: "preview=1" }, next: { revalidate: 3600 } });
  await api.productDupes("a");
  await api.searchCatalog(new URLSearchParams({ segment: "niche" }), { next: { revalidate: 3600, tags: ["home"] } });
  assert.equal(calls[0].next.revalidate, 120);
  assert.equal(calls[1].next.revalidate, 3600);
  assert.equal(calls[2].next.revalidate, 3600);
  assert.equal(calls[3].cache, "no-store");
  assert.equal(calls[3].next, undefined);
  assert.equal(calls[0].headers.has("X-Internal-Client-IP"), false, "visitors share the same public cache key");
  assert.equal(calls[4].cache, "no-store");
  assert.equal(calls[4].next, undefined);
  assert.equal(calls[5].cache, "no-store");
  assert.equal(calls[5].next, undefined);
  assert.deepEqual(calls[0].next.tags, ["catalog", "perfume:a"]);
  assert.deepEqual(calls[1].next.tags, ["catalog", "home"]);
  assert.deepEqual(calls[2].next.tags, ["reviews", "home"]);
  assert.deepEqual(calls[6].next.tags, ["catalog", "perfume:a"]);
  assert.deepEqual(calls[7].next.tags, ["catalog", "home"]);
  assert.equal(calls[0].headers.has("Content-Type"), false, "GET avoids unnecessary CORS preflight");
});

test("recent catalog queries expire and memory stays bounded", t => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const { cachedCatalog, rememberCatalog } = load(source("features/catalog/domain/catalogCache.ts"));
  rememberCatalog("a", { total: 1 });
  assert.deepEqual(cachedCatalog("a"), { total: 1 });
  now = 120001;
  assert.equal(cachedCatalog("a"), null);
  for (let i = 0; i < 21; i++) rememberCatalog(String(i), { total: i });
  assert.equal(cachedCatalog("0"), null);
  assert.equal(cachedCatalog("20").total, 20);
});

test("page views use Beacon once per session path and skip bots and DNT", t => {
  const sent = [];
  const storage = new Map();
  const nav = { userAgent: "Mozilla/5.0", doNotTrack: "0", sendBeacon: (url, body) => { sent.push({ url, body }); return true; } };
  const previousNavigator = Object.getOwnPropertyDescriptor(global, "navigator");
  Object.defineProperty(global, "navigator", { configurable: true, value: nav });
  const previousStorage = global.sessionStorage;
  global.sessionStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) };
  t.after(() => {
    if (previousNavigator) Object.defineProperty(global, "navigator", previousNavigator); else delete global.navigator;
    if (previousStorage === undefined) delete global.sessionStorage; else global.sessionStorage = previousStorage;
  });
  const { recordPageView } = load(source("shared/analytics/pageViews.ts"));
  recordPageView("/dashboard"); recordPageView("/dashboard");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.type, "application/json");
  nav.userAgent = "Googlebot"; recordPageView("/perfumes/a");
  nav.userAgent = "Mozilla/5.0"; nav.doNotTrack = "1"; recordPageView("/perfumes/b");
  nav.doNotTrack = "0"; recordPageView("/admin");
  assert.equal(sent.length, 1);
});

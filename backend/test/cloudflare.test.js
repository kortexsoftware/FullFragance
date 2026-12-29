const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { cloudflareClientIp, cloudflareCache } = require("../src/middleware/cloudflare");
const { createRateLimiter } = require("../src/middleware/rateLimit");
test("public responses without a recognized TTL explicitly disable CDN storage", async t => {
  env(t, "CLOUDFLARE_CACHE_ENABLED", "true");
  const app = express();
  app.use(cloudflareCache);
  app.get("/api/catalog/search", (req, res) => res.set("Cache-Control", req.query.policy).send("public data"));
  const url = await serve(t, app);
  for (const policy of ["public", "public, max-age = 60", 'public, max-age="60"']) {
    const response = await fetch(`${url}/api/catalog/search?policy=${encodeURIComponent(policy)}`);
    assert.equal(response.headers.get("cdn-cache-control"), "no-store", policy);
  }
});
function env(t, name, value) {
  const previous = process.env[name];
  process.env[name] = value;
  t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
}
async function serve(t, app) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}
test("Cloudflare identity needs the flag, a strong matching secret and a valid single IP", async t => {
  env(t, "TRUST_CLOUDFLARE", "true");
  env(t, "CF_ORIGIN_SECRET", "test-origin-secret".padEnd(48, "x"));
  const app = express();
  app.set("trust proxy", 1);
  app.use(cloudflareClientIp);
  app.get("/", (req, res) => res.json({ ip: req.ip }));
  const url = await serve(t, app);
  const get = async (secret, ip = "2001:db8::1") => (await fetch(url, { headers: {
    "x-forwarded-for": "198.51.100.9", "cf-connecting-ip": ip, ...(secret ? { "x-origin-secret": secret } : {}),
  } })).json();
  assert.equal((await get(process.env.CF_ORIGIN_SECRET)).ip, "2001:db8::1");
  for (const secret of [undefined, "wrong"]) assert.equal((await get(secret)).ip, "198.51.100.9");
  assert.equal((await get(process.env.CF_ORIGIN_SECRET, "198.51.100.1, 198.51.100.2")).ip, "198.51.100.9");
  process.env.TRUST_CLOUDFLARE = "false";
  assert.equal((await get(process.env.CF_ORIGIN_SECRET)).ip, "198.51.100.9");
  process.env.TRUST_CLOUDFLARE = "true";
  process.env.CF_ORIGIN_SECRET = "short";
  assert.equal((await get("short")).ip, "198.51.100.9");
});
test("validated Cloudflare visitors have separate rate limits", async t => {
  env(t, "TRUST_CLOUDFLARE", "true");
  env(t, "CF_ORIGIN_SECRET", "test-origin-secret".padEnd(48, "x"));
  const app = express();
  app.use(cloudflareClientIp, createRateLimiter({ max: 1 }));
  app.get("/", (_req, res) => res.send("ok"));
  const url = await serve(t, app);
  const get = ip => fetch(url, { headers: { "x-origin-secret": process.env.CF_ORIGIN_SECRET, "cf-connecting-ip": ip } });
  assert.equal((await get("198.51.100.1")).status, 200);
  assert.equal((await get("198.51.100.1")).status, 429);
  assert.equal((await get("198.51.100.2")).status, 200);
});
test("CDN caching is opt-in and denies credentials, private routes, errors and Set-Cookie", async t => {
  env(t, "CLOUDFLARE_CACHE_ENABLED", "false");
  const app = express();
  app.use(cloudflareCache);
  app.use((req, res) => {
    if (req.query.error) res.status(500);
    if (req.query.session) res.set("Set-Cookie", "test=1");
    res.set("Cache-Control", "public, max-age=60");
    res.json({ cookie: req.headers.cookie || null, auth: req.headers.authorization || null });
  });
  const url = await serve(t, app);
  assert.equal((await fetch(url + "/api/catalog/search")).headers.get("cdn-cache-control"), null);
  process.env.CLOUDFLARE_CACHE_ENABLED = "true";
  for (const path of ["/api/catalog/search", "/api/prices/x", "/api/prices?q=rose", "/api/prices?ids=x", "/api/reviews", "/api/season", "/api/images/ripley"]) {
    assert.equal((await fetch(url + path)).headers.get("cdn-cache-control"), "public, s-maxage=60", path);
  }
  for (const path of ["/api/auth/me", "/api/reviews/admin", "/api/scrapers/jobs", "/api/analytics/metrics", "/session-api/auth/me", "/api/prices", "/api/prices?ids=,", "/api/catalog/search?error=1", "/api/catalog/search?session=1"]) {
    const response = await fetch(url + path);
    assert.equal(response.headers.get("cdn-cache-control"), "no-store", path);
    assert.equal(response.headers.get("cache-control"), "private, no-store", path);
  }
  for (const headers of [{ Cookie: "session=1" }, { Authorization: "Bearer test" }, { Cookie: "" }, { Authorization: "" }]) {
    const response = await fetch(url + "/api/catalog/search", { headers });
    assert.equal(response.headers.get("cdn-cache-control"), "no-store");
    assert.deepEqual(await response.json(), { cookie: null, auth: null });
  }
});

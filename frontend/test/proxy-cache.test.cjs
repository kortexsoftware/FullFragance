/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { NextRequest } = require("next/server");
const load = require("./load-source.cjs");

process.env.NODE_ENV = "development";
process.env.API_INTERNAL_URL = "https://api.example.test/api";
process.env.DEV_API_PROXY_TARGET = "https://api.example.test";

for (const proxy of ["session-api", "api-proxy"]) {
  const route = load(path.resolve(__dirname, `../src/app/${proxy}/[...path]/route.ts`));
  test(`${proxy}: network errors remain private and vary on credentials`, async t => {
    t.mock.method(global, "fetch", async () => { throw new Error("offline"); });
    const response = await route.GET(new NextRequest(`https://shop.example.test/${proxy}/catalog/featured`), { params: Promise.resolve({ path: ["catalog", "featured"] }) });
    assert.equal(response.status, 502);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("vary"), "Cookie, Authorization");
  });
  for (const entry of [
    { name: "anonymous explicit public", cc: "public, max-age=120", cached: true },
    { name: "missing cache policy" },
    { name: "max-age without public", cc: "max-age=120" },
    { name: "private", cc: "private, max-age=120" },
    { name: "conflicting private", cc: "public, private, max-age=120" },
    { name: "conflicting no-store", cc: "public, no-store" },
    { name: "upstream sets a cookie", cc: "public, max-age=120", setCookie: true },
    { name: "failed upstream", cc: "public, max-age=120", status: 500 },
    { name: "outside allowlist", cc: "public, max-age=120", endpoint: "catalog/admin" },
    { name: "any Cookie header", cc: "public, max-age=120", requestHeaders: { Cookie: "theme=dark" } },
    { name: "Authorization header", cc: "public, max-age=120", requestHeaders: { Authorization: "Bearer test" } },
  ]) {
    test(`${proxy}: ${entry.name}`, async t => {
      t.mock.method(global, "fetch", async (url, options) => {
        assert.equal(options.cache, "no-store");
        const headers = new Headers({ Vary: "Origin" });
        if (entry.cc) headers.set("Cache-Control", entry.cc);
        if (entry.setCookie) headers.set("Set-Cookie", "test-cookie=1; HttpOnly");
        return Response.json({ products: [] }, { status: entry.status ?? 200, headers });
      });
      const endpoint = entry.endpoint ?? "catalog/featured";
      const request = new NextRequest(`https://shop.example.test/${proxy}/${endpoint}`, { headers: entry.requestHeaders });
      const result = await route.GET(request, { params: Promise.resolve({ path: endpoint.split("/") }) });
      assert.equal(result.headers.get("cache-control"), entry.cached ? entry.cc : "private, no-store");
      assert.equal(result.headers.has("set-cookie"), false);
      const vary = result.headers.get("vary");
      for (const name of ["Origin", "Cookie", "Authorization"]) assert.ok(vary.split(",").map(part => part.trim()).includes(name));
    });
  }
}

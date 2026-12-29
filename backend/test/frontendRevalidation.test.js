const test = require("node:test");
const assert = require("node:assert/strict");
const config = { frontendRevalidateUrl: "", revalidateSecret: "" };
function stub(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
stub("../src/config/env", config);
let catalogReads = 0;
let catalogFails = false;
stub("../src/models/catalogRepository", { getProducts: async () => {
  catalogReads++;
  if (catalogFails) throw new Error("private details");
  return [
    { id: "falabella-1", aliases: ["silk-2"], offers: [{ source: "silk-cl" }] },
    { id: "paris-unrelated", source: "paris-cl" },
  ];
} });
const { revalidateFrontend, revalidateCatalog } = require("../src/services/frontendRevalidation");
const enable = () => Object.assign(config, { frontendRevalidateUrl: "https://frontend.test/api/revalidate", revalidateSecret: "test-secret-never-log" });

test("missing configuration skips network and catalog work and warns once without credentials", async t => {
  const logs = [];
  t.mock.method(console, "warn", message => logs.push(message));
  t.mock.method(global, "fetch", () => { throw new Error("network forbidden"); });
  await revalidateFrontend(["home"]);
  config.frontendRevalidateUrl = "https://frontend.test/private?token=do-not-log";
  await revalidateCatalog("silk-cl", [], []);
  assert.equal(catalogReads, 0);
  assert.equal(logs.length, 1);
  assert.doesNotMatch(logs.join(""), /do-not-log|https:/);
});

test("uses authenticated POST, deduplicated tags, a short timeout and bounded batches", async t => {
  enable();
  const requests = [];
  t.mock.method(global, "fetch", async (url, options) => {
    requests.push({ url, ...options });
    return new Response(null, { status: 204 });
  });
  t.mock.method(AbortSignal, "timeout", milliseconds => {
    assert.equal(milliseconds, 1500);
    return new AbortController().signal;
  });
  await revalidateFrontend(["home", "home", "catalog", "reviews", ...Array.from({ length: 130 }, (_, i) => `perfume:${i}`)]);
  assert.equal(requests.length, 3);
  for (const request of requests) {
    assert.equal(request.url, config.frontendRevalidateUrl);
    assert.equal(request.method, "POST");
    assert.equal(request.headers["x-revalidate-secret"], config.revalidateSecret);
    assert.equal(request.headers["Content-Type"], "application/json");
    assert.equal(request.redirect, "error");
    assert.ok(request.signal instanceof AbortSignal);
    assert.ok(JSON.parse(request.body).tags.length <= 64);
  }
  assert.equal(requests.flatMap(request => JSON.parse(request.body).tags).length, 133);
});

test("HTTP failures and timeout errors stay best effort and never expose secrets or response bodies", async t => {
  enable();
  const logs = [];
  t.mock.method(console, "warn", message => logs.push(message));
  t.mock.method(global, "fetch", async () => new Response("private server body", { status: 500 }));
  await revalidateFrontend(["reviews", "home"]);
  t.mock.method(global, "fetch", async () => { throw new Error(`${config.revalidateSecret} ${config.frontendRevalidateUrl}`); });
  await revalidateFrontend(["home"]);
  assert.equal(logs.length, 2);
  assert.match(logs[0], /500/);
  assert.doesNotMatch(logs.join(""), /test-secret|https:|private server body/);
});

test("scraper revalidation includes current canonical IDs, aliases, raw IDs and removed previous IDs", async t => {
  enable();
  const tags = [];
  t.mock.method(global, "fetch", async (_url, options) => {
    tags.push(...JSON.parse(options.body).tags);
    return new Response(null, { status: 204 });
  });
  await revalidateCatalog("silk-cl", [{ sku: "NEW" }], [{ id: "removed", aliases: ["old-alias"] }]);
  assert.deepEqual(tags.sort(), ["home", "catalog", "perfume:falabella-1", "perfume:silk-2", "perfume:silk-new", "perfume:removed", "perfume:old-alias"].sort());
  assert.ok(!tags.includes("perfume:paris-unrelated"));
});

test("failed catalog rebuild still notifies the known changed IDs", async t => {
  const tags = [];
  t.mock.method(console, "warn", () => {});
  t.mock.method(global, "fetch", async (_url, options) => {
    tags.push(...JSON.parse(options.body).tags);
    return new Response(null, { status: 204 });
  });
  catalogFails = true;
  try { await revalidateCatalog("silk-cl", [{ sku: "123" }], []); }
  finally { catalogFails = false; }
  assert.deepEqual(tags, ["home", "catalog", "perfume:silk-123"]);
});

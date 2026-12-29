/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const load = require("./load-source.cjs");

function setup(t, secret = "test-only-revalidation-secret") {
  const previous = process.env.REVALIDATE_SECRET;
  if (secret === null) delete process.env.REVALIDATE_SECRET; else process.env.REVALIDATE_SECRET = secret;
  t.after(() => { if (previous === undefined) delete process.env.REVALIDATE_SECRET; else process.env.REVALIDATE_SECRET = previous; });
  const calls = [];
  const original = Module._load;
  t.mock.method(Module, "_load", function (name, ...args) {
    return name === "next/cache" ? { revalidateTag: (...args) => calls.push(args) } : original.call(this, name, ...args);
  });
  return { route: load(path.resolve(__dirname, "../src/app/api/revalidate/route.ts")), calls };
}
function request(body, secret = "test-only-revalidation-secret") {
  return new Request("https://shop.example.test/api/revalidate", { method: "POST", headers: { "Content-Type": "application/json", "x-revalidate-secret": secret }, body });
}

test("revalidation fails closed when the server secret is missing", async t => {
  const { route, calls } = setup(t, null);
  assert.equal((await route.POST(request('{"tags":["home"]}'))).status, 503);
  assert.deepEqual(calls, []);
});

test("revalidation rejects a missing or wrong secret without invalidating", async t => {
  const { route, calls } = setup(t);
  for (const secret of ["", "wrong", "x".repeat(29)]) {
    const response = await route.POST(request('{"tags":["home"]}', secret));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  assert.deepEqual(calls, []);
});

test("revalidation validates all tags before invalidating any", async t => {
  const { route, calls } = setup(t);
  for (const body of ["bad JSON", "null", "{}", '{"tags":[]}', '{"tags":["home",4]}', '{"tags":["home","unknown"]}', JSON.stringify({ tags: Array(129).fill("home") }), JSON.stringify({ tags: ["perfume:" + "a".repeat(250)] })]) {
    assert.equal((await route.POST(request(body))).status, 400);
  }
  assert.deepEqual(calls, []);
});

test("authorized webhook immediately expires unique requested tags", async t => {
  const { route, calls } = setup(t);
  const tags = ["home", "catalog", "reviews", "perfume:falabella-80060231", "home"];
  const response = await route.POST(request(JSON.stringify({ tags })));
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [...new Set(tags)].map(tag => [tag, { expire: 0 }]));
  assert.deepEqual(await response.json(), { revalidated: true, tags: [...new Set(tags)] });
});

/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const load = require("./load-source.cjs");

function setup(t, sendBeacon = () => false) {
  const storage = new Map();
  const previousNavigator = Object.getOwnPropertyDescriptor(global, "navigator");
  const previousStorage = global.sessionStorage;
  Object.defineProperty(global, "navigator", { configurable: true, value: { userAgent: "Mozilla/5.0", doNotTrack: "0", sendBeacon } });
  global.sessionStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) };
  t.after(() => {
    if (previousNavigator) Object.defineProperty(global, "navigator", previousNavigator); else delete global.navigator;
    if (previousStorage === undefined) delete global.sessionStorage; else global.sessionStorage = previousStorage;
  });
  return { storage, ...load(path.resolve(__dirname, "../src/shared/analytics/pageViews.ts")) };
}

test("failed network and HTTP submissions remain retryable until fetch succeeds", async t => {
  const { recordPageView, storage } = setup(t);
  let calls = 0;
  t.mock.method(global, "fetch", async () => {
    calls++;
    if (calls === 1) throw new Error("offline");
    return new Response(null, { status: calls === 2 ? 500 : 204 });
  });
  await recordPageView("/dashboard");
  assert.equal(storage.size, 0);
  await recordPageView("/dashboard");
  assert.equal(storage.size, 0);
  await recordPageView("/dashboard");
  assert.equal(storage.get("fullfragance_view:/dashboard"), "1");
  await recordPageView("/dashboard");
  assert.equal(calls, 3);
});

test("in-flight requests dedupe without marking the route before success", async t => {
  const { recordPageView, storage } = setup(t, () => { throw new Error("Beacon unavailable"); });
  let finish;
  let calls = 0;
  t.mock.method(global, "fetch", () => { calls++; return new Promise(resolve => { finish = resolve; }); });
  const pending = recordPageView("/perfumes/a");
  await recordPageView("/perfumes/a");
  assert.equal(calls, 1);
  assert.equal(storage.size, 0);
  finish(new Response(null, { status: 204 }));
  await pending;
  assert.equal(storage.get("fullfragance_view:/perfumes/a"), "1");
  await recordPageView("/perfumes/a");
  assert.equal(calls, 1);
});

test("an accepted Beacon marks delivery without starting a fallback fetch", async t => {
  let beacons = 0;
  const { recordPageView, storage } = setup(t, () => { beacons++; return true; });
  t.mock.method(global, "fetch", () => assert.fail("Beacon accepted the request"));
  await recordPageView("/");
  await recordPageView("/");
  assert.equal(beacons, 1);
  assert.equal(storage.get("fullfragance_view:/"), "1");
});

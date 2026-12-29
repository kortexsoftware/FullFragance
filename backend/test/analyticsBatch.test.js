const test = require("node:test");
const assert = require("node:assert/strict");
const calls = [];
let fail = false;
let queryGate = null;
const file = require.resolve("../src/data/pgDatabase");
require.cache[file] = { id: file, filename: file, loaded: true, exports: { query: async (sql, params) => {
  calls.push({ sql, params });
  if (queryGate) await queryGate;
  if (fail) throw new Error("DB unavailable");
  return { rows: [] };
} } };
const analytics = require("../src/models/analyticsRepository");
const controller = require("../src/controllers/analyticsController");

test("concurrent visits share one parameterized INSERT and wait for persistence", async () => {
  calls.length = 0;
  const events = Array.from({ length: 20 }, (_, i) => analytics.recordPageView(`/page-${i}`));
  assert.equal(calls.length, 0);
  await Promise.all(events);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].params[0].length, 20);
  assert.match(calls[0].sql, /unnest/);
});

test("failed batches reject all requests and subsequent writes can retry", async () => {
  fail = true;
  const results = await Promise.allSettled([analytics.recordPageView("/a"), analytics.recordPageView("/b")]);
  assert.ok(results.every(result => result.status === "rejected"));
  fail = false;
  await analytics.recordPageView("/retry");
});

test("accepts a sender sampling rate once and rejects invalid rates", async () => {
  const response = { status(code) { this.code = code; return this; }, send() {}, json() {} };
  const next = error => { throw error; };
  await controller.trackPageView({ body: { page: "/", sampleRate: 0.1 } }, response, next);
  assert.equal(response.code, 204);
  for (const sampleRate of [0, -1, 2, "0.1", null]) {
    await controller.trackPageView({ body: { sampleRate } }, response, next);
    assert.equal(response.code, 400);
  }
});

test("explicit flush persists queued views immediately and waits for batches already in flight", async () => {
  calls.length = 0;
  let finish;
  queryGate = new Promise(resolve => { finish = resolve; });
  const event = analytics.recordPageView("/shutdown");
  const firstFlush = analytics.flushPageViews();
  await Promise.resolve();
  assert.equal(calls.length, 1);
  let drained = false;
  const secondFlush = analytics.flushPageViews().then(() => { drained = true; });
  await Promise.resolve();
  assert.equal(drained, false);
  finish();
  await Promise.all([event, firstFlush, secondFlush]);
  queryGate = null;
  assert.equal(drained, true);
  assert.equal(calls.length, 1);
});

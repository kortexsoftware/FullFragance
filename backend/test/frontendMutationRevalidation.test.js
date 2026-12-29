const test = require("node:test");
const assert = require("node:assert/strict");
function stub(path, exports) {
  const file = require.resolve(path);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
const events = [];
let failWrite = false;
stub("../src/data/pgDatabase", { query: async () => {
  if (failWrite) throw new Error("write failed");
  events.push("persisted");
  return { rows: [] };
} });
stub("../src/services/frontendRevalidation", { revalidateFrontend: tags => {
  events.push(tags);
  return new Promise(() => {}); // An unavailable frontend must not hold up a write.
} });
stub("../src/models/reviewRepository", {
  approve: async id => id === "1" ? { id, approved: true } : null,
  remove: async id => id === "1",
});
const affiliates = require("../src/models/affiliateRepository");
const reviews = require("../src/controllers/reviewController");
const response = () => ({ status() { return this; }, json() {}, send() {} });

test("affiliate saves notify after persistence without waiting, including old and new perfumes", { timeout: 1000 }, async () => {
  events.length = 0;
  await affiliates.save({ id: "test", productId: "new", manualPrice: 25000 }, { previousProductId: "old" });
  assert.deepEqual(events, ["persisted", ["home", "perfume:new", "perfume:old"]]);
  events.length = 0;
  await affiliates.save({ id: "test", productId: null }, { previousProductId: "old" });
  assert.deepEqual(events, ["persisted", ["home", "perfume:old"]]);
});

test("failed affiliate writes do not send revalidation", async () => {
  events.length = 0;
  failWrite = true;
  try { await assert.rejects(affiliates.save({ productId: "new" }), /write failed/); }
  finally { failWrite = false; }
  assert.deepEqual(events, []);
});

test("successful moderation notifies reviews and home without waiting; missing reviews do not", { timeout: 1000 }, async () => {
  events.length = 0;
  const next = error => { throw error; };
  for (const method of ["approve", "remove"]) {
    await reviews[method]({ params: { id: "1" } }, response(), next);
    await reviews[method]({ params: { id: "999" } }, response(), next);
  }
  assert.deepEqual(events, [["reviews", "home"], ["reviews", "home"]]);
});

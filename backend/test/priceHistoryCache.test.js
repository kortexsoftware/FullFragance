const test = require("node:test");
const assert = require("node:assert/strict");
function stub(relativePath, exports) {
  const file = require.resolve(relativePath);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
let reads = 0;
let price = 10000;
const product = { id: "perfume", source: "silk-cl", basePrice: 10000,
  offers: [{ source: "silk-cl", sku: "1234", price: 10000, available: true }] };
stub("../src/models/catalogRepository", { getProductById: async () => product });
stub("../src/data/catalogDatabase", { listPriceHistory: async () => {
  reads++;
  return [{ source: "silk-cl", date: "2026-12-28", price, available: true }];
} });
stub("../src/models/affiliateRepository", { forProduct: async () => [] });
const { getComparisonForProduct } = require("../src/models/priceService");
const { invalidatePriceCaches } = require("../src/models/priceCaches");

test("detail reuses aggregated history and refreshes both chart formats after invalidation", async () => {
  const first = await getComparisonForProduct("perfume");
  await getComparisonForProduct("perfume");
  assert.equal(reads, 1);
  assert.equal(first.history[0].minPrice, 10000);
  assert.equal(first.storeHistory[0].price, 10000);
  price = 12000;
  invalidatePriceCaches();
  const updated = await getComparisonForProduct("perfume");
  assert.equal(reads, 2);
  assert.equal(updated.history[0].minPrice, 12000);
  assert.equal(updated.storeHistory[0].price, 12000);
});

// Sólo lee catálogo de la base Docker documentada; nunca carga archivos .env.
const { Client } = require("pg");
require.cache[require.resolve("dotenv")] = { exports: { config() {} } };
const connection = new Client({ host: "127.0.0.1", port: 5439, database: "fullfragance_local", user: "postgres", password: "postgres" });
const db = require("../src/data/pgDatabase");
let queries = Promise.resolve();
let reads = 0;
db.query = (sql, params) => {
  if (!/^\s*SELECT\b/i.test(sql)) return Promise.resolve({ rows: [] });
  reads++;
  const pending = queries.then(() => connection.query(sql, params));
  queries = pending.catch(() => {});
  return pending;
};

async function main() {
  await connection.connect();
  await connection.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const started = performance.now();
  const raw = await connection.query("SELECT count(*)::int AS offers FROM scraped_products");
  const index = await require("../src/models/catalogSearch").getSearchIndex();
  const links = await require("../src/models/affiliateRepository").activeByProduct();
  const coldIndexMs = Math.round(performance.now() - started);
  const initialReads = reads;
  const budgets = { any: () => true, low: p => p !== null && p <= 30000, mid: p => p > 30000 && p <= 60000 };
  const rows = index.map(entry => {
    const p = entry.item.product;
    const offers = entry.item.prices.filter(o => o.available && o.price > 0 && o.price < 3000000);
    const affiliate = [...new Set([p.id, ...(p.aliases || [])])].flatMap(id => links.get(id) || []);
    const prices = [...offers.map(o => o.price), ...affiliate.map(l => l.manualPrice).filter(p => p > 0 && p < 3000000)];
    return { entry, comparable: (p.matchedStores ?? 0) >= 2, photo: Boolean(p.imageUrl), individual: !entry.isSet, real: !p.priceIsMock, stock: offers.length > 0, affiliate: affiliate.length > 0, beforePrice: offers.length ? Math.min(...offers.map(o => o.price)) : null, afterPrice: prices.length ? Math.min(...prices) : null };
  });
  const combos = [];
  const coverage = [];
  const seed = String(Math.floor(Date.now() / 300000));
  for (const budget of Object.keys(budgets)) for (const segment of ["", "arabic", "niche", "designer"]) for (const gender of ["", "Unisex", "Masculino", "Femenino"]) {
    const matching = rows.filter(r => (!segment || r.entry.segment === segment) && (!gender || r.entry.gender === gender));
    const before = matching.filter(r => r.comparable && r.photo && r.individual && r.real && r.stock && budgets[budget](r.beforePrice)).length;
    const after = matching.filter(r => r.photo && r.individual && r.real && (r.stock || r.affiliate) && budgets[budget](r.afterPrice)).length;
    combos.push({ budget, segment: segment || "todos", gender: gender || "todos", before, oldPool: Math.min(60, before), after, firstPool: Math.min(200, after), pages: Math.ceil(after / 200) });
    if (process.argv.includes("--verify-coverage")) {
      const getPool = require("../src/models/roulette").getRoulettePool;
      const expected = matching.filter(r => r.photo && r.individual && r.real && (r.stock || r.affiliate) && budgets[budget](r.afterPrice)).map(r => r.entry.item.product.id).sort();
      const ids = [];
      let page = 0;
      const started = performance.now();
      do {
        const result = await getPool({ budget, segment, gender, seed, page: String(page) });
        ids.push(...result.items.map(item => item.id));
        page++;
        if (!result.hasMore) break;
      } while (page <= Math.ceil(after / 200));
      require("node:assert/strict").deepEqual([...ids].sort(), expected);
      require("node:assert/strict").equal(new Set(ids).size, ids.length);
      coverage.push({ budget, segment: segment || "todos", gender: gender || "todos", reached: ids.length, pages: page, durationMs: Math.round(performance.now() - started) });
    }
  }
  const plan = await connection.query("EXPLAIN (ANALYZE, BUFFERS) SELECT source, sku, brand, name, price, presentation, image_url, available, product_url, description, COALESCE((raw_json->>'mockPrice')::boolean, false) FROM scraped_products WHERE source = 'silk-cl' ORDER BY last_seen_at DESC, sku COLLATE \"C\" ASC LIMIT 10000");
  console.log(JSON.stringify({ offers: raw.rows[0].offers, catalogSize: rows.length, coldIndexMs, coverageSqlReads: reads - initialReads, elapsedMs: Math.round(performance.now() - started), removedIndependently: { twoStores: rows.filter(r => !r.comparable).length, photo: rows.filter(r => !r.photo).length, sets: rows.filter(r => !r.individual).length, stock: rows.filter(r => !r.stock).length, mock: rows.filter(r => !r.real).length }, combos, coverage, explain: plan.rows.map(r => r["QUERY PLAN"]) }, null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => connection.end());

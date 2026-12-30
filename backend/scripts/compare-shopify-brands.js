// Offline comparison of previously recorded catalogs; local DB metadata only.
const fs = require("node:fs");
require("dotenv").config = () => ({ parsed: {} });
Object.assign(process.env, {
  NODE_ENV: "test", DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5439/fullfragance_local",
  FRONTEND_REVALIDATE_URL: "", REVALIDATE_SECRET: "", TELEGRAM_BOT_TOKEN: "",
});
global.fetch = async () => { throw new Error("Network is disabled for the brand comparison."); };
const { listCatalogProducts } = require("../src/data/catalogDatabase");
const { comparableProducts } = require("../src/models/catalogPrune");
const { createBrandResolver } = require("../src/services/shopifyBrandResolver");
const SOURCES = ["alisha-cl", "silk-cl", "elite-cl", "leparis-cl"];

async function main() {
  const [baselineFile, outputFile] = process.argv.slice(2);
  if (!baselineFile || !outputFile) throw new Error("Specify the recorded catalog baseline JSON and report output path.");
  const before = new Map(Object.entries(JSON.parse(fs.readFileSync(baselineFile))));
  const knownResolver = createBrandResolver();
  const knownOnly = new Map([...before].map(([source, rows]) => [source, SOURCES.includes(source)
    ? rows.map(product => ({ ...product, brand: knownResolver(product.name) })) : rows]));
  // Hold peer catalogs fixed so unrelated local work cannot change the comparison.
  const after = new Map(before);
  for (const [source, rows] of await Promise.all(SOURCES.map(async source => [source, await listCatalogProducts(source)]))) {
    after.set(source, rows);
  }
  const [matchedBefore, matchedKnown, matchedAfter] = await Promise.all([
    comparableProducts(before), comparableProducts(knownOnly), comparableProducts(after),
  ]);
  const stats = (rows, matched) => ({ products: rows.length,
    missingBrand: rows.filter(product => !product.brand).length,
    matched: rows.filter(product => matched.has(product)).length });
  const report = [];
  for (const source of SOURCES) {
    const oldRows = before.get(source), knownRows = knownOnly.get(source), rows = after.get(source);
    const oldBySku = new Map(oldRows.map(product => [product.sku, product]));
    const knownBySku = new Map(knownRows.map(product => [product.sku, product]));
    if (oldRows.length !== rows.length || rows.some(product => oldBySku.get(product.sku)?.name !== product.name)) {
      throw new Error(`The recorded product set changed for ${source}; this is not a brand-only comparison.`);
    }
    report.push({ source, before: stats(oldRows, matchedBefore),
      matcherOnly: stats(knownRows, matchedKnown), after: stats(rows, matchedAfter),
      attribution: {
        knownResolved: knownRows.filter(product => !oldBySku.get(product.sku).brand && product.brand).length,
        knownLost: knownRows.filter(product => oldBySku.get(product.sku).brand && !product.brand).length,
        knownChanged: knownRows.filter(product => oldBySku.get(product.sku).brand && product.brand
          && oldBySku.get(product.sku).brand !== product.brand).length,
        dbResolved: rows.filter(product => !knownBySku.get(product.sku).brand && product.brand).length,
        dbLost: rows.filter(product => knownBySku.get(product.sku).brand && !product.brand).length,
        dbBrandExamples: [...new Set(rows.filter(product => !knownBySku.get(product.sku).brand && product.brand)
          .map(product => product.brand))].sort().slice(0, 8),
      },
    });
  }
  fs.writeFileSync(outputFile, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
main().then(() => process.exit(0)).catch(error => { console.error(error.message); process.exit(1); });

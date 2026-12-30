// Compare public catalog rows on the local Docker DB only. No .env or server.
const fs = require("node:fs");
require("dotenv").config = () => ({ parsed: {} });
Object.assign(process.env, {
  NODE_ENV: "test", DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5439/fullfragance_local",
  FRONTEND_REVALIDATE_URL: "", REVALIDATE_SECRET: "", TELEGRAM_BOT_TOKEN: "",
});
const { listCatalogProducts } = require("../src/data/catalogDatabase");
const { CATALOG_SOURCES } = require("../src/models/catalogRepository");
const { comparableProducts } = require("../src/models/catalogPrune");

async function main() {
  const [baselineFile, outputFile] = process.argv.slice(2);
  if (!baselineFile || !outputFile) throw new Error("Specify the public catalog baseline JSON and report output path.");
  const before = new Map(Object.entries(JSON.parse(fs.readFileSync(baselineFile))));
  const after = new Map(await Promise.all(CATALOG_SOURCES.map(async source => [source, await listCatalogProducts(source)])));
  const [matchedBefore, matchedAfter] = await Promise.all([comparableProducts(before), comparableProducts(after)]);
  const stats = (rows, matched) => ({
    products: rows.length, missingBrand: rows.filter(product => !product.brand).length,
    matched: rows.filter(product => matched.has(product)).length,
  });
  const report = ["alisha-cl", "silk-cl", "elite-cl", "leparis-cl"].map(source => ({
    source, before: stats(before.get(source) || [], matchedBefore), after: stats(after.get(source) || [], matchedAfter),
  }));
  fs.writeFileSync(outputFile, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
main().then(() => process.exit(0)).catch(error => { console.error(error.message); process.exit(1); });

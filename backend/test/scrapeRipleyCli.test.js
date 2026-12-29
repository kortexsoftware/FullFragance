const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { main } = require("../scripts/scrape-ripley");
const { validateImportFile } = require("../src/services/ripleyImportFile");

const product = (sku) => ({
  source: "ripley-cl", sku, brand: "Dior", name: `Perfume ${sku}`, price: 50000, currency: "CLP", presentation: null,
  imageUrl: null, available: true, url: `https://simple.ripley.cl/perfume-${sku}`, raw: {},
});
const pageOf = (page, totalPages = 3) => ({ products: [product(`${page}P`)], page, totalPages, scanned: 48 });

function setup(t) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "ripley-cli-"));
  t.after(() => fs.rmSync(outDir, { recursive: true }));
  const lines = [];
  for (const method of ["log", "error"]) t.mock.method(console, method, (line) => lines.push(line));
  return { outDir, output: () => lines.join("\n"), files: () => fs.readdirSync(outDir) };
}

test("lee todas las páginas y escribe un archivo que el servidor acepta", async (t) => {
  const { outDir, output, files } = setup(t);
  assert.equal(await main([], { outDir, scrapePage: async (page) => pageOf(page) }), 0);
  assert.equal(files().length, 1);
  assert.match(files()[0], /^ripley-\d{4}-\d{2}-\d{2}\.json$/);
  const file = JSON.parse(fs.readFileSync(path.join(outDir, files()[0]), "utf8"));
  assert.deepEqual(Object.keys(file), ["schemaVersion", "source", "scrapedAt", "scraperVersion", "products"]);
  assert.equal(validateImportFile(file).products.length, 3);
  assert.match(output(), /Productos: 3/);
  assert.match(output(), /Páginas con error: 0/);
  assert.ok(output().includes(path.join(outDir, files()[0])));
});

test("si falta una página no genera el archivo, salvo que se pida", async (t) => {
  const { outDir, output, files } = setup(t);
  let calls = 0;
  const scrapePage = async (page) => {
    if (page !== 2) return pageOf(page);
    calls += 1;
    // Cloudflare también responde 200 sin tarjetas; no debe acortar el total.
    return { products: [], page, totalPages: 1, scanned: 0 };
  };
  assert.equal(await main([], { outDir, scrapePage, retryDelayMs: 0 }), 1);
  assert.equal(calls, 3);
  assert.deepEqual(files(), []);
  assert.match(output(), /faltan las páginas 2/);
  assert.equal(await main(["--incompleto"], { outDir, scrapePage, retryDelayMs: 0 }), 0);
  assert.equal(files().length, 1);
});

test("si Ripley bloquea desde el comienzo termina con error y sin archivo", async (t) => {
  const { outDir, files } = setup(t);
  const scrapePage = async () => { throw new Error("HTTP 403"); };
  assert.equal(await main(["--incompleto"], { outDir, scrapePage, retryDelayMs: 0 }), 1);
  assert.deepEqual(files(), []);
});

test("la prueba corta lleva otro nombre y las opciones desconocidas fallan", async (t) => {
  const { outDir, files } = setup(t);
  assert.equal(await main(["--paginas", "1"], { outDir, scrapePage: async (page) => pageOf(page) }), 0);
  assert.match(files()[0], /-prueba\.json$/);
  await assert.rejects(main(["--paginas"], { outDir }), /Opción no reconocida/);
});

test("el comando no carga la base de datos ni necesita sus variables", () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(DATABASE_URL|PG|JWT|SCRAPER_API|API_INTERNAL)/.test(key)));
  const code = `require("./scripts/scrape-ripley"); require("./src/services/ripleyScraper");
    process.stdout.write(Object.keys(require.cache).filter((file) => /pgDatabase|node_modules.pg./.test(file)).join())`;
  const result = spawnSync(process.execPath, ["-e", code], { cwd: path.join(__dirname, ".."), env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
});

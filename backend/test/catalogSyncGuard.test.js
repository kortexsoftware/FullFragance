const test = require("node:test");
const assert = require("node:assert/strict");

const stub = (file, exports) => {
  const id = require.resolve(file);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

let stored = 0;
let fingerprintError = null;
let replaced = [];
let closed = [];
let pages = [];
stub("../src/data/ownOffersDatabase", {
  startRun: async () => {}, stagePage: async () => {},
  finishRun: async () => closed.push({ status: "completed" }),
  failRun: async (_job, error, status) => closed.push({ status, message: error.message }),
});
stub("../src/data/catalogDatabase", {
  replaceProducts: async (source, products) => replaced.push({ source, count: products.length }),
  listCatalogFingerprints: async () => {
    if (fingerprintError) throw fingerprintError;
    return new Map(stored ? [["silk-cl", `${stored}|1`], ["lodoro-cl", `${stored}|1`], ["ripley-cl", `${stored}|1`]] : []);
  },
});
stub("../src/models/catalogRepository", { invalidateCatalogCache: () => {} });
for (const name of ["silk", "lodoro"]) {
  stub(`../src/services/${name}Scraper`, { scrapeDirectCatalogPage: async (page) => {
    const result = pages[page - 1];
    if (result instanceof Error) throw result;
    return { totalPages: pages.length, scanned: result.count, products: Array.from({ length: result.count }, (_, i) => ({ source: `${name}-cl`, sku: `${page}-${i}` })), ...result.extra };
  } });
}
const { startCatalogSync, importCatalogProducts, getCatalogSyncJob } = require("../src/services/catalogSyncJob");

async function sync(source, setup) {
  stored = setup.stored; pages = setup.pages; replaced = []; closed = [];
  fingerprintError = setup.fingerprintError || null;
  const { id } = startCatalogSync(source);
  for (let i = 0; i < 200; i += 1) {
    const job = getCatalogSyncJob(id);
    if (job.status !== "running") return job;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("El job no terminó a tiempo.");
}

test("menos del 70 % de lo guardado conserva el catálogo y queda parcial con el motivo", async () => {
  const job = await sync("silk-cl", { stored: 100, pages: [{ count: 69 }] });
  assert.equal(job.status, "partial");
  assert.equal(job.phase, "partial");
  assert.match(job.error, /Trajo 69 productos y hay 100 guardados.*Se conservó el catálogo anterior \(100 productos\)/);
  assert.deepEqual(replaced, []);
  assert.deepEqual(closed, [{ status: "partial", message: job.error }]);
});

test("en el límite del 70 % se guarda normalmente", async () => {
  const job = await sync("silk-cl", { stored: 100, pages: [{ count: 70 }] });
  assert.equal(job.status, "completed");
  assert.equal(job.error, null);
  assert.deepEqual(replaced, [{ source: "silk-cl", count: 70 }]);
});

test("un 429 a mitad de camino conserva el catálogo aunque ya hubiera muchos productos", async () => {
  const job = await sync("silk-cl", { stored: 100, pages: [{ count: 95 }, new Error("Silk Perfumes limitó temporalmente las solicitudes (HTTP 429).")] });
  assert.equal(job.status, "partial");
  assert.equal(job.imported, 95);
  assert.match(job.error, /HTTP 429.*Se conservó el catálogo anterior/);
  assert.deepEqual(replaced, []);
});

test("un respaldo incompleto no reemplaza el catálogo aunque supere el 70 %", async () => {
  const setup = { pages: [{ count: 48, extra: { incomplete: "El respaldo UCP sólo trae una parte." } }] };
  const job = await sync("lodoro-cl", { ...setup, stored: 56 });
  assert.equal(job.status, "partial");
  assert.match(job.error, /respaldo UCP/);
  assert.deepEqual(replaced, []);
  // Sin catálogo previo no hay nada que perder: se guarda.
  assert.equal((await sync("lodoro-cl", { ...setup, stored: 0 })).status, "completed");
  assert.deepEqual(replaced, [{ source: "lodoro-cl", count: 48 }]);
});

test("si no se puede contar lo guardado, no se escribe nada", async () => {
  const job = await sync("silk-cl", { stored: 100, pages: [{ count: 100 }], fingerprintError: new Error("base caída") });
  assert.equal(job.status, "failed");
  assert.match(job.error, /base caída/);
  assert.deepEqual(replaced, []);
});

test("la carga manual de Ripley conserva su propio límite y «forzar»", async () => {
  stored = 100; replaced = []; closed = []; fingerprintError = null;
  const job = await importCatalogProducts("ripley-cl", [{ source: "ripley-cl", sku: "1" }]);
  assert.equal(job.status, "completed");
  assert.deepEqual(replaced, [{ source: "ripley-cl", count: 1 }]);
});

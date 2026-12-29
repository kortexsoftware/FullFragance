const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");

// App real con sesión, límites y rutas reales; la base, las observaciones y el
// aviso al frontend son dobles.
const stub = (file, exports) => {
  const id = require.resolve(file);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};
process.env.SCRAPER_DISABLED_STORES = "ripley";
process.env.CATALOG_MIN_STORES = "1";

const writes = [];
const audit = [];
const revalidated = [];
const observed = [];
let current = [];
let replaceError = null;
let finishError = null;
let auditError = null;
let closeFailures = 0;

stub("../src/models/userRepository", {
  findById: async (sub) => ({ id: sub, email: `${sub}@example.test`, role: sub, sessionVersion: 0 }), toPublic: (user) => user,
});
stub("../src/data/pgDatabase", {
  query: async (sql, params) => {
    if (/catalog_imports/.test(sql)) {
      if (auditError) throw auditError;
      if (/^UPDATE/.test(sql) && closeFailures > 0) {
        closeFailures -= 1;
        throw new Error("conexión perdida");
      }
      audit.push({ sql, params });
    }
    return { rows: [] };
  },
  transaction: async () => { throw new Error("sin transacciones en esta prueba"); },
});
const paris = [{ source: "paris-cl", sku: "P1", brand: "Dior", name: "Dior Sauvage EDP 100 ml", presentation: "100 ml", price: 90000, available: true, url: "https://www.paris.cl/p1", raw: {} }];
stub("../src/data/catalogDatabase", {
  listCatalogProducts: async (source) => (source === "ripley-cl" ? current : source === "paris-cl" ? paris : []),
  listCatalogFingerprints: async () => new Map(),
  readCatalogSnapshot: async () => null,
  writeCatalogSnapshot: async () => {},
  readCatalogSingles: async () => new Map(),
  replaceProducts: async (source, products) => {
    if (replaceError) throw replaceError;
    writes.push({ source, products });
  },
  upsertProduct: async () => { throw new Error("no debe escribir"); },
});
stub("../src/data/ownOffersDatabase", {
  startRun: async () => {}, stagePage: async (_job, products) => { observed.push(products.length); },
  finishRun: async () => { if (finishError) throw finishError; }, failRun: async () => {},
});
stub("../src/services/frontendRevalidation", {
  revalidateCatalog: async (source, products) => { revalidated.push({ source, skus: products.map((item) => item.sku) }); },
  revalidateFrontend: async () => {},
});

const { signToken } = require("../src/utils/jwt");
const { buildImportFile } = require("../src/services/ripleyImportFile");
const app = require("../src/app");

const product = (sku, overrides = {}) => ({
  source: "ripley-cl", sku, brand: "Dior", name: `Perfume Prueba ${sku} EDT 50 ml`, price: 50000, currency: "CLP", presentation: "50 ml",
  imageUrl: null, available: true, url: `https://simple.ripley.cl/perfume-${sku.toLowerCase()}`, raw: {}, ...overrides,
});
const skus = (count) => Array.from({ length: count }, (_, index) => `${1000 + index}P`);
const fileOf = (products, date) => JSON.stringify(buildImportFile(products, date));

let base;
let server;
test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/api/scrapers`;
});
test.after(() => new Promise((resolve) => server.close(resolve)));
test.beforeEach(() => {
  for (const list of [writes, audit, revalidated, observed]) list.length = 0;
  replaceError = finishError = auditError = null;
  closeFailures = 0;
  current = skus(10).map((sku) => product(sku));
});

async function post(path, body, { sub = "admin", mfa = true } = {}) {
  const response = await fetch(`${base}${path}`, {
    method: "POST", body,
    headers: { "Content-Type": "application/json", ...(sub ? { Authorization: `Bearer ${signToken({ sub, mfa, sv: 0 })}` } : {}) },
  });
  return { status: response.status, data: await response.json() };
}
const preview = (body, session) => post("/ripley/import/preview", body, session);
const confirm = (body, { hash = createHash("sha256").update(body).digest("hex"), extra = "" } = {}) =>
  post(`/ripley/import/confirm?hash=${hash}${extra}`, body);

test("exige sesión de administrador con segundo factor, antes de leer el cuerpo", async () => {
  const body = fileOf([product("1000P")]);
  for (const path of ["/ripley/import/preview", "/ripley/import/confirm"]) {
    assert.equal((await post(path, body, { sub: null })).status, 401);
    assert.equal((await post(path, "{", { sub: null })).status, 401);
    assert.equal((await post(path, body, { sub: "customer" })).status, 403);
    assert.equal((await post(path, body, { mfa: false })).status, 401);
  }
  assert.equal(writes.length, 0);
});

test("la vista previa cuenta, da ejemplos y no escribe nada", async () => {
  // 10 guardados: 8 siguen (uno cambia de precio), 2 desaparecen, 1 nuevo que
  // también vende Paris y 1 inválido.
  const body = fileOf([
    ...skus(8).map((sku) => product(sku, sku === "1003P" ? { price: 45000 } : {})),
    product("9000P", { name: "Dior Sauvage EDP 100 ml", presentation: "100 ml", price: 95000 }),
    product("9001P", { url: "https://evil.test/p" }),
  ]);
  const { status, data } = await preview(body);
  assert.equal(status, 200);
  assert.deepEqual(data.counts, { total: 10, current: 10, added: 1, updated: 8, removed: 2, unmatched: 8, invalid: 1 });
  assert.equal(data.removedPercent, 20);
  assert.equal(data.requiresForce, false);
  assert.equal(data.hash, createHash("sha256").update(body).digest("hex"));
  assert.equal(data.examples.added[0].sku, "9000P");
  assert.deepEqual([data.examples.updated[0].previousPrice, data.examples.updated[0].price], [50000, 45000]);
  assert.deepEqual(data.examples.removed.map((item) => item.sku), ["1008P", "1009P"]);
  assert.equal(data.examples.invalid[0].row, 10);
  assert.deepEqual([writes, audit, revalidated, observed], [[], [], [], []]);
});

test("acepta archivos grandes sólo en estas rutas", async () => {
  const big = fileOf([product("1000P", { description: "x".repeat(15000) }), ...skus(400).slice(1).map((sku) => product(sku, { description: "x".repeat(500) }))]);
  assert.ok(big.length > 200 * 1024);
  assert.equal((await preview(big)).status, 200);
  assert.equal((await post("/paris/sync", big)).status, 413);
  assert.equal((await preview(JSON.stringify({ relleno: "x".repeat(10 * 1024 * 1024) }))).status, 413);
});

test("rechaza archivos vencidos o que no son JSON", async () => {
  const old = fileOf([product("1000P")], new Date(Date.now() - 49 * 60 * 60 * 1000));
  const stale = await preview(old);
  assert.equal(stale.status, 400);
  assert.match(stale.data.error, /48 horas/);
  assert.equal((await confirm(old)).status, 400);
  assert.equal((await preview("{no es json")).status, 400);
  assert.equal(writes.length, 0);
});

test("confirmar escribe por replaceProducts, avisa al frontend y deja auditoría", async () => {
  const body = fileOf([...skus(9).map((sku) => product(sku)), product("9001P", { price: 1 })]);
  const { status, data } = await confirm(body);
  assert.equal(status, 200);
  assert.equal(data.warning, null);
  assert.equal(data.summary.counts.removed, 1);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].source, "ripley-cl");
  assert.deepEqual(writes[0].products.map((item) => item.sku), skus(9));
  assert.deepEqual(observed, [9]);
  assert.deepEqual(revalidated, [{ source: "ripley-cl", skus: skus(9) }]);

  assert.equal(audit.length, 2);
  const [, source, userId, email, hash, , forced, counts] = audit[0].params;
  assert.deepEqual([source, userId, email, hash, forced], ["ripley-cl", "admin", "admin@example.test", data.hash, false]);
  assert.equal(JSON.parse(counts).invalid, 1);
  assert.deepEqual(audit[1].params, [data.importId, "completed", null]);
});

test("confirmar exige el mismo archivo de la vista previa", async () => {
  const { status } = await confirm(fileOf([product("1000P")]), { hash: "0".repeat(64) });
  assert.equal(status, 409);
  assert.equal(writes.length, 0);
});

test("quitar más del 30 % exige forzar; el 30 % justo no", async () => {
  assert.equal((await preview(fileOf(skus(7).map((sku) => product(sku))))).data.requiresForce, false);

  const body = fileOf(skus(6).map((sku) => product(sku)));
  assert.equal((await preview(body)).data.requiresForce, true);
  const blocked = await confirm(body);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.requiresForce, true);
  assert.deepEqual([writes.length, audit.length], [0, 0]);

  const forced = await confirm(body, { extra: "&forzar=1" });
  assert.equal(forced.status, 200);
  assert.equal(forced.data.forced, true);
  assert.equal(writes[0].products.length, 6);
  assert.equal(audit[0].params[6], true);
});

test("sin auditoría no se escribe, y un fallo al guardar queda registrado", async (t) => {
  t.mock.method(console, "error", () => {});
  const body = fileOf(skus(10).map((sku) => product(sku)));
  auditError = new Error("sin base");
  assert.equal((await confirm(body)).status, 500);
  assert.equal(writes.length, 0);

  auditError = null;
  replaceError = new Error("conexión perdida");
  const failed = await confirm(body);
  assert.equal(failed.status, 500);
  assert.match(failed.data.error, /No se guardó nada/);
  assert.equal(audit.at(-1).params[1], "failed");
  assert.equal(revalidated.length, 0);

  replaceError = null;
  finishError = new Error("observaciones");
  const warned = await confirm(body);
  assert.equal(warned.status, 200);
  assert.match(warned.data.warning, /se guardó/);
  assert.equal(audit.at(-1).params[1], "saved_with_warning");
});

test("si falla la escritura, la auditoría termina en failed con un motivo sin datos sensibles", async (t) => {
  t.mock.method(console, "error", () => {});
  const body = fileOf(skus(10).map((sku) => product(sku)));
  replaceError = new Error('password authentication failed for user "dueno" en postgres://dueno:clave123@10.0.0.5:5432/base, host=db.interno token: abc, ana@example.test 10.0.0.5:5432');
  // La misma caída de la base hace fallar también el primer cierre.
  closeFailures = 1;
  const { status, data } = await confirm(body);
  assert.equal(status, 500);
  const [, closed, reason] = audit.at(-1).params;
  assert.equal(closed, "failed");
  assert.match(reason, /password authentication failed/);
  for (const text of [reason, data.error]) assert.doesNotMatch(text, /dueno|clave123|10\.0\.0\.5|db\.interno|abc|ana@/);

  // Un error sin mensaje tampoco puede pasar por completado.
  replaceError = new Error("");
  assert.equal((await confirm(body)).status, 500);
  assert.deepEqual(audit.at(-1).params.slice(1), ["failed", "Error sin detalle"]);
});

test("con Ripley desactivada fallan sus sincronizaciones, no la carga del archivo ni otras tiendas", async () => {
  for (const [path, body] of [["/ripley/sync-perfumes", '{"fullCatalog":true}'], ["/ripley/sync-perfumes", "{}"], ["/ripley/sync", '{"productUrls":["https://simple.ripley.cl/x"]}']]) {
    const { status, data } = await post(path, body);
    assert.equal(status, 409);
    assert.match(data.error, /desactivada/);
    assert.equal((await post(path, body, { sub: null })).status, 401);
  }
  // Llega al controlador (falta productUrls) en vez de quedar bloqueada.
  assert.equal((await post("/silk/sync", "{}")).status, 400);
});

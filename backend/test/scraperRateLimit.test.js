const test = require("node:test");
const assert = require("node:assert/strict");

// Sin las esperas entre solicitudes ni los retry-after: se comprueba cuántas
// veces se reintenta, no cuánto se espera.
const realSetTimeout = global.setTimeout;
const waits = [];
const { scraperRateLimitRetries } = require("../src/config/env");

const STORES = ["abc", "alisha", "elite", "falabella", "hites", "leparis", "paris", "ripley", "silk"];

function setup(t, respond) {
  waits.length = 0;
  let calls = 0;
  t.mock.method(global, "setTimeout", (fn, ms, ...args) => {
    // Los temporizadores de aborto (20 s o 30 s) no deben dispararse.
    if (ms === 20000 || ms === 30000) return realSetTimeout(() => {}, 0);
    waits.push(ms);
    return realSetTimeout(fn, 0, ...args);
  });
  t.mock.method(global, "fetch", async (url) => {
    calls += 1;
    // Corta el bucle infinito si alguien vuelve a quitar el tope.
    if (calls > 50) throw new Error("reintentos sin tope");
    return respond(String(url), calls);
  });
  return () => calls;
}

const limited = () => new Response("{}", { status: 429, headers: { "retry-after": "60" } });

for (const store of STORES) {
  test(`${store}: una tienda que siempre responde 429 falla en vez de reintentar para siempre`, async (t) => {
    const calls = setup(t, limited);
    const { scrapeDirectCatalogPage } = require(`../src/services/${store}Scraper`);
    await assert.rejects(scrapeDirectCatalogPage(1), /HTTP 429/);
    // Paris prueba primero su API y después el listado HTML.
    const attempts = (scraperRateLimitRetries + 1) * (store === "paris" ? 2 : 1);
    assert.equal(calls(), attempts);
    assert.equal(waits.filter((ms) => ms === 60000).length, attempts - (store === "paris" ? 2 : 1));
  });
}

test("un 429 pasajero se recupera respetando Retry-After", async (t) => {
  const calls = setup(t, (_url, call) => call === 1 ? limited() : Response.json({
    products: [{ id: 1, handle: "uno", title: "Perfume Uno 100 ml", variants: [{ id: 2, price: "19990", available: true }] }],
  }));
  const { products } = await require("../src/services/silkScraper").scrapeDirectCatalogPage(1);
  assert.equal(products.length, 1);
  assert.equal(calls(), 2);
  assert.ok(waits.includes(60000));
});

test("abc: un 429 en las fichas detiene la corrida en vez de esperar por cada una", async (t) => {
  const fichas = Array.from({ length: 12 }, (_, i) => `https://www.abc.cl/perfume-${i}/${1000 + i}.html`);
  const xml = (urls) => new Response(`<urlset>${urls.map((url) => `<loc>${url}</loc>`).join("")}</urlset>`);
  const calls = setup(t, (url) => {
    if (url.endsWith("sitemap_index.xml")) return xml(["https://www.abc.cl/sitemap_0-product.xml"]);
    if (url.endsWith("-product.xml")) return xml(fichas);
    return limited();
  });
  await assert.rejects(require("../src/services/abcScraper").scrapeDirectCatalogPage(1), /HTTP 429/);
  assert.equal(calls(), 2 + scraperRateLimitRetries + 1);
});

test("shopify: espera lo que pide la tienda y nunca reintenta antes", () => {
  const { shopifyRetryDelayMs } = require("../src/utils/shopifyRateLimit");
  assert.equal(shopifyRetryDelayMs("90", 0, 3), 90000);
  assert.equal(shopifyRetryDelayMs(null, 0, 3), 60000);
  const date = shopifyRetryDelayMs(new Date(Date.now() + 30000).toUTCString(), 0, 3);
  assert.ok(date >= 28000 && date <= 31000);
  assert.equal(shopifyRetryDelayMs("3600", 0, 3), null);
  assert.equal(shopifyRetryDelayMs("1", 3, 3), null);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const { createShopifyUcpCatalog, createShopifyUcpFallback, ucpToShopifyProduct } = require("../src/services/shopifyUcpCatalog");
const { samePerfume } = require("../src/models/productMatcher");
const catalogDatabase = require("../src/data/catalogDatabase");

const cases = [
  { store: "alisha", brand: "Anfar", sku: "6294022301434", price: 24990, size: "80ML" },
  { store: "silk", brand: null, sku: "AWTN8", price: 5990, size: "90 ml" },
  { store: "elite", brand: "Afnan", sku: "6290171075288", price: 34990, size: "100 ML" },
  { store: "leparis", brand: "Lattafa", sku: "53399738646892", price: 26990, size: "100ml" },
];

for (const { store, brand, sku, price, size } of cases) {
  test(`${store}: reproduce el catálogo UCP grabado sin consultar la tienda`, async (t) => {
    t.mock.method(catalogDatabase, "listStoredBrands", async () => []);
    const fixture = require(`./fixtures/shopify-ucp/${store}.json`);
    const raw = fixture.result.structuredContent.products;
    const origin = new URL(raw[0].url).origin;
    process.env[`${store.toUpperCase()}_MIN_DELAY_MS`] = "0";
    process.env[`${store.toUpperCase()}_MAX_DELAY_MS`] = "0";
    // This file owns its environment; the services retain their normal defaults elsewhere.
    delete require.cache[require.resolve("../src/config/env")];
    const scraper = require(`../src/services/${store}Scraper`);
    const normalize = product => scraper.normalizeProduct(ucpToShopifyProduct(product));
    const calls = [];
    t.mock.method(global, "fetch", async (url, options) => {
      if (!options?.body) {
        return new Response(url.endsWith("/sitemap.xml")
          ? `<sitemapindex><loc>${origin}/sitemap_products_1.xml</loc></sitemapindex>`
          : `<urlset>${raw.map(product => `<loc>${product.url}</loc>`).join("")}</urlset>`);
      }
      const request = JSON.parse(options.body);
      assert.equal(url, `${origin}/api/ucp/mcp`);
      assert.equal(request.params.name, "search_catalog");
      const { catalog } = request.params.arguments;
      calls.push(catalog);
      const products = raw.filter(product => product.variants.some(variant => variant.availability.available) === catalog.filters.available);
      return Response.json({ result: { structuredContent: { products, pagination: { has_next_page: false } } } });
    });
    const batch = await scraper.scrapeDirectCatalogPage(1);
    const inScope = raw.filter(product => store === "leparis" || product.collections.some(collection => collection.handle === "perfumes"));
    assert.equal(batch.products.length, inScope.length);
    assert.equal(batch.discarded, raw.length - inScope.length);
    assert.deepEqual(calls.map(call => call.filters.available), [false, true]);
    assert.ok(calls.every(call => raw.every(product => call.query.includes(`handle:${product.handle}`))));
    const product = batch.products.find(product => product.available);
    assert.equal(product.source, `${store}-cl`);
    assert.equal(product.name, raw[0].title);
    assert.equal(product.sku, sku);
    assert.equal(product.price, price);
    assert.equal(product.currency, "CLP");
    assert.equal(product.presentation, size);
    assert.equal(product.url, raw[0].url);
    assert.equal(product.imageUrl, raw[0].media.find(media => media.type === "image").url);
    assert.equal(product.raw.shopifyVariantId, raw[0].variants[0].id.split("/").pop());
    assert.equal(product.brand, brand);
    if (store === "elite") assert.equal(samePerfume(product, {
      source: "other", brand: "Afnan", name: "Afnan 9 PM Rebel EDP 100 ML (U)", presentation: "100 ML",
    }), true);
    for (const outOfStock of inScope.filter(product => !product.variants.some(variant => variant.availability.available))) {
      assert.equal(batch.products.find(product => product.url === outOfStock.url).available, false);
    }
    // Declared vendor keeps the exact spelling used by the old normalizer.
    assert.equal(normalize({ ...raw[0], vendor: "MARCA Original" }).brand, "MARCA Original");
  });
}

for (const { store } of cases) {
  test(`${store}: la vista previa usa una sola muestra UCP y no recorre sitemaps ni cursores`, async (t) => {
    t.mock.method(catalogDatabase, "listStoredBrands", async () => []);
    const raw = require(`./fixtures/shopify-ucp/${store}.json`).result.structuredContent.products;
    let calls = 0;
    t.mock.method(global, "fetch", async (url, options) => {
      calls++;
      assert.ok(url.endsWith("/api/ucp/mcp"));
      const { catalog } = JSON.parse(options.body).params.arguments;
      assert.equal(catalog.query, "");
      assert.equal(catalog.filters.available, true);
      assert.equal(catalog.pagination.limit, 24);
      assert.equal(catalog.pagination.cursor, undefined);
      return Response.json({ result: { structuredContent: {
        products: raw, pagination: { has_next_page: true, cursor: "must-not-be-followed" },
      } } });
    });
    const products = await require(`../src/services/${store}Scraper`).scrapePerfumeCatalog(250);
    assert.ok(products.length > 0);
    assert.ok(products.length <= 24);
    assert.equal(calls, 1);
  });
}

test("Silk: Al Wataniah desconocida queda sin marca, nunca Todos los Productos", () => {
  const product = require("./fixtures/shopify-ucp/silk.json").result.structuredContent.products[0];
  assert.match(product.title, /^Al Wataniah /);
  assert.ok(product.collections.some(collection => collection.title === "Todos los Productos"));
  assert.equal(ucpToShopifyProduct(product).vendor, null);
  assert.equal(ucpToShopifyProduct({ ...product, description: { html: "Marca: Dior" } }).vendor, null);
});

function client(options = {}) {
  return createShopifyUcpCatalog({
    label: "test", origin: "https://www.eliteperfumes.cl",
    endpoint: () => "https://www.eliteperfumes.cl/api/ucp/mcp",
    assertUrl: url => url, normalizeProduct: product => ({ sku: product.id, available: product.variants[0].availability.available }),
    userAgent: "FullFragranceCatalogBot/1.0", minDelayMs: 0, maxDelayMs: 0,
    requestTimeoutMs: 20000, availabilityFilters: [false, true], ...options,
  });
}

test("prefiere la variante disponible aunque aparezca después de la agotada", async (t) => {
  const product = require("./fixtures/shopify-ucp/elite.json").result.structuredContent.products[0];
  t.mock.method(global, "fetch", async (_url, options) => {
    const { available } = JSON.parse(options.body).params.arguments.catalog.filters;
    return Response.json({ result: { structuredContent: {
      products: [{ ...product, variants: [{ ...product.variants[0], availability: { available } }] }],
      pagination: { has_next_page: false },
    } } });
  });
  const batch = await client().scrapeDirectCatalogPage(1, { urls: [product.url] });
  assert.equal(batch.products.length, 1);
  assert.equal(batch.products[0].available, true);
});

test("la ficha individual también prefiere la variante disponible", async (t) => {
  const product = require("./fixtures/shopify-ucp/elite.json").result.structuredContent.products[0];
  const requests = [];
  t.mock.method(global, "fetch", async (_url, options) => {
    const { available } = JSON.parse(options.body).params.arguments.catalog.filters;
    requests.push(available);
    return Response.json({ result: { structuredContent: {
      products: [{ ...product, variants: [{ ...product.variants[0], availability: { available } }] }],
    } } });
  });
  const result = await client().findProduct(product.url);
  assert.deepEqual(requests, [false, true]);
  assert.equal(result.variants[0].availability.available, true);
});

test("la vista previa no amplía una muestra vacía al recorrido completo", async () => {
  const calls = [];
  const api = createShopifyUcpFallback({
    scrapeDirectCatalogPage: async () => { throw new Error("No full traversal for preview"); },
    scrapeCatalogSample: async limit => { calls.push(limit); return []; },
  }, {});
  assert.deepEqual(await api.scrapePerfumeCatalog(12), []);
  assert.deepEqual(calls, [12]);
});

test("no pide la pasada opuesta cuando la primera ya resuelve todos los handles", async (t) => {
  const products = require("./fixtures/shopify-ucp/elite.json").result.structuredContent.products;
  let calls = 0;
  t.mock.method(global, "fetch", async () => {
    calls++;
    return Response.json({ result: { structuredContent: { products,
      pagination: { has_next_page: true, cursor: "not-needed-after-coverage" } } } });
  });
  const batch = await client({ skipCoveredBatches: true }).scrapeDirectCatalogPage(1, { urls: products.map(product => product.url) });
  assert.equal(batch.products.length, 2);
  assert.equal(calls, 1);
  assert.equal(batch.products.filter(product => product.available).length, 1);
});

test("descarta objetos de descripción desconocidos sin producir object Object", () => {
  const product = require("./fixtures/shopify-ucp/elite.json").result.structuredContent.products[0];
  for (const description of [null, {}, { summary: "not supported" }, { html: {} }, ["text"]]) {
    assert.equal(ucpToShopifyProduct({ ...product, description }).body_html, "");
  }
  assert.equal(ucpToShopifyProduct({ ...product, description: { html: {}, text: "Plain text" } }).body_html, "Plain text");
  assert.equal(ucpToShopifyProduct({ ...product, description: "A description" }).body_html, "A description");
});

test("un fallo en la segunda búsqueda no publica un lote parcial como completo", async (t) => {
  const product = require("./fixtures/shopify-ucp/elite.json").result.structuredContent.products[0];
  t.mock.method(global, "fetch", async (_url, options) => {
    if (JSON.parse(options.body).params.arguments.catalog.filters.available) throw new Error("interrumpido");
    return Response.json({ result: { structuredContent: { products: [], pagination: { has_next_page: false } } } });
  });
  await assert.rejects(client().scrapeDirectCatalogPage(1, { urls: [product.url] }), /interrumpido/);
});

test("el respaldo se elige desde la primera página y se conserva para las siguientes", async () => {
  const calls = [];
  const api = createShopifyUcpFallback({ scrapeDirectCatalogPage: async () => { throw new Error("UCP caído"); } }, {
    label: "test", legacyPage: async page => { calls.push(page); return { products: [], page }; },
  });
  await api.scrapeDirectCatalogPage(1);
  await api.scrapeDirectCatalogPage(2);
  assert.deepEqual(calls, [1, 2]);
});

test("no cambia al respaldo a mitad del recorrido ni después de un 429 agotado", async () => {
  let fallbackCalls = 0;
  const api = createShopifyUcpFallback({ scrapeDirectCatalogPage: async page => {
    if (page === 1) return { products: [] };
    throw new Error("interrumpido");
  } }, { legacyPage: () => { fallbackCalls++; } });
  await api.scrapeDirectCatalogPage(1);
  await assert.rejects(api.scrapeDirectCatalogPage(2), /interrumpido/);
  const limited = createShopifyUcpFallback({ scrapeDirectCatalogPage: async () => {
    throw Object.assign(new Error("HTTP 429"), { retryAfterUntil: Date.now() + 60000 });
  } }, { legacyPage: () => { fallbackCalls++; } });
  await assert.rejects(limited.scrapeDirectCatalogPage(1), /HTTP 429/);
  assert.equal(fallbackCalls, 0);
});

test("un Retry-After mayor que el tope no provoca más solicitudes ni espera anticipada", async (t) => {
  let calls = 0;
  t.mock.method(global, "fetch", async () => {
    calls++;
    return new Response("rate limited", { status: 429, headers: { "retry-after": "3600" } });
  });
  await assert.rejects(client({ boundedRetry: true }).searchCatalog(), error => {
    assert.match(error.message, /HTTP 429/);
    assert.ok(error.retryAfterUntil > Date.now() + 3599000);
    return true;
  });
  assert.equal(calls, 1);
});

test("un 429 terminal falla sin espera ni checkpoint y conserva un cooldown sin nuevas solicitudes", async (t) => {
  let calls = 0;
  let checkpoints = 0;
  t.mock.method(global, "fetch", async () => {
    calls++;
    return new Response("rate limited", { status: 429, headers: { "retry-after": "3600" } });
  });
  const api = client({ boundedRetry: true });
  await assert.rejects(api.searchCatalog({ onRateLimit: () => { checkpoints++; } }), /HTTP 429/);
  await assert.rejects(api.searchCatalog(), /HTTP 429/);
  assert.equal(calls, 1);
  assert.equal(checkpoints, 0);
});

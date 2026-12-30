const test = require("node:test");
const assert = require("node:assert/strict");
const { createBrandResolver, loadCatalogBrandResolver } = require("../src/services/shopifyBrandResolver");
const { createShopifyUcpCatalog, createShopifyUcpFallback, ucpToShopifyProduct } = require("../src/services/shopifyUcpCatalog");
const catalogDatabase = require("../src/data/catalogDatabase");

for (const sample of require("./fixtures/shopify-ucp/brand-titles.json")) {
  test(`${sample.store}: marca del título grabado ${sample.title}`, () => {
    const resolve = createBrandResolver(sample.storedBrands);
    assert.equal(resolve(sample.title), sample.brand);
  });
}

test("Al Wataniah sólo se aprende si otra tienda ya guarda esa marca", async (t) => {
  const product = require("./fixtures/shopify-ucp/silk.json").result.structuredContent.products[0];
  assert.equal(createBrandResolver()(product.title), null);
  t.mock.method(catalogDatabase, "listStoredBrands", async source => {
    assert.equal(source, "silk-cl");
    return ["Al Wataniah", "Todos los Productos", "Ofertas", "Sin marca"];
  });
  const resolve = await loadCatalogBrandResolver("silk-cl");
  assert.equal(ucpToShopifyProduct(product, resolve).vendor, "Al Wataniah");
  assert.equal(resolve("Todos los Productos Perfume 100 ml"), null);
  assert.equal(resolve("Ofertas EDP 100 ml"), null);
});

test("normaliza tildes, mayúsculas y guiones de títulos y marcas guardadas", () => {
  const resolve = createBrandResolver(["Ál-Wataníah", "AL WATANIAH"]);
  assert.equal(resolve("al wataníah Sabah EDP 90ml"), "Ál-Wataníah");
  assert.equal(resolve("HERMÈS Terre EDT 100ML"), "Hermès");
  assert.equal(resolve("MERCEDES-BENZ Club Black EDP 100ML"), "Mercedes-Benz");
});

test("una sincronización individual usa la misma lista de marcas de otras tiendas", async () => {
  const product = require("./fixtures/shopify-ucp/silk.json").result.structuredContent.products[0];
  let reads = 0;
  const api = createShopifyUcpFallback({
    findProduct: async () => product,
    getBrandResolver: async () => { reads++; return createBrandResolver(["Al Wataniah"]); },
  }, { normalizeProduct: product => ({ brand: product.vendor }) });
  assert.equal((await api.scrapeProduct(product.url)).brand, "Al Wataniah");
  assert.equal(reads, 1);
});

test("prefiere la marca larga y no una parte o el nombre del perfume", () => {
  const resolve = createBrandResolver(["Herrera", "Carolina", "Good Girl", "Dreams", "Cherry Cherry"]);
  assert.equal(resolve("Perfume Carolina-Herrera Good Girl EDP 80ml"), "Carolina Herrera");
  assert.equal(resolve("Coach Dreams EDP 90 ml"), "Coach");
  assert.equal(resolve("Garden Dreams EDP 90 ml"), null);
  assert.equal(resolve("Perfume de Good Girl EDP 90 ml"), "Good Girl");
});

test("CH, YSL y JPG exigen palabras completas y ausencia de marcas contradictorias", () => {
  const resolve = createBrandResolver();
  assert.equal(resolve("CH Men EDT 100ml"), "Carolina Herrera");
  assert.equal(resolve("YSL Libre EDP 90ml"), "Yves Saint Laurent");
  assert.equal(resolve("Scandal JPG EDP 80ml"), "Jean Paul Gaultier");
  assert.equal(resolve("Chic Garden EDP 100ml"), null);
  assert.equal(resolve("CH Dior EDP 100ml"), null);
  assert.equal(resolve("YSL JPG EDP 100ml"), null);
  assert.equal(resolve("Set Dior + Carolina Herrera 100ml"), null);
});

test("una marca guardada en otra grafía se devuelve con el nombre conocido", () => {
  const resolve = createBrandResolver(["CAROLINA-HERRERA", "DOLCE & GABBANA", "YSL"]);
  assert.equal(resolve("CAROLINA HERRERA Good Girl 80ml"), "Carolina Herrera");
  assert.equal(resolve("Dolce & Gabbana Light Blue 100ml"), "Dolce & Gabbana");
  assert.equal(resolve("YSL Libre 90ml"), "Yves Saint Laurent");
});

test("la lista de otras tiendas se consulta una vez por corrida y se renueva en la siguiente", async (t) => {
  const urls = Array.from({ length: 251 }, (_, index) => `https://silkperfumes.cl/products/perfume-${index}`);
  let reads = 0;
  let savedBrands = ["Al Wataniah"];
  const client = createShopifyUcpCatalog({
    label: "Silk", origin: "https://silkperfumes.cl", endpoint: () => "https://silkperfumes.cl/api/ucp/mcp",
    assertUrl: url => url, minDelayMs: 0, maxDelayMs: 0, requestTimeoutMs: 20000,
    userAgent: "FullFragranceCatalogBot/1.0",
    loadBrandResolver: async () => { reads++; return createBrandResolver(savedBrands); },
    normalizeProduct: (product, resolveBrand) => ({ sku: product.handle, brand: resolveBrand(product.title) }),
  });
  t.mock.method(global, "fetch", async (_url, options) => {
    const { query } = JSON.parse(options.body).params.arguments.catalog;
    return Response.json({ result: { structuredContent: {
      products: query.split(" OR ").map(term => ({ handle: term.slice(7), title: "Al Wataniah Sabah EDP 90ml" })),
      pagination: { has_next_page: false },
    } } });
  });
  assert.equal((await client.scrapeDirectCatalogPage(1, { urls })).products[0].brand, "Al Wataniah");
  savedBrands = [];
  assert.equal((await client.scrapeDirectCatalogPage(2, { urls })).products[0].brand, "Al Wataniah");
  assert.equal(reads, 1);
  assert.equal((await client.scrapeDirectCatalogPage(1, { urls: [...urls] })).products[0].brand, null);
  assert.equal(reads, 2);
});

test("un fallo al leer marcas no dispara el respaldo HTTP de la tienda", async () => {
  const client = createShopifyUcpCatalog({ loadBrandResolver: async () => { throw new Error("base no disponible"); } });
  let metadataError;
  await assert.rejects(client.getBrandResolver(), error => {
    metadataError = error;
    return error.catalogMetadata === true;
  });
  let fallbackCalls = 0;
  const api = createShopifyUcpFallback({ scrapeDirectCatalogPage: async () => { throw metadataError; } }, {
    legacyPage: () => { fallbackCalls++; },
  });
  await assert.rejects(api.scrapeDirectCatalogPage(1), /base no disponible/);
  assert.equal(fallbackCalls, 0);
});

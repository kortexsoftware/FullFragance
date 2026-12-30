const { loadCatalogBrandResolver } = require("./shopifyBrandResolver");
const { createShopifyUcpCatalog, ucpToShopifyProduct, createShopifyUcpFallback } = require("./shopifyUcpCatalog");
const fs = require("fs/promises");
const path = require("path");
const { stripHtml } = require("../utils/text");
const { shopifyRetryDelayMs } = require("../utils/shopifyRateLimit");
const {
  alishaUserAgent,
  alishaMinDelayMs,
  alishaMaxDelayMs,
  alishaRequestTimeoutMs,
  alishaFixtureDir,
  alishaCollectionUrl,
  scraperRateLimitRetries,
} = require("../config/env");

const PAGE_SIZE = 250;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let lastRequestAt = 0;

function assertAlishaUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || !/(^|\.)alishaperfumes\.cl$/i.test(url.hostname)) {
    throw new Error("La URL debe pertenecer a https://alishaperfumes.cl.");
  }
  return url.toString();
}

function buildAlishaCatalogPageUrl(page = 1, limit = PAGE_SIZE) {
  const url = new URL(assertAlishaUrl(alishaCollectionUrl));
  if (!/^\/collections\/perfumes\/products\.json$/i.test(url.pathname)) {
    throw new Error("El catálogo de Alisha debe usar /collections/perfumes/products.json.");
  }
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("page", String(page));
  return url.toString();
}

async function waitForRateLimit() {
  const min = Math.max(0, alishaMinDelayMs);
  const max = Math.max(min, alishaMaxDelayMs);
  const delay = min + Math.floor(Math.random() * (max - min + 1));
  await sleep(Math.max(0, lastRequestAt + delay - Date.now()));
}

async function fetchJson(url, retryCount = 0) {
  const safeUrl = assertAlishaUrl(url);
  if (alishaFixtureDir) {
    const parsed = new URL(safeUrl);
    const productHandle = parsed.pathname.match(/^\/products\/([^/]+)\.json$/i)?.[1];
    const page = parsed.searchParams.get("page") || "1";
    const filename = productHandle ? `${productHandle}.json` : `page-${page}.json`;
    return JSON.parse(await fs.readFile(path.resolve(alishaFixtureDir, filename), "utf8"));
  }

  await waitForRateLimit();
  lastRequestAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), alishaRequestTimeoutMs);
  let response;
  try {
    response = await fetch(safeUrl, {
      headers: {
        "User-Agent": alishaUserAgent,
        Accept: "application/json",
        "Accept-Language": "es-CL,es;q=0.9",
      },
      redirect: "follow",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }

  if (response.status === 429) {
    const wait = shopifyRetryDelayMs(response.headers.get("retry-after"), retryCount, scraperRateLimitRetries);
    if (wait !== null) {
      await response.body?.cancel();
      await sleep(wait);
      return fetchJson(safeUrl, retryCount + 1);
    }
    throw new Error("Alisha Perfumes limitó temporalmente las solicitudes (HTTP 429).");
  }
  if (!response.ok) throw new Error(`Alisha Perfumes respondió HTTP ${response.status}.`);
  return response.json();
}

function parsePrice(value) {
  if (value === undefined || value === null || value === "") return null;
  const amount = Number(String(value).replace(",", "."));
  return Number.isFinite(amount) ? Math.round(amount) : null;
}

function extractPresentation(name, variantTitle = "") {
  const match = `${name || ""} ${variantTitle || ""}`.match(/\b\d+(?:[,.]\d+)?\s*(?:ml|g|kg|oz|unidades?|u)\b/i);
  return match ? match[0] : null;
}

function preferredVariant(variants = []) {
  return variants.find((variant) => variant.available) || variants[0] || null;
}

function normalizeProduct(product) {
  if (!product || !product.id || !product.handle || !product.title) {
    throw new Error("El producto de Alisha no contiene id, handle y título.");
  }
  const variant = preferredVariant(product.variants);
  const sku = String(variant?.sku || variant?.id || product.id).trim();
  const price = parsePrice(variant?.price);
  return {
    source: "alisha-cl",
    sku,
    brand: String(product.vendor || "").trim() || null,
    name: String(product.title).trim(),
    price,
    currency: "CLP",
    presentation: extractPresentation(product.title, variant?.title),
    imageUrl: product.images?.[0]?.src || variant?.featured_image?.src || null,
    available: Boolean(variant?.available && price !== null),
    url: `https://alishaperfumes.cl/products/${encodeURIComponent(product.handle)}`,
    description: stripHtml(product.body_html),
    raw: {
      shopifyProductId: String(product.id),
      shopifyVariantId: variant?.id ? String(variant.id) : null,
      productType: product.product_type || null,
      compareAtPrice: parsePrice(variant?.compare_at_price),
      tags: Array.isArray(product.tags) ? product.tags : [],
      updatedAt: product.updated_at || null,
    },
  };
}

async function scrapeLegacyCatalogPage(page = 1) {
  const data = await fetchJson(buildAlishaCatalogPageUrl(page));
  const cards = Array.isArray(data.products) ? data.products : [];
  const products = cards.map(normalizeProduct);
  return {
    products,
    page,
    totalPages: cards.length === PAGE_SIZE ? page + 1 : page,
    scanned: cards.length,
  };
}

const ucpCatalog = createShopifyUcpCatalog({
  label: "Alisha", origin: "https://alishaperfumes.cl",
  endpoint: () => "https://alishaperfumes.cl/api/ucp/mcp",
  assertUrl: assertAlishaUrl,
  normalizeProduct: (product, resolveBrand) => normalizeProduct(ucpToShopifyProduct(product, resolveBrand)),
  loadBrandResolver: () => loadCatalogBrandResolver("alisha-cl"),
  userAgent: alishaUserAgent, minDelayMs: alishaMinDelayMs, maxDelayMs: alishaMaxDelayMs,
  requestTimeoutMs: alishaRequestTimeoutMs, maxRetries: scraperRateLimitRetries,
  acceptProduct: (product) => (product.collections || []).some(collection => collection.handle === "perfumes"),
  boundedRetry: true, skipCoveredBatches: true, availabilityFilters: [false, true],
  discardReason: "Fuera de la colección perfumes", missingReason: "Sin coincidencia UCP",
});
const { scrapeDirectCatalogPage, scrapeProduct, scrapePerfumeCatalog } = createShopifyUcpFallback(ucpCatalog, {
  label: "alisha", legacyPage: scrapeLegacyCatalogPage, legacyProduct: scrapeLegacyProduct, normalizeProduct,
});

async function scrapeLegacyProduct(productUrl) {
  const url = new URL(assertAlishaUrl(productUrl));
  const match = url.pathname.match(/^\/products\/([^/]+?)(?:\.json)?$/i);
  if (!match) throw new Error("La URL debe apuntar a una ficha pública /products/{handle}.");
  const jsonUrl = new URL(`/products/${match[1]}.json`, url.origin);
  const data = await fetchJson(jsonUrl.toString());
  return normalizeProduct(data.product);
}

async function scrapeProductOrFallback(productUrl) {
  return { product: await scrapeProduct(productUrl), warning: null };
}

module.exports = {
  assertAlishaUrl,
  buildAlishaCatalogPageUrl,
  normalizeProduct,
  scrapeDirectCatalogPage,
  scrapeProduct,
  scrapeProductOrFallback,
  scrapePerfumeCatalog,
  parsePrice,
  extractPresentation,
};

const { loadCatalogBrandResolver } = require("./shopifyBrandResolver");
const { createShopifyUcpCatalog, ucpToShopifyProduct, createShopifyUcpFallback } = require("./shopifyUcpCatalog");
const { stripHtml } = require("../utils/text");
const { shopifyRetryDelayMs } = require("../utils/shopifyRateLimit");
const {
  eliteUserAgent,
  eliteMinDelayMs,
  eliteMaxDelayMs,
  eliteRequestTimeoutMs,
  eliteCollectionUrl,
  scraperRateLimitRetries,
} = require("../config/env");

const PAGE_SIZE = 250;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let lastRequestAt = 0;

function assertEliteUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || !/(^|\.)eliteperfumes\.cl$/i.test(url.hostname)) {
    throw new Error("La URL debe pertenecer a https://www.eliteperfumes.cl.");
  }
  const blocked = [
    /^\/admin(?:\/|$)/i,
    /^\/(?:cart|orders|checkouts?|account)(?:\/|$)/i,
    /^\/484442148(?:\/|$)/i,
    /^\/services(?:\/|$)/i,
    /^\/sf_/i,
    /^\/recommendations\/products(?:\/|$)/i,
  ];
  if (blocked.some((pattern) => pattern.test(url.pathname))) {
    throw new Error("La URL está excluida por robots.txt de Elite Perfumes.");
  }
  return url.toString();
}

function buildEliteCatalogPageUrl(page = 1, limit = PAGE_SIZE) {
  const url = new URL(assertEliteUrl(eliteCollectionUrl));
  if (!/^\/collections\/perfumes\/products\.json$/i.test(url.pathname)) {
    throw new Error("El catálogo de Elite debe usar /collections/perfumes/products.json.");
  }
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("page", String(page));
  return url.toString();
}

async function waitForRateLimit() {
  const min = Math.max(0, eliteMinDelayMs);
  const max = Math.max(min, eliteMaxDelayMs);
  const delay = min + Math.floor(Math.random() * (max - min + 1));
  await sleep(Math.max(0, lastRequestAt + delay - Date.now()));
}

async function fetchJson(url, retryCount = 0) {
  const safeUrl = assertEliteUrl(url);
  await waitForRateLimit();
  lastRequestAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), eliteRequestTimeoutMs);
  let response;
  try {
    response = await fetch(safeUrl, {
      headers: {
        "User-Agent": eliteUserAgent,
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
    throw new Error("Elite Perfumes limitó temporalmente las solicitudes (HTTP 429).");
  }
  if (!response.ok) throw new Error(`Elite Perfumes respondió HTTP ${response.status}.`);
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

function normalizeProduct(product) {
  if (!product?.id || !product.handle || !product.title) {
    throw new Error("El producto de Elite no contiene id, handle y título.");
  }
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const variant = variants.find((item) => item.available) || variants[0] || null;
  const sku = String(variant?.sku || variant?.id || product.id).trim();
  const price = parsePrice(variant?.price);
  return {
    source: "elite-cl",
    sku,
    brand: String(product.vendor || "").trim() || null,
    name: String(product.title).trim(),
    price,
    currency: "CLP",
    presentation: extractPresentation(product.title, variant?.title),
    imageUrl: product.images?.[0]?.src || variant?.featured_image?.src || null,
    available: Boolean(variant?.available && price !== null),
    url: `https://www.eliteperfumes.cl/products/${encodeURIComponent(product.handle)}`,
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
  const data = await fetchJson(buildEliteCatalogPageUrl(page));
  const cards = Array.isArray(data.products) ? data.products : [];
  return {
    products: cards.map(normalizeProduct),
    page,
    totalPages: cards.length === PAGE_SIZE ? page + 1 : page,
    scanned: cards.length,
  };
}

const ucpCatalog = createShopifyUcpCatalog({
  label: "Elite", origin: "https://www.eliteperfumes.cl",
  endpoint: () => "https://www.eliteperfumes.cl/api/ucp/mcp",
  assertUrl: assertEliteUrl,
  normalizeProduct: (product, resolveBrand) => normalizeProduct(ucpToShopifyProduct(product, resolveBrand)),
  loadBrandResolver: () => loadCatalogBrandResolver("elite-cl"),
  userAgent: eliteUserAgent, minDelayMs: eliteMinDelayMs, maxDelayMs: eliteMaxDelayMs,
  requestTimeoutMs: eliteRequestTimeoutMs, maxRetries: scraperRateLimitRetries,
  acceptProduct: (product) => (product.collections || []).some(collection => collection.handle === "perfumes"),
  boundedRetry: true, skipCoveredBatches: true, availabilityFilters: [false, true],
  discardReason: "Fuera de la colección perfumes", missingReason: "Sin coincidencia UCP",
});
const { scrapeDirectCatalogPage, scrapeProduct, scrapePerfumeCatalog } = createShopifyUcpFallback(ucpCatalog, {
  label: "elite", legacyPage: scrapeLegacyCatalogPage, legacyProduct: scrapeLegacyProduct, normalizeProduct,
});

async function scrapeLegacyProduct(productUrl) {
  const url = new URL(assertEliteUrl(productUrl));
  const match = url.pathname.match(/^\/products\/([^/]+?)(?:\.json)?$/i);
  if (!match) throw new Error("La URL debe apuntar a una ficha pública /products/{handle}.");
  const data = await fetchJson(new URL(`/products/${match[1]}.json`, url.origin).toString());
  return normalizeProduct(data.product);
}

async function scrapeProductOrFallback(productUrl) {
  return { product: await scrapeProduct(productUrl), warning: null };
}

module.exports = {
  assertEliteUrl,
  buildEliteCatalogPageUrl,
  normalizeProduct,
  scrapeDirectCatalogPage,
  scrapeProduct,
  scrapeProductOrFallback,
  scrapePerfumeCatalog,
  parsePrice,
  extractPresentation,
};

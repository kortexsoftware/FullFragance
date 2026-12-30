const { loadCatalogBrandResolver } = require("./shopifyBrandResolver");
const { createShopifyUcpCatalog, ucpToShopifyProduct, createShopifyUcpFallback } = require("./shopifyUcpCatalog");
const { stripHtml } = require("../utils/text");
const { shopifyRetryDelayMs } = require("../utils/shopifyRateLimit");
const {
  leparisUserAgent,
  leparisMinDelayMs,
  leparisMaxDelayMs,
  leparisRequestTimeoutMs,
  leparisCollectionUrl,
  scraperRateLimitRetries,
} = require("../config/env");

const PAGE_SIZE = 250;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let lastRequestAt = 0;

function assertLeparisUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || !/(^|\.)leparisparfums\.com$/i.test(url.hostname)) {
    throw new Error("La URL debe pertenecer a https://leparisparfums.com.");
  }
  const blocked = [
    /^\/admin(?:\/|$)/i,
    /^\/(?:cart|carts|orders|checkouts?|account)(?:\/|$)/i,
    /^\/services(?:\/|$)/i,
    /^\/sf_/i,
    /^\/cart\.js$/i,
    /^\/recommendations\/products(?:\/|$)/i,
  ];
  if (blocked.some((pattern) => pattern.test(url.pathname))) {
    throw new Error("La URL está excluida por robots.txt de Le Paris Parfums.");
  }
  return url.toString();
}

function buildLeparisCatalogPageUrl(page = 1, limit = PAGE_SIZE) {
  const url = new URL(assertLeparisUrl(leparisCollectionUrl));
  if (!/^\/collections\/all\/products\.json$/i.test(url.pathname)) {
    throw new Error("El catálogo de Le Paris Parfums debe usar /collections/all/products.json.");
  }
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("page", String(page));
  return url.toString();
}

async function waitForRateLimit() {
  const min = Math.max(0, leparisMinDelayMs);
  const max = Math.max(min, leparisMaxDelayMs);
  const delay = min + Math.floor(Math.random() * (max - min + 1));
  await sleep(Math.max(0, lastRequestAt + delay - Date.now()));
}

async function fetchJson(url, retryCount = 0) {
  const safeUrl = assertLeparisUrl(url);
  await waitForRateLimit();
  lastRequestAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), leparisRequestTimeoutMs);
  let response;
  try {
    response = await fetch(safeUrl, {
      headers: {
        "User-Agent": leparisUserAgent,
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
    throw new Error("Le Paris Parfums limitó temporalmente las solicitudes (HTTP 429).");
  }
  if (!response.ok) throw new Error(`Le Paris Parfums respondió HTTP ${response.status}.`);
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
    throw new Error("El producto de Le Paris Parfums no contiene id, handle y título.");
  }
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const variant = variants.find((item) => item.available) || variants[0] || null;
  const sku = String(variant?.sku || variant?.id || product.id).trim();
  const price = parsePrice(variant?.price);
  return {
    source: "leparis-cl",
    sku,
    brand: String(product.vendor || "").trim() || null,
    name: String(product.title).trim(),
    price,
    currency: "CLP",
    presentation: extractPresentation(product.title, variant?.title),
    imageUrl: product.images?.[0]?.src || variant?.featured_image?.src || null,
    available: Boolean(variant?.available && price !== null),
    url: `https://leparisparfums.com/products/${encodeURIComponent(product.handle)}`,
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
  const data = await fetchJson(buildLeparisCatalogPageUrl(page));
  const cards = Array.isArray(data.products) ? data.products : [];
  return {
    products: cards.map(normalizeProduct),
    page,
    totalPages: cards.length === PAGE_SIZE ? page + 1 : page,
    scanned: cards.length,
  };
}

const ucpCatalog = createShopifyUcpCatalog({
  label: "Leparis", origin: "https://leparisparfums.com",
  endpoint: () => "https://leparisparfums.com/api/ucp/mcp",
  assertUrl: assertLeparisUrl,
  normalizeProduct: (product, resolveBrand) => normalizeProduct(ucpToShopifyProduct(product, resolveBrand)),
  loadBrandResolver: () => loadCatalogBrandResolver("leparis-cl"),
  userAgent: leparisUserAgent, minDelayMs: leparisMinDelayMs, maxDelayMs: leparisMaxDelayMs,
  requestTimeoutMs: leparisRequestTimeoutMs, maxRetries: scraperRateLimitRetries,
  boundedRetry: true, skipCoveredBatches: true, availabilityFilters: [false, true],
  discardReason: "Fuera de la colección perfumes", missingReason: "Sin coincidencia UCP",
});
const { scrapeDirectCatalogPage, scrapeProduct, scrapePerfumeCatalog } = createShopifyUcpFallback(ucpCatalog, {
  label: "leparis", legacyPage: scrapeLegacyCatalogPage, legacyProduct: scrapeLegacyProduct, normalizeProduct,
});

async function scrapeLegacyProduct(productUrl) {
  const url = new URL(assertLeparisUrl(productUrl));
  const match = url.pathname.match(/^\/products\/([^/]+?)(?:\.json)?$/i);
  if (!match) throw new Error("La URL debe apuntar a una ficha pública /products/{handle}.");
  const data = await fetchJson(new URL(`/products/${match[1]}.json`, url.origin).toString());
  return normalizeProduct(data.product);
}

async function scrapeProductOrFallback(productUrl) {
  return { product: await scrapeProduct(productUrl), warning: null };
}

module.exports = {
  assertLeparisUrl,
  buildLeparisCatalogPageUrl,
  normalizeProduct,
  scrapeDirectCatalogPage,
  scrapeProduct,
  scrapeProductOrFallback,
  scrapePerfumeCatalog,
  parsePrice,
  extractPresentation,
};

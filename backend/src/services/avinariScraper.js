const {
  avinariUserAgent,
  avinariMinDelayMs,
  avinariMaxDelayMs,
  avinariRequestTimeoutMs,
  avinariUcpEndpoint,
  avinariUcpAgentProfile,
} = require("../config/env");
const { inferBrandFromName } = require("../models/productMatcher");

// Avinari solicita explícitamente UCP/MCP para el catálogo (mismo protocolo que
// Cosmetic). Este servicio es estrictamente de lectura: usa sitemap y search_catalog y
// nunca crea carrito ni checkout.
const PAGE_SIZE = 250;
const { createShopifyUcpCatalog } = require("./shopifyUcpCatalog");
const FRAGRANCE_CATEGORY = "gid://shopify/TaxonomyCategory/hb-3-2-8";
const { searchCatalog, sitemapLocations, getCatalogProductUrls, scrapeDirectCatalogPage, findProduct, isFragrance } = createShopifyUcpCatalog({
  label: "Avinari", origin: "https://avinari.cl", endpoint: buildAvinariUcpEndpoint,
  assertUrl: assertAvinariUrl, normalizeProduct, userAgent: avinariUserAgent,
  minDelayMs: avinariMinDelayMs, maxDelayMs: avinariMaxDelayMs,
  requestTimeoutMs: avinariRequestTimeoutMs, agentProfile: avinariUcpAgentProfile,
  categories: [FRAGRANCE_CATEGORY], acceptProduct: (product) => isFragrance(product),
});

function assertAvinariUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || !/(^|\.)avinari\.cl$/i.test(url.hostname)) {
    throw new Error("La URL debe pertenecer a https://avinari.cl.");
  }
  const blocked = [
    /^\/admin(?:\/|$)/i,
    /^\/(?:cart|carts|orders|checkouts?|account)(?:\/|$)/i,
    /^\/services(?:\/|$)/i,
    /^\/sf_/i,
    /^\/recommendations\/products(?:\/|$)/i,
  ];
  if (blocked.some((pattern) => pattern.test(url.pathname))) {
    throw new Error("La URL está excluida por robots.txt de Avinari.");
  }
  return url.toString();
}

function buildAvinariUcpEndpoint() {
  const url = new URL(avinariUcpEndpoint);
  const permittedHosts = new Set(["avinari.cl", "www.avinari.cl", "avinari.myshopify.com"]);
  if (url.protocol !== "https:" || !permittedHosts.has(url.hostname) || url.pathname !== "/api/ucp/mcp") {
    throw new Error("El endpoint UCP de Avinari debe ser HTTPS y usar /api/ucp/mcp.");
  }
  return url.toString();
}

function parsePrice(value) {
  if (value === undefined || value === null || value === "") return null;
  const raw = typeof value === "object" ? value.amount : value;
  const amount = Number(String(raw).replace(",", "."));
  return Number.isFinite(amount) ? Math.round(amount) : null;
}

function extractPresentation(name, variantTitle = "") {
  const match = `${name || ""} ${variantTitle || ""}`.match(/\b\d+(?:[,.]\d+)?\s*(?:ml|g|kg|oz|unidades?|u)\b/i);
  return match ? match[0] : null;
}

function gidTail(value) {
  const match = String(value || "").match(/\/(\d+)$/);
  return match ? match[1] : String(value || "").trim() || null;
}

function stripHtml(value) {
  return String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanBrand(value) {
  return String(value || "")
    .replace(/^marca\s*:\s*/i, "")
    .replace(/\b(?:perfumes?|parfums?|fragrances?)\b\.?$/i, "")
    .replace(/[.,;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim() || null;
}

// Las colecciones de Avinari vienen en MAYÚSCULAS ("ARMAF", "FRENCH AVENUE",
// "PAMELA DÍAZ"); si la marca coincide con una conocida usamos su forma
// canónica, y si no, capitalizamos palabra por palabra en vez de dejarla gritando.
const MINOR_WORDS = new Set(["de", "del", "la", "el", "los", "las", "y"]);

function normalizeBrandCasing(value) {
  const text = String(value || "").trim();
  if (!text || /\p{Ll}/u.test(text)) return text;
  const known = inferBrandFromName(text);
  if (known) return known;
  return text
    .toLowerCase()
    .split(" ")
    .map((word, index) => (index > 0 && MINOR_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

function brandFromCollections(collections) {
  for (const collection of collections || []) {
    const title = String(collection?.title || "").trim();
    if (!title) continue;
    const perfumePrefix = title.match(/^perfumes?\s+(.+)$/i);
    if (perfumePrefix) {
      const candidate = perfumePrefix[1];
      if (!/^(?:para|entre|hasta|sobre|arabes?|tradicional(?:es)?|destacados?|invierno|otoñ|verano|hombre|mujer|unisex|celebridades?|dise[ñn]ador(?:es)?|comercial(?:es)?|nicho|importados?|premium|exclusivos?|lujo)/i.test(candidate)) {
        return cleanBrand(candidate);
      }
      continue;
    }
    if (/^(?:perfumes?|tienda|todos los productos disponibles|te avisamos cuando lleguen|regalos|novedades|ofertas|sets?)$/i.test(title)) continue;
    return cleanBrand(title);
  }
  return null;
}

function brandFromDescription(description) {
  const text = stripHtml(description);
  // La ficha técnica viene como "Marca: X Nombre: Y Concentración: Z" sin
  // separadores: la marca termina en la siguiente etiqueta "Palabra:", sea
  // cual sea (Nombre, Línea, Concentración, Familia olfativa…).
  const labelled = text.match(/\b[Mm]arca\s*:\s*([^\n.]+?)(?=\s+(?:\p{Lu}\p{L}*(?:\s+\p{Ll}+)?|género|genero|tipo|tamañ\p{L}*|aroma|notas)\s*:|$)/u);
  if (labelled) return cleanBrand(labelled[1]);
  const fromFragrance = text.match(/\bde\s+([A-ZÁÉÍÓÚÑ][\p{L}\d&.'-]*(?:\s+[A-ZÁÉÍÓÚÑ][\p{L}\d&.'-]*){0,3})\s*(?:,|es\s+una|es\s+un|son\s+)/u);
  return fromFragrance ? cleanBrand(fromFragrance[1]) : null;
}

function brandFromTitle(title) {
  // En Avinari el título suele empezar con la marca ("Armaf Dubai Nights...").
  const leading = String(title || "").match(/^([A-ZÁÉÍÓÚÑ][\p{L}\d&.'-]*(?:\s+[A-ZÁÉÍÓÚÑ][\p{L}\d&.'-]*){0,2})\s+/u);
  if (leading) return cleanBrand(leading[1]);
  const trailing = String(title || "").match(/\bde\s+([A-ZÁÉÍÓÚÑ][\p{L}\d&.'-]*(?:\s+[A-ZÁÉÍÓÚÑ][\p{L}\d&.'-]*){0,3})\s*$/u);
  return trailing ? cleanBrand(trailing[1]) : null;
}

function productBrand(product) {
  const declared = cleanBrand(product?.brand?.name || product?.brand || product?.vendor || product?.metadata?.brand);
  if (declared) return { brand: declared, source: "declared" };
  // Primero las marcas conocidas: algunas fichas de Avinari no tienen colección
  // de marca propia y solo quedan en colecciones promocionales ("5% excepto
  // nicho y Hawas Chrome"), que no es una marca aunque pase el filtro de
  // genéricos. Revisar la lista curada primero evita que esas fichas sueltas
  // terminen con el nombre de una promoción como si fuera la marca.
  const knownBrand = inferBrandFromName(`${product?.title || ""} ${stripHtml(product?.description?.html || product?.description?.text || product?.description)}`);
  if (knownBrand) return { brand: knownBrand, source: "known-title" };
  const collectionBrand = brandFromCollections(product?.collections);
  if (collectionBrand) return { brand: normalizeBrandCasing(collectionBrand), source: "collection" };
  const descriptionBrand = brandFromDescription(product?.description?.html || product?.description?.text || product?.description);
  if (descriptionBrand) return { brand: descriptionBrand, source: "description" };
  const titleBrand = brandFromTitle(product?.title);
  return { brand: titleBrand, source: titleBrand ? "title" : null };
}

function normalizeProduct(product) {
  if (!product?.id || !product?.title || !product?.url) {
    throw new Error("El producto UCP de Avinari no contiene id, título o URL.");
  }
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const variant = variants.find((item) => item?.availability?.available) || variants[0] || null;
  const price = parsePrice(variant?.price ?? product.price_range?.min);
  const sku = String(variant?.sku || gidTail(variant?.id) || gidTail(product.id) || "").trim();
  if (!sku) throw new Error("El producto UCP de Avinari no contiene SKU o identificador de variante.");
  const productUrl = assertAvinariUrl(product.url);
  const brand = productBrand(product);
  const imageUrl = product.media?.find((media) => media?.type === "image")?.url
    || variant?.media?.find((media) => media?.type === "image")?.url
    || null;
  const available = Boolean(variant?.availability?.available && price !== null);
  return {
    source: "avinari-cl",
    sku,
    brand: brand.brand,
    name: String(product.title).trim(),
    price,
    currency: String(variant?.price?.currency || product.price_range?.min?.currency || "CLP").trim() || "CLP",
    presentation: extractPresentation(product.title, variant?.title),
    imageUrl,
    available,
    url: productUrl,
    description: stripHtml(product.description?.html || product.description?.text || product.description),
    raw: {
      ucpProductId: String(product.id),
      ucpVariantId: variant?.id ? String(variant.id) : null,
      compareAtPrice: parsePrice(variant?.list_price ?? product.list_price_range?.min),
      referenceScope: variant?.list_price != null ? 'variant' : 'product_fallback',
      tags: Array.isArray(product.tags) ? product.tags : [],
      collections: (product.collections || []).map((collection) => collection.handle || collection.title).filter(Boolean),
      brandSource: brand.source,
      catalogProtocol: "UCP/MCP 2026-04-08",
    },
  };
}

async function scrapeProduct(productUrl) {
  const product = await findProduct(productUrl);
  if (!isFragrance(product)) throw new Error("El producto de Avinari no pertenece a la categoría Shopify Fragancias.");
  return normalizeProduct(product);
}

async function scrapeProductOrFallback(productUrl) {
  return { product: await scrapeProduct(productUrl), warning: null };
}

async function scrapePerfumeCatalog(maxProducts = 12) {
  const limit = Math.min(Math.max(Number(maxProducts) || 12, 1), PAGE_SIZE);
  const results = [];
  const data = await searchCatalog({ categories: [FRAGRANCE_CATEGORY], limit });
  for (const product of data.products) {
    if (!isFragrance(product)) continue;
    try {
      results.push({ url: product.url, ok: true, product: normalizeProduct(product) });
    } catch (error) {
      results.push({ url: product.url, ok: false, error: error.message });
    }
    if (results.length >= limit) break;
  }
  return results;
}

module.exports = {
  assertAvinariUrl,
  buildAvinariUcpEndpoint,
  parsePrice,
  extractPresentation,
  gidTail,
  productBrand,
  normalizeProduct,
  searchCatalog,
  sitemapLocations,
  getCatalogProductUrls,
  isFragrance,
  scrapeDirectCatalogPage,
  scrapeProduct,
  scrapeProductOrFallback,
  scrapePerfumeCatalog,
};

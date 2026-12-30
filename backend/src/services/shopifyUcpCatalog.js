const { shopifyRetryDelayMs } = require("../utils/shopifyRateLimit");
const { createBrandResolver } = require("./shopifyBrandResolver");
const defaultBrandResolver = createBrandResolver();
const PAGE_SIZE = 250;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Shared Avinari sitemap + batched search_catalog traversal. State is per store.
function createShopifyUcpCatalog({ label, origin, endpoint, assertUrl, normalizeProduct,
  userAgent, minDelayMs, maxDelayMs, requestTimeoutMs,
  agentProfile = "https://shopify.dev/ucp/agent-profiles/2026-04-08/valid-with-capabilities.json",
  categories, acceptProduct = () => true, maxRetries = 3,
  availabilityFilters = [false],
  discardReason = "Categoría Shopify distinta de Fragancias",
  missingReason = "Sin coincidencia UCP en Fragancias",
  boundedRetry = false,
  loadBrandResolver,
  skipCoveredBatches = false,
}) {
  let lastRequestAt = 0;
  let retryAfterUntil = 0;
  let catalogSnapshot = null;
  let terminalCooldownUntil = 0;
  const rateLimitError = until => Object.assign(new Error(`${label} limitó temporalmente las solicitudes (HTTP 429).`), { retryAfterUntil: until });
  async function getBrandResolver() {
    try { return await loadBrandResolver?.(); }
    catch (error) { error.catalogMetadata = true; throw error; }
  }
  function ucpMeta() {
    return {
      "ucp-agent": {
        // Perfil público compatible de Shopify para la negociación de capacidades UCP.
        profile: agentProfile,
      },
    };
  }

  async function waitForRateLimit() {
    // A rejected long Retry-After must not occupy the queue on a later run.
    if (terminalCooldownUntil > Date.now()) throw rateLimitError(terminalCooldownUntil);
    const min = Math.max(0, minDelayMs);
    const max = Math.max(min, maxDelayMs);
    const delay = min + Math.floor(Math.random() * (max - min + 1));
    await sleep(Math.max(0, lastRequestAt + delay - Date.now(), retryAfterUntil - Date.now()));
  }

  function parseMcpResult(response) {
    if (response?.error) throw new Error(`${label} UCP: ${response.error.message || "error desconocido"}.`);
    const result = response?.result;
    if (!result) throw new Error(`${label} UCP no devolvió un resultado de catálogo.`);
    if (result.isError) {
      const message = result.content?.find((item) => item.type === "text")?.text;
      throw new Error(`${label} UCP: ${message || "la operación de catálogo falló"}.`);
    }
    let data = result.structuredContent;
    const text = result.content?.find((item) => item.type === "text")?.text;
    if (!data && text) data = JSON.parse(text);
    if (!data) throw new Error(`${label} UCP no devolvió contenido estructurado.`);
    if (data.ucp?.status === "error") {
      throw new Error(`${label} UCP: ${data.messages?.find((item) => item.type === "error")?.content || "la operación de catálogo falló"}.`);
    }
    return data;
  }

  async function handleRateLimit(response, retryCount, onRateLimit) {
    if (response.status !== 429) return false;
    const header = response.headers.get("retry-after");
    const seconds = Number(header);
    const retryAfterMs = header && Number.isFinite(seconds)
      ? seconds * 1000 : Date.parse(header || "") - Date.now();
    const boundedWait = boundedRetry ? shopifyRetryDelayMs(header, retryCount, maxRetries) : null;
    await response.body?.cancel();
    if (boundedRetry && boundedWait === null) {
      terminalCooldownUntil = Date.now() + Math.max(1000, Number.isFinite(retryAfterMs) ? retryAfterMs : 60000);
      throw rateLimitError(terminalCooldownUntil);
    }
    const delay = boundedRetry ? boundedWait
      : Math.max(1000, Number.isFinite(retryAfterMs) ? retryAfterMs : 30000 * (retryCount + 1));
    retryAfterUntil = Date.now() + delay;
    if (onRateLimit) await onRateLimit(retryAfterUntil);
    if (retryCount >= maxRetries) throw new Error(`${label} limitó temporalmente las solicitudes (HTTP 429).`);
    console.warn(`[${label}] HTTP 429: reintento ${retryCount + 1}/${maxRetries} en ${Math.ceil(delay / 1000)} s.`);
    await sleep(delay);
    return true;
  }

  async function callCatalogTool(name, catalog, retryCount = 0, onRateLimit) {
    await waitForRateLimit();
    lastRequestAt = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
    let response;
    try {
      response = await fetch(endpoint(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "User-Agent": userAgent,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: `fullfragrance-${Date.now()}`,
          method: "tools/call",
          params: { name, arguments: { meta: ucpMeta(), catalog } },
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    if (await handleRateLimit(response, retryCount, onRateLimit)) {
      return callCatalogTool(name, catalog, retryCount + 1, onRateLimit);
    }
    if (!response.ok) throw new Error(`${label} UCP respondió HTTP ${response.status}.`);
    return parseMcpResult(await response.json());
  }

  // La taxonomía oficial evita inferir el tipo de producto por su nombre.
  // hb-3-2-8 es Perfumes y colonias (Fragancias), con EDT, EDP y extractos
  // como descendientes. hb-3-2-8-3 por sí sola sólo incluye aguas de perfume.
  // Fuente: github.com/Shopify/product-taxonomy, dist/es/categories.txt.
  const FRAGRANCE_CATEGORY = "gid://shopify/TaxonomyCategory/hb-3-2-8";

  async function searchCatalog({ query = "", cursor = null, limit = PAGE_SIZE, categories, available = false, onRateLimit } = {}) {
    const safeLimit = Math.min(Math.max(Number(limit) || PAGE_SIZE, 1), PAGE_SIZE);
    const catalog = {
      query,
      context: { address_country: "CL", currency: "CLP" },
      filters: { available, ...(categories ? { categories } : {}) },
      pagination: { limit: safeLimit, ...(cursor ? { cursor } : {}) },
    };
    const result = await callCatalogTool("search_catalog", catalog, 0, onRateLimit);
    if (!Array.isArray(result.products)) throw new Error(`${label} UCP no devolvió productos de catálogo.`);
    return result;
  }

  function sitemapLocations(xml) {
    if (!/<(?:sitemapindex|urlset)\b/i.test(xml)) {
      throw new Error(`${label} no devolvió un sitemap XML válido.`);
    }
    // Sólo <loc>, nunca <image:loc>; las imágenes no son fichas de producto.
    return [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)]
      .map((match) => match[1].trim().replace(/&amp;/g, "&"));
  }

  async function fetchSitemap(url, onRateLimit, retryCount = 0) {
    const safeUrl = new URL(assertUrl(url));
    if (!/^\/sitemap(?:_products_\d+)?\.xml$/.test(safeUrl.pathname)) {
      throw new Error(`La URL no es un sitemap de productos de ${label}.`);
    }
    await waitForRateLimit();
    lastRequestAt = Date.now();
    const response = await fetch(safeUrl.toString(), {
      headers: { "User-Agent": userAgent },
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
    if (await handleRateLimit(response, retryCount, onRateLimit)) return fetchSitemap(url, onRateLimit, retryCount + 1);
    if (!response.ok) throw new Error(`El sitemap de ${label} respondió HTTP ${response.status}.`);
    return sitemapLocations(await response.text());
  }

  async function getCatalogProductUrls({ onRateLimit } = {}) {
    const locations = await fetchSitemap(new URL("/sitemap.xml", origin).toString(), onRateLimit);
    const urls = new Set();
    for (const location of locations) {
      const url = new URL(assertUrl(location));
      if (!/^\/sitemap_products_\d+\.xml$/.test(url.pathname)) continue;
      for (const productUrl of await fetchSitemap(url.toString(), onRateLimit)) {
        const product = new URL(assertUrl(productUrl));
        if (!/^\/products\/[^/]+\/?$/.test(product.pathname)) continue;
        product.search = "";
        product.hash = "";
        urls.add(product.toString().replace(/\/$/, ""));
      }
    }
    if (!urls.size) throw new Error(`El sitemap de ${label} no contiene productos.`);
    // Orden estable para los lotes y sus checkpoints; no depende del orden XML.
    return [...urls].sort();
  }

  function isFragrance(product) {
    return (product?.categories || []).some((category) =>
      category.taxonomy === "shopify" && (category.value === FRAGRANCE_CATEGORY
        || category.value?.startsWith(`${FRAGRANCE_CATEGORY}-`)));
  }

  async function findProduct(productUrl, onRateLimit) {
    const url = new URL(assertUrl(productUrl));
    const handle = url.pathname.match(/^\/products\/([^/]+)\/?$/i)?.[1];
    if (!handle) throw new Error("La URL debe apuntar a una ficha pública /products/{handle}.");
    // get_product sólo acepta GID: URL y handle devuelven product_not_found.
    // search_catalog con el campo handle: resuelve el identificador exacto;
    // el handle como texto libre omite fichas reales (por ejemplo Adyan Norah).
    // Se exige además coincidencia exacta para no
    // confundir EDT/EDP ni tamaños similares entre resultados por relevancia.
    let selected = null;
    for (const available of availabilityFilters) {
      const data = await searchCatalog({ query: `handle:${decodeURIComponent(handle)}`, limit: PAGE_SIZE, available, onRateLimit });
      const product = data.products.find((item) => item.handle === decodeURIComponent(handle)
        || item.url?.replace(/\/$/, "") === `${url.origin}${url.pathname}`.replace(/\/$/, ""));
      if (product) {
        selected = product;
        if (availabilityFilters.length === 1 || product.variants?.some(variant => variant.availability?.available)) return product;
      }
    }
    if (selected) return selected;
    throw new Error(`${label} UCP no encontró el producto solicitado: ${url.pathname}.`);
  }

  async function scrapeDirectCatalogPage(page = 1, { urls, results, onProduct, onRateLimit, resumeAfter = 0 } = {}) {
    if (!Number.isInteger(page) || page < 1) throw new Error(`La página de ${label} debe ser un entero positivo.`);
    retryAfterUntil = Math.max(retryAfterUntil, resumeAfter);
    // Un snapshot se mantiene durante todo el recorrido, aunque dure más de
    // quince minutos. También se puede restaurar desde un checkpoint en disco.
    if (urls) {
      if (catalogSnapshot?.urls !== urls) catalogSnapshot = { urls, results: results || new Map() };
    } else if (!catalogSnapshot || (page === 1 && catalogSnapshot.firstPageComplete)) {
      catalogSnapshot = { urls: await getCatalogProductUrls({ onRateLimit }), results: new Map() };
    }
    const snapshot = catalogSnapshot;
    if (loadBrandResolver && !snapshot.brandResolver) {
      snapshot.brandResolver = await getBrandResolver();
    }
    const totalPages = Math.ceil(snapshot.urls.length / PAGE_SIZE);
    if (page > totalPages) throw new Error(`El lote de ${label} está fuera del sitemap.`);
    const batch = snapshot.urls.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const products = [];
    const discardedProducts = [];
    const pending = batch.filter((url) => !snapshot.results.has(url));
    if (pending.length) {
      // La búsqueda vacía devuelve sólo los primeros `limit` candidatos y puede
      // anunciar has_next_page:false aunque queden cientos de fragancias. El
      // sitemap aporta cobertura; OR de hasta 250 handles limita los candidatos
      // a este lote, sin una solicitud por ficha ni consultas de detalle.
      const query = pending.map((url) => `handle:${decodeURIComponent(new URL(url).pathname.split("/").pop())}`).join(" OR ");
      const pendingByHandle = new Map(pending.map((url) => [decodeURIComponent(new URL(url).pathname.split("/").pop()), url]));
      for (const available of availabilityFilters) {
        const cursors = new Set();
        let cursor = null;
        do {
          const data = await searchCatalog({ query, cursor, limit: PAGE_SIZE, categories, available, onRateLimit });
          const pagination = data.pagination;
          if (typeof pagination?.has_next_page !== "boolean") throw new Error(`${label} UCP no devolvió la paginación del catálogo.`);
          for (const product of data.products) {
            const url = pendingByHandle.get(product.handle);
            // Mantener coincidencia exacta y filtro local aunque UCP ignore filtros.
            if (!url) continue;
            const saved = snapshot.results.get(url);
            // A later availability search can reveal a sale-ready variant of
            // the same product. Keep the old normalizer's available-first rule.
            if (saved && !(available && saved.product && !saved.product.available)) continue;
            const result = acceptProduct(product)
              ? { product: normalizeProduct(product, snapshot.brandResolver) }
              : { discarded: { url, categories: product.categories || [], reason: discardReason } };
            if (onProduct) await onProduct(url, result);
            snapshot.results.set(url, result);
          }
          if (skipCoveredBatches && pending.every(url => snapshot.results.has(url))) break;
          if (!pagination.has_next_page) break;
          if (!pagination.cursor || cursors.has(pagination.cursor)) throw new Error(`${label} UCP devolvió un cursor ausente o repetido.`);
          cursor = pagination.cursor;
          cursors.add(cursor);
        } while (true);
        // Some storefronts ignore available:false and already return all
        // handles with their variants. The opposite filter adds nothing then.
        if (skipCoveredBatches && pending.every(url => snapshot.results.has(url))) break;
      }
      for (const url of pending) {
        if (snapshot.results.has(url)) continue;
        const result = { discarded: { url, categories: [], reason: missingReason } };
        if (onProduct) await onProduct(url, result);
        snapshot.results.set(url, result);
      }
    }
    for (const url of batch) {
      const result = snapshot.results.get(url);
      if (result.product) products.push(result.product);
      else discardedProducts.push(result.discarded);
    }
    if (page === 1) snapshot.firstPageComplete = true;
    return {
      products,
      page,
      totalPages,
      scanned: batch.length,
      directTotal: snapshot.urls.length,
      discarded: discardedProducts.length,
      discardedProducts,
    };
  }


  async function scrapeCatalogSample(maxProducts = 12) {
    const limit = Math.min(Math.max(Number(maxProducts) || 12, 1), 24);
    const resolveBrand = await getBrandResolver();
    const data = await searchCatalog({ limit, categories, available: true });
    // Preview is a bounded sample: no sitemap, cursor or opposite stock pass.
    return data.products.filter(acceptProduct).slice(0, limit).map(product => normalizeProduct(product, resolveBrand));
  }

  return { searchCatalog, sitemapLocations, getCatalogProductUrls, scrapeDirectCatalogPage, scrapeCatalogSample, findProduct,
    isFragrance, waitForRateLimit, getBrandResolver };
}

function ucpToShopifyProduct(product, resolveBrand = defaultBrandResolver) {
  const tail = (value) => String(value || "").split("/").pop();
  return {
    id: tail(product.id), handle: product.handle || new URL(product.url).pathname.split("/").pop(),
    // Missing vendors use the run's known + stored brand lookup. Collections
    // and descriptions never provide a fallback brand.
    title: product.title, vendor: product.vendor || product.brand?.name
      || (typeof product.brand === "string" ? product.brand : null) || resolveBrand(product.title),
    body_html: [product.description?.html, product.description?.text, product.description].find(value => typeof value === "string") || "",
    product_type: product.product_type, tags: product.tags, updated_at: product.updated_at,
    images: (product.media || []).filter(item => item.type === "image").map(item => ({ src: item.url })),
    variants: (product.variants || []).map(variant => ({
      id: tail(variant.id), sku: variant.sku, title: variant.title,
      available: Boolean(variant.availability?.available),
      price: variant.price?.amount ?? variant.price,
      compare_at_price: variant.list_price?.amount ?? variant.list_price,
      featured_image: { src: variant.media?.find(item => item.type === "image")?.url },
    })),
  };
}

function createShopifyUcpFallback(ucp, { label, legacyPage, legacyProduct, normalizeProduct }) {
  let method = null;
  async function scrapeDirectCatalogPage(page = 1) {
    if (page === 1) method = "ucp";
    if (method === "legacy") return legacyPage(page);
    try {
      return await ucp.scrapeDirectCatalogPage(page);
    } catch (error) {
      // Never mix protocols across pages or bypass the final Retry-After.
      if (page !== 1 || error.retryAfterUntil || error.catalogMetadata) throw error;
      method = "legacy";
      console.warn(`[${label}] UCP falló; se intenta el catálogo anterior: ${error.message}`);
      await ucp.waitForRateLimit?.();
      return legacyPage(page);
    }
  }
  async function scrapeProduct(url) {
    try {
      const product = await ucp.findProduct(url);
      return normalizeProduct(ucpToShopifyProduct(product, await ucp.getBrandResolver?.()));
    } catch (error) {
      if (error.retryAfterUntil || error.catalogMetadata) throw error;
      await ucp.waitForRateLimit?.();
      return legacyProduct(url);
    }
  }
  async function scrapePerfumeCatalog(maxProducts = 12) {
    const limit = Math.min(Math.max(Number(maxProducts) || 12, 1), 24);
    let products;
    try {
      products = await ucp.scrapeCatalogSample(limit);
    } catch (error) {
      if (error.retryAfterUntil || error.catalogMetadata) throw error;
      await ucp.waitForRateLimit?.();
      products = (await legacyPage(1)).products;
    }
    return products.slice(0, limit).map(product => ({ url: product.url, ok: true, product }));
  }
  return { scrapeDirectCatalogPage, scrapeProduct, scrapePerfumeCatalog };
}

module.exports = { createShopifyUcpCatalog, ucpToShopifyProduct, createShopifyUcpFallback };

"use strict";

// Formato del archivo que genera `npm run scrape:ripley` en el PC del dueño y
// que el panel sube al backend. Lo usan ambos lados: este módulo no puede
// depender de la base ni de variables de entorno.

const SCHEMA_VERSION = 1;
const FILE_SOURCE = "ripley";
const PRODUCT_SOURCE = "ripley-cl";
const SCRAPER_VERSION = "1.0.0";
const MAX_AGE_MS = 48 * 60 * 60 * 1000;
// Tolerancia para relojes de PC levemente adelantados.
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_PRODUCTS = 10000;
const MIN_PRICE = 1000;
const MAX_PRICE = 3000000;

function buildImportFile(products, scrapedAt = new Date()) {
  return {
    schemaVersion: SCHEMA_VERSION,
    source: FILE_SOURCE,
    scrapedAt: scrapedAt.toISOString(),
    scraperVersion: SCRAPER_VERSION,
    products,
  };
}

function isRipleyUrl(value, { images = false } = {}) {
  if (typeof value !== "string" || value.length > 2048) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  if (/(^|\.)ripley\.cl$/.test(url.hostname)) return true;
  // CDN de imágenes de Ripley: el host es compartido, la carpeta no.
  return images && url.hostname === "ripley.scene7.com";
}

// PostgreSQL rechaza el carácter nulo y los sustitutos sueltos: una sola fila
// así haría fallar la carga completa.
const isStorable = (value, max) => typeof value === "string" && value.length <= max && !value.includes("\0") && value.isWellFormed();
const isText = (value, max) => isStorable(value, max) && value.trim().length > 0;
const isOptionalText = (value, max) => value == null || isStorable(value, max);
const isPrice = (value) => Number.isSafeInteger(value) && value >= MIN_PRICE && value <= MAX_PRICE;

// Motivo por el que una fila no se puede guardar, o null si está bien.
function rowError(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return "La fila no es un producto.";
  if (row.source !== PRODUCT_SOURCE) return "La tienda no es Ripley.";
  if (typeof row.sku !== "string" || !/^[A-Z0-9_-]{1,40}$/.test(row.sku)) return "SKU inválido.";
  if (!isText(row.name, 255)) return "Nombre inválido.";
  if (!isOptionalText(row.brand, 255)) return "Marca inválida.";
  if (!isOptionalText(row.presentation, 255)) return "Presentación inválida.";
  if (!isOptionalText(row.description, 20000)) return "Descripción inválida.";
  if (row.currency !== "CLP") return "La moneda no es CLP.";
  if (typeof row.available !== "boolean") return "El stock debe ser verdadero o falso.";
  if (row.price == null ? row.available : !isPrice(row.price)) {
    return "Precio fuera de rango (entre $1.000 y $3.000.000).";
  }
  if (!isRipleyUrl(row.url)) return "El enlace no es de ripley.cl.";
  if (row.imageUrl != null && !isRipleyUrl(row.imageUrl, { images: true })) return "La imagen no es de Ripley.";
  if (row.raw != null && (typeof row.raw !== "object" || Array.isArray(row.raw))) return "Datos adicionales inválidos.";
  if (row.raw?.mockPrice) return "El precio es de prueba.";
  return null;
}

// Sólo pasan los campos que usa la ruta de escritura.
function cleanRow(row) {
  const reference = (value) => (isPrice(value) ? value : null);
  return {
    source: PRODUCT_SOURCE,
    sku: row.sku,
    brand: row.brand?.trim() || null,
    name: row.name.trim(),
    price: row.price ?? null,
    currency: "CLP",
    presentation: row.presentation || null,
    imageUrl: row.imageUrl || null,
    available: row.available,
    url: row.url,
    description: row.description || null,
    raw: { normalPrice: reference(row.raw?.normalPrice), internetPrice: reference(row.raw?.internetPrice) },
  };
}

function fail(message) {
  return Object.assign(new Error(message), { status: 400 });
}

/**
 * Valida el archivo completo. Lanza un error 400 si el archivo no sirve; las
 * filas malas se devuelven aparte y no se guardan.
 */
function validateImportFile(file, now = Date.now()) {
  if (!file || typeof file !== "object" || Array.isArray(file)) throw fail("El archivo no tiene el formato esperado.");
  if (file.schemaVersion !== SCHEMA_VERSION) throw fail(`Versión de archivo no soportada (se espera ${SCHEMA_VERSION}).`);
  if (file.source !== FILE_SOURCE) throw fail("El archivo no es de Ripley.");
  if (!isText(file.scraperVersion, 40)) throw fail("Falta la versión del scraper.");
  const scrapedAt = typeof file.scrapedAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(file.scrapedAt)
    ? Date.parse(file.scrapedAt) : NaN;
  if (!Number.isFinite(scrapedAt)) throw fail("La fecha del archivo es inválida.");
  if (scrapedAt > now + CLOCK_SKEW_MS) throw fail("La fecha del archivo está en el futuro. Revisa el reloj del PC.");
  if (now - scrapedAt > MAX_AGE_MS) throw fail("El archivo tiene más de 48 horas. Genera uno nuevo.");
  if (!Array.isArray(file.products) || !file.products.length) throw fail("El archivo no trae productos.");
  if (file.products.length > MAX_PRODUCTS) throw fail(`El archivo supera los ${MAX_PRODUCTS} productos.`);

  const products = [];
  const invalid = [];
  const seen = new Set();
  file.products.forEach((row, index) => {
    const reason = rowError(row) || (seen.has(row.sku) ? "SKU repetido en el archivo." : null);
    if (reason) {
      invalid.push({
        row: index + 1,
        sku: typeof row?.sku === "string" ? row.sku.slice(0, 40) : null,
        name: typeof row?.name === "string" ? row.name.slice(0, 120) : null,
        reason,
      });
      return;
    }
    seen.add(row.sku);
    products.push(cleanRow(row));
  });
  return { scrapedAt: new Date(scrapedAt).toISOString(), scraperVersion: file.scraperVersion, products, invalid };
}

module.exports = { buildImportFile, validateImportFile, PRODUCT_SOURCE };

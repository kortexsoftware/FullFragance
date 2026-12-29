"use strict";

const { randomUUID } = require("crypto");
const { query } = require("../data/pgDatabase");
const { listCatalogProducts, readCatalogSingles } = require("../data/catalogDatabase");
const { loadCatalogRows, CATALOG_SOURCES } = require("../models/catalogRepository");
const { splitStoreProducts, mergeRows } = require("../models/catalogPrune");
const { importCatalogProducts, withoutSingleStore } = require("./catalogSyncJob");
const { validateImportFile, PRODUCT_SOURCE } = require("./ripleyImportFile");

const MAX_REMOVED_RATIO = 0.3;
const EXAMPLES = 5;

const example = ({ sku, brand, name, price }) => ({ sku, brand: brand || null, name, price: price ?? null });

/** Compara el archivo con lo guardado. Sólo lee. */
async function previewImport(file) {
  const { scrapedAt, scraperVersion, products, invalid } = validateImportFile(file);
  if (!products.length) {
    throw Object.assign(new Error(`Ningún producto del archivo es válido. Primer problema: ${invalid[0].reason}`), { status: 400 });
  }
  const others = CATALOG_SOURCES.filter((source) => source !== PRODUCT_SOURCE);
  // Lo guardado de Ripley se lee directo de la base, sin la caché del catálogo:
  // de esto depende el resguardo del 30 %.
  const [current, stored, singles, { keep }] = await Promise.all([
    listCatalogProducts(PRODUCT_SOURCE),
    loadCatalogRows(others),
    readCatalogSingles(),
    withoutSingleStore(PRODUCT_SOURCE, products),
  ]);
  const { singles: unmatched } = await splitStoreProducts(PRODUCT_SOURCE, products, mergeRows(stored, singles), 2);

  const currentSkus = new Set(current.map((product) => product.sku));
  const nextSkus = new Set(keep.map((product) => product.sku));
  const added = keep.filter((product) => !currentSkus.has(product.sku));
  const updated = keep.filter((product) => currentSkus.has(product.sku));
  const removed = current.filter((product) => !nextSkus.has(product.sku));
  const previousPrice = new Map(current.map((product) => [product.sku, product.price]));
  const removedRatio = current.length ? removed.length / current.length : 0;

  return {
    products,
    summary: {
      scrapedAt,
      scraperVersion,
      counts: {
        total: products.length + invalid.length,
        current: current.length,
        added: added.length,
        updated: updated.length,
        removed: removed.length,
        unmatched: unmatched.length,
        invalid: invalid.length,
      },
      removedPercent: Math.round(removedRatio * 1000) / 10,
      requiresForce: removedRatio > MAX_REMOVED_RATIO,
      examples: {
        added: added.slice(0, EXAMPLES).map(example),
        // Los cambios de precio dicen más que una fila idéntica.
        updated: [...updated]
          .sort((a, b) => Number(previousPrice.get(b.sku) !== b.price) - Number(previousPrice.get(a.sku) !== a.price))
          .slice(0, EXAMPLES)
          .map((product) => ({ ...example(product), previousPrice: previousPrice.get(product.sku) ?? null })),
        removed: removed.slice(0, EXAMPLES).map(example),
        unmatched: unmatched.slice(0, EXAMPLES).map(example),
        invalid: invalid.slice(0, EXAMPLES),
      },
    },
  };
}

const CLOSE_RETRY_MS = [500, 2000];

// Motivo para la auditoría: sin direcciones, correos, claves ni los valores
// que los errores de PostgreSQL citan entre comillas.
function safeReason(error) {
  const text = String((typeof error === "string" ? error : error?.message) || "Error sin detalle")
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[url]")
    .replace(/[^\s@"']+@[^\s"']+/g, "[correo]")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "[ip]")
    .replace(/\b(password|passwd|pwd|secret|token|api[_-]?key|user|host)\s*[=:]\s*\S+/gi, "$1=[oculto]")
    .replace(/"[^"]*"/g, "[valor]");
  return text.slice(0, 300);
}

// Lo que corta la escritura (la base) también puede cortar este cierre: se
// reintenta para no dejar la carga en "started". Nunca lanza.
async function closeAudit(id, status, reason) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await query("UPDATE catalog_imports SET status = $2, error = $3, finished_at = now() WHERE id = $1", [id, status, reason]);
      return;
    } catch (error) {
      if (attempt >= CLOSE_RETRY_MS.length) {
        console.error(`[catalog-import] No se pudo cerrar la auditoría ${id} (${status}):`, safeReason(error));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, CLOSE_RETRY_MS[attempt]));
    }
  }
}

/** Vuelve a validar y escribe por el mismo camino que una sincronización. */
async function confirmImport(file, { hash, force, user }) {
  const { products, summary } = await previewImport(file);
  if (summary.requiresForce && !force) {
    throw Object.assign(
      new Error(`Este archivo quitaría ${summary.counts.removed} de ${summary.counts.current} productos de Ripley (${summary.removedPercent} %). Marca «forzar» para continuar.`),
      { status: 409, requiresForce: true }
    );
  }

  // La auditoría se abre antes de escribir: sin registro no hay cambios.
  const id = randomUUID();
  const forced = summary.requiresForce;
  await query(
    `INSERT INTO catalog_imports (id, source, user_id, user_email, file_hash, scraped_at, forced, counts, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'started')`,
    [id, PRODUCT_SOURCE, String(user.id), user.email, hash, summary.scrapedAt, forced, JSON.stringify(summary.counts)]
  );

  let job;
  let status = "failed";
  let reason = null;
  try {
    job = await importCatalogProducts(PRODUCT_SOURCE, products);
    if (job.status === "completed") status = "completed";
    else {
      if (job.saved) status = "saved_with_warning";
      reason = safeReason(job.error);
    }
  } catch (error) {
    reason = safeReason(error);
    throw error;
  } finally {
    console.info("[catalog-import]", JSON.stringify({ id, source: PRODUCT_SOURCE, userId: user.id, hash, forced, counts: summary.counts, status }));
    await closeAudit(id, status, reason);
  }

  if (!job.saved) return { ok: false, error: `No se guardó nada: ${reason}` };
  return {
    ok: true,
    importId: id,
    hash,
    forced,
    summary,
    warning: reason ? `El catálogo se guardó, pero falló un paso posterior: ${reason}` : null,
  };
}

module.exports = { previewImport, confirmImport };

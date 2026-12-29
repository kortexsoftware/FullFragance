const { randomUUID } = require("node:crypto");
const { query } = require("../data/pgDatabase");
const seed = require("../data/affiliates/mercado-libre.json");
const PREFIX = "meli_affiliate:";

// Una clave por enlace: actualizaciones concurrentes de distintos enlaces no
// se pisan. Reutiliza app_metadata y su respaldo local; no requiere migración.
async function list() {
  const { rows } = await query("SELECT key, value FROM app_metadata WHERE starts_with(key, $1)", [PREFIX]);
  const entries = new Map(seed.map(entry => [entry.id, { ...entry }]));
  for (const row of rows) {
    const entry = JSON.parse(row.value);
    entries.set(entry.id, entry);
  }
  return [...entries.values()];
}

async function save(entry, { previousProductId } = {}) {
  const saved = { ...entry, id: entry.id || randomUUID() };
  await query("INSERT INTO app_metadata (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [PREFIX + saved.id, JSON.stringify(saved)]);
  require("./priceCaches").invalidatePriceCaches();
  void require("../services/frontendRevalidation").revalidateFrontend([
    "home", ...[saved.productId, previousProductId].filter(Boolean).map(id => `perfume:${id}`),
  ]);
  return saved;
}

async function forProduct(product) {
  const ids = new Set([product.id, ...(product.aliases || [])]);
  return (await list()).filter(entry => entry.active && entry.productId && ids.has(entry.productId));
}

// Enlaces vigentes agrupados por perfume, para listados. Se guardan unos minutos
// y se renuevan al editar un enlace: ni la ruleta ni el filtro consultan la base
// en cada visita.
function activeByProduct() {
  return require("./priceCaches").affiliateCache.getOrLoad("active", async () => {
    const byProduct = new Map();
    for (const entry of await list()) {
      if (!entry.active || !entry.productId) continue;
      byProduct.set(entry.productId, [...(byProduct.get(entry.productId) || []), entry]);
    }
    return byProduct;
  });
}

module.exports = { list, save, forProduct, activeByProduct };

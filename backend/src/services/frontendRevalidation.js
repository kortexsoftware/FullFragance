const env = require("../config/env");

let warnedMissing = false;
function configured() {
  if (env.frontendRevalidateUrl && env.revalidateSecret) return true;
  if (!warnedMissing) {
    warnedMissing = true;
    console.warn("[frontend-revalidate] Sin FRONTEND_REVALIDATE_URL o REVALIDATE_SECRET; no se enviarán avisos.");
  }
  return false;
}

async function revalidateFrontend(tags) {
  if (!configured()) return;
  const unique = [...new Set(tags.filter(tag => typeof tag === "string" && tag.length <= 256 &&
    (["home", "catalog", "reviews"].includes(tag) || tag.startsWith("perfume:") && tag.length > 8)))];
  // Small batches also fit frontend limits for large scraper runs.
  for (let offset = 0; offset < unique.length; offset += 64) {
    try {
      const response = await fetch(env.frontendRevalidateUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-revalidate-secret": env.revalidateSecret },
        body: JSON.stringify({ tags: unique.slice(offset, offset + 64) }),
        signal: AbortSignal.timeout(1500),
        redirect: "error",
      });
      if (!response.ok) console.warn(`[frontend-revalidate] Aviso rechazado (HTTP ${response.status}).`);
      await response.body?.cancel();
    } catch {
      // Never log the URL, secret, response body or transport error details.
      console.warn("[frontend-revalidate] No se pudo entregar el aviso dentro del plazo.");
    }
  }
}

function productTags(products = []) {
  return products.flatMap(product => [product.id, ...(product.aliases || [])])
    .filter(id => typeof id === "string" && id).map(id => `perfume:${id}`);
}

async function revalidateCatalog(source, changedProducts, previousProducts) {
  // Do not rebuild the catalog at all when the integration is disabled.
  if (!configured()) return;
  const rawTags = changedProducts.filter(product => product.sku != null).map(product =>
    `perfume:${source.replace(/-cl$/, "")}-${String(product.sku).toLowerCase()}`);
  try {
    const products = await require("../models/catalogRepository").getProducts();
    const affected = products.filter(product => product.source === source || product.offers?.some(offer => offer.source === source));
    await revalidateFrontend(["home", "catalog", ...productTags(previousProducts), ...productTags(affected), ...rawTags]);
  } catch {
    console.warn("[frontend-revalidate] No se pudieron resolver los perfumes; se avisará del catálogo.");
    await revalidateFrontend(["home", "catalog", ...productTags(previousProducts), ...rawTags]);
  }
}

module.exports = { revalidateFrontend, revalidateCatalog };

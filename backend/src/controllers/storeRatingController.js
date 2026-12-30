const { createHash } = require("node:crypto");
const storeRatingRepository = require("../models/storeRatingRepository");
const { SOURCE_STORES } = require("../models/storeNames");
const { jwtSecret } = require("../config/env");
const { createTtlCache } = require("../utils/ttlCache");

const publicRatingsCache = createTtlCache({ ttlMs: 60000, maxEntries: 1 });
const VALID_STORES = new Set(Object.keys(SOURCE_STORES));

// Clave anónima y estable por visitante: no se guarda la IP ni el User-Agent,
// sólo un hash con el secreto del servidor. Permite cambiar o retirar el voto.
function voterKeyFor(req) {
  return createHash("sha256")
    .update(`${req.ip || "unknown"}|${String(req.get("user-agent") || "").slice(0, 200)}|${jwtSecret}`)
    .digest("hex");
}

function parseStoreId(value) {
  const storeId = String(value ?? "").trim().toLowerCase();
  return VALID_STORES.has(storeId) ? storeId : null;
}

function parseScore(value) {
  const score = Number(value);
  return Number.isInteger(score) && score >= 1 && score <= 5 ? score : null;
}

async function listPublic(_req, res, next) {
  try {
    const ratings = await publicRatingsCache.getOrLoad("public", () => storeRatingRepository.listRatings());
    res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=60");
    res.json({ ratings });
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    // Campo trampa invisible para personas: los bots lo rellenan y se ignora.
    if (String(req.body?.website ?? "").trim()) {
      return res.status(201).json({ rating: { storeId: "", average: null, count: 0 } });
    }
    const storeId = parseStoreId(req.body?.storeId);
    const score = parseScore(req.body?.score);
    if (!storeId) return res.status(400).json({ error: "Tienda no válida." });
    if (!score) return res.status(400).json({ error: "Elige entre 1 y 5 estrellas." });

    const rating = await storeRatingRepository.upsertRating({ storeId, voterKey: voterKeyFor(req), score });
    publicRatingsCache.clear();
    res.status(201).json({ rating });
  } catch (err) {
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    const storeId = parseStoreId(req.params.storeId);
    if (!storeId) return res.status(400).json({ error: "Tienda no válida." });
    const rating = await storeRatingRepository.removeRating({ storeId, voterKey: voterKeyFor(req) });
    publicRatingsCache.clear();
    res.json({ rating });
  } catch (err) {
    next(err);
  }
}

module.exports = { listPublic, create, remove, voterKeyFor, parseStoreId, parseScore };

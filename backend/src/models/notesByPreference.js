const catalogRepository = require("./catalogRepository");
const { isComparable } = require("./comparable");

const MAX_NOTES = 5;
const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 24;
const VALID_NOTE_ID = /^n\d{1,3}$/;
const GENDERS = new Set(["Masculino", "Femenino", "Unisex"]);

function parseNoteIds(raw) {
  const parts = Array.isArray(raw) ? raw : String(raw ?? "").split(",");
  const seen = new Set();
  for (const part of parts) {
    const id = String(part ?? "").trim().toLowerCase();
    if (!VALID_NOTE_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    if (seen.size === MAX_NOTES) break;
  }
  return [...seen];
}

function parseGender(raw) {
  const value = String(raw ?? "").trim();
  return GENDERS.has(value) ? value : "";
}

function parseLimit(raw) {
  const value = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(value)) return DEFAULT_LIMIT;
  return Math.min(Math.max(value, 1), MAX_LIMIT);
}

function scoreProduct(product, selectedIds) {
  const notes = Array.isArray(product.notes) ? product.notes : [];
  const matched = selectedIds.filter(id => notes.includes(id));
  if (!matched.length) return null;
  const overlap = matched.length / selectedIds.length;
  const coverage = matched.length / Math.max(notes.length, selectedIds.length);
  // Una nota verificada por la tienda pesa un poco más que una inferida.
  const verifiedBoost = product.notesInferred === false ? 0.15 : 0;
  return overlap * 10 + coverage * 2 + verifiedBoost;
}

function shapeProduct(product) {
  return {
    id: product.id,
    name: product.name,
    brand: product.brand,
    unit: product.unit,
    imageUrl: product.imageUrl ?? null,
    minPrice: product.basePrice > 0 ? product.basePrice : null,
    storeCount: product.matchedStores ?? 0,
    notes: product.notes ?? [],
    notesInferred: product.notesInferred !== false,
  };
}

function computeNotesRecommendations(products, notesCatalog, selectedIds, { gender = "", limit = DEFAULT_LIMIT } = {}) {
  const selectedSet = new Set(selectedIds);
  const notesById = new Map(notesCatalog.map(note => [note.id, note]));
  const selectedNotes = selectedIds.map(id => notesById.get(id)).filter(Boolean);
  const selectedOrder = new Map(selectedIds.map((id, index) => [id, index]));

  const items = [];
  for (const product of products) {
    if (!isComparable(product)) continue;
    if (gender && product.gender !== gender) continue;
    if (!product.offers?.some(offer => Number(offer.price) > 0 && offer.available !== false && !offer.priceIsMock)) continue;
    const score = scoreProduct(product, selectedIds);
    if (score === null) continue;
    const matchedNotes = (product.notes || [])
      .filter(id => selectedSet.has(id))
      .map(id => notesCatalog.find(note => note.id === id))
      .filter(Boolean)
      .sort((a, b) => (selectedOrder.get(a.id) ?? 99) - (selectedOrder.get(b.id) ?? 99));
    items.push({
      product: shapeProduct(product),
      score: Math.round(score * 100) / 100,
      matchedNotes,
      reason: matchedNotes.length
        ? `Coincide con ${matchedNotes.map(note => note.name).join(", ")}.`
        : "Coincide con tus notas seleccionadas.",
    });
  }

  items.sort((first, second) =>
    second.score - first.score
    || second.matchedNotes.length - first.matchedNotes.length
    || (first.product.minPrice ?? Number.MAX_SAFE_INTEGER) - (second.product.minPrice ?? Number.MAX_SAFE_INTEGER)
    || second.product.storeCount - first.product.storeCount
    || String(first.product.name).localeCompare(String(second.product.name), "es")
  );

  return { selectedNotes, total: items.length, items: items.slice(0, limit) };
}

async function getRecommendationsByNotes(rawIds, options = {}) {
  const selectedIds = parseNoteIds(rawIds);
  const gender = parseGender(options.gender);
  const limit = parseLimit(options.limit);
  if (!selectedIds.length) {
    return { ids: [], selectedNotes: [], total: 0, items: [], gender, limit };
  }
  const [products, notesCatalog] = await Promise.all([
    catalogRepository.getProducts(),
    catalogRepository.getOlfactoryNotes(),
  ]);
  const result = computeNotesRecommendations(products, notesCatalog, selectedIds, { gender, limit });
  return { ids: selectedIds, gender, limit, ...result };
}

module.exports = {
  computeNotesRecommendations,
  getRecommendationsByNotes,
  parseGender,
  parseLimit,
  parseNoteIds,
  MAX_NOTES,
  MAX_LIMIT,
};

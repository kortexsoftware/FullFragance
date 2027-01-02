const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const catalogRepository = require("../src/models/catalogRepository");
const {
  computeNotesRecommendations, getRecommendationsByNotes, parseGender, parseLimit, parseNoteIds, MAX_LIMIT, MAX_NOTES,
} = require("../src/models/notesByPreference");

const NOTES = [
  { id: "n1", name: "Bergamota", family: "Cítricos" },
  { id: "n5", name: "Jazmín", family: "Florales" },
  { id: "n11", name: "Vainilla", family: "Gourmand" },
  { id: "n14", name: "Ámbar", family: "Orientales" },
];

const offer = { price: 50000, available: true, source: "paris-cl", sku: "1" };
const product = (overrides) => ({
  id: "p1", name: "Perfume 1", brand: "Marca", unit: "100 ml", imageUrl: null,
  basePrice: 50000, matchedStores: 2, gender: "Femenino", notes: ["n11", "n5"], notesInferred: false,
  offers: [offer], ...overrides,
});

const PRODUCTS = [
  product({ id: "vainilla-jazmin", name: "Dulce Flor", notes: ["n11", "n5"], basePrice: 40000 }),
  product({ id: "solo-vainilla", name: "Vainilla Pura", notes: ["n11", "n14"], basePrice: 30000, matchedStores: 3 }),
  product({ id: "otra-nota", name: "Cítrico", notes: ["n1"], basePrice: 20000 }),
  product({ id: "sin-stock", name: "Agotado", notes: ["n11", "n5"], offers: [{ ...offer, available: false }] }),
  product({ id: "no-comparable", name: "Una tienda", notes: ["n11", "n5"], matchedStores: 1 }),
  product({ id: "masculino", name: "Madera", gender: "Masculino", notes: ["n11", "n5"], basePrice: 35000 }),
];

test("parsea ids de notas, género y límite sin aceptar basura", () => {
  assert.deepEqual(parseNoteIds("n11, n5, n11, ../x, n9999"), ["n11", "n5"]);
  assert.deepEqual(parseNoteIds(["N5", "n1"]), ["n5", "n1"]);
  assert.equal(parseNoteIds(Array.from({ length: 20 }, (_, i) => `n${i + 1}`).join(",")).length, MAX_NOTES);
  assert.equal(parseGender("Femenino"), "Femenino");
  assert.equal(parseGender("foo"), "");
  assert.equal(parseLimit("500"), MAX_LIMIT);
  assert.equal(parseLimit("0"), 1);
  assert.equal(parseLimit("x"), 12);
});

test("prioriza perfumes que coinciden con más notas elegidas y conserva datos reales", () => {
  const result = computeNotesRecommendations(PRODUCTS, NOTES, ["n11", "n5"], { gender: "Femenino", limit: 10 });
  assert.deepEqual(result.selectedNotes.map(note => note.name), ["Vainilla", "Jazmín"]);
  assert.deepEqual(result.items.map(item => item.product.id), ["vainilla-jazmin", "solo-vainilla"]);
  assert.equal(result.total, 2);
  assert.deepEqual(result.items[0].matchedNotes.map(note => note.id), ["n11", "n5"]);
  assert.equal(result.items[0].product.minPrice, 40000);
  assert.match(result.items[0].reason, /Vainilla/);
  assert.ok(result.items[0].score > result.items[1].score);
});

test("sin coincidencias o sin ids devuelve una respuesta vacía sin inventar", () => {
  const empty = computeNotesRecommendations(PRODUCTS, NOTES, ["n14"], { gender: "Femenino" });
  assert.equal(empty.total, 1);
  assert.equal(empty.items[0].product.id, "solo-vainilla");
  const none = computeNotesRecommendations(PRODUCTS, NOTES, [], { gender: "Femenino" });
  assert.deepEqual(none, { selectedNotes: [], total: 0, items: [] });
});

test("getRecommendationsByNotes carga catálogo y respeta filtros", async () => {
  const originalProducts = catalogRepository.getProducts;
  const originalNotes = catalogRepository.getOlfactoryNotes;
  catalogRepository.getProducts = async () => PRODUCTS;
  catalogRepository.getOlfactoryNotes = async () => NOTES;
  try {
    const result = await getRecommendationsByNotes("n11,n5", { gender: "Femenino", limit: 1 });
    assert.deepEqual(result.ids, ["n11", "n5"]);
    assert.equal(result.total, 2);
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].product.id, "vainilla-jazmin");
    assert.deepEqual(await getRecommendationsByNotes("", {}), { ids: [], selectedNotes: [], total: 0, items: [], gender: "", limit: 12 });
  } finally {
    catalogRepository.getProducts = originalProducts;
    catalogRepository.getOlfactoryNotes = originalNotes;
  }
});

test("expone GET /api/catalog/by-notes como endpoint público y cacheable", async () => {
  const originalProducts = catalogRepository.getProducts;
  const originalNotes = catalogRepository.getOlfactoryNotes;
  catalogRepository.getProducts = async () => PRODUCTS;
  catalogRepository.getOlfactoryNotes = async () => NOTES;
  const app = require("../src/app");
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/catalog/by-notes`;
    const response = await fetch(`${base}?notes=n11,n5&gender=Femenino&limit=2`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /public/);
    const data = await response.json();
    assert.deepEqual(data.selectedNotes.map(note => note.id), ["n11", "n5"]);
    assert.equal(data.items[0].product.id, "vainilla-jazmin");

    const empty = await (await fetch(`${base}?notes=../bad`)).json();
    assert.deepEqual(empty.ids, []);
    assert.deepEqual(empty.items, []);
  } finally {
    catalogRepository.getProducts = originalProducts;
    catalogRepository.getOlfactoryNotes = originalNotes;
    await new Promise(resolve => server.close(resolve));
  }
});

/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-source.cjs");
const source = file => path.resolve(__dirname, "../src", file);

const { RATEABLE_STORES, VOTE_STORAGE_KEY, averageLabel, readLocalVotes, saveLocalVote, removeLocalVote } =
  load(source("features/store-ratings/domain/ratings.ts"));
const { StoreRatings } = load(source("features/store-ratings/components/StoreRatings.tsx"));
const { isPublicGet, publicCacheTags } = load(source("shared/api/cachePolicy.ts"));

function memoryStorage() {
  const data = new Map();
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key),
  };
}

test("lista todas las tiendas del catalogo y formatea el promedio", () => {
  assert.equal(RATEABLE_STORES.length, 14);
  assert.ok(RATEABLE_STORES.some(store => store.id === "falabella-cl" && store.name === "Falabella"));
  assert.equal(averageLabel(undefined), "Sin votos todavía");
  assert.equal(averageLabel({ storeId: "ripley-cl", average: null, count: 0 }), "Sin votos todavía");
  assert.equal(averageLabel({ storeId: "ripley-cl", average: 4.5, count: 2 }), "4,5 / 5 · 2 votos");
  assert.equal(averageLabel({ storeId: "ripley-cl", average: 5, count: 1 }), "5,0 / 5 · 1 voto");
});

test("recuerda el voto propio y descarta valores corruptos o fuera de rango", () => {
  const storage = memoryStorage();
  assert.deepEqual(readLocalVotes(storage), {});
  saveLocalVote(storage, "paris-cl", 4);
  assert.deepEqual(readLocalVotes(storage), { "paris-cl": 4 });
  storage.setItem(VOTE_STORAGE_KEY, JSON.stringify({ "paris-cl": 9, "ripley-cl": 3, "abc-cl": "hola" }));
  assert.deepEqual(readLocalVotes(storage), { "ripley-cl": 3 });
  removeLocalVote(storage, "ripley-cl");
  assert.deepEqual(readLocalVotes(storage), {});
});

test("la ruta de calificaciones es publica y cacheable por el proxy", () => {
  assert.equal(isPublicGet("/store-ratings"), true);
  assert.deepEqual(publicCacheTags("/store-ratings"), ["home"]);
});

test("el cliente llama a los tres endpoints de calificaciones", async t => {
  const calls = [];
  t.mock.method(global, "fetch", async (url, init) => {
    calls.push({ url, method: init.method, body: init.body, next: init.next });
    return Response.json({ ratings: [{ storeId: "paris-cl", average: 4, count: 1 }], rating: { storeId: "paris-cl", average: 4, count: 1 } });
  });
  const { api } = load(source("shared/api/client.ts"));
  assert.deepEqual(await api.storeRatings(), [{ storeId: "paris-cl", average: 4, count: 1 }]);
  assert.match(calls[0].url, /\/store-ratings$/);
  assert.deepEqual(calls[0].next, { revalidate: 60, tags: ["home"] });

  await api.rateStore("paris-cl", 4);
  assert.equal(calls[1].method, "POST");
  assert.deepEqual(JSON.parse(calls[1].body), { storeId: "paris-cl", score: 4, website: "" });

  await api.removeStoreRating("paris-cl");
  assert.equal(calls[2].method, "DELETE");
  assert.match(calls[2].url, /\/store-ratings\/paris-cl$/);
});

test("muestra estrellas interactivas y el promedio de cada tienda", () => {
  const html = renderToStaticMarkup(React.createElement(StoreRatings, {
    initialRatings: [{ storeId: "falabella-cl", average: 4.5, count: 2 }],
  }));
  assert.match(html, /Calificar Falabella/);
  assert.match(html, /Falabella: 5 de 5 estrellas \(Excelente\)/);
  assert.match(html, /4,5 \/ 5 · 2 votos/);
  assert.match(html, /href="\/dashboard\?store=Falabella"/);
  assert.match(html, /name="website"/);
});

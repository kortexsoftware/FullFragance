const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

// Base de datos simulada: reproduce sólo las consultas de calificaciones.
const db = require("../src/data/pgDatabase");
const votes = new Map();

function aggregate(rows) {
  if (!rows.length) return { average: null, count: 0 };
  const average = Math.round((rows.reduce((sum, row) => sum + row.score, 0) / rows.length) * 10) / 10;
  return { average, count: rows.length };
}

db.query = async (sql, values = []) => {
  if (sql.startsWith("INSERT INTO store_ratings")) {
    const [storeId, voterKey, score] = values;
    votes.set(`${storeId}|${voterKey}`, { store_id: storeId, voter_key: voterKey, score });
    return { rows: [], rowCount: 1 };
  }
  if (sql.startsWith("DELETE FROM store_ratings")) {
    const deleted = votes.delete(`${values[0]}|${values[1]}`);
    return { rows: [], rowCount: deleted ? 1 : 0 };
  }
  if (sql.includes("FROM store_ratings")) {
    const all = [...votes.values()];
    const rows = values.length ? all.filter(row => row.store_id === values[0]) : all;
    const byStore = new Map();
    for (const row of rows) byStore.set(row.store_id, [...(byStore.get(row.store_id) ?? []), row]);
    return {
      rows: [...byStore.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([storeId, items]) => ({
        store_id: storeId, ...aggregate(items),
      })),
      rowCount: rows.length,
    };
  }
  return { rows: [], rowCount: 0 };
};

const app = require("../src/app");

async function withServer(fn) {
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/store-ratings`;
  try {
    await fn(base);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

const post = (url, body, userAgent) => fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(userAgent ? { "User-Agent": userAgent } : {}) },
  body: JSON.stringify(body),
});

test("cualquiera puede calificar una tienda, cambiar su voto y retirarlo", async () => {
  votes.clear();
  await withServer(async base => {
    assert.deepEqual((await (await fetch(base)).json()).ratings, []);

    const first = await post(base, { storeId: "falabella-cl", score: 4 });
    assert.equal(first.status, 201);
    assert.deepEqual((await first.json()).rating, { storeId: "falabella-cl", average: 4, count: 1 });

    const changed = await post(base, { storeId: "falabella-cl", score: 2 });
    assert.equal(changed.status, 201);
    assert.deepEqual((await changed.json()).rating, { storeId: "falabella-cl", average: 2, count: 1 });
    assert.equal(votes.size, 1);

    const removed = await fetch(`${base}/falabella-cl`, { method: "DELETE" });
    assert.equal(removed.status, 200);
    assert.deepEqual((await removed.json()).rating, { storeId: "falabella-cl", average: null, count: 0 });
    assert.equal(votes.size, 0);
  });
});

test("promedia los votos de distintas personas y redondea a una decimal", async () => {
  votes.clear();
  await withServer(async base => {
    await post(base, { storeId: "ripley-cl", score: 5 }, "Visitante A");
    await post(base, { storeId: "ripley-cl", score: 4 }, "Visitante B");
    await post(base, { storeId: "ripley-cl", score: 3 }, "Visitante C");

    const { ratings } = await (await fetch(base)).json();
    assert.deepEqual(ratings, [{ storeId: "ripley-cl", average: 4, count: 3 }]);
  });
});

test("rechaza tiendas desconocidas, notas fuera de 1 a 5 y bots del campo trampa", async () => {
  votes.clear();
  await withServer(async base => {
    assert.equal((await post(base, { storeId: "tienda-inventada", score: 5 })).status, 400);
    assert.equal((await post(base, { storeId: "paris-cl", score: 0 })).status, 400);
    assert.equal((await post(base, { storeId: "paris-cl", score: 6 })).status, 400);
    assert.equal((await post(base, { storeId: "paris-cl", score: 3.5 })).status, 400);
    assert.equal((await post(base, { storeId: "paris-cl", score: "hola" })).status, 400);
    const bot = await post(base, { storeId: "paris-cl", score: 5, website: "http://spam.test" });
    assert.equal(bot.status, 201);
    assert.equal(votes.size, 0);
  });
});

/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const load = require("./load-source.cjs");
const source = file => path.resolve(__dirname, "../src", file);

const {
  cleanGiftIds, giftListPreview, MAX_GIFT_IDS,
} = load(source("features/gift-lists/domain/giftLists.ts"));
const { GET } = load(source("app/api/og/lista/route.tsx"));
const { generateMetadata } = load(source("app/listas/page.tsx"));

const RESULT = {
  ids: ["sauvage", "avadon"],
  items: [
    { id: "sauvage", brand: "Dior", name: "Sauvage EDT", minPrice: 80000 },
    { id: "avadon", brand: "Lattafa", name: "Adonis EDP", minPrice: 65000 },
  ],
  summary: { count: 2, pricedCount: 2, cheapestTotal: 145000, bestSingleStore: null, savingsPct: null },
};

function mockGiftList(t, response) {
  const calls = [];
  const real = global.fetch;
  t.mock.method(global, "fetch", async (url, init) => {
    if (String(url).includes("/catalog/gift-list")) {
      calls.push(String(url));
      return typeof response === "function" ? response() : Response.json(response);
    }
    // @vercel/og carga su WASM con fetch: no interceptarlo.
    return real(url, init);
  });
  return calls;
}

async function pngSize(response) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^image\/png/);
  assert.equal(response.headers.get("cache-control"), "public, max-age=300, s-maxage=300, stale-while-revalidate=600");
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.subarray(1, 4).toString(), "PNG");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), bytes: bytes.length };
}

test("el preview usa nombre, cantidad y total real sin inventar precios", () => {
  const full = giftListPreview(["sauvage", "avadon", "../x"], "Regalo para mamá", "¡Ojalá te guste!", RESULT.summary);
  assert.equal(full.title, "Regalo para mamá | FullFragance");
  assert.equal(full.description, "Mira 2 perfumes de mi lista \"Regalo para mamá\" en FullFragance. Desde $145.000 en total. ¡Ojalá te guste! Compara precios y tiendas.");
  assert.match(full.ogImage, /^\/api\/og\/lista\?ids=sauvage%2Cavadon&nombre=Regalo\+para\+mam%C3%A1/);

  const partial = giftListPreview(["sauvage"], "", "", { ...RESULT.summary, count: 2, pricedCount: 1 });
  assert.equal(partial.title, "Lista de regalos | FullFragance");
  assert.doesNotMatch(partial.description, /Desde|\$/);
  assert.equal(partial.ogImage, "/api/og/lista?ids=sauvage");

  assert.deepEqual(cleanGiftIds(["x".repeat(200)]), []);
  assert.equal(cleanGiftIds(Array.from({ length: 60 }, (_, i) => `p${i}`)).length, MAX_GIFT_IDS);
});

test("la imagen Open Graph genera un PNG 1200x630 desde el resumen público", async t => {
  const calls = mockGiftList(t, RESULT);
  const response = await GET(new Request("https://fullfragance.cl/api/og/lista?ids=sauvage,avadon&nombre=Regalo%20para%20mam%C3%A1"));
  const size = await pngSize(response);
  assert.equal(size.width, 1200);
  assert.equal(size.height, 630);
  assert.ok(size.bytes > 10000);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /\/catalog\/gift-list\?ids=sauvage,avadon$/);
});

test("sin ids válidos no consulta el backend y devuelve una imagen neutra", async t => {
  const calls = mockGiftList(t, RESULT);
  const response = await GET(new Request("https://fullfragance.cl/api/og/lista?ids=..%2Fsecreto"));
  const size = await pngSize(response);
  assert.equal(size.width, 1200);
  assert.equal(calls.length, 0);
});

test("si el backend no responde, la imagen se genera sin mostrar un total inventado", async t => {
  const calls = mockGiftList(t, () => { throw new Error("sin backend"); });
  const preview = giftListPreview(["sauvage"], "Regalo", "", null);
  assert.doesNotMatch(preview.description, /Desde|\$/);
  const size = await pngSize(await GET(new Request("https://fullfragance.cl/api/og/lista?ids=sauvage&nombre=Regalo")));
  assert.equal(size.width, 1200);
  assert.equal(calls.length, 1);
});

test("los metadatos de una lista compartida muestran el total real y no la indexan", async t => {
  const calls = mockGiftList(t, RESULT);
  const meta = await generateMetadata({ searchParams: Promise.resolve({
    ids: "sauvage,avadon,../secreto", nombre: "Regalo para mamá", mensaje: "¡Ojalá te guste!",
  }) });
  assert.equal(meta.title, "Regalo para mamá | FullFragance");
  assert.equal(meta.description, "Mira 2 perfumes de mi lista \"Regalo para mamá\" en FullFragance. Desde $145.000 en total. ¡Ojalá te guste! Compara precios y tiendas.");
  assert.deepEqual(meta.robots, { index: false, follow: true });
  assert.deepEqual(meta.alternates, { canonical: "/listas" });
  assert.match(meta.openGraph.images[0].url, /^\/api\/og\/lista\?ids=sauvage%2Cavadon/);
  assert.equal(meta.twitter.card, "summary_large_image");
  assert.equal(calls.length, 1);
});

test("/listas sin ids conserva los metadatos base e indexables", async t => {
  const calls = mockGiftList(t, RESULT);
  const meta = await generateMetadata({ searchParams: Promise.resolve({ add: "sauvage" }) });
  assert.equal(meta.title, "Arma una lista de regalos de perfumes | FullFragance");
  assert.equal(meta.robots, undefined);
  assert.equal(meta.openGraph, undefined);
  assert.equal(calls.length, 0);
});

test("si el backend falla, los metadatos no inventan un total", async t => {
  mockGiftList(t, () => { throw new Error("sin backend"); });
  const meta = await generateMetadata({ searchParams: Promise.resolve({ ids: "sauvage", nombre: "Regalo" }) });
  assert.equal(meta.title, "Regalo | FullFragance");
  assert.doesNotMatch(meta.description, /Desde|\$/);
  assert.deepEqual(meta.robots, { index: false, follow: true });
  assert.ok(meta.openGraph.images[0].url.startsWith("/api/og/lista?ids=sauvage"));
});

test("el generador es portátil y de sólo lectura (sin archivos locales ni escrituras)", () => {
  const code = fs.readFileSync(source("app/api/og/lista/route.tsx"), "utf8");
  assert.doesNotMatch(code, /node:fs|readFile|writeFile|POST|PUT|DELETE/);
  assert.match(code, /cleanGiftIds|cleanGiftText|giftListPreview|api\.giftList/);
});

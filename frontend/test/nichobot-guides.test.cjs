/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const load = require("./load-source.cjs");

const src = file => path.resolve(__dirname, "../src", file);
const cache = new Map();
const chat = load(src("features/assistant/domain/chat.ts"), cache);
const guides = load(src("features/assistant/domain/guides.ts"), cache);
const answers = load(src("features/assistant/domain/answers.ts"), cache);
const insight = load(src("features/catalog/domain/priceInsight.ts"), cache);
const { api, ApiError } = load(src("shared/api/client.ts"), cache);

const signal = new AbortController().signal;
const mock = (t, methods) => { for (const [name, fn] of Object.entries(methods)) t.mock.method(api, name, fn); };
const price = (storeName, value, available = true) => ({ storeId: storeName.toLowerCase(), storeName, price: value, available });
const product = (id, name, brand = "Lattafa", extra = {}) => ({ id, name, brand, unit: "", basePrice: 1, ...extra });
const item = (id, name, value, available = true) => ({ product: product(id, name), prices: [price("Silk", value, available)], minPrice: value, maxPrice: value });
const picked = (id, value, extra = {}) => ({ id, title: `Lattafa ${id}`, meta: "EDP · 100 ml", brand: "Lattafa", price: value, ...extra });
const history = amounts => amounts.map((value, i) => ({ date: `2026-12-${String(i + 1).padStart(2, "0")}`, price: value, storeId: "silk", storeName: "Silk", available: true }));
const usual = [100, 100, 100, 100, 100, 100, 100, 100, 80, 120];
const detail = (id, name, value, extra = {}) => ({ ...item(id, name, value), history: [], storeHistory: history(usual), affiliateLinks: [], ...extra });
const dupe = (id, minPrice) => ({ id, product: product(id, `${id} EDP 100 ml`, "Armaf"), minPrice, stores: 2, savings: null, sharedNotes: [], verified: false, source: "tienda" });
const link = { active: true, productId: "x", manualPrice: null };

test("regalos: cuatro pasos con botones y sin preguntar por la ocasión", () => {
  let gift = [];
  const asked = [];
  while (!guides.giftReady(gift)) {
    const step = guides.giftStep(gift);
    asked.push(step.text, ...step.options.map(option => option.label));
    gift = step.options[0].context.gift;
  }
  assert.equal(gift.length, 4);
  assert.doesNotMatch(asked.join(" "), /ocasi/i);
  assert.deepEqual(guides.giftParams([0, 1, 2, 0]), { presentation: "individual", comparison: "all", gender: "Femenino", minPrice: "30000", maxPrice: "60000", segment: "arabic" });
  assert.equal(guides.giftParams([2, 3, 3, 1]).segment, undefined);
});

test("regalos: tres con stock dentro del presupuesto, y primero los que duran", async t => {
  const asked = [];
  mock(t, { searchCatalog: async params => { asked.push(params); return { items: [
    item("edt", "Uno EDT 100 ml", 35000), item("agotado", "Dos EDP 100 ml", 35000, false), item("caro", "Tres EDP 100 ml", 90000),
    item("tester", "Tester Cuatro EDP 100 ml", 35000), item("a", "Cinco EDP 100 ml", 35000), item("a2", "Cinco EDP 50 ml", 31000),
    item("b", "Seis Extrait 100 ml", 40000), item("c", "Siete Parfum 100 ml", 50000),
  ] }; } });
  const answer = await answers.giftAnswer([0, 1, 2, 0], signal);
  assert.deepEqual(answer.cards.map(card => card.id), ["a", "b", "c"]);
  assert.equal(asked.length, 1);
  const url = new URL(answer.link.href, "https://x.cl");
  assert.equal(answer.link.label, "Ver más");
  assert.deepEqual(["gender", "minPrice", "maxPrice", "segment", "concentration"].map(key => url.searchParams.get(key)), ["Femenino", "30000", "60000", "arabic", "EDP"]);
  assert.equal((await answers.giftAnswer([0, 1, 2, 1], signal)).cards[0].id, "edt");
});

test("regalos: pide EDP aparte sólo si faltan, nunca más de dos peticiones", async t => {
  const asked = [];
  mock(t, { searchCatalog: async params => {
    asked.push(params.get("concentration"));
    return { items: params.get("concentration") ? [item("edp", "Largo EDP 100 ml", 20000)] : Array.from({ length: 24 }, (_, i) => item(`t${i}`, `Corto ${"abcdefghijklmnopqrstuvwx"[i]} EDT`, 20000)) };
  } });
  const answer = await answers.giftAnswer([1, 0, 0, 0], signal);
  assert.deepEqual(asked, [null, "EDP"]);
  assert.equal(answer.cards[0].id, "edp");
  assert.match(answer.text, /No todas son EDP/);
});

test("regalos: sin resultados lo dice y ofrece cualquier estilo", () => {
  const none = guides.giftResult([], [0, 0, 1, 1]);
  assert.equal(none.empty, true);
  assert.deepEqual(none.options[0].context.gift, [0, 0, 3, 1]);
  assert.equal(guides.giftResult([], [0, 0, 3, 1]).options, undefined);
});

test("elegir: ofrece la ficha abierta, no repite el ya elegido y conserva el flujo", () => {
  const open = picked("open", 20000);
  assert.equal(guides.pickPrompt("worth", [], open).options[0].context.picked[0].id, "open");
  assert.equal(guides.pickPrompt("worth").options, undefined);
  assert.equal(guides.pickPrompt("compare", [open], open).options, undefined);
  const suggestion = id => ({ ...product(id, `${id} EDT 60 ml`), minPrice: 9990, storeCount: 2 });
  const results = guides.pickResults("compare", [open], "yara", [suggestion("open"), suggestion("Yara")]);
  assert.deepEqual(results.options.map(option => option.label), ["Lattafa Yara · EDT · 60 ml"]);
  assert.deepEqual(results.options[0].context.picked.map(({ id }) => id), ["open", "Yara"]);
  assert.equal(guides.pickResults("worth", [], "zzz", []).empty, true);

  const turn = (topic, context) => ({ id: 1, topic, said: "", status: "done", ...context });
  assert.equal(chat.isPicking(turn("compare", { picked: [open] })), true);
  assert.equal(chat.isPicking(turn("compare", { picked: [open, open] })), false);
  assert.equal(chat.isPicking({ ...turn("worth"), status: "error" }), true);
  assert.equal(chat.isPicking(turn("offers")), false);
  assert.deepEqual(chat.chatReducer([], { type: "start", id: 1, topic: "compare", said: "x", picked: [open], query: "yara" })[0].picked, [open]);
});

test("más barato: sólo los que cuestan menos, con la diferencia y tres como máximo", async t => {
  mock(t, {
    productDupes: async () => ({ productId: "x", inspirations: [dupe("original", 90000)], alternatives: [dupe("b", 30000), dupe("a", 20000), dupe("caro", 60000)] }),
    similarProducts: async () => [item("mini", "X EDP 30 ml", 10000), item("a", "a", 20000), item("agotado", "X EDT", 5000, false), item("otro", "X EDT 50 ml", 45000)],
  });
  const answer = await answers.cheaperAnswer(picked("x", 50000), signal);
  assert.deepEqual(answer.cards.map(card => card.id), ["a", "b", "mini"]);
  assert.match(answer.cards[0].note, /30\.000 menos/);
  assert.match(answer.cards[2].meta, /Otra versión/);
});

test("más barato: si no hay, lo dice y muestra similares; sin similares lleva al catálogo", () => {
  const dupes = { productId: "x", inspirations: [], alternatives: [dupe("caro", 60000)] };
  const similar = guides.cheaperResult(picked("x", 50000), dupes, []);
  assert.match(similar.text, /No encontré uno parecido más barato/);
  assert.deepEqual([similar.cards[0].id, similar.cards[0].note], ["caro", undefined]);
  const none = guides.cheaperResult(picked("x", 50000), null, []);
  assert.equal(none.empty, true);
  assert.equal(none.link.href, "/dashboard?segment=arabic&maxPrice=50000");
});

test("más barato: usa los datos de la ficha abierta y tolera una petición caída", async t => {
  const alternatives = [dupe("a", 20000)];
  mock(t, { productDupes: async () => { throw new ApiError("caído", 500); }, similarProducts: async () => [] });
  const open = detail("x", "X EDP 100 ml", 50000, { dupes: { productId: "x", inspirations: [], alternatives } });
  assert.equal((await answers.cheaperAnswer(picked("x", 50000), signal, open)).cards[0].id, "a");
  await assert.rejects(answers.cheaperAnswer(picked("x", 50000), signal), { status: 500 });
});

test("¿conviene?: mismas palabras que la ficha, con habitual, mínimo y fecha", async t => {
  mock(t, { productPrices: async () => assert.fail("la ficha abierta ya tiene los datos") });
  const open = detail("x", "X EDP 100 ml", 115);
  const answer = await answers.worthAnswer(picked("x", 115), signal, open);
  assert.equal(answer.text, insight.verdictText(insight.priceInsight(open.prices, open.storeHistory)));
  assert.match(answer.facts[0].value, /100/);
  assert.match(answer.facts[1].value, /80, el 9 de diciembre/);
  assert.equal(answer.link.href, "/perfumes/x");
});

test("¿conviene?: sin historial, sin stock y sólo en Mercado Libre no inventa veredicto", () => {
  const worth = extra => guides.worthResult(detail("x", "X EDP", 100, extra));
  assert.match(worth({ storeHistory: [] }).text, /suficientes fechas/);
  const soldOut = { prices: [price("Silk", 100, false)] };
  assert.match(worth(soldOut).text, /sin stock en todas/);
  assert.match(worth({ ...soldOut, affiliateLinks: [link] }).text, /Mercado Libre/);
  assert.equal(worth(soldOut).facts, undefined);
});

test("comparar: dos peticiones, mismas filas y el conteo de tiendas de la ficha", async t => {
  const asked = [];
  mock(t, { productPrices: async id => { asked.push(id); return id === "a"
    ? detail("a", "Uno EDP 100 ml", 80, { product: product("a", "Uno EDP 100 ml", "Lattafa", { gender: "Femenino" }), affiliateLinks: [link] })
    : detail("b", "Dos EDT 50 ml", 120, { product: product("b", "Dos EDT 50 ml", "Dior") }); } });
  const { compare: [a, b], text } = await answers.compareAnswer([picked("a", 1), picked("b", 1)], signal);
  assert.deepEqual(asked, ["a", "b"]);
  assert.match(text, /Uno es más barato, por \$40/);
  assert.deepEqual([a.price, a.store, b.price], [80, "Silk", 120]);
  assert.deepEqual(a.rows.map(row => row.value), ["2", "EDP · 100 ml", "Mujer", "Árabe", "Buen momento"]);
  assert.deepEqual(b.rows.map(row => row.value), ["1", "EDT · 50 ml", "Sin dato", "Diseñador", "Sobre lo habitual"]);
  assert.deepEqual(a.rows.map(row => row.label), b.rows.map(row => row.label));
});

test("comparar: agotado sólo si no queda en ninguna tienda ni en Mercado Libre", () => {
  const soldOut = { prices: [price("Silk", 100, false)] };
  const { compare: [none, meli] } = guides.compareResult([detail("a", "Uno", 1, soldOut), detail("b", "Dos", 1, { ...soldOut, affiliateLinks: [link] })]);
  assert.deepEqual([none.soldOut, none.price], [true, null]);
  assert.deepEqual([meli.soldOut, meli.store], [false, "Mercado Libre"]);
});

test("el menú agrupa todos los temas y un flujo terminado no se sugiere a sí mismo", () => {
  for (const topic of [...chat.WELCOME_CHIPS, ...chat.GUIDE_CHIPS]) assert.ok(chat.CHIP_LABELS[topic]);
  const done = topic => ({ id: 1, topic, said: "", status: "done", picked: [picked("a", 1), picked("b", 1)], answer: { text: "" } });
  for (const topic of ["cheaper", "worth", "compare"]) assert.ok(!chat.followUps(done(topic)).includes(topic));
  assert.deepEqual(chat.followUps({ ...done("worth"), picked: [] }), ["ask"]);
});

test("comparar: sin stock en tiendas usa el precio manual de Mercado Libre, sin ganarle a una tienda", () => {
  const meli = manualPrice => ({ affiliateLinks: [{ ...link, manualPrice }, link] });
  const onlyMeli = detail("a", "Uno", 1, { prices: [], storeHistory: [], ...meli(30000) });
  const { compare: [a, b], text } = guides.compareResult([onlyMeli, detail("b", "Dos", 45000, meli(10000))]);
  assert.deepEqual([a.price, a.store, a.soldOut], [30000, "Mercado Libre", false]);
  assert.equal(a.rows.at(-1).value, "Falta historial");
  assert.deepEqual([b.price, b.store], [45000, "Silk"]);
  assert.match(text, /Uno es más barato, por \$15\.000/);
  const soldOut = detail("a", "Uno", 1, { prices: [price("Silk", 5000, false)], ...meli(30000) });
  assert.equal(guides.compareResult([soldOut, onlyMeli]).compare[0].price, 30000);
});

test("las opciones de un paso son un grupo con la pregunta como nombre y botones reales", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const { Options } = load(src("features/assistant/components/NichoBotPanel.tsx"), cache);
  const step = guides.giftStep([]);
  const html = renderToStaticMarkup(React.createElement(Options, { label: step.text, options: step.options, onChoose() {} }));
  assert.ok(html.includes(`role="group" aria-label="${step.text}"`));
  assert.equal(html.match(/<button type="button"/g).length, step.options.length);
});

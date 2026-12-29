/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { NextRequest } = require("next/server");

process.env.NODE_ENV = "production";
process.env.API_INTERNAL_URL = "https://api.example.test/api";
const load = require("./load-source.cjs");
const route = load(path.resolve(__dirname, "../src/app/session-api/[...path]/route.ts"));
const endpoint = "scrapers/ripley/import/preview";
const headers = { origin: "https://shop.example.test", "content-type": "application/json", "x-fullfragance-request": "1" };
const cookie = "__Host-fullfragance_session=admin-token";
const send = (target, options) => route.POST(
  new NextRequest(`https://shop.example.test/session-api/${target}`, { method: "POST", ...options }),
  { params: Promise.resolve({ path: target.split("?")[0].split("/") }) },
);

test("el proxy deja pasar el archivo intacto y con su huella, sólo en estas rutas", async t => {
  const body = JSON.stringify({ relleno: "ñ".repeat(200 * 1024) });
  const calls = [];
  t.mock.method(global, "fetch", async (url, options) => {
    calls.push({ url, body: Buffer.from(options.body).toString("utf8"), auth: options.headers.get("authorization") });
    return Response.json({ ok: true });
  });
  const confirm = "scrapers/ripley/import/confirm?hash=abc&forzar=1";
  assert.equal((await send(confirm, { headers: { ...headers, cookie }, body })).status, 200);
  assert.equal(calls[0].url, `https://api.example.test/api/${confirm}`);
  assert.equal(calls[0].auth, "Bearer admin-token");
  assert.equal(calls[0].body, body);
  assert.equal((await send("scrapers/ripley/sync", { headers: { ...headers, cookie }, body })).status, 413);
  assert.equal((await send(endpoint, { headers: { ...headers, cookie }, body: "x".repeat(10 * 1024 * 1024 + 1) })).status, 413);
  assert.equal((await send(endpoint, { headers, body })).status, 401);
  assert.equal((await send(endpoint, { headers: { ...headers, origin: "https://evil.test", cookie }, body })).status, 403);
  assert.equal(calls.length, 1);
});

test("la vista previa muestra los cinco conteos con ejemplos", () => {
  const { RipleyImportPreviewTable } = load(path.resolve(__dirname, "../src/features/admin/components/RipleyImportSection.tsx"));
  const item = { sku: "1P", brand: "Dior", name: "Sauvage EDP", price: 90000 };
  const html = renderToStaticMarkup(React.createElement(RipleyImportPreviewTable, { preview: {
    hash: "a", scrapedAt: "2026-12-29T12:00:00Z", scraperVersion: "1.0.0", removedPercent: 0, requiresForce: false,
    counts: { total: 1250, current: 1200, added: 1234, updated: 8, removed: 0, unmatched: 3, invalid: 1 },
    examples: { added: [item], updated: [{ ...item, previousPrice: 99990 }], removed: [], unmatched: [item],
      invalid: [{ row: 7, sku: null, name: null, reason: "SKU inválido." }] },
  } }));
  for (const text of ["Nuevos", "Actualizados", "Que desaparecen", "Sin emparejar", "Inválidos", "1.234", "Dior Sauvage EDP · $90.000",
    "$99.990 a $90.000", "Fila 7: SKU inválido.", "Ninguno"]) assert.ok(html.includes(text), text);
});

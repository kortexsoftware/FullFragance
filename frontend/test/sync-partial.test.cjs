/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const load = require("./load-source.cjs");

test("el panel muestra la corrida parcial y su motivo, no como completada", () => {
  const message = "Silk limitó las solicitudes (HTTP 429). Se conservó el catálogo anterior (87 productos).";
  const state = { running: false, failed: false, message, job: { status: "partial", imported: 0, targetProducts: null, error: message } };
  const context = path.resolve(__dirname, "../src/features/admin/AdminContext.tsx");
  const cache = new Map([[context, { exports: {
    useAdmin: () => ({ items: [], activity: [], syncState: { "silk-cl": state }, syncAll() {}, syncStore() {}, syncingAll: false, anySyncRunning: false }),
    useStoreSync: source => source === "silk-cl" ? state : { running: false, failed: false, job: null, message: "" },
  } }]]);
  const { SyncSection } = load(path.resolve(__dirname, "../src/features/admin/components/SyncSection.tsx"), cache);
  const html = renderToStaticMarkup(React.createElement(SyncSection));
  assert.ok(html.includes(message));
  assert.ok(html.includes(">Parcial</span>"));
  assert.match(html, /Parciales <span>1<\/span>/);
  assert.ok(!html.includes(">Completado</span>"));
});

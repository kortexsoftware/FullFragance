/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const load = require("./load-source.cjs");
const source = file => path.resolve(__dirname, "../src", file);

const domain = load(source("features/notes/domain/notePreferences.ts"));

test("cleanNoteIds deduplica, normaliza y limita a 5 notas validas", () => {
  assert.deepEqual(domain.cleanNoteIds("n11, N5, n11, malo, n9999"), ["n11", "n5"]);
  assert.deepEqual(domain.cleanNoteIds(["n1", "n2", "n3", "n4", "n5", "n6"]), ["n1", "n2", "n3", "n4", "n5"]);
  assert.deepEqual(domain.cleanNoteIds(undefined), []);
});

test("arma la URL compartible y el resumen sin inventar datos", () => {
  assert.equal(domain.notesPageUrl(["n11", "n5"], "Femenino"), "/notas?notes=n11%2Cn5&genero=Femenino");
  assert.equal(domain.notesPageUrl([], ""), "/notas");
  assert.match(domain.notesShareUrl(["n11"], ""), /^https:\/\/fullfragance\.cl\/notas\?notes=n11$/);
  assert.match(domain.notesSummary(null), /Elige notas/);
  assert.match(domain.notesSummary({ selectedNotes: [{ name: "Vainilla" }], total: 0, items: [] }), /No encontramos/);
  assert.match(domain.notesSummary({ selectedNotes: [{ name: "Vainilla" }, { name: "Jazmín" }], total: 3, items: [] }), /3 perfumes coinciden/);
});

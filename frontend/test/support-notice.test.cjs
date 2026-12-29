/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { canShowSupport, dismissSupport, markSupportSeen } = require("./load-source.cjs")(path.resolve(__dirname, "../src/features/support/domain/supportNotice.ts"));

const DAY = 24 * 60 * 60 * 1000;
function storage(t, factory) {
  for (const name of ["localStorage", "sessionStorage"]) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: factory() });
    t.after(() => { if (previous) Object.defineProperty(globalThis, name, previous); else delete globalThis[name]; });
  }
}
const memory = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
};

test("aparece una vez por visita y vuelve recién a los 30 días de cerrarlo", t => {
  storage(t, memory);
  const start = Date.UTC(2026, 11, 1);
  assert.equal(canShowSupport(start), true);
  markSupportSeen();
  assert.equal(canShowSupport(start), false, "misma visita");
  dismissSupport(start);
  globalThis.sessionStorage = memory();
  assert.equal(canShowSupport(start + 30 * DAY - 1), false);
  assert.equal(canShowSupport(start + 30 * DAY), true);
});

test("sin almacenamiento no insiste ni falla", t => {
  const blocked = () => { throw new Error("blocked"); };
  storage(t, () => ({ getItem: blocked, setItem: blocked }));
  assert.equal(canShowSupport(), false);
  assert.doesNotThrow(() => { markSupportSeen(); dismissSupport(); });
});

test("avisa cuando la burbuja de NichoBot aparece o desaparece", () => {
  const { setTipVisible, isTipVisible, subscribeTip } = require("./load-source.cjs")(path.resolve(__dirname, "../src/features/assistant/domain/tipVisibility.ts"));
  const changes = [];
  const unsubscribe = subscribeTip(() => changes.push(isTipVisible()));
  setTipVisible(true); setTipVisible(true); setTipVisible(false);
  unsubscribe(); setTipVisible(true);
  assert.deepEqual(changes, [true, false]);
});

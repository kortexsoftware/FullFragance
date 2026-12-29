const test = require("node:test");
const assert = require("node:assert/strict");

function stub(relativePath, exports) {
  const file = require.resolve(relativePath);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
let events = [];
let finishWrite;
let writeGate;
let lateView;
stub("../src/config/env", { port: 0, catalogWarmupEnabled: false });
stub("../src/data/pgDatabase", {
  initDatabase: async () => {},
  query: async (_sql, params) => {
    events.push(["write", params[0]]);
    await writeGate;
    return { rows: [] };
  },
  getPool: () => ({ end: async () => { events.push(["pool.end"]); } }),
});
stub("../src/services/scraperScheduler", { startScraperScheduler: () => ({ stop() { events.push(["scheduler.stop"]); } }) });
stub("../src/models/catalogSearch", {});
const analytics = require("../src/models/analyticsRepository");
stub("../src/app", { listen: () => ({ close(callback) {
  events.push(["server.close"]);
  setImmediate(() => {
    // A request accepted before close finishes and queues a view during drain.
    lateView = analytics.recordPageView("/late-request");
    callback();
  });
} }) });
const { start } = require("../src/server");

for (const signal of ["SIGTERM", "SIGINT"]) {
  test(`${signal} drains pending and late views before closing DB and exiting`, async t => {
    events = [];
    lateView = null;
    writeGate = new Promise(resolve => { finishWrite = resolve; });
    t.mock.method(process, "exit", code => { events.push(["exit", code]); });
    const before = new Set([...process.listeners("SIGTERM"), ...process.listeners("SIGINT")]);
    await start();
    const added = name => process.listeners(name).filter(listener => !before.has(listener));
    const handler = added(signal)[0];
    t.after(() => {
      for (const name of ["SIGTERM", "SIGINT"]) {
        for (const listener of added(name)) process.removeListener(name, listener);
      }
    });
    assert.equal(typeof handler, "function");
    const view = analytics.recordPageView("/pending");
    const shutdown = handler();
    await Promise.resolve();
    assert.equal(events.some(([event]) => event === "exit"), false);
    assert.deepEqual(events.find(([event]) => event === "write"), ["write", ["/pending"]]);
    finishWrite();
    await shutdown;
    await Promise.all([view, lateView]);
    assert.deepEqual(events.filter(([event]) => event === "write").flatMap(([, pages]) => pages), ["/pending", "/late-request"]);
    assert.deepEqual(events.slice(-2), [["pool.end"], ["exit", 0]]);
    assert.equal(events.filter(([event]) => event === "server.close").length, 1);
    await handler();
    assert.equal(events.filter(([event]) => event === "exit").length, 1);
  });
}

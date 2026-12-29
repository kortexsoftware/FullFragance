const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const backend = path.join(__dirname, "..");
function run(args, disabled) {
  const env = { ...process.env, SCRAPER_DISABLED_STORES: disabled, DATABASE_URL: "" };
  return spawnSync(process.execPath, args, { cwd: backend, env, encoding: "utf8" });
}
// Cron con las tiendas y los temporizadores reales, pero sin arrancar jobs.
const cron = `
  const jobs = require("./src/services/catalogSyncJob");
  const started = [];
  jobs.startCatalogSync = (source) => started.push(source);
  global.setTimeout = (fn) => fn();
  console.log = () => {};
  require("./src/services/scraperScheduler").runAllSources();
  process.stdout.write(JSON.stringify(started));
  process.exit(0);`;

test("sin configurar, el cron recorre todas las tiendas; la lista las quita", () => {
  const all = JSON.parse(run(["-e", cron], "").stdout);
  assert.equal(all.length, 14);
  assert.ok(all.includes("ripley-cl"));
  assert.deepEqual(JSON.parse(run(["-e", cron], "ripley").stdout), all.filter((source) => source !== "ripley-cl"));
  assert.deepEqual(JSON.parse(run(["-e", cron], " Ripley-CL , paris").stdout), all.filter((source) => !["ripley-cl", "paris-cl"].includes(source)));
});

test("startCatalogSync y sync:store respetan la lista y avisan de nombres desconocidos", () => {
  const start = 'try { require("./src/services/catalogSyncJob").startCatalogSync("ripley-cl"); } catch (error) { process.stdout.write(String(error.status)); } process.exit(0)';
  assert.equal(run(["-e", start], "ripley").stdout, "409");
  assert.equal(run(["-e", start], "").stdout, "");
  assert.match(run(["-e", start], "riply").stderr, /desconocidas: riply-cl/);

  const blocked = run(["scripts/sync-store.js", "ripley-cl"], "ripley");
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /desactivada/);
  assert.match(run(["scripts/sync-store.js", "ripley-cl"], "").stderr, /Falta DATABASE_URL/);
});

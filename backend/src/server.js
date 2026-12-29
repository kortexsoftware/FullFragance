const app = require("./app");
const { port, catalogWarmupEnabled } = require("./config/env");
const { initDatabase, getPool } = require("./data/pgDatabase");
const { flushPageViews } = require("./models/analyticsRepository");
const { startScraperScheduler } = require("./services/scraperScheduler");
const { searchCatalog } = require("./models/catalogSearch");

async function start() {
  await initDatabase();
  const server = app.listen(port, () => {
    console.log(`FullFragance backend escuchando en http://localhost:${port}`);
  });
  const scheduler = startScraperScheduler();
  let stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    const timeout = setTimeout(() => process.exit(1), 25000);
    timeout.unref();
    try {
      scheduler?.stop();
      const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      await Promise.all([flushPageViews(), closed]);
      // Requests accepted before close may have queued another batch.
      await flushPageViews();
      await getPool().end();
      process.exit(0);
    } catch (error) {
      console.error("No se pudo completar el cierre del backend:", error.message);
      process.exit(1);
    } finally { clearTimeout(timeout); }
  }
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);

  // Pre-calienta el catálogo (merge de productos scrapeados) y el índice de
  // búsqueda al arrancar, para que el primer visitante real no pague ese costo.
  if (catalogWarmupEnabled) searchCatalog({})
    .then(({ total }) => console.log(`Catálogo pre-calentado: ${total} productos.`))
    .catch((error) => console.error("No se pudo pre-calentar el catálogo:", error.message));
}

if (require.main === module) start().catch((error) => {
  console.error("No se pudo iniciar PostgreSQL. Revisa DATABASE_URL o las variables PG*.", error.message);
  process.exit(1);
});

module.exports = { start };

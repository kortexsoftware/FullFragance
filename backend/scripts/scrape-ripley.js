/**
 * Lee el catálogo de perfumes de Ripley desde este PC y lo guarda en un JSON
 * para subirlo en el panel de administración («Subir Ripley»). No usa la base
 * de datos ni claves: Ripley bloquea al servidor, no a una conexión de casa.
 *
 * Uso: npm run scrape:ripley
 *      npm run scrape:ripley -- --paginas 2      (prueba corta)
 *      npm run scrape:ripley -- --incompleto     (guardar aunque falten páginas)
 */
const fs = require("fs");
const path = require("path");
const { buildImportFile, validateImportFile } = require("../src/services/ripleyImportFile");

const ATTEMPTS = 3;
const MAX_FAILED_PAGES = 3;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseArgs(args) {
  const options = { pages: Infinity, incomplete: false };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--incompleto") options.incomplete = true;
    else if (args[index] === "--paginas" && /^[1-9]\d*$/.test(args[index + 1] || "")) options.pages = Number(args[++index]);
    else throw new Error(`Opción no reconocida: ${args[index]}. Usa --paginas N o --incompleto.`);
  }
  return options;
}

async function readPage(scrapePage, page, retryDelayMs) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await scrapePage(page);
      // Un 200 sin tarjetas es un desafío de Cloudflare o un cambio del sitio.
      if (!result.scanned) throw new Error("La página llegó sin productos.");
      return result;
    } catch (error) {
      if (attempt >= ATTEMPTS) throw error;
      console.log(`  Página ${page}: ${error.message} Reintentando (${attempt + 1}/${ATTEMPTS})…`);
      await pause(retryDelayMs * attempt);
    }
  }
}

async function scrapeAll({ scrapePage, pages = Infinity, retryDelayMs = 5000 }) {
  const products = new Map();
  const errors = [];
  let totalPages = 1;
  for (let page = 1; page <= Math.min(totalPages, pages); page += 1) {
    try {
      const result = await readPage(scrapePage, page, retryDelayMs);
      totalPages = result.totalPages;
      result.products.forEach((product) => products.set(product.sku, product));
      console.log(`  Página ${page}/${Math.min(totalPages, pages)} · ${products.size} productos`);
    } catch (error) {
      errors.push({ page, message: error.message });
      console.error(`  Página ${page}: ERROR. ${error.message}`);
      if (page === 1 || errors.length >= MAX_FAILED_PAGES) return { products: [...products.values()], errors, aborted: true };
    }
  }
  return { products: [...products.values()], errors, aborted: false };
}

function fileName(date, partial) {
  const day = date.toLocaleDateString("en-CA", { timeZone: "America/Santiago" });
  return `ripley-${day}${partial ? "-prueba" : ""}.json`;
}

async function main(args, { scrapePage, outDir = path.resolve(__dirname, ".."), retryDelayMs } = {}) {
  const options = parseArgs(args);
  const partial = Number.isFinite(options.pages);
  const startedAt = new Date();
  console.log(`Leyendo perfumes de Ripley${partial ? ` (prueba de ${options.pages} página(s))` : ""}…`);
  const { products, errors, aborted } = await scrapeAll({
    scrapePage: scrapePage || require("../src/services/ripleyScraper").scrapeDirectCatalogPage,
    pages: options.pages,
    retryDelayMs,
  });

  console.log(`\nProductos: ${products.length}`);
  console.log(`Páginas con error: ${errors.length}`);
  if (!products.length || aborted) {
    console.error("\nNo se generó el archivo: Ripley no respondió bien. Espera unos minutos y vuelve a intentarlo.");
    return 1;
  }
  if (errors.length && !options.incomplete) {
    console.error(`\nNo se generó el archivo: faltan las páginas ${errors.map((item) => item.page).join(", ")} y sus perfumes se borrarían del sitio.`);
    console.error("Vuelve a intentarlo. Para guardarlo igual: npm run scrape:ripley -- --incompleto");
    return 1;
  }

  // La fecha es la del inicio: es la edad real de los primeros precios leídos.
  const file = buildImportFile(products, startedAt);
  const { invalid } = validateImportFile(file);
  console.log(`Productos inválidos (el panel los omitirá): ${invalid.length}`);
  invalid.slice(0, 5).forEach((item) => console.log(`  - ${item.sku || `fila ${item.row}`}: ${item.reason}`));
  const target = path.join(outDir, fileName(startedAt, partial));
  fs.writeFileSync(target, JSON.stringify(file));
  console.log(`\nArchivo listo: ${target}`);
  console.log(partial
    ? "Es una prueba: no lo subas, le faltan perfumes."
    : "Súbelo antes de 48 horas en el panel: Administración > Subir Ripley.");
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then((code) => { process.exitCode = code; })
    .catch((error) => {
      console.error(`Error: ${error.message}`);
      process.exitCode = 1;
    });
}

module.exports = { main, scrapeAll };

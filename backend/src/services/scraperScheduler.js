const cron = require("node-cron");
const { startCatalogSync, isStoreDisabled, SUPPORTED_SOURCES } = require("./catalogSyncJob");
const {
  scraperCronEnabled,
  scraperCronSchedule,
  scraperCronStaggerMs,
  scraperCronTimezone,
} = require("../config/env");

let task = null;
let lastRunAt = null;

function runAllSources() {
  lastRunAt = new Date().toISOString();
  const sources = SUPPORTED_SOURCES.filter((source) => !isStoreDisabled(source));
  console.log(`[scraper-cron] Iniciando sincronización de ${sources.length} tiendas...`);
  sources.forEach((source, index) => {
    setTimeout(() => {
      try {
        startCatalogSync(source);
        console.log(`[scraper-cron] Sincronización iniciada: ${source}`);
      } catch (error) {
        console.error(`[scraper-cron] Error al iniciar ${source}:`, error.message);
      }
    }, index * scraperCronStaggerMs);
  });
}

function startScraperScheduler() {
  if (!scraperCronEnabled) {
    console.log("[scraper-cron] Deshabilitado (SCRAPER_CRON_ENABLED != 'true').");
    return null;
  }
  if (!cron.validate(scraperCronSchedule)) {
    console.error(`[scraper-cron] Expresión cron inválida: "${scraperCronSchedule}". Scheduler no iniciado.`);
    return null;
  }
  console.log(
    `[scraper-cron] Activo: "${scraperCronSchedule}" (${scraperCronTimezone}) para ${SUPPORTED_SOURCES.filter((source) => !isStoreDisabled(source)).length} tiendas, stagger de ${scraperCronStaggerMs}ms.`
  );
  task = cron.schedule(scraperCronSchedule, runAllSources, { timezone: scraperCronTimezone });
  return task;
}

function getSchedulerStatus() {
  let nextRunAt = null;
  try {
    nextRunAt = task?.getNextRun()?.toISOString() || null;
  } catch {
    nextRunAt = null;
  }
  return {
    enabled: scraperCronEnabled,
    active: Boolean(task),
    schedule: scraperCronSchedule,
    timezone: scraperCronTimezone,
    lastRunAt,
    nextRunAt,
  };
}

module.exports = { startScraperScheduler, runAllSources, getSchedulerStatus };

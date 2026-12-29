/**
 * Entorno de desarrollo local: carga backend/.env.local y se niega a seguir si
 * la base no está en este computador. Debe cargarse antes que src/config/env.js,
 * porque lo definido aquí tiene prioridad sobre backend/.env.
 */
const path = require("node:path");
const { parse } = require("pg-connection-string");

const DEFAULT_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:5439/fullfragance_local";
const ENV_FILE = path.join(__dirname, "../.env.local");
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);
// Integraciones con servicios reales: apagadas aunque backend/.env las defina.
const DISABLED = ["TELEGRAM_BOT_TOKEN", "FRONTEND_REVALIDATE_URL", "REVALIDATE_SECRET", "NEON_API_KEY",
  "RENDER_API_KEY", "VERCEL_TOKEN", "TURNSTILE_SECRET_KEY"];

function assertLocalDatabase(env = process.env) {
  if (env.NODE_ENV === "production") throw new Error("Cancelado: NODE_ENV es production. Esto es solo para desarrollo local.");
  let host = null;
  // El mismo lector que usa pg: también resuelve ?host=, que reemplaza al host visible.
  try { host = parse(env.DATABASE_URL || "").host; } catch { /* URL inválida: se rechaza abajo. */ }
  // El mensaje no incluye la URL: podría contener una contraseña real.
  if (!LOCAL_HOSTS.has(host)) throw new Error("Cancelado: DATABASE_URL no apunta a localhost ni a 127.0.0.1.");
}

function loadLocalEnv() {
  require("dotenv").config({ path: ENV_FILE });
  process.env.DATABASE_URL ||= DEFAULT_DATABASE_URL;
  assertLocalDatabase();
  for (const name of DISABLED) process.env[name] = "";
  process.env.SCRAPER_CRON_ENABLED = "false";
}

module.exports = { ENV_FILE, assertLocalDatabase, loadLocalEnv };

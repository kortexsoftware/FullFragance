import pg from "pg";
import { pathToFileURL } from "node:url";
import { setTimeout } from "node:timers/promises";
import { safeImageUrl } from "../src/policy.js";

export async function backfill(client, { apply = false, cdnUrl, fetchImage = fetch, pause = setTimeout } = {}) {
  if (apply) {
    const url = new URL(cdnUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
      throw new Error("IMAGE_CDN_URL debe ser un origen HTTPS sin credenciales.");
    }
  }
  const counts = { read: 0, allowed: 0, skipped: 0, warmed: 0, failed: 0, dryRun: !apply };
  let after = null;
  for (;;) {
    // Each SELECT finishes before HTTP starts. The connection itself is
    // read-only, without a cursor/transaction held open during downloads.
    const { rows } = await client.query(
      "SELECT DISTINCT image_url FROM scraped_products WHERE image_url IS NOT NULL AND ($1::text IS NULL OR image_url > $1) ORDER BY image_url LIMIT 200",
      [after],
    );
    if (!rows.length) break;
    after = rows.at(-1).image_url;
    for (const row of rows) {
      counts.read++;
      const target = safeImageUrl(row.image_url);
      if (!target) { counts.skipped++; continue; }
      counts.allowed++;
      if (!apply) continue;
      try {
        // Stay below the Worker's 30 new downloads/minute per IP.
        await pause(2100);
        // The Worker checks the hash in R2 first; reruns never replace hits.
        const response = await fetchImage(`${cdnUrl.replace(/\/$/, "")}/img?u=${encodeURIComponent(target)}`, {
          redirect: "error", signal: AbortSignal.timeout(30000),
        });
        await response.body?.cancel();
        if (response.ok) counts.warmed++; else counts.failed++;
      } catch { counts.failed++; }
    }
  }
  return counts;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some(arg => !["--apply", "--dry-run"].includes(arg)) || (args.includes("--apply") && args.includes("--dry-run"))) {
    throw new Error("Usa --dry-run (por defecto) o --apply.");
  }
  if (!process.env.BACKFILL_DATABASE_URL) throw new Error("Falta BACKFILL_DATABASE_URL de solo lectura.");
  // Do not import the application database layer: it can initialize schema.
  const client = new pg.Client({ connectionString: process.env.BACKFILL_DATABASE_URL,
    options: "-c default_transaction_read_only=on", connectionTimeoutMillis: 10000 });
  try {
    await client.connect();
    const counts = await backfill(client, { apply: args.includes("--apply"), cdnUrl: process.env.IMAGE_CDN_URL });
    console.log(JSON.stringify(counts)); // Counts only; never URLs or connection strings.
    if (counts.failed) process.exitCode = 1;
  } finally { await client.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => { console.error("No se pudo completar la carga; revisa conexión y configuración sin compartir secretos."); process.exitCode = 1; });
}

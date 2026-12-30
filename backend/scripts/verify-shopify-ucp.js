// Explicitly local verification; never loads .env or starts an HTTP server.
const path = require("node:path");
const fs = require("node:fs");
require("dotenv").config = () => ({ parsed: {} });
Object.assign(process.env, {
  NODE_ENV: "test", DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5439/fullfragance_local",
  FRONTEND_REVALIDATE_URL: "", REVALIDATE_SECRET: "", TELEGRAM_BOT_TOKEN: "",
  SCRAPER_CRON_ENABLED: "false", SCRAPER_DISABLED_STORES: "",
});
const stores = ["alisha", "silk", "elite", "leparis"];
const store = process.argv[2];
if (!stores.includes(store)) throw new Error(`Use one of: ${stores.join(", ")}`);
const directory = process.argv[3];
if (!directory) throw new Error("Specify a recording directory outside the repository.");
const replayOnly = process.argv.includes("--replay-only");
if (replayOnly) {
  for (const name of stores) {
    process.env[`${name.toUpperCase()}_MIN_DELAY_MS`] = "0";
    process.env[`${name.toUpperCase()}_MAX_DELAY_MS`] = "0";
  }
}
fs.mkdirSync(directory, { recursive: true });
const originalFetch = global.fetch;
const recordings = fs.readdirSync(directory).filter(file => new RegExp(`^${store}-\\d+\\.json$`).test(file))
  .map(file => ({ file, ...JSON.parse(fs.readFileSync(path.join(directory, file))) }));
let requestIndex = Math.max(0, ...recordings.map(recording => Number(recording.file.match(/-(\d+)\.json$/)[1])));
const requestKey = (url, request) => `${url}|${JSON.stringify(request?.params || null)}`;
const completed = new Map(recordings.filter(recording => recording.status === 200)
  .map(recording => [requestKey(recording.url, recording.request), recording]));
// Resume an interrupted traversal by replaying completed requests, never refetching them.
// Earlier recordings did not retain headers; conservatively honor 60 s for those 429s.
const resumeAfter = Math.max(0, ...recordings.filter(recording => recording.status === 429)
  .map(recording => {
    const receivedAt = fs.statSync(path.join(directory, recording.file)).mtimeMs;
    const seconds = Number(recording.retryAfter);
    return recording.retryAfter && Number.isFinite(seconds) ? receivedAt + seconds * 1000
      : Date.parse(recording.retryAfter) || receivedAt + 60000;
  }));
function catalogBody(body) {
  try {
    const payload = JSON.parse(body);
    const stripNegotiation = data => {
      if (data?.ucp) data.ucp = { version: data.ucp.version, status: data.ucp.status };
      return data;
    };
    if (payload.result?.structuredContent) stripNegotiation(payload.result.structuredContent);
    for (const content of payload.result?.content || []) {
      if (content.type === "text") {
        try { content.text = JSON.stringify(stripNegotiation(JSON.parse(content.text))); } catch { /* Error text. */ }
      }
    }
    return JSON.stringify(payload);
  } catch { return body; }
}
global.fetch = async (url, options) => {
  const request = options?.body ? JSON.parse(options.body) : null;
  const saved = completed.get(requestKey(url, request));
  if (saved) return new Response(saved.body, { status: saved.status });
  if (replayOnly) throw new Error(`Missing recorded catalog response for ${new URL(url).pathname}`);
  if (Date.now() < resumeAfter) await new Promise(resolve => setTimeout(resolve, resumeAfter - Date.now()));
  const response = await originalFetch(url, options);
  const body = await response.clone().text();
  // Only public catalog responses, never headers, credentials or database rows.
  const recording = { url, request, status: response.status,
    retryAfter: response.headers.get("retry-after"), body: request ? catalogBody(body) : body };
  fs.writeFileSync(path.join(directory, `${store}-${++requestIndex}.json`), JSON.stringify(recording));
  console.log(`${store}: request ${requestIndex} HTTP ${response.status} ${new URL(url).pathname}`);
  return response;
};
const { listCatalogFingerprints, listCatalogProducts } = require("../src/data/catalogDatabase");
const { CATALOG_SOURCES } = require("../src/models/catalogRepository");
const { startCatalogSync, getCatalogSyncJob } = require("../src/services/catalogSyncJob");
async function main() {
  const baselineFile = path.join(directory, "baseline-catalog.json");
  if (!fs.existsSync(baselineFile)) {
    const rows = await Promise.all(CATALOG_SOURCES.map(async source => [source, await listCatalogProducts(source)]));
    try { fs.writeFileSync(baselineFile, JSON.stringify(Object.fromEntries(rows)), { flag: "wx" }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  const source = `${store}-cl`;
  const before = Number.parseInt((await listCatalogFingerprints()).get(source), 10) || 0;
  const started = Date.now();
  const { id } = startCatalogSync(source);
  const timer = setInterval(async () => {
    const job = getCatalogSyncJob(id);
    if (job.status === "running") return;
    clearInterval(timer);
    const after = Number.parseInt((await listCatalogFingerprints()).get(source), 10) || 0;
    const result = { source, before, after, seconds: (Date.now() - started) / 1000, requests: requestIndex, job };
    fs.writeFileSync(path.join(directory, `${store}-${replayOnly ? "replay-" : ""}result.json`), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    process.exit(job.status === "completed" ? 0 : 1);
  }, 1000);
}
main().catch(error => { console.error(error.message); process.exit(1); });

import { apiUrl } from "@/shared/api/client";

const visited = new Set<string>();

export function recordPageView(page: string) {
  if (!page || page.startsWith("/admin") || navigator.doNotTrack === "1" ||
      navigator.webdriver || /bot|crawl|spider|slurp|preview|lighthouse|headless/i.test(navigator.userAgent)) return;
  if (visited.has(page)) return;
  const key = `fullfragance_view:${page}`;
  try { if (sessionStorage.getItem(key)) return; } catch { /* Storage opcional. */ }
  visited.add(page);
  const body = JSON.stringify({ page });
  let queued = false;
  try { queued = navigator.sendBeacon?.(`${apiUrl()}/analytics/page-view`, new Blob([body], { type: "application/json" })) ?? false; } catch { /* Respaldo para navegadores sin Beacon. */ }
  if (!queued) {
    void fetch(`${apiUrl()}/analytics/page-view`, {
      method: "POST", body, headers: { "Content-Type": "application/json" },
      keepalive: true, credentials: "omit", cache: "no-store",
    }).catch(() => undefined);
  }
  try { sessionStorage.setItem(key, "1"); } catch { /* No impide navegar. */ }
}

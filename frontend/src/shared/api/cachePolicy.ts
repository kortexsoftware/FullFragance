// Lista explícita: una ruta nueva nunca entra en caché compartida por accidente.
export function isPublicGet(path: string, method = "GET", headers = new Headers()) {
  if (headers.has("cookie") || headers.has("authorization")) return false;
  if (method !== "GET" && method !== "HEAD") return false;
  const pathname = path.split("?")[0];
  if (pathname === "/prices") {
    const query = new URLSearchParams(path.split("?")[1]);
    return Boolean(query.get("ids")) && [...query.keys()].every(key => key === "ids");
  }
  return /^\/catalog\/(search|suggest|stats|ids|notes|featured|deals-of-day|deal-of-day|price-drops|roulette|single-store|gift-list|by-notes)$/.test(pathname) ||
    /^\/catalog\/(similar|dupes)\/[^/]+$/.test(pathname) ||
    /^\/prices\/[^/]+$/.test(pathname) ||
    ["/reviews", "/store-ratings", "/season", "/assistant/search", "/images/ripley"].includes(pathname);
}

export const PRIVATE_CACHE_HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization" };

export function proxyCacheControl(path: string, method: string, headers: Headers, upstream: Response) {
  const value = upstream.headers.get("Cache-Control") ?? "";
  const directives = value.split(",").map(part => part.trim().toLowerCase().split("=")[0]);
  return isPublicGet(path, method, headers) && upstream.ok && directives.includes("public") &&
    !directives.some(part => ["private", "no-store", "no-cache"].includes(part)) && !upstream.headers.has("Set-Cookie")
    ? value : PRIVATE_CACHE_HEADERS["Cache-Control"];
}

export function proxyVary(upstream: Response) {
  return [...new Set([...(upstream.headers.get("Vary") ?? "").split(",").map(value => value.trim()).filter(Boolean), "Cookie", "Authorization"])].join(", ");
}

export function publicCacheTags(path: string) {
  const pathname = path.split("?")[0];
  if (pathname === "/reviews") return ["reviews", "home"];
  if (pathname === "/store-ratings") return ["home"];
  if (pathname === "/season") return ["home"];
  const perfume = pathname.match(/^\/(?:prices|catalog\/(?:dupes|similar))\/([^/]+)$/);
  if (perfume) return ["catalog", `perfume:${decodeURIComponent(perfume[1])}`];
  if (pathname.startsWith("/catalog/") || pathname === "/prices") {
    return /^\/catalog\/(stats|featured|deals-of-day|deal-of-day|price-drops|roulette|single-store|gift-list)$/.test(pathname) ? ["catalog", "home"] : ["catalog"];
  }
  return [];
}

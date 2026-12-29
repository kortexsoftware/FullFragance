// Lista explícita: una ruta nueva nunca entra en caché compartida por accidente.
export function isPublicGet(path: string, method = "GET") {
  if (method !== "GET" && method !== "HEAD") return false;
  const pathname = path.split("?")[0];
  if (pathname === "/prices") {
    const query = new URLSearchParams(path.split("?")[1]);
    return Boolean(query.get("ids")) && [...query.keys()].every(key => key === "ids");
  }
  return /^\/catalog\/(search|suggest|stats|ids|notes|featured|deals-of-day|deal-of-day|price-drops)$/.test(pathname) ||
    /^\/catalog\/(similar|dupes)\/[^/]+$/.test(pathname) ||
    /^\/prices\/[^/]+$/.test(pathname) ||
    ["/reviews", "/season", "/assistant/search", "/images/ripley"].includes(pathname);
}

// The 14 catalog stores, with exact CDN/store hosts. Never accept suffixes or
// arbitrary subdomains. New image hosts must be reviewed here before enabling.
export const STORE_IMAGE_HOSTS = {
  falabella: ["media.falabella.com", "falabella.scene7.com"],
  ripley: ["rimage.ripley.cl", "home.ripley.cl", "ripley.scene7.com"],
  alisha: ["alishaperfumes.cl", "www.alishaperfumes.cl", "cdn.shopify.com"],
  silk: ["silkperfumes.cl", "www.silkperfumes.cl", "cdn.shopify.com"],
  elite: ["eliteperfumes.cl", "www.eliteperfumes.cl", "cdn.shopify.com"],
  cosmetic: ["cosmetic.cl", "www.cosmetic.cl", "cdn.shopify.com"],
  avinari: ["avinari.cl", "www.avinari.cl", "cdn.shopify.com"],
  paris: ["images.paris.cl", "media.paris.cl"],
  dreams: ["dreamsparfums.cl", "images.jumpseller.com"],
  leparis: ["leparisparfums.com", "www.leparisparfums.com", "cdn.shopify.com"],
  abc: ["www.abc.cl", "abc.cl"],
  preunic: ["static.preunic.cl", "preunic.cl", "www.preunic.cl"],
  lodoro: ["lodoro.cl", "www.lodoro.cl", "cdn.shopify.com"],
  hites: ["www.hites.com", "hites.com"],
};
const hosts = new Set(Object.values(STORE_IMAGE_HOSTS).flat());
export const MAX_BYTES = 5 * 1024 * 1024;
export const CACHE_CONTROL = "public, max-age=31536000, immutable";
export function safeImageUrl(value) {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const url = new URL(value);
    // IP literals (including private, loopback, mapped IPv6 and numeric IPv4),
    // credentials, non-HTTPS and alternate ports are not in this allowlist.
    if (url.protocol !== "https:" || !hosts.has(url.hostname) || url.port || url.username || url.password) return null;
    url.hash = "";
    return url.href;
  } catch { return null; }
}
export async function imageKey(url) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  return "images/" + Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

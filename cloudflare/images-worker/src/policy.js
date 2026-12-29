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
// Preserve known source transformations/versioning, discard tracking and
// arbitrary cache-busting parameters, and sort to give equivalent URLs one key.
const imageParams = new Set(["width", "height", "w", "h", "quality", "q", "sw", "sh", "format", "fmt", "v"]);
export const MAX_BYTES = 5 * 1024 * 1024;
export const CACHE_CONTROL = "public, max-age=31536000, immutable";
export function safeImageUrl(value) {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const url = new URL(value);
    // IP literals (including private, loopback, mapped IPv6 and numeric IPv4),
    // credentials, non-HTTPS and alternate ports are not in this allowlist.
    if (url.protocol !== "https:" || !hosts.has(url.hostname) || url.port || url.username || url.password) return null;
    const params = new URLSearchParams();
    for (const name of [...new Set(url.searchParams.keys())].sort()) {
      if (imageParams.has(name)) params.set(name, url.searchParams.get(name));
    }
    url.search = params.toString();
    url.hash = "";
    return url.href;
  } catch { return null; }
}
export async function imageKey(value) {
  const url = safeImageUrl(value);
  if (!url) throw new Error("Invalid image URL");
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  return "images/" + Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

export function imageContentType(bytes) {
  const text = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return "image/png";
  if (bytes.length >= 12 && text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  if (bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(text(0, 6))) return "image/gif";
  if (bytes.length >= 16 && text(4, 8) === "ftyp") {
    const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
    if (size >= 16 && size <= bytes.length && size % 4 === 0) {
      if (["avif", "avis"].includes(text(8, 12))) return "image/avif";
      for (let offset = 16; offset < size; offset += 4) {
        if (["avif", "avis"].includes(text(offset, offset + 4))) return "image/avif";
      }
    }
  }
  return null;
}

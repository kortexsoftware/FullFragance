import { safeImageUrl, imageKey, MAX_BYTES, CACHE_CONTROL } from "./policy.js";
const types = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
function fail(status) {
  return new Response("Imagen no disponible", { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
function imageResponse(body, contentType) {
  return new Response(body, { headers: {
    "Content-Type": contentType, "Cache-Control": CACHE_CONTROL,
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
  } });
}

export default {
  async fetch(request, env) {
    if (env.IMAGES_ENABLED !== "true") return fail(503);
    const url = new URL(request.url);
    if (url.pathname !== "/img") return fail(404);
    if (!["GET", "HEAD"].includes(request.method)) return fail(405);
    const target = safeImageUrl(url.searchParams.get("u"));
    if (!target) return fail(400);
    try {
      const key = await imageKey(target);
      const stored = await env.IMAGES.get(key);
      if (stored) return imageResponse(request.method === "HEAD" ? null : stored.body, stored.httpMetadata.contentType);
      // HEAD is read-only and never starts a download/backfill.
      if (request.method === "HEAD") return fail(404);
      const headers = { Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif", "User-Agent": "FullFragranceImages/1.0" };
      if (["rimage.ripley.cl", "home.ripley.cl", "ripley.scene7.com"].includes(new URL(target).hostname)) {
        headers.Referer = "https://simple.ripley.cl/";
      }
      // Reject every redirect, including redirects to other allowlisted hosts.
      // No cookies, incoming authorization or request headers reach a store.
      const upstream = await fetch(target, { headers, redirect: "manual", signal: AbortSignal.timeout(15000) });
      const contentType = upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
      if (upstream.status !== 200 || !types.has(contentType)) {
        await upstream.body?.cancel();
        return fail(502);
      }
      if (Number(upstream.headers.get("content-length")) > MAX_BYTES) {
        await upstream.body?.cancel();
        return fail(413);
      }
      const reader = upstream.body?.getReader();
      if (!reader) return fail(502);
      const chunks = [];
      let size = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) { await reader.cancel(); return fail(413); }
        chunks.push(value);
      }
      if (!size) return fail(502);
      const body = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
      await env.IMAGES.put(key, body, { httpMetadata: { contentType, cacheControl: CACHE_CONTROL } });
      return imageResponse(body, contentType);
    } catch { return fail(502); }
  },
};

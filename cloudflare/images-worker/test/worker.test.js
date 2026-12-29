import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";
import { fileURLToPath } from "node:url";
import { safeImageUrl, STORE_IMAGE_HOSTS, imageKey, MAX_BYTES } from "../src/policy.js";
import worker from "../src/index.js";
let mf;
let calls;
let reply;
const target = "https://rimage.ripley.cl/home.ripley/Attachment/test.jpg";
const requestUrl = value => `https://images.example.com/img?u=${encodeURIComponent(value)}`;
const options = ({ limit = 30, enabled = true, withLimiter = true } = {}) => convertV4MiniflareOptions({
  modules: [
    { type: "ESModule", path: fileURLToPath(new URL("../src/index.js", import.meta.url)) },
    { type: "ESModule", path: fileURLToPath(new URL("../src/policy.js", import.meta.url)) },
  ],
  compatibilityDate: "2026-12-01", compatibilityFlags: ["global_fetch_strictly_public"],
  bindings: { IMAGES_ENABLED: String(enabled) }, r2Buckets: ["IMAGES"],
  ...(withLimiter ? { ratelimits: { IMAGE_DOWNLOAD_LIMITER: { namespace_id: "1", simple: { limit, period: 60 } } } } : {}),
  outboundService: request => { calls.push(request); return reply(request); },
});
beforeEach(() => {
  calls = [];
  reply = () => new Response(new Uint8Array([255, 216, 255, 0]), { headers: { "content-type": "image/jpeg" } });
  mf = new Miniflare(options());
});
afterEach(async () => { await mf?.dispose(); });

describe("local Worker and R2", () => {
  it("stores the first fetch by hash and serves the next one from R2", async () => {
    const response = await mf.dispatchFetch(requestUrl(target), { headers: { Cookie: "secret=1", Authorization: "Bearer test" } });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([255, 216, 255, 0]);
    expect(calls).toHaveLength(1);
    expect(calls[0].headers.get("referer")).toBe("https://simple.ripley.cl/");
    expect(calls[0].headers.has("cookie")).toBe(false);
    expect(calls[0].headers.has("authorization")).toBe(false);
    const bucket = await mf.getR2Bucket("IMAGES");
    expect(await bucket.head(await imageKey(target))).not.toBeNull();
    const second = await mf.dispatchFetch(requestUrl(target));
    expect(second.status).toBe(200);
    await second.arrayBuffer();
    expect(calls).toHaveLength(1);
    const head = await mf.dispatchFetch(requestUrl(target), { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });
  it("is disabled by default", async () => {
    await mf.setOptions(options({ enabled: false }));
    expect((await mf.dispatchFetch(requestUrl(target))).status).toBe(503);
  });
  it("rejects private IPs, credentials, unexpected hosts and methods before fetch", async () => {
    for (const url of ["http://rimage.ripley.cl/x", "https://127.0.0.1/x", "https://10.0.0.1/x", "https://169.254.169.254/x", "https://[::1]/x", "https://[::ffff:127.0.0.1]/x", "https://2130706433/x", "https://rimage.ripley.cl.evil.com/x", "https://user:pass@rimage.ripley.cl/x", "https://rimage.ripley.cl:444/x"]) {
      expect((await mf.dispatchFetch(requestUrl(url))).status).toBe(400);
    }
    expect((await mf.dispatchFetch(requestUrl(target), { method: "POST" })).status).toBe(405);
    expect((await mf.dispatchFetch("https://images.example.com/elsewhere")).status).toBe(404);
    expect((await mf.dispatchFetch(requestUrl(target), { method: "HEAD" })).status).toBe(404);
    expect(calls).toHaveLength(0);
  });
  it("rejects redirects even when the destination is another allowed store", async () => {
    for (const location of ["https://127.0.0.1/private", "https://media.falabella.com/other.jpg"]) {
      reply = () => new Response(null, { status: 302, headers: { Location: location } });
      const response = await mf.dispatchFetch(requestUrl(target));
      expect(response.status).toBe(502);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(calls).toHaveLength(2);
    expect((await (await mf.getR2Bucket("IMAGES")).list()).objects).toHaveLength(0);
  });
  it("rejects non-images, SVG, failed responses and oversized declared or streamed bodies", async () => {
    const responses = [
      () => new Response("html", { headers: { "content-type": "text/html" } }),
      () => new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } }),
      () => new Response("missing", { status: 404 }),
      () => new Response("x", { headers: { "content-type": "image/png", "content-length": String(MAX_BYTES + 1) } }),
      () => new Response(new Uint8Array(MAX_BYTES + 1), { headers: { "content-type": "image/png" } }),
    ];
    for (const make of responses) {
      reply = make;
      expect([413, 502]).toContain((await mf.dispatchFetch(requestUrl(target))).status);
    }
    expect((await (await mf.getR2Bucket("IMAGES")).list()).objects).toHaveLength(0);
  });
  it("covers exactly fourteen stores and normalizes fragment-only differences", () => {
    expect(Object.keys(STORE_IMAGE_HOSTS)).toHaveLength(14);
    for (const host of Object.values(STORE_IMAGE_HOSTS).flat()) expect(safeImageUrl(`https://${host}/test`)).not.toBeNull();
    expect(safeImageUrl(target + "#fragment")).toBe(target);
  });
  it("shares R2 across canonical source URLs and ignores outer query parameters", async () => {
    const variants = [
      requestUrl(target + "?junk=1&width=300&v=2#fragment"),
      requestUrl(target + "?v=2&width=300&junk=2") + "&cacheBust=2",
      requestUrl(target + "?width=300&v=2&v=ignored") + "&u=https://evil.example/x",
    ];
    for (const url of variants) {
      const response = await mf.dispatchFetch(url);
      expect(response.status).toBe(200);
      await response.arrayBuffer();
    }
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(target + "?v=2&width=300");
    expect((await (await mf.getR2Bucket("IMAGES")).list()).objects).toHaveLength(1);
    expect(await imageKey(target + "?junk=1")).toBe(await imageKey(target + "?junk=2#x"));
    expect(await imageKey(target + "?v=1")).not.toBe(await imageKey(target + "?v=2"));
  });
  it("limits only new downloads per platform IP, while R2 hits keep working", async () => {
    await mf.setOptions(options({ limit: 2 }));
    const get = (suffix, ip = "198.51.100.1") => mf.dispatchFetch(requestUrl(target + suffix), {
      headers: { "CF-Connecting-IP": ip, "X-Forwarded-For": Math.random().toString() },
    });
    for (const suffix of ["", "?v=1"]) {
      const response = await get(suffix);
      expect(response.status).toBe(200);
      await response.arrayBuffer();
    }
    const blocked = await get("?v=2");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("60");
    expect(blocked.headers.get("cache-control")).toBe("no-store");
    expect(calls).toHaveLength(2);
    const hit = await get("");
    expect(hit.status).toBe(200);
    await hit.arrayBuffer();
    const other = await get("?v=2", "198.51.100.2");
    expect(other.status).toBe(200);
    await other.arrayBuffer();
    expect(calls).toHaveLength(3);
  });
  it("refuses new downloads if the rate limit binding is missing", async () => {
    await mf.setOptions(options({ withLimiter: false }));
    expect((await mf.dispatchFetch(requestUrl(target))).status).toBe(503);
    expect(calls).toHaveLength(0);
  });
  it("checks signatures for all five formats and rejects mismatches before R2 writes", async () => {
    const fixtures = [
      ["image/jpeg", [255, 216, 255, 0]],
      ["image/png", [137, 80, 78, 71, 13, 10, 26, 10]],
      ["image/webp", [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")]],
      ["image/gif", [...Buffer.from("GIF89a")]],
      ["image/avif", [0, 0, 0, 16, ...Buffer.from("ftypavif"), 0, 0, 0, 0]],
      ["image/avif", [0, 0, 0, 20, ...Buffer.from("ftypmif1"), 0, 0, 0, 0, ...Buffer.from("avif")]],
    ];
    for (const [index, [type, bytes]] of fixtures.entries()) {
      reply = () => new Response(new Uint8Array(bytes), { headers: { "content-type": type } });
      const response = await mf.dispatchFetch(requestUrl(target + `?v=${index}`));
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(type);
      await response.arrayBuffer();
    }
    for (const [index, bytes] of [[...Buffer.from("<html>blocked</html>")], [255, 216, 255], [...Buffer.from("GIF8")]].entries()) {
      reply = () => new Response(new Uint8Array(bytes), { headers: { "content-type": "image/png" } });
      expect((await mf.dispatchFetch(requestUrl(target + `?v=invalid${index}`))).status).toBe(502);
    }
    expect((await (await mf.getR2Bucket("IMAGES")).list()).objects).toHaveLength(fixtures.length);
  });
  it("uses R2 metadata without reading a body for HEAD", async () => {
    let heads = 0;
    const response = await worker.fetch(new Request(requestUrl(target), { method: "HEAD" }), {
      IMAGES_ENABLED: "true", IMAGES: {
        head: async () => { heads++; return { httpMetadata: { contentType: "image/jpeg" } }; },
        get: () => { throw new Error("HEAD must not read a body"); },
      },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
    expect(heads).toBe(1);
  });
});

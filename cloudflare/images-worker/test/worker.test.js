import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";
import { fileURLToPath } from "node:url";
import { safeImageUrl, STORE_IMAGE_HOSTS, imageKey, MAX_BYTES } from "../src/policy.js";
let mf;
let calls;
let reply;
const target = "https://rimage.ripley.cl/home.ripley/Attachment/test.jpg";
const requestUrl = value => `https://images.example.com/img?u=${encodeURIComponent(value)}`;
beforeEach(() => {
  calls = [];
  reply = () => new Response(new Uint8Array([255, 216, 255, 0]), { headers: { "content-type": "image/jpeg" } });
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: [
      { type: "ESModule", path: fileURLToPath(new URL("../src/index.js", import.meta.url)) },
      { type: "ESModule", path: fileURLToPath(new URL("../src/policy.js", import.meta.url)) },
    ],
    compatibilityDate: "2026-12-01", bindings: { IMAGES_ENABLED: "true" }, r2Buckets: ["IMAGES"],
    outboundService: request => { calls.push(request); return reply(request); },
  }));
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
    await mf.setOptions(convertV4MiniflareOptions({ modules: [
      { type: "ESModule", path: fileURLToPath(new URL("../src/index.js", import.meta.url)) },
      { type: "ESModule", path: fileURLToPath(new URL("../src/policy.js", import.meta.url)) },
    ], compatibilityDate: "2026-12-01", r2Buckets: ["IMAGES"] }));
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
});

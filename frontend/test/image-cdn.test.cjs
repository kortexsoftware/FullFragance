/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const load = require("./load-source.cjs");
const Module = require("node:module");
test("image CDN is opt-in and includes Ripley and alternative candidates", t => {
  const previous = process.env.NEXT_PUBLIC_IMAGE_CDN_URL;
  t.after(() => { if (previous === undefined) delete process.env.NEXT_PUBLIC_IMAGE_CDN_URL; else process.env.NEXT_PUBLIC_IMAGE_CDN_URL = previous; });
  const { productImageUrl, originalProductImageUrl, productImageCandidates, apiUrl } = load(path.resolve(__dirname, "../src/shared/api/client.ts"));
  delete process.env.NEXT_PUBLIC_IMAGE_CDN_URL;
  const ripley = "https://rimage.ripley.cl/home.ripley/Attachment/test.jpg";
  const shopify = "https://cdn.shopify.com/image.jpg?a=1&b=2";
  assert.equal(productImageUrl(shopify), shopify);
  assert.equal(productImageUrl(ripley), `${apiUrl()}/images/ripley?url=${encodeURIComponent(ripley)}`);
  assert.deepEqual(productImageCandidates({ imageUrl: ripley }), [originalProductImageUrl(ripley)]);
  process.env.NEXT_PUBLIC_IMAGE_CDN_URL = "https://images.example.com/";
  assert.equal(productImageUrl(ripley), `https://images.example.com/img?u=${encodeURIComponent(ripley)}`);
  assert.equal(productImageUrl(shopify), `https://images.example.com/img?u=${encodeURIComponent(shopify)}`);
  assert.equal(productImageUrl(null), null);
  assert.equal(originalProductImageUrl(shopify), shopify, "metadata stays independent from the Worker");
  assert.deepEqual(productImageCandidates({ imageUrl: ripley, imageUrls: [ripley, shopify] }), [
    productImageUrl(ripley), productImageUrl(shopify), originalProductImageUrl(ripley), shopify, ripley,
  ]);
  assert.equal(productImageUrl("/local.jpg"), "/local.jpg");
});
test("image error handling reaches the original URL after Worker failures", t => {
  const previous = process.env.NEXT_PUBLIC_IMAGE_CDN_URL;
  process.env.NEXT_PUBLIC_IMAGE_CDN_URL = "https://images.example.com";
  t.after(() => { if (previous === undefined) delete process.env.NEXT_PUBLIC_IMAGE_CDN_URL; else process.env.NEXT_PUBLIC_IMAGE_CDN_URL = previous; });
  let state;
  const originalLoad = Module._load;
  t.mock.method(Module, "_load", function (name, ...args) {
    if (name === "react") return { useState: initial => {
      state ??= initial;
      return [state, update => { state = update(state); }];
    } };
    return originalLoad.call(this, name, ...args);
  });
  const { productImageCandidates } = load(path.resolve(__dirname, "../src/shared/api/client.ts"));
  const { useImageFallback } = load(path.resolve(__dirname, "../src/shared/hooks/useImageFallback.ts"));
  const raw = "https://cdn.shopify.com/test.jpg";
  const candidates = productImageCandidates({ imageUrl: raw });
  const first = useImageFallback(candidates);
  assert.match(first.image, /^https:\/\/images.example.com\/img\?/);
  first.markFailed(first.image);
  assert.equal(useImageFallback(candidates).image, raw);
});

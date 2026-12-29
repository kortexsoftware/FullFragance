/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const load = require("./load-source.cjs");
test("image CDN is opt-in and includes Ripley and alternative candidates", t => {
  const previous = process.env.NEXT_PUBLIC_IMAGE_CDN_URL;
  t.after(() => { if (previous === undefined) delete process.env.NEXT_PUBLIC_IMAGE_CDN_URL; else process.env.NEXT_PUBLIC_IMAGE_CDN_URL = previous; });
  const { productImageUrl, productImageCandidates, apiUrl } = load(path.resolve(__dirname, "../src/shared/api/client.ts"));
  delete process.env.NEXT_PUBLIC_IMAGE_CDN_URL;
  const ripley = "https://rimage.ripley.cl/home.ripley/Attachment/test.jpg";
  const shopify = "https://cdn.shopify.com/image.jpg?a=1&b=2";
  assert.equal(productImageUrl(shopify), shopify);
  assert.equal(productImageUrl(ripley), `${apiUrl()}/images/ripley?url=${encodeURIComponent(ripley)}`);
  process.env.NEXT_PUBLIC_IMAGE_CDN_URL = "https://images.example.com/";
  assert.equal(productImageUrl(ripley), `https://images.example.com/img?u=${encodeURIComponent(ripley)}`);
  assert.equal(productImageUrl(shopify), `https://images.example.com/img?u=${encodeURIComponent(shopify)}`);
  assert.equal(productImageUrl(null), null);
  assert.equal(productImageCandidates({ imageUrl: ripley, imageUrls: [ripley, shopify] }).length, 2);
});

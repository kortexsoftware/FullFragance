const test = require("node:test");
const assert = require("node:assert/strict");
const util = require("node:util");

test("image proxy shares concurrent downloads, caches bytes and retries missing images", async t => {
  let downloads = 0;
  let fails = false;
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
  t.mock.method(util, "promisify", () => async () => {
    downloads += 1;
    await new Promise(resolve => setImmediate(resolve));
    if (fails) throw new Error("not found");
    return { stdout: jpeg };
  });
  const { ripleyImage } = require("../src/controllers/imageController");
  function response() {
    return { headers: {}, set(headers) { Object.assign(this.headers, headers); }, send(body) { this.body = body; } };
  }
  const req = name => ({ params: {}, query: { url: `https://rimage.ripley.cl/home.ripley/Attachment/${name}.jpg` } });
  const next = error => { throw error; };
  const first = response(), second = response(), third = response();
  await Promise.all([ripleyImage(req("test"), first, next), ripleyImage(req("test"), second, next)]);
  await ripleyImage(req("test"), third, next);
  assert.equal(downloads, 1);
  assert.deepEqual(third.body, jpeg);
  assert.equal(third.headers["Content-Type"], "image/jpeg");
  assert.match(third.headers["Cache-Control"], /max-age=604800/);
  assert.doesNotMatch(third.headers["Cache-Control"], /immutable/);
  fails = true;
  await assert.rejects(ripleyImage(req("missing"), response(), next), { status: 404 });
  fails = false;
  await ripleyImage(req("missing"), response(), next);
  assert.equal(downloads, 3);
});

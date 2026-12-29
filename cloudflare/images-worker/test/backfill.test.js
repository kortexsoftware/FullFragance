import { expect, it, vi } from "vitest";
import { backfill } from "../scripts/backfill.mjs";
const urls = ["https://127.0.0.1/private", "https://cdn.shopify.com/test.png"];
function database() {
  return { query: vi.fn(async (_sql, [after]) => ({ rows: after === null ? urls.map(image_url => ({ image_url })) : [] })) };
}
it("dry-run uses short SELECTs with keyset pagination and never contacts the Worker", async () => {
  const client = database();
  const fetchImage = vi.fn();
  const pause = vi.fn();
  expect(await backfill(client, { fetchImage, pause })).toEqual({ read: 2, allowed: 1, skipped: 1, warmed: 0, failed: 0, dryRun: true });
  expect(fetchImage).not.toHaveBeenCalled();
  expect(pause).not.toHaveBeenCalled();
  for (const [sql] of client.query.mock.calls) expect(sql).toMatch(/^SELECT DISTINCT.*ORDER BY image_url LIMIT 200$/);
  expect(client.query.mock.calls.map(([, params]) => params)).toEqual([[null], [urls.at(-1)]]);
});
it("apply completes SELECT before HTTP and throttles downloads without a transaction", async () => {
  const client = database();
  const pause = vi.fn();
  const fetchImage = vi.fn(async () => {
    expect(client.query.mock.calls).toHaveLength(1);
    expect(pause).toHaveBeenCalledWith(2100);
    return new Response("image");
  });
  expect((await backfill(client, { apply: true, cdnUrl: "https://images.example.com", fetchImage, pause })).warmed).toBe(1);
  expect(fetchImage.mock.calls[0][0]).toBe("https://images.example.com/img?u=https%3A%2F%2Fcdn.shopify.com%2Ftest.png");
});
it("propagates failed SELECTs and counts failed downloads", async () => {
  expect((await backfill(database(), { apply: true, cdnUrl: "https://images.example.com", pause: async () => {}, fetchImage: async () => { throw new Error("offline"); } })).failed).toBe(1);
  const broken = { query: vi.fn(async () => { throw new Error("offline"); }) };
  await expect(backfill(broken)).rejects.toThrow("offline");
  expect(broken.query).toHaveBeenCalledTimes(1);
});

import { expect, it, vi } from "vitest";
import { backfill } from "../scripts/backfill.mjs";
function database() {
  let reads = 0;
  return { query: vi.fn(async sql => ({ rows: sql.startsWith("FETCH") && reads++ === 0 ? [
    { image_url: "https://cdn.shopify.com/test.png" }, { image_url: "https://127.0.0.1/private" },
  ] : [] })) };
}
it("dry-run reads a read-only transaction without contacting the Worker", async () => {
  const client = database();
  const fetchImage = vi.fn();
  expect(await backfill(client, { fetchImage })).toEqual({ read: 2, allowed: 1, skipped: 1, warmed: 0, failed: 0, dryRun: true });
  expect(fetchImage).not.toHaveBeenCalled();
  expect(client.query.mock.calls[0][0]).toBe("BEGIN READ ONLY");
  expect(client.query.mock.calls.at(-1)[0]).toBe("ROLLBACK");
});
it("apply warms only allowed images without exposing DB credentials", async () => {
  const fetchImage = vi.fn(async () => new Response("image"));
  expect((await backfill(database(), { apply: true, cdnUrl: "https://images.example.com", fetchImage })).warmed).toBe(1);
  expect(fetchImage.mock.calls[0][0]).toBe("https://images.example.com/img?u=https%3A%2F%2Fcdn.shopify.com%2Ftest.png");
});
it("rolls back after database failures and counts failed downloads", async () => {
  const client = database();
  expect((await backfill(client, { apply: true, cdnUrl: "https://images.example.com", fetchImage: async () => { throw new Error("offline"); } })).failed).toBe(1);
  const broken = { query: vi.fn(async sql => { if (sql.startsWith("DECLARE")) throw new Error("offline"); return { rows: [] }; }) };
  await expect(backfill(broken)).rejects.toThrow("offline");
  expect(broken.query.mock.calls.at(-1)[0]).toBe("ROLLBACK");
});

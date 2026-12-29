import { timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) return Response.json({ error: "Revalidación no configurada." }, { status: 503, headers });
  const supplied = Buffer.from(request.headers.get("x-revalidate-secret") ?? "");
  const expected = Buffer.from(secret);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return Response.json({ error: "No autorizado." }, { status: 401, headers });
  }
  let body: unknown;
  try { body = await request.json(); } catch {
    return Response.json({ error: "JSON inválido." }, { status: 400, headers });
  }
  const tags = body && typeof body === "object" && "tags" in body ? body.tags : null;
  if (!Array.isArray(tags) || !tags.length || tags.length > 128 ||
      !tags.every(tag => typeof tag === "string" && tag.length <= 256 &&
        (["home", "catalog", "reviews"].includes(tag) || /^perfume:[^\s]+$/.test(tag)))) {
    return Response.json({ error: "Tags inválidos." }, { status: 400, headers });
  }
  const unique = [...new Set<string>(tags)];
  // El webhook debe expirar los datos antes de la próxima lectura, sin SWR.
  for (const tag of unique) revalidateTag(tag, { expire: 0 });
  return Response.json({ revalidated: true, tags: unique }, { headers });
}

import { ImageResponse } from "next/og";
import { api } from "@/shared/api/client";
import { cleanGiftIds, cleanGiftText, giftListPreview, MAX_MESSAGE, MAX_NAME } from "@/features/gift-lists/domain/giftLists";

// Miniatura al compartir una lista por WhatsApp o redes. Todo sale de los ids
// de la URL y del resumen público cacheado: no se guarda ni inventa ningún dato.
const money = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const GOLD = "#c9a46a";
const INK = "#141210";
const CREAM = "#f4efe6";
const MUTED = "#cfc6b8";
const CACHE = "public, max-age=300, s-maxage=300, stale-while-revalidate=600";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const ids = cleanGiftIds(params.get("ids") ?? undefined);
  const name = cleanGiftText(params.get("nombre") ?? undefined, MAX_NAME);
  const message = cleanGiftText(params.get("mensaje") ?? undefined, MAX_MESSAGE);
  const result = ids.length ? await api.giftList(ids).catch(() => null) : null;
  const preview = giftListPreview(ids, name, message, result?.summary);
  const title = preview.title.replace(" | FullFragance", "");
  const summary = result?.summary;
  const total = summary && summary.count > 0 && summary.pricedCount === summary.count
    ? `Desde ${money.format(summary.cheapestTotal)} en total`
    : "";
  const meta = [ids.length ? `${ids.length} ${ids.length === 1 ? "perfume" : "perfumes"}` : "", total].filter(Boolean).join("  ·  ");
  const items = (result?.items ?? []).slice(0, 3);
  const extra = (summary?.count ?? ids.length) - items.length;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 76px",
          background: `radial-gradient(circle at 100% 0%, rgba(170, 126, 63, 0.35), transparent 55%), ${INK}`,
          color: CREAM,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 12, height: 12, borderRadius: 6, background: GOLD }} />
          <div style={{ fontSize: 24, letterSpacing: 7, color: GOLD }}>FULLFRAGANCE · LISTA DE REGALOS</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 60, fontWeight: 700, lineHeight: 1.08, maxWidth: 1040 }}>{title}</div>
          {meta ? <div style={{ fontSize: 27, color: MUTED }}>{meta}</div> : null}
          {message ? <div style={{ fontSize: 22, color: MUTED, maxWidth: 1000 }}>{`"${message}"`}</div> : null}
          {items.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", marginTop: 14, borderTop: "1px solid rgba(201, 164, 106, 0.35)" }}>
              {items.map(item => (
                <div key={item.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 24, padding: "12px 0", borderBottom: "1px solid rgba(201, 164, 106, 0.18)", fontSize: 25 }}>
                  <div style={{ display: "flex", flexDirection: "column", maxWidth: 760 }}>
                    <div style={{ fontSize: 17, color: GOLD }}>{item.brand}</div>
                    <div style={{ color: CREAM }}>{item.name}</div>
                  </div>
                  <div style={{ color: GOLD, fontWeight: 700 }}>{item.minPrice ? money.format(item.minPrice) : "Sin stock"}</div>
                </div>
              ))}
              {extra > 0 ? <div style={{ fontSize: 21, color: MUTED, paddingTop: 10 }}>y {extra} {extra === 1 ? "perfume más" : "perfumes más"}</div> : null}
            </div>
          ) : null}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 21, color: MUTED }}>
          <div>Compara precios y tiendas en Chile</div>
          <div style={{ color: GOLD }}>fullfragance.cl/listas</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "Cache-Control": CACHE } },
  );
}

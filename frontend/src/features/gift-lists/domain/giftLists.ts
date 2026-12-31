import type { GiftListResult } from "@/shared/api/types";

export const MAX_GIFT_IDS = 30;
export const MAX_NAME = 60;
export const MAX_MESSAGE = 240;
const VALID_ID = /^[A-Za-z0-9_-]{1,120}$/;
const SITE_URL = "https://fullfragance.cl";

/** Acepta listas de la URL (separadas por coma) o arreglos, sin duplicados. */
export function cleanGiftIds(raw: string | string[] | undefined | null): string[] {
  const parts = Array.isArray(raw) ? raw : String(raw ?? "").split(",");
  const seen = new Set<string>();
  for (const part of parts) {
    const id = String(part ?? "").trim();
    if (!VALID_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    if (seen.size === MAX_GIFT_IDS) break;
  }
  return [...seen];
}

export function cleanGiftText(value: string | undefined, max: number): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Enlace desde la ficha de un perfume para abrir /listas con ese id precargado. */
export function giftListAddUrl(id: string): string {
  const clean = cleanGiftIds([id])[0];
  return clean ? `/listas?add=${encodeURIComponent(clean)}` : "/listas";
}

/** La lista entera vive en el enlace: no hay tabla ni sesión que la guarde. */
export function giftListShareUrl(ids: string[], name: string, message = ""): string {
  const params = new URLSearchParams();
  if (ids.length) params.set("ids", ids.join(","));
  const cleanName = cleanGiftText(name, MAX_NAME);
  if (cleanName) params.set("nombre", cleanName);
  const cleanMessage = cleanGiftText(message, MAX_MESSAGE);
  if (cleanMessage) params.set("mensaje", cleanMessage);
  const query = params.toString();
  return `${SITE_URL}/listas${query ? `?${query}` : ""}`;
}

export function giftListShareData(ids: string[], name: string, message: string, summary?: GiftListResult["summary"] | null): ShareData {
  const title = cleanGiftText(name, MAX_NAME) || "Lista de regalos";
  const total = summary?.pricedCount && summary.pricedCount === summary.count ? ` Desde $${summary.cheapestTotal.toLocaleString("es-CL")} en total.` : "";
  const note = cleanGiftText(message, MAX_MESSAGE);
  return {
    title: `${title} | FullFragance`,
    text: `Mira mi lista "${title}" de perfumes en FullFragance.${total}${note ? ` ${note}` : ""} Compara precios y tiendas.`,
    url: giftListShareUrl(ids, name, message),
  };
}

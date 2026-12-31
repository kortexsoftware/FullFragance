import type { GiftListResult } from "@/shared/api/types";

export const GIFT_LISTS_KEY = "fullfragrance_gift_lists";
export const MAX_GIFT_IDS = 30;
export const MAX_NAME = 60;
export const MAX_MESSAGE = 240;
const VALID_ID = /^[A-Za-z0-9_-]{1,120}$/;
const SITE_URL = "https://fullfragance.cl";

export type SavedGiftList = {
  id: string;
  name: string;
  message: string;
  ids: string[];
  createdAt: string;
};

type SimpleStorage = Pick<Storage, "getItem" | "setItem">;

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

function isValidList(value: unknown): value is SavedGiftList {
  if (!value || typeof value !== "object") return false;
  const list = value as Record<string, unknown>;
  return typeof list.id === "string" && typeof list.name === "string" &&
    typeof list.message === "string" && Array.isArray(list.ids) && typeof list.createdAt === "string";
}

export function readSavedGiftLists(storage?: SimpleStorage | null): SavedGiftList[] {
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(storage.getItem(GIFT_LISTS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidList).map(list => ({
      ...list,
      ids: cleanGiftIds(list.ids),
      name: cleanGiftText(list.name, MAX_NAME),
      message: cleanGiftText(list.message, MAX_MESSAGE),
    })).filter(list => list.ids.length > 0).slice(0, 20);
  } catch {
    return [];
  }
}

export function writeSavedGiftLists(storage: SimpleStorage | null | undefined, lists: SavedGiftList[]) {
  if (!storage) return;
  try { storage.setItem(GIFT_LISTS_KEY, JSON.stringify(lists.slice(0, 20))); } catch { /* Almacenamiento desactivado. */ }
}

export function upsertSavedGiftList(storage: SimpleStorage | null | undefined, entry: Omit<SavedGiftList, "id" | "createdAt">): SavedGiftList[] {
  const lists = readSavedGiftLists(storage);
  const signature = entry.ids.join(",");
  const name = cleanGiftText(entry.name, MAX_NAME);
  // Si la persona edita una lista ya guardada (cambia perfumes o mensaje),
  // reemplaza la entrada en vez de acumular duplicados con el mismo nombre.
  const rest = lists.filter(list => name
    ? list.name !== name
    : list.name !== "" || list.ids.join(",") !== signature);
  const next: SavedGiftList = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    message: cleanGiftText(entry.message, MAX_MESSAGE),
    ids: cleanGiftIds(entry.ids),
    createdAt: new Date().toISOString(),
  };
  const updated = [next, ...rest].slice(0, 20);
  writeSavedGiftLists(storage, updated);
  return updated;
}

export function deleteSavedGiftList(storage: SimpleStorage | null | undefined, id: string): SavedGiftList[] {
  const updated = readSavedGiftLists(storage).filter(list => list.id !== id);
  writeSavedGiftLists(storage, updated);
  return updated;
}

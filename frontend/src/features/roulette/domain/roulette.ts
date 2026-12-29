import { countStores } from "@/features/catalog/domain/stores";
import type { RouletteItem } from "@/shared/api/types";

export type RouletteFilters = {
  budget: "low" | "mid" | "any";
  /** Vacío = todas las categorías. */
  segment: "" | "designer" | "niche" | "arabic";
  /** Vacío = todo público. */
  gender: "" | "Femenino" | "Unisex" | "Masculino";
};

export const DEFAULT_FILTERS: RouletteFilters = { budget: "low", segment: "arabic", gender: "Unisex" };

export const BUDGET_OPTIONS = [
  { value: "low", label: "Hasta $30.000" },
  { value: "mid", label: "$30–60 mil" },
  { value: "any", label: "Sin límite" },
] as const;

export const SEGMENT_OPTIONS = [
  { value: "arabic", label: "Árabes" },
  { value: "designer", label: "Diseñador" },
  { value: "niche", label: "Nicho" },
] as const;

export const GENDER_OPTIONS = [
  { value: "Femenino", label: "Mujer" },
  { value: "Unisex", label: "Unisex" },
  { value: "Masculino", label: "Hombre" },
] as const;

/** Consulta canónica: la misma combinación siempre usa la misma URL y el mismo caché. */
export function rouletteQuery({ budget, segment, gender }: RouletteFilters) {
  const params = new URLSearchParams({ budget });
  if (segment) params.set("segment", segment);
  if (gender) params.set("gender", gender);
  return params.toString();
}

/**
 * Elige al azar un perfume que aún no haya salido. Cuando ya salieron todos
 * vuelve a empezar, sin repetir el último (si hay otro disponible).
 */
export function pickPerfume<T extends { id: string }>(pool: T[], seen: ReadonlySet<string>, lastId: string | null, random = Math.random) {
  const fresh = pool.filter(item => !seen.has(item.id));
  const others = pool.filter(item => item.id !== lastId);
  const choices = fresh.length ? fresh : others.length ? others : pool;
  if (!choices.length) return null;
  return { item: choices[Math.floor(random() * choices.length)], exhausted: fresh.length <= 1 };
}

const DECOYS = 8;
const LAPS = 3;

/**
 * Frascos que pasan antes del elegido. Son pocos y se repiten para no descargar
 * una foto por casilla; se evitan las de Ripley, que pasan por nuestro backend.
 */
export function reelDecoys(pool: RouletteItem[], chosenId: string) {
  const others = pool.filter(item => item.id !== chosenId);
  const direct = others.filter(item => !/\.ripley\.cl\//i.test(item.imageUrl ?? ""));
  const decoys = (direct.length ? direct : others).slice(0, DECOYS);
  return Array.from({ length: LAPS }, () => decoys).flat();
}

export function rouletteStoreCount(item: Pick<RouletteItem, "offers" | "affiliateLinks">) {
  return countStores(item.offers, item.affiliateLinks);
}

export function whatsappShareUrl(name: string, id: string, price: string) {
  const text = `La ruleta de FullFragance me recomendó ${name}, desde ${price}. Míralo aquí: https://fullfragance.cl/perfumes/${encodeURIComponent(id)}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

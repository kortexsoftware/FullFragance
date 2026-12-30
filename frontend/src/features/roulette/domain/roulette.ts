import { countStores } from "@/features/catalog/domain/stores";
import type { RouletteItem, RoulettePool } from "@/shared/api/types";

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
export function rouletteQuery({ budget, segment, gender }: RouletteFilters, cursor?: { seed: number; page: number }) {
  const params = new URLSearchParams({ budget });
  if (segment) params.set("segment", segment);
  if (gender) params.set("gender", gender);
  if (cursor) {
    params.set("seed", String(cursor.seed));
    params.set("page", String(cursor.page));
  }
  return params.toString();
}

/**
 * Elige sólo perfumes nuevos. Agotar una página no reinicia la sesión.
 */
export function pickPerfume<T extends { id: string }>(pool: T[], seen: ReadonlySet<string>, lastId: string | null, random = Math.random) {
  const fresh = pool.filter(item => !seen.has(item.id));
  const others = fresh.filter(item => item.id !== lastId);
  const choices = others.length ? others : fresh;
  if (!choices.length) return null;
  return { item: choices[Math.floor(random() * choices.length)], exhausted: fresh.length <= 1 };
}

export type RouletteSession = { pool: RoulettePool | null; completed: boolean };

/** Sólo pide la próxima página cuando ya se usaron todos sus perfumes nuevos. */
export async function nextRoulettePick(session: RouletteSession, seen: Set<string>, lastId: string | null,
  loadPool: (cursor?: { seed: number; page: number }) => Promise<RoulettePool>, random = Math.random) {
  if (!session.pool) session.pool = await loadPool();
  while (true) {
    const pool = session.pool;
    const picked = pickPerfume(pool.items, seen, lastId, random);
    if (picked) {
      seen.add(picked.item.id);
      session.completed = picked.exhausted && !pool.hasMore;
      return { item: picked.item, pool: pool.items, completed: session.completed };
    }
    if (!pool.hasMore) {
      session.completed = true;
      return null;
    }
    // La semilla de la primera página se conserva incluso al pasar los 5 minutos.
    session.pool = await loadPool({ seed: pool.seed, page: pool.page + 1 });
  }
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

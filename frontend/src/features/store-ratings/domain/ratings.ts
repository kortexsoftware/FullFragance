import { storeLabels } from "@/features/catalog/domain/stores";
import type { StoreRating } from "@/shared/api/types";

export const VOTE_STORAGE_KEY = "fullfragrance_store_votes";

export type StoreOption = { id: string; name: string };

/** Lista única de tiendas calificables, ordenada por nombre visible. */
export const RATEABLE_STORES: StoreOption[] = Object.entries(storeLabels)
  .map(([id, name]) => ({ id, name }))
  .sort((first, second) => first.name.localeCompare(second.name, "es"));

const validScore = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5;

type SimpleStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Recuerda en este navegador el voto de cada persona para permitir cambiarlo. */
export function readLocalVotes(storage?: SimpleStorage | null): Record<string, number> {
  if (!storage) return {};
  try {
    const parsed: unknown = JSON.parse(storage.getItem(VOTE_STORAGE_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const votes: Record<string, number> = {};
    for (const [storeId, score] of Object.entries(parsed as Record<string, unknown>)) {
      if (validScore(score)) votes[storeId] = score;
    }
    return votes;
  } catch {
    return {};
  }
}

export function saveLocalVote(storage: SimpleStorage | null | undefined, storeId: string, score: number) {
  if (!storage || !validScore(score)) return;
  const votes = { ...readLocalVotes(storage), [storeId]: score };
  try { storage.setItem(VOTE_STORAGE_KEY, JSON.stringify(votes)); } catch { /* Almacenamiento desactivado. */ }
}

export function removeLocalVote(storage: SimpleStorage | null | undefined, storeId: string) {
  if (!storage) return;
  const votes = readLocalVotes(storage);
  delete votes[storeId];
  try { storage.setItem(VOTE_STORAGE_KEY, JSON.stringify(votes)); } catch { /* Almacenamiento desactivado. */ }
}

export function averageLabel(rating?: StoreRating) {
  if (!rating || !rating.count || rating.average === null) return "Sin votos todavía";
  const average = rating.average.toFixed(1).replace(".", ",");
  return `${average} / 5 · ${rating.count} ${rating.count === 1 ? "voto" : "votos"}`;
}

import type { ApiNote, NotesRecommendationResult } from "@/shared/api/types";

export const MAX_SELECTED_NOTES = 5;
const VALID_ID = /^n\d{1,3}$/;
const SITE_URL = "https://fullfragance.cl";

export type NoteGender = "" | "Masculino" | "Femenino" | "Unisex";

export function cleanNoteIds(raw: string | string[] | undefined | null): string[] {
  const parts = Array.isArray(raw) ? raw : String(raw ?? "").split(",");
  const seen = new Set<string>();
  for (const part of parts) {
    const id = String(part ?? "").trim().toLowerCase();
    if (!VALID_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    if (seen.size === MAX_SELECTED_NOTES) break;
  }
  return [...seen];
}

export function cleanNoteGender(raw: string | undefined | null): NoteGender {
  const value = String(raw ?? "").trim();
  return value === "Masculino" || value === "Femenino" || value === "Unisex" ? value : "";
}

export function noteNames(notes: ApiNote[], ids: string[]): string[] {
  const byId = new Map(notes.map(note => [note.id, note.name]));
  return ids.map(id => byId.get(id)).filter((name): name is string => Boolean(name));
}

export function notesPageUrl(ids: string[], gender: NoteGender = ""): string {
  const params = new URLSearchParams();
  if (ids.length) params.set("notes", ids.join(","));
  if (gender) params.set("genero", gender);
  const query = params.toString();
  return `/notas${query ? `?${query}` : ""}`;
}

export function notesShareUrl(ids: string[], gender: NoteGender = ""): string {
  return `${SITE_URL}${notesPageUrl(ids, gender)}`;
}

export function notesShareData(ids: string[], names: string[], total: number, gender: NoteGender = ""): ShareData {
  const picked = names.length ? names.join(", ") : "mis notas favoritas";
  const count = total > 0 ? ` Encontré ${total} ${total === 1 ? "perfume" : "perfumes"} que coinciden.` : "";
  return {
    title: `${picked} | Notas favoritas en FullFragance`,
    text: `Mira perfumes con ${picked} en FullFragance.${count} Compara precios y tiendas.`,
    url: notesShareUrl(ids, gender),
  };
}

export function notesSummary(result: NotesRecommendationResult | null): string {
  if (!result || !result.selectedNotes.length) return "Elige notas que te gusten y te mostraremos perfumes que combinan con ellas.";
  if (result.total === 0) return "No encontramos perfumes comparables con esa combinación por ahora. Prueba quitando una nota o cambiando el género.";
  return `${result.total} ${result.total === 1 ? "perfume coincide" : "perfumes coinciden"} con ${result.selectedNotes.map(note => note.name).join(", ")}.`;
}

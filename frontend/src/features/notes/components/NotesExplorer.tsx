"use client";

import { useEffect, useState } from "react";
import { ApiError, api } from "@/shared/api/client";
import type { ApiNote, NotesRecommendationResult } from "@/shared/api/types";
import { shareProduct } from "@/features/catalog/domain/shareProduct";
import { MAX_SELECTED_NOTES, cleanNoteIds, noteNames, notesPageUrl, notesShareData, notesSummary, type NoteGender } from "../domain/notePreferences";
import { NotesPicker } from "./NotesPicker";
import { NotesResults } from "./NotesResults";
import styles from "./notes.module.css";

type Props = {
  notes: ApiNote[];
  initialSelectedIds: string[];
  initialGender: NoteGender;
  initialResult: NotesRecommendationResult | null;
};

export function NotesExplorer({ notes, initialSelectedIds, initialGender, initialResult }: Props) {
  const [selectedIds, setSelectedIds] = useState(initialSelectedIds);
  const [gender, setGender] = useState<NoteGender>(initialGender);
  const [result, setResult] = useState<NotesRecommendationResult | null>(initialResult);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.history.replaceState(null, "", notesPageUrl(selectedIds, gender));
  }, [selectedIds, gender]);

  useEffect(() => {
    if (!selectedIds.length) {
      setResult({ ids: [], selectedNotes: [], total: 0, items: [], gender, limit: 12 });
      setError("");
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api.recommendationsByNotes(selectedIds, { gender, limit: 12 })
      .then(data => { if (!controller.signal.aborted) setResult(data); })
      .catch(reason => {
        if (controller.signal.aborted) return;
        setError(reason instanceof ApiError ? reason.message : "No se pudieron cargar recomendaciones para estas notas.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selectedIds, gender]);

  function toggle(noteId: string) {
    setStatus("");
    setSelectedIds(current => {
      if (current.includes(noteId)) return current.filter(id => id !== noteId);
      if (current.length >= MAX_SELECTED_NOTES) return current;
      return [...current, noteId];
    });
  }

  async function share() {
    const names = noteNames(notes, selectedIds);
    const outcome = await shareProduct(notesShareData(selectedIds, names, result?.total ?? 0, gender), navigator);
    if (outcome === "copied") setStatus("Enlace copiado.");
    else if (outcome === "manual") setStatus("No se pudo copiar automáticamente.");
    else if (outcome === "shared") setStatus("");
  }

  const summary = notesSummary(result);
  const hasSelection = selectedIds.length > 0;

  return (
    <div className={styles.page}>
      <div className={styles.layout}>
        <NotesPicker notes={notes} selectedIds={selectedIds} onToggle={toggle} />

        <section className={styles.results} aria-label="Recomendaciones por notas">
          <div className={styles.toolbar}>
            <p className={styles.summary}>{error || summary}</p>
            <div className={styles.actions}>
              <select className={styles.select} aria-label="Filtrar por género" value={gender} onChange={event => { setStatus(""); setGender(event.target.value as NoteGender); }}>
                <option value="">Cualquier género</option>
                <option value="Femenino">Femenino</option>
                <option value="Masculino">Masculino</option>
                <option value="Unisex">Unisex</option>
              </select>
              <button type="button" className={styles.ghost} onClick={() => { setSelectedIds([]); setStatus(""); }} disabled={!hasSelection}>Limpiar</button>
              <button type="button" className={styles.shareBtn} onClick={share} disabled={!hasSelection}>Compartir</button>
            </div>
          </div>

          {status ? <p className={styles.hint} role="status">{status}</p> : null}
          {!hasSelection ? <p className={styles.empty}>Selecciona una o varias notas a la izquierda. Por ejemplo: vainilla, jazmín o bergamota.</p> : null}
          {hasSelection && !loading && !error && result?.total === 0 ? <p className={styles.empty}>{summary}</p> : null}
          {hasSelection ? <NotesResults items={result?.items ?? []} loading={loading} /> : null}
        </section>
      </div>
    </div>
  );
}

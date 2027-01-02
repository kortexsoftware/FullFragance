"use client";

import type { ApiNote } from "@/shared/api/types";
import { MAX_SELECTED_NOTES } from "../domain/notePreferences";
import styles from "./notes.module.css";

const iconFor = (family: string) => {
  const value = family.toLowerCase();
  if (value.includes("amader")) return "tree" as const;
  if (value.includes("floral")) return "flower" as const;
  return "leaf" as const;
};

type Props = {
  notes: ApiNote[];
  selectedIds: string[];
  onToggle: (noteId: string) => void;
};

export function NotesPicker({ notes, selectedIds, onToggle }: Props) {
  const families = Array.from(new Set(notes.map(note => note.family)));
  const selected = new Set(selectedIds);
  return (
    <div className={styles.picker}>
      <div className={styles.pickerHead}>
        <div>
          <p className={styles.eyebrow}>Tus notas favoritas</p>
          <h2 className={styles.pickerTitle}>Elige hasta {MAX_SELECTED_NOTES} notas</h2>
        </div>
        <span className={styles.counter} aria-live="polite">{selectedIds.length} / {MAX_SELECTED_NOTES}</span>
      </div>
      <div className={styles.families}>
        {families.map(family => (
          <section key={family} className={styles.family} aria-label={family}>
            <div className={styles.familyHead}>
              <span className={styles.familyName}>{family}</span>
            </div>
            <div className={styles.chips}>
              {notes.filter(note => note.family === family).map(note => {
                const active = selected.has(note.id);
                const disabled = !active && selectedIds.length >= MAX_SELECTED_NOTES;
                return (
                  <button
                    key={note.id}
                    type="button"
                    className={active ? styles.chipActive : styles.chip}
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => onToggle(note.id)}
                    title={note.description}
                  >
                    <span className={styles.chipName}>{note.name}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      <p className={styles.hint}>Toca una nota para agregarla o quitarla. Pasar el mouse muestra su descripción.</p>
    </div>
  );
}

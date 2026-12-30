"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ApiError, api } from "@/shared/api/client";
import type { StoreRating } from "@/shared/api/types";
import { RATEABLE_STORES, averageLabel, readLocalVotes, removeLocalVote, saveLocalVote } from "../domain/ratings";
import styles from "./storeRatings.module.css";

const STAR_LABELS = ["", "Mala", "Regular", "Aceptable", "Buena", "Excelente"];
const byStore = (ratings: StoreRating[]) => Object.fromEntries(ratings.map(rating => [rating.storeId, rating]));

/**
 * Calificación abierta de las tiendas del comparador: cada persona elige de 1 a
 * 5 estrellas, puede cambiar su voto y puede retirarlo. El promedio se calcula
 * en el backend sin guardar IP ni datos personales.
 */
export function StoreRatings({ initialRatings }: { initialRatings: StoreRating[] }) {
  const [ratings, setRatings] = useState<Record<string, StoreRating>>(() => byStore(initialRatings));
  const [myVotes, setMyVotes] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  // Campo trampa para bots: invisible para personas y lectores de pantalla.
  const [website, setWebsite] = useState("");

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) setMyVotes(readLocalVotes(typeof window !== "undefined" ? window.localStorage : null));
    });
    api.storeRatings().then(fresh => {
      if (active) setRatings(byStore(fresh));
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  async function vote(storeId: string, score: number) {
    if (saving) return;
    setSaving(storeId);
    setMessage(null);
    try {
      const rating = await api.rateStore(storeId, score, website);
      setRatings(current => ({ ...current, [storeId]: rating }));
      setMyVotes(current => ({ ...current, [storeId]: score }));
      saveLocalVote(typeof window !== "undefined" ? window.localStorage : null, storeId, score);
      setMessage({ kind: "ok", text: "¡Gracias! Tu calificación quedó guardada. Puedes cambiarla o retirarla cuando quieras." });
    } catch (reason) {
      setMessage({ kind: "error", text: reason instanceof ApiError ? reason.message : "No se pudo guardar tu calificación." });
    } finally {
      setSaving(null);
    }
  }

  async function clearVote(storeId: string) {
    if (saving) return;
    setSaving(storeId);
    setMessage(null);
    try {
      const rating = await api.removeStoreRating(storeId);
      setRatings(current => ({ ...current, [storeId]: rating }));
      setMyVotes(current => {
        const next = { ...current };
        delete next[storeId];
        return next;
      });
      removeLocalVote(typeof window !== "undefined" ? window.localStorage : null, storeId);
      setMessage({ kind: "ok", text: "Se retiró tu calificación." });
    } catch (reason) {
      setMessage({ kind: "error", text: reason instanceof ApiError ? reason.message : "No se pudo retirar tu calificación." });
    } finally {
      setSaving(null);
    }
  }

  return (
    <section aria-label="Calificaciones de tiendas">
      <input className={styles.trap} value={website} onChange={event => setWebsite(event.target.value)} name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
      {message && (
        <p className={message.kind === "error" ? styles.error : styles.notice} role={message.kind === "error" ? "alert" : "status"}>
          {message.text}
        </p>
      )}
      <ul className={styles.grid}>
        {RATEABLE_STORES.map(store => {
          const mine = myVotes[store.id];
          return (
            <li key={store.id} className={styles.card}>
              <div className={styles.head}>
                <h2>{store.name}</h2>
                <Link prefetch={false} href={`/dashboard?store=${encodeURIComponent(store.name)}`}>Ver perfumes →</Link>
              </div>
              <div className={styles.stars} role="group" aria-label={`Calificar ${store.name}`}>
                {[1, 2, 3, 4, 5].map(score => (
                  <button
                    key={score}
                    type="button"
                    className={styles.star}
                    data-active={Boolean(mine && score <= mine)}
                    aria-label={`${store.name}: ${score} de 5 estrellas (${STAR_LABELS[score]})`}
                    aria-pressed={mine === score}
                    disabled={saving === store.id}
                    onClick={() => vote(store.id, score)}
                  >★</button>
                ))}
              </div>
              <p className={styles.summary}>{averageLabel(ratings[store.id])}</p>
              <div className={styles.foot}>
                <span>{mine ? `Tu voto: ${mine} de 5` : "Aún no calificaste"}</span>
                {mine && (
                  <button type="button" className={styles.clear} disabled={saving === store.id} onClick={() => clearVote(store.id)}>
                    Quitar mi voto
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

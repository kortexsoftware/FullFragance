"use client";

import { useState, useSyncExternalStore } from "react";
import { productShareData, shareProduct } from "../domain/shareProduct";
import styles from "./ShareProduct.module.css";

const subscribe = () => () => {};
const canShare = () => typeof navigator.share === "function";

export function ShareProduct({ productId, name, price }: { productId: string; name: string; price?: number }) {
  const nativeShare = useSyncExternalStore(subscribe, canShare, () => false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [manual, setManual] = useState(false);
  const data = productShareData(productId, name, price);
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${data.text}\n${data.url}`)}`;

  async function handleShare() {
    setBusy(true);
    setStatus("");
    setManual(false);
    try {
      const outcome = await shareProduct(data, navigator);
      if (outcome === "copied") setStatus("Enlace copiado. Ya puedes enviarlo.");
      if (outcome === "manual") {
        setManual(true);
        setStatus("No se pudo copiar automáticamente. Selecciona y copia el enlace.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.share}>
      <div className={styles.actions}>
        <button type="button" onClick={handleShare} disabled={busy}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4" /></svg>
          {busy ? "Preparando…" : nativeShare ? "Compartir" : "Copiar enlace"}
        </button>
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label={`Compartir ${name} por WhatsApp (abre en otra pestaña)`}>Enviar por WhatsApp</a>
      </div>
      <p className={styles.status} role="status">{status}</p>
      {manual && <input className={styles.url} aria-label="Enlace del perfume para copiar" readOnly value={data.url} onFocus={event => event.currentTarget.select()} />}
    </div>
  );
}

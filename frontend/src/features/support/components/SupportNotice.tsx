"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { isTipVisible, subscribeTip } from "@/features/assistant/domain/tipVisibility";
import { Icon } from "@/shared/components/Icon";
import { DONATION_URL } from "@/shared/social";
import { canShowSupport, dismissSupport, markSupportSeen, SUPPORT_DELAY_MS } from "../domain/supportNotice";
import styles from "./SupportNotice.module.css";

const NARROW = "(max-width: 600px)";
// En el celular ambos avisos quedarían pegados: primero la burbuja de NichoBot.
const blockedByTip = () => isTipVisible() && window.matchMedia(NARROW).matches;
function subscribeBlocked(listener: () => void) {
  const media = window.matchMedia(NARROW);
  const unsubscribe = subscribeTip(listener);
  media.addEventListener("change", listener);
  return () => { unsubscribe(); media.removeEventListener("change", listener); };
}

/** Aviso flotante de apoyo: abajo a la derecha, lejos de NichoBot (izquierda). */
export function SupportNotice() {
  const hidden = usePathname().startsWith("/admin");
  // Listo = ya pasaron los segundos de espera y no se ha cerrado.
  const [ready, setReady] = useState(false);
  const blocked = useSyncExternalStore(subscribeBlocked, blockedByTip, () => false);
  const cardRef = useRef<HTMLElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (hidden || !canShowSupport()) return;
    const timer = setTimeout(() => {
      // Otra pestaña pudo cerrarlo durante la espera.
      if (canShowSupport()) setReady(true);
    }, SUPPORT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [hidden]);

  const close = useCallback(() => {
    dismissSupport();
    // Si el foco estaba dentro vuelve a donde venía, para no perder el lugar.
    if (cardRef.current?.contains(document.activeElement)) returnFocusRef.current?.focus();
    setReady(false);
  }, []);

  const shown = ready && !hidden && !blocked;
  useEffect(() => {
    if (!shown) return;
    markSupportSeen();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Con un panel abierto (NichoBot, filtros) Escape cierra primero ese panel.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      close();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [shown, close]);

  // El contenedor existe siempre para que el lector de pantalla anuncie el aviso.
  return (
    <div aria-live="polite">
      {shown && (
        <aside
          ref={cardRef}
          className={styles.card}
          aria-labelledby="support-title"
          onFocus={event => {
            const from = event.relatedTarget as HTMLElement | null;
            if (from && !event.currentTarget.contains(from)) returnFocusRef.current = from;
          }}
        >
          <button type="button" className={styles.close} aria-label="Cerrar aviso de apoyo" onClick={close}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>
          <div className={styles.head}>
            <span className={styles.heart}><Icon name="heart" size={19} /></span>
            <h2 id="support-title">FullFragance es gratis</h2>
          </div>
          <p>Comparamos precios sin cobrarte nada. Si te ayudamos a ahorrar, puedes apoyarnos así:</p>
          <div className={styles.actions}>
            <a className={styles.primary} href={DONATION_URL} target="_blank" rel="noopener noreferrer" onClick={close}>
              Donar con Mercado Pago <Icon name="arrow" size={17} />
            </a>
            <Link className={styles.secondary} prefetch={false} href="/dashboard?meli=1" onClick={close}>
              Compra en Mercado Libre desde nuestra web <Icon name="arrow" size={17} />
            </Link>
          </div>
          <p className={styles.note}>Cuando un perfume tiene botón de Mercado Libre, comprar por ahí nos apoya y a ti no te cuesta más.</p>
          <p className={styles.foot}>Si lo cierras, no vuelve en 30 días.</p>
        </aside>
      )}
    </div>
  );
}

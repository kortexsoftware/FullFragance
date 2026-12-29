"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import { api, ApiError, productImageCandidates } from "@/shared/api/client";
import type { RouletteItem } from "@/shared/api/types";
import { BrandIcon } from "@/shared/components/BrandIcon";
import { Icon } from "@/shared/components/Icon";
import { useImageFallback } from "@/shared/hooks/useImageFallback";
import { affiliateOffers, OfferList } from "@/features/catalog/components/OfferList";
import { concentrationLabel, genderLabel, money, segmentLabel, shortName, sizeLabel } from "@/features/catalog/domain/display";
import {
  BUDGET_OPTIONS, DEFAULT_FILTERS, GENDER_OPTIONS, pickPerfume, reelDecoys, rouletteQuery, rouletteStoreCount,
  SEGMENT_OPTIONS, whatsappShareUrl, type RouletteFilters,
} from "../domain/roulette";
import styles from "./Roulette.module.css";

const SPIN_MS = 3200;
const AFFILIATE_NOTE = "Si compras en Mercado Libre desde aquí nos apoyas: podemos recibir una comisión y a ti no te cuesta más.";

type Phase = "idle" | "loading" | "spinning" | "done";

function displayName(item: RouletteItem) {
  const name = shortName(item.name, item.brand);
  return item.brand && item.brand !== "Sin marca" ? `${name} · ${item.brand}` : name;
}

function ReelCell({ item, mystery }: { item: RouletteItem; mystery: boolean }) {
  const candidates = useMemo(() => productImageCandidates(item), [item]);
  const { image, markFailed } = useImageFallback(candidates);
  return (
    <div className={styles.cell} data-mystery={mystery}>
      <span className={styles.photo}>
        {image
          ? <Image src={image} alt="" fill sizes="220px" unoptimized loading="eager" onError={() => markFailed(image)} />
          : <BrandIcon size={72} />}
      </span>
    </div>
  );
}

export function Roulette({ initialPool }: { initialPool: RouletteItem[] | null }) {
  const [filters, setFilters] = useState<RouletteFilters>(DEFAULT_FILTERS);
  const [blind, setBlind] = useState(true);
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<RouletteItem | null>(null);
  const [previous, setPrevious] = useState<{ item: RouletteItem; mystery: boolean } | null>(null);
  const [decoys, setDecoys] = useState<RouletteItem[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [message, setMessage] = useState("");
  // Un grupo por combinación: girar de nuevo no vuelve a pedir nada.
  const [pools] = useState(() => new Map<string, RouletteItem[]>(initialPool?.length ? [[rouletteQuery(DEFAULT_FILTERS), initialPool]] : []));
  const seen = useRef(new Set<string>());
  const lastId = useRef<string | null>(null);
  const reelRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLElement>(null);
  const resultRef = useRef<HTMLElement>(null);

  const busy = phase === "loading" || phase === "spinning";
  const steps = result ? decoys.length + 1 : 0;

  useEffect(() => {
    if (phase !== "spinning") return;
    const reel = reelRef.current;
    if (!reel || window.matchMedia("(prefers-reduced-motion: reduce)").matches || typeof reel.animate !== "function") {
      const timer = setTimeout(() => setPhase("done"), 0);
      return () => clearTimeout(timer);
    }
    // El estilo ya deja el carrete en el elegido; la animación sólo lo trae desde arriba.
    const animation = reel.animate([{ transform: "translateY(0)" }, { transform: getComputedStyle(reel).transform }], {
      duration: SPIN_MS,
      easing: "cubic-bezier(.12,.75,.15,1)",
    });
    animation.onfinish = () => setPhase("done");
    return () => animation.cancel();
  }, [phase]);

  // En pantallas angostas el resultado queda bajo la máquina: se acerca a la
  // vista la ruleta mientras gira y el resultado cuando termina.
  useEffect(() => {
    const target = phase === "spinning" ? slotRef.current : phase === "done" ? resultRef.current : null;
    if (!target || !window.matchMedia("(max-width: 860px)").matches) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  }, [phase]);

  async function spin() {
    if (busy) return;
    setMessage("");
    const query = rouletteQuery(filters);
    let pool = pools.get(query);
    if (!pool) {
      setPhase("loading");
      try {
        pool = await api.roulettePool(query);
        if (pool.length) pools.set(query, pool);
      } catch (reason) {
        setMessage(reason instanceof ApiError && reason.status === 429
          ? "Estamos recibiendo muchas visitas. Espera un momento y vuelve a girar."
          : "No pudimos cargar los perfumes. Vuelve a intentarlo en un momento.");
        setPhase(result ? "done" : "idle");
        return;
      }
    }
    const picked = pickPerfume(pool, seen.current, lastId.current);
    if (!picked) {
      setMessage("No hay perfumes con stock para esa combinación. Quita un filtro o cambia el presupuesto.");
      setPhase(result ? "done" : "idle");
      return;
    }
    // Ya salieron todos: el próximo giro pide un grupo nuevo.
    if (picked.exhausted) {
      for (const item of pool) seen.current.delete(item.id);
      pools.delete(query);
    } else {
      seen.current.add(picked.item.id);
    }
    lastId.current = picked.item.id;
    setPrevious(result ? { item: result, mystery: !revealed } : null);
    setDecoys(reelDecoys(pool, picked.item.id));
    setResult(picked.item);
    setRevealed(!blind);
    setPhase("spinning");
  }

  function toggleBlind() {
    // Apagar el modo a ciegas también descubre el perfume que ya salió.
    if (blind && phase === "done") setRevealed(true);
    setBlind(!blind);
  }

  const chips = <K extends keyof RouletteFilters>(key: K, label: string, options: readonly { value: RouletteFilters[K]; label: string }[], clearTo?: RouletteFilters[K]) => (
    <div className={styles.group} role="group" aria-label={label}>
      <span className={styles.groupLabel} aria-hidden="true">{label}</span>
      {options.map(option => {
        const on = filters[key] === option.value;
        return (
          <button
            key={option.value}
            type="button"
            className={styles.chip}
            aria-pressed={on}
            disabled={busy}
            onClick={() => { setMessage(""); setFilters(current => ({ ...current, [key]: on && clearTo !== undefined ? clearTo : option.value })); }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );

  const shown = phase === "done" ? result : null;
  const name = shown ? displayName(shown) : "";
  const stores = shown ? rouletteStoreCount(shown) : 0;

  return (
    <div className={styles.roulette}>
      <div className={styles.filters}>
        {chips("budget", "Presupuesto", BUDGET_OPTIONS)}
        {chips("segment", "Categoría", SEGMENT_OPTIONS, "")}
        {chips("gender", "Público", GENDER_OPTIONS, "")}
        <button type="button" role="switch" aria-checked={blind} className={styles.mode} disabled={busy} onClick={toggleBlind}>
          Modo a ciegas <span className={styles.switch} aria-hidden="true" />
        </button>
      </div>
      <p className={styles.tip}>Toca una categoría o un público marcado para quitarlo y ver todos.</p>

      <div className={styles.machine}>
        <section ref={slotRef} className={styles.slot} aria-label="Ruleta">
          <div className={styles.window} aria-hidden="true">
            <span className={styles.marker} data-side="left" />
            <span className={styles.marker} data-side="right" />
            <div ref={reelRef} className={styles.reel} style={{ "--steps": steps } as CSSProperties}>
              {previous
                ? <ReelCell key="previous" item={previous.item} mystery={previous.mystery} />
                : <div className={styles.cell}><span className={styles.question}>?</span></div>}
              {decoys.map((item, index) => <ReelCell key={`${index}-${item.id}`} item={item} mystery={false} />)}
              {result && <ReelCell key={`result-${result.id}`} item={result} mystery={!revealed} />}
            </div>
          </div>
          <button type="button" className={styles.spin} onClick={spin} aria-disabled={busy}>
            <Icon name="dice" size={22} />
            {phase === "loading" ? "Buscando perfumes…" : phase === "spinning" ? "Girando…" : "Girar la ruleta"}
          </button>
          <p className={styles.hint} role="status">{message || "Gira las veces que quieras: cada giro, un perfume distinto."}</p>
        </section>

        <section ref={resultRef} className={styles.result} aria-label="Resultado">
          <p className="srOnly" role="status">
            {shown ? (revealed ? `Te tocó ${name}, desde ${money.format(shown.minPrice)}.` : "Ya salió un perfume. Lee las pistas o revélalo.") : ""}
          </p>
          {shown ? (
            <>
              <div className={styles.resultHead}>
                <span className={styles.pill}>Te tocó</span>
                <span className={styles.pill}>{revealed ? "Descubierto" : "A ciegas"}</span>
              </div>
              <dl className={styles.clues}>
                <div><dt>Categoría</dt><dd>{segmentLabel(shown.brand)}</dd></div>
                <div><dt>Público</dt><dd>{genderLabel(shown.gender) || "Sin dato"}</dd></div>
                <div><dt>Presentación</dt><dd>{[concentrationLabel(shown.name), sizeLabel(shown.unit, shown.name)].filter(Boolean).join(" · ") || "Sin dato"}</dd></div>
                <div><dt>Disponible en</dt><dd>{stores} {stores === 1 ? "tienda" : "tiendas"}</dd></div>
              </dl>
              {revealed ? (
                <>
                  <h2 className={styles.name}>{name}</h2>
                  <p className={styles.price}>{money.format(shown.minPrice)} <small>mejor precio hoy</small></p>
                  <div className={styles.actions}>
                    <Link prefetch={false} className={styles.primary} href={`/perfumes/${encodeURIComponent(shown.id)}`}>Ver ficha</Link>
                    <button type="button" onClick={spin}>Girar otra vez</button>
                    <a href={whatsappShareUrl(name, shown.id, money.format(shown.minPrice))} target="_blank" rel="noopener noreferrer">Compartir en WhatsApp</a>
                  </div>
                  <OfferList
                    key={shown.id}
                    productId={shown.id}
                    productName={name}
                    total={stores}
                    page="listing"
                    affiliateNote={AFFILIATE_NOTE}
                    offers={[
                      ...affiliateOffers(shown.affiliateLinks),
                      ...shown.offers.map((offer, index) => ({
                        key: `store-${offer.storeId}`,
                        storeId: offer.storeId,
                        storeName: offer.storeName,
                        price: offer.price,
                        available: true,
                        isBest: index === 0,
                        affiliate: false,
                        // Sin enlace directo a la tienda, la ficha tiene la mejor alternativa.
                        href: offer.productUrl || `/perfumes/${encodeURIComponent(shown.id)}`,
                      })),
                    ]}
                  />
                </>
              ) : (
                <>
                  <p className={styles.name} data-hidden="true" aria-hidden="true">{name}</p>
                  <div className={styles.actions}>
                    <button type="button" className={styles.primary} onClick={() => setRevealed(true)}>Revelar perfume</button>
                    <button type="button" onClick={spin}>Girar otra vez</button>
                  </div>
                </>
              )}
            </>
          ) : (
            <div className={styles.empty}>
              <Icon name="dice" size={44} />
              <h2>{phase === "spinning" ? "Eligiendo tu perfume…" : "Aquí aparece tu perfume"}</h2>
              <p>{blind ? "Primero verás pistas: categoría, público, presentación y en cuántas tiendas está. Tú decides cuándo revelarlo." : "Verás el nombre, el mejor precio y las tiendas donde está disponible."}</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

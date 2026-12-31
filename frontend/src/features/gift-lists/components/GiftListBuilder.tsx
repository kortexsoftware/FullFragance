"use client";

import { FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ApiError, api } from "@/shared/api/client";
import type { GiftListResult, SuggestProduct } from "@/shared/api/types";
import { shareProduct } from "@/features/catalog/domain/shareProduct";
import { getGuestFavorites } from "@/shared/favorites/guestFavorites";
import {
  MAX_GIFT_IDS, MAX_MESSAGE, MAX_NAME,
  cleanGiftIds, cleanGiftText, giftListShareData,
} from "../domain/giftLists";
import styles from "./giftLists.module.css";

const money = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const subscribe = () => () => {};
const canShare = () => typeof navigator.share === "function";

const EMPTY_RESULT: GiftListResult = {
  ids: [], items: [],
  summary: { count: 0, pricedCount: 0, cheapestTotal: 0, bestSingleStore: null, savingsPct: null },
};

type Props = {
  initialIds: string[];
  initialName: string;
  initialMessage: string;
  initialResult: GiftListResult | null;
};

/**
 * Lista minimalista de regalos: se eligen perfumes y cada fila muestra su
 * precio vigente al lado. Los precios se calculan con datos reales del catálogo.
 */
export function GiftListBuilder({ initialIds, initialName, initialMessage, initialResult }: Props) {
  const [ids, setIds] = useState<string[]>(initialIds);
  const [name, setName] = useState(initialName);
  const [message] = useState(initialMessage);
  const [result, setResult] = useState<GiftListResult>(initialResult ?? EMPTY_RESULT);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<SuggestProduct[]>([]);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [manualUrl, setManualUrl] = useState("");
  const nativeShare = useSyncExternalStore(subscribe, canShare, () => false);
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    api.giftList(ids)
      .then(fresh => { if (!controller.signal.aborted) setResult(fresh); })
      .catch(reason => {
        if (!controller.signal.aborted) {
          setStatus({ kind: "error", text: reason instanceof ApiError ? reason.message : "No se pudieron cargar los precios." });
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [ids]);

  function syncUrl(nextIds: string[], nextName: string) {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (nextIds.length) params.set("ids", nextIds.join(","));
    if (cleanGiftText(nextName, MAX_NAME)) params.set("nombre", cleanGiftText(nextName, MAX_NAME));
    if (cleanGiftText(message, MAX_MESSAGE)) params.set("mensaje", cleanGiftText(message, MAX_MESSAGE));
    const query = params.toString();
    window.history.replaceState(null, "", `/listas${query ? `?${query}` : ""}`);
  }

  function addId(rawId: string) {
    const clean = cleanGiftIds([rawId])[0];
    if (!clean) return;
    if (ids.includes(clean)) { setStatus({ kind: "ok", text: "Ese perfume ya está en tu lista." }); return; }
    if (ids.length >= MAX_GIFT_IDS) {
      setStatus({ kind: "error", text: `Una lista puede tener hasta ${MAX_GIFT_IDS} perfumes.` });
      return;
    }
    const next = [...ids, clean];
    setIds(next);
    setSuggestions([]);
    setQuery("");
    setStatus(null);
    syncUrl(next, name);
  }

  function removeId(id: string) {
    const next = ids.filter(item => item !== id);
    setIds(next);
    setStatus(null);
    syncUrl(next, name);
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = query.trim();
    if (!term) return;
    setSearching(true);
    setStatus(null);
    try {
      const data = await api.suggest(term);
      setSuggestions(data.products.filter(product => !ids.includes(product.id)).slice(0, 6));
    } catch (reason) {
      setStatus({ kind: "error", text: reason instanceof ApiError ? reason.message : "No se pudo buscar en el catálogo." });
    } finally {
      setSearching(false);
    }
  }

  function updateName(nextName: string) {
    setName(nextName);
    syncUrl(ids, nextName);
  }

  function startFromFavorites() {
    const favorites = cleanGiftIds(getGuestFavorites()).slice(0, MAX_GIFT_IDS);
    if (!favorites.length) {
      setStatus({ kind: "error", text: "Aún no tienes favoritos guardados en este navegador." });
      return;
    }
    setIds(favorites);
    setStatus(null);
    syncUrl(favorites, name);
  }

  async function share() {
    const data = giftListShareData(ids, name, message, result.summary);
    const outcome = await shareProduct(data, navigator);
    if (outcome === "copied") setStatus({ kind: "ok", text: "Enlace copiado. Ya puedes enviarlo." });
    if (outcome === "manual") {
      setManualUrl(data.url ?? "");
      setStatus({ kind: "ok", text: "Selecciona y copia el enlace de abajo." });
    }
  }

  const shareData = giftListShareData(ids, name, message, result.summary);
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${shareData.text}\n${shareData.url}`)}`;
  const { summary } = result;

  return (
    <div className={styles.page}>
      <form className={styles.search} onSubmit={search} role="search">
        <input id="gift-search" type="search" placeholder="Busca un perfume por nombre o marca…"
          value={query} onChange={event => setQuery(event.target.value)} aria-label="Buscar perfume para agregar" />
        <button type="submit" disabled={searching || !query.trim()}>{searching ? "…" : "Agregar"}</button>
      </form>

      {suggestions.length > 0 && (
        <ul className={styles.suggestions} aria-label="Resultados de la búsqueda">
          {suggestions.map(product => (
            <li key={product.id}>
              <button type="button" onClick={() => addId(product.id)}>
                <span>{product.brand} <strong>{product.name}</strong></span>
                <span className={styles.suggestionPrice}>
                  {product.minPrice ? money.format(product.minPrice) : "Sin precio"} <span aria-hidden="true">＋</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.toolbar}>
        <button type="button" className={styles.textButton} onClick={startFromFavorites}>Partir de mis favoritos</button>
        <span>{ids.length} / {MAX_GIFT_IDS} perfumes</span>
      </div>

      {status && (
        <p className={status.kind === "error" ? styles.error : styles.notice} role={status.kind === "error" ? "alert" : "status"}>
          {status.text}
        </p>
      )}

      {result.items.length > 0 && (
        <ul className={styles.items} aria-label="Perfumes de tu lista">
          {result.items.map(item => (
            <li key={item.id} className={styles.row}>
              <div className={styles.itemInfo}>
                <Link prefetch={false} href={`/perfumes/${encodeURIComponent(item.id)}`}>
                  <span className={styles.brand}>{item.brand}</span>
                  <strong>{item.name}</strong>
                </Link>
                <span className={styles.meta}>{item.unit}{item.bestStore ? ` · ${item.bestStore.storeName}` : ""}</span>
              </div>
              <div className={styles.price}>
                <strong>{item.minPrice ? money.format(item.minPrice) : "Sin stock"}</strong>
                <button type="button" onClick={() => removeId(item.id)} aria-label={`Quitar ${item.name} de la lista`}>Quitar</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {summary.count > 0 && (
        <section className={styles.footer} aria-label="Total y compartir">
          <div className={styles.totals}>
            <div>
              <span>Total desde</span>
              <strong className={styles.total}>{money.format(summary.cheapestTotal)}</strong>
              <small>{loading ? "Actualizando…" : "Mejor precio de cada perfume"}</small>
            </div>
            {summary.bestSingleStore && (
              <div>
                <span>Todo en {summary.bestSingleStore.storeName}</span>
                <strong>{money.format(summary.bestSingleStore.total)}</strong>
                {summary.savingsPct !== null && summary.savingsPct > 0 && (
                  <small>Ahorras {summary.savingsPct.toString().replace(".", ",")}% por separado</small>
                )}
              </div>
            )}
          </div>
          {summary.pricedCount < summary.count && (
            <p className={styles.hint}>{summary.count - summary.pricedCount} sin precio con stock hoy.</p>
          )}
          <div className={styles.shareRow}>
            <input type="text" className={styles.nameInput} maxLength={MAX_NAME} placeholder="Nombre de la lista (opcional)"
              value={name} onChange={event => updateName(event.target.value)} aria-label="Nombre de la lista" />
            <button type="button" className={styles.shareButton} disabled={!ids.length} onClick={share}>
              {nativeShare ? "Compartir" : "Copiar enlace"}
            </button>
            <a className={ids.length ? styles.whatsapp : styles.whatsappDisabled}
              href={ids.length ? whatsapp : undefined} target="_blank" rel="noopener noreferrer"
              aria-disabled={!ids.length}>WhatsApp</a>
          </div>
          {manualUrl && <input className={styles.manualUrl} aria-label="Enlace de la lista para copiar" readOnly value={manualUrl} onFocus={event => event.currentTarget.select()} />}
          <p className={styles.hint}>El enlace muestra los precios vigentes al abrirlo. Nada se guarda en el servidor.</p>
        </section>
      )}
    </div>
  );
}

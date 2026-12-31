"use client";

import { FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ApiError, api } from "@/shared/api/client";
import type { GiftListResult, SuggestProduct } from "@/shared/api/types";
import { shareProduct } from "@/features/catalog/domain/shareProduct";
import { getGuestFavorites } from "@/shared/favorites/guestFavorites";
import {
  MAX_GIFT_IDS, MAX_MESSAGE, MAX_NAME,
  cleanGiftIds, cleanGiftText, deleteSavedGiftList,
  giftListShareData, readSavedGiftLists, upsertSavedGiftList,
  type SavedGiftList,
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
 * Arma una lista de perfumes para regalar, calcula el total con precios vigentes
 * y genera un enlace que muestra la lista a quien la recibe sin guardar cuentas.
 */
export function GiftListBuilder({ initialIds, initialName, initialMessage, initialResult }: Props) {
  const [ids, setIds] = useState<string[]>(initialIds);
  const [name, setName] = useState(initialName);
  const [message, setMessage] = useState(initialMessage);
  const [result, setResult] = useState<GiftListResult>(initialResult ?? EMPTY_RESULT);
  const [saved, setSaved] = useState<SavedGiftList[]>([]);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<SuggestProduct[]>([]);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [manualUrl, setManualUrl] = useState("");
  const nativeShare = useSyncExternalStore(subscribe, canShare, () => false);
  const firstRender = useRef(true);
  const storage = typeof window !== "undefined" ? window.localStorage : null;

  // Carga los votos/listas propias y refresca precios cuando cambia la lista.
  useEffect(() => {
    Promise.resolve().then(() => setSaved(readSavedGiftLists(storage)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  function syncUrl(nextIds: string[], nextName: string, nextMessage: string) {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (nextIds.length) params.set("ids", nextIds.join(","));
    if (cleanGiftText(nextName, MAX_NAME)) params.set("nombre", cleanGiftText(nextName, MAX_NAME));
    if (cleanGiftText(nextMessage, MAX_MESSAGE)) params.set("mensaje", cleanGiftText(nextMessage, MAX_MESSAGE));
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
    syncUrl(next, name, message);
  }

  function removeId(id: string) {
    const next = ids.filter(item => item !== id);
    setIds(next);
    setStatus(null);
    syncUrl(next, name, message);
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = query.trim();
    if (!term) return;
    setSearching(true);
    setStatus(null);
    try {
      const data = await api.suggest(term);
      const found = data.products.filter(product => !ids.includes(product.id)).slice(0, 6);
      setSuggestions(found);
      if (!found.length && /^[A-Za-z0-9_-]{1,120}$/.test(term)) {
        setStatus({ kind: "ok", text: `No apareció en sugerencias. Puedes agregar el código "${term}" directamente.` });
      }
    } catch (reason) {
      setStatus({ kind: "error", text: reason instanceof ApiError ? reason.message : "No se pudo buscar en el catálogo." });
    } finally {
      setSearching(false);
    }
  }

  function updateText(nextName: string, nextMessage: string) {
    setName(nextName);
    setMessage(nextMessage);
    syncUrl(ids, nextName, nextMessage);
  }

  function startFromFavorites() {
    const favorites = cleanGiftIds(getGuestFavorites()).slice(0, MAX_GIFT_IDS);
    if (!favorites.length) {
      setStatus({ kind: "error", text: "Aún no tienes favoritos guardados en este navegador." });
      return;
    }
    setIds(favorites);
    setStatus({ kind: "ok", text: `Agregamos ${favorites.length} perfumes desde tus favoritos.` });
    syncUrl(favorites, name, message);
  }

  function saveList() {
    if (!ids.length) return;
    setSaved(upsertSavedGiftList(storage, { name: cleanGiftText(name, MAX_NAME), message: cleanGiftText(message, MAX_MESSAGE), ids }));
    setStatus({ kind: "ok", text: "Lista guardada en este navegador. También puedes compartirla con el enlace." });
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
    <div className={styles.layout}>
      <section className={styles.editor} aria-label="Armar lista de regalo">
        <div className={styles.field}>
          <label htmlFor="gift-name">Nombre de la lista</label>
          <input id="gift-name" type="text" maxLength={MAX_NAME} placeholder="Ej.: Regalo para mamá"
            value={name} onChange={event => updateText(event.target.value, message)} />
        </div>
        <div className={styles.field}>
          <label htmlFor="gift-message">Mensaje para quien la recibe (opcional)</label>
          <textarea id="gift-message" rows={2} maxLength={MAX_MESSAGE} placeholder="¡Ojalá te guste!"
            value={message} onChange={event => updateText(name, event.target.value)} />
        </div>

        <form className={styles.search} onSubmit={search} role="search">
          <label htmlFor="gift-search">Buscar perfume para agregar</label>
          <div className={styles.searchRow}>
            <input id="gift-search" type="search" placeholder="Nombre o marca, por ejemplo: Sauvage"
              value={query} onChange={event => setQuery(event.target.value)} />
            <button type="submit" disabled={searching || !query.trim()}>{searching ? "Buscando…" : "Buscar"}</button>
          </div>
        </form>

        {suggestions.length > 0 && (
          <ul className={styles.suggestions} aria-label="Resultados de la búsqueda">
            {suggestions.map(product => (
              <li key={product.id}>
                <div>
                  <strong>{product.brand} {product.name}</strong>
                  <span>{product.minPrice ? `desde ${money.format(product.minPrice)}` : "Sin precio"}</span>
                </div>
                <button type="button" onClick={() => addId(product.id)}>＋ Agregar</button>
              </li>
            ))}
          </ul>
        )}

        <div className={styles.toolbar}>
          <button type="button" className={styles.ghost} onClick={startFromFavorites}>Usar mis favoritos</button>
          <span className={styles.hint}>Hasta {MAX_GIFT_IDS} perfumes · sin cuenta</span>
        </div>

        {status && (
          <p className={status.kind === "error" ? styles.error : styles.notice} role={status.kind === "error" ? "alert" : "status"}>
            {status.text}
          </p>
        )}

        <h2 className={styles.subheading}>Perfumes en tu lista ({ids.length})</h2>
        {!result.items.length ? (
          <p className={styles.empty}>Todavía no agregaste perfumes. Busca arriba o parte de tus favoritos.</p>
        ) : (
          <ul className={styles.items}>
            {result.items.map(item => (
              <li key={item.id} className={styles.item}>
                <div className={styles.itemInfo}>
                  <Link prefetch={false} href={`/perfumes/${encodeURIComponent(item.id)}`}>
                    <strong>{item.brand} {item.name}</strong>
                  </Link>
                  <span>{item.unit}{item.bestStore ? ` · ${item.bestStore.storeName}` : ""}</span>
                </div>
                <div className={styles.itemRight}>
                  <strong>{item.minPrice ? money.format(item.minPrice) : "Sin stock"}</strong>
                  <button type="button" onClick={() => removeId(item.id)} aria-label={`Quitar ${item.name} de la lista`}>Quitar</button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {saved.length > 0 && (
          <div className={styles.saved}>
            <h2 className={styles.subheading}>Tus listas guardadas</h2>
            <ul className={styles.savedList}>
              {saved.map(list => (
                <li key={list.id}>
                  <button type="button" onClick={() => {
                    setIds(list.ids);
                    updateText(list.name, list.message);
                  }}>{list.name || "Sin nombre"} ({list.ids.length})</button>
                  <button type="button" className={styles.removeSaved} onClick={() => setSaved(deleteSavedGiftList(storage, list.id))} aria-label={`Borrar lista ${list.name}`}>✕</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <aside className={styles.summary} aria-label="Resumen de precios de la lista">
        <p className="eyebrow">Precios de hoy</p>
        <h2>¿Cuánto sale tu lista?</h2>
        {summary.count === 0 ? (
          <p className={styles.empty}>Agrega perfumes para ver el total estimado.</p>
        ) : (
          <>
            <div className={styles.total}>
              <span>{loading ? "Actualizando…" : "Mejor total separado"}</span>
              <strong>{money.format(summary.cheapestTotal)}</strong>
              <small>Comprando cada perfume en la tienda más barata con stock.</small>
            </div>
            {summary.bestSingleStore && (
              <div className={styles.singleStore}>
                <span>Todo en {summary.bestSingleStore.storeName}</span>
                <strong>{money.format(summary.bestSingleStore.total)}</strong>
                {summary.savingsPct !== null && summary.savingsPct > 0 && (
                  <small>Ahorras {summary.savingsPct.toString().replace(".", ",")}% comprando por separado.</small>
                )}
              </div>
            )}
            {summary.pricedCount < summary.count && (
              <p className={styles.hint}>{summary.count - summary.pricedCount} {summary.count - summary.pricedCount === 1 ? "perfume no tiene" : "perfumes no tienen"} precio con stock hoy.</p>
            )}
          </>
        )}

        <div className={styles.shareActions}>
          <button type="button" className={styles.primary} disabled={!ids.length} onClick={share}>
            {nativeShare ? "Compartir lista" : "Copiar enlace"}
          </button>
          <a className={ids.length ? styles.whatsapp : styles.whatsappDisabled}
            href={ids.length ? whatsapp : undefined} target="_blank" rel="noopener noreferrer"
            aria-disabled={!ids.length}>Enviar por WhatsApp</a>
          <button type="button" className={styles.ghost} disabled={!ids.length} onClick={saveList}>Guardar en este navegador</button>
        </div>
        {manualUrl && <input className={styles.manualUrl} aria-label="Enlace de la lista para copiar" readOnly value={manualUrl} onFocus={event => event.currentTarget.select()} />}
        <p className={styles.hint}>Quien abra el enlace verá los precios actualizados al momento de abrirlo.</p>
      </aside>
    </div>
  );
}

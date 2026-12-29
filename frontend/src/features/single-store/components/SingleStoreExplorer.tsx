"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/shared/api/client";
import type { SingleStorePage } from "@/shared/api/types";
import { rememberCatalogReturn } from "@/shared/navigation/catalogReturn";
import { CatalogCard, CatalogCardSkeleton } from "@/features/catalog/components/CatalogCard";
import { perfumeSegments } from "@/features/catalog/domain/segment";
import catalog from "@/features/catalog/components/catalogV2.module.css";
import {
  changedHref, loadPages, mergeItems, readFilters, readPage, singleStoreHref, singleStoreQuery, SORT_LABELS,
  type SingleStoreFilters, type SingleStoreSort,
} from "../domain/singleStore";
import styles from "./SingleStoreExplorer.module.css";

type Loaded = { key: string; pages: SingleStorePage[] };
const NO_FILTERS = new URLSearchParams();
// El HTML es el mismo para toda URL: si trae filtros, se oculta la lista sin
// filtrar antes de pintarla. (?page= sí parte por esa misma lista.)
const HIDE_UNFILTERED = 'if(/[?&](segment|store|sort)=[^&]/.test(location.search))document.documentElement.setAttribute("data-single-store-filtered","")';

/**
 * La página es estática (ISR) con la primera lista sin filtros. Los filtros
 * viven en la URL y se leen en el navegador: cambiarlos no vuelve a pedir la
 * página al servidor, sólo consulta el endpoint cacheado del catálogo.
 */
export function SingleStoreExplorer({ initial }: { initial: SingleStorePage | null }) {
  const fallback = (
    <>
      <script dangerouslySetInnerHTML={{ __html: HIDE_UNFILTERED }} />
      <p className={styles.searching}>Buscando perfumes…</p>
      <div className={styles.unfiltered}><SingleStoreList params={NO_FILTERS} initial={initial} /></div>
    </>
  );
  return (
    <Suspense fallback={fallback}>
      <SingleStoreFromUrl initial={initial} />
    </Suspense>
  );
}

function SingleStoreFromUrl({ initial }: { initial: SingleStorePage | null }) {
  return <SingleStoreList params={useSearchParams()} initial={initial} />;
}

export function SingleStoreList({ params, initial }: { params: Pick<URLSearchParams, "get">; initial: SingleStorePage | null }) {
  const filters = readFilters(params);
  const wanted = readPage(params);
  const key = singleStoreQuery(filters);
  const [loaded, setLoaded] = useState<Loaded | null>(initial && !key ? { key, pages: [initial] } : null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const current = loaded?.key === key ? loaded.pages : null;
  const done = Boolean(current && current.length >= Math.min(wanted, current[0].totalPages));
  const request = `${key}|${wanted}`;
  const error = !done && failed === request;
  const pending = !done && !error;

  useEffect(() => {
    if (done) return;
    const controller = new AbortController();
    const base = readFilters(new URLSearchParams(key));
    // Al quitar los filtros sirve la lista que ya vino con la página.
    const known = current ?? (initial && !key ? [initial] : []);
    loadPages(base, wanted, known, query => api.singleStore(query, { signal: controller.signal }))
      .then(pages => { if (!controller.signal.aborted) { setLoaded({ key, pages }); setFailed(null); } })
      .catch(() => { if (!controller.signal.aborted) setFailed(request); });
    return () => controller.abort();
  }, [done, current, initial, key, wanted, request, attempt]);

  // Mientras llega un filtro nuevo se ve la lista anterior, atenuada.
  const shown = current ?? loaded?.pages ?? null;
  const items = useMemo(() => (shown ? mergeItems(shown) : []), [shown]);
  const summary = shown?.[0];
  const stores = summary?.stores ?? [];
  const storeOptions = filters.store && !stores.includes(filters.store) ? [filters.store, ...stores] : stores;
  const switching = pending && !current;
  const hasMore = Boolean(current && current.length < current[0].totalPages);
  const filtered = Boolean(filters.segment || filters.store);

  // La API nativa del historial se integra con useSearchParams sin pedir la página de nuevo.
  // Se parte de la URL y no de `filters`: tras dos cambios seguidos, este render
  // aún no conoce el primero y lo perdería.
  const change = (changes: Partial<SingleStoreFilters>, page = 1) =>
    window.history.replaceState(null, "", changedHref(window.location.search, changes, page));
  const retry = () => { setFailed(null); setAttempt(value => value + 1); };

  return (
    <div className={styles.explorer} aria-busy={pending}>
      <div className={styles.filters}>
        <div className={styles.chips} role="group" aria-label="Categoría">
          {perfumeSegments.map(option => (
            <button key={option.value || "all"} type="button" className={catalog.chip} aria-pressed={filters.segment === option.value} onClick={() => change({ segment: option.value })}>
              {option.label}
            </button>
          ))}
        </div>
        <div className={styles.selects}>
          <label className={`${catalog.sort} ${styles.select}`}>
            <span>Tienda</span>
            <select value={filters.store} onChange={event => change({ store: event.target.value })}>
              <option value="">Todas</option>
              {storeOptions.map(store => <option key={store} value={store}>{store}</option>)}
            </select>
          </label>
          <label className={`${catalog.sort} ${styles.select}`}>
            <span>Ordenar por</span>
            <select value={filters.sort} onChange={event => change({ sort: event.target.value as SingleStoreSort })}>
              {Object.entries(SORT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
      </div>

      <p className={styles.count} role="status">
        {switching ? "Buscando perfumes…" : current && items.length > 0 ? `Mostrando ${items.length} de ${current[0].total} perfumes` : ""}
      </p>

      {error && !current ? (
        <div className={catalog.empty} role="alert">
          <p>No se pudo cargar la lista. Vuelve a intentarlo en un momento.</p>
          <button type="button" className={catalog.secondaryButton} onClick={retry}>Reintentar</button>
        </div>
      ) : !shown ? (
        <div className={catalog.grid} aria-label="Cargando perfumes">
          {Array.from({ length: 6 }, (_, index) => <CatalogCardSkeleton key={index} />)}
        </div>
      ) : !items.length && !switching ? (
        <div className={catalog.empty}>
          <p>{filtered ? "Ningún perfume coincide con estos filtros." : "Hoy no hay perfumes disponibles en una sola tienda."}</p>
          {filtered && <button type="button" className={catalog.secondaryButton} onClick={() => change({ segment: "", store: "" })}>Quitar filtros</button>}
        </div>
      ) : (
        <div className={`${catalog.grid} ${switching ? catalog.gridPending : ""}`}>
          {items.map(item => (
            <CatalogCard key={item.product.id} item={item} badge={`Solo en ${item.onlyStore}`} onOpen={() => rememberCatalogReturn(singleStoreHref(filters, wanted))} />
          ))}
        </div>
      )}

      {current && error && (
        <div className={styles.more} role="alert">
          <p>No se pudieron cargar más perfumes.</p>
          <button type="button" className={catalog.secondaryButton} onClick={retry}>Reintentar</button>
        </div>
      )}
      {hasMore && !error && (
        <div className={styles.more}>
          <button type="button" className={catalog.secondaryButton} aria-disabled={pending} onClick={() => { if (!pending) change({}, current!.length + 1); }}>
            {pending ? "Cargando…" : "Cargar más"}
          </button>
        </div>
      )}
      {current && !hasMore && current[0].limited && (
        <p className={styles.limit}>Llegaste al límite de {current[0].total} perfumes. Usa los filtros para ver otros.</p>
      )}
    </div>
  );
}

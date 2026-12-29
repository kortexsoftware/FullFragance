import { isPerfumeSegment, type PerfumeSegment } from "@/features/catalog/domain/segment";
import type { SingleStoreItem, SingleStorePage } from "@/shared/api/types";

export const SINGLE_STORE_PATH = "/solo-en-una-tienda";
/** Mismo tope que el backend: 10 páginas de 24 perfumes. */
export const MAX_PAGES = 10;

export const SORT_LABELS = {
  price: "Más baratos primero",
  "price-desc": "Más caros primero",
  newest: "Más nuevos",
} as const;
export type SingleStoreSort = keyof typeof SORT_LABELS;
/** Mismo orden por defecto que el backend; no aparece en la URL. */
const DEFAULT_SORT: SingleStoreSort = "price";
export type SingleStoreFilters = { segment: PerfumeSegment | ""; store: string; sort: SingleStoreSort };

type Params = Pick<URLSearchParams, "get">;

export function readFilters(params: Params): SingleStoreFilters {
  const segment = params.get("segment") ?? "";
  const sort = params.get("sort") ?? "";
  return {
    segment: isPerfumeSegment(segment) ? segment : "",
    store: (params.get("store") ?? "").slice(0, 60),
    sort: Object.hasOwn(SORT_LABELS, sort) ? sort as SingleStoreSort : DEFAULT_SORT,
  };
}

/** Páginas que pide la URL (?page=3 muestra las tres primeras). */
export function readPage(params: Params) {
  const page = Number(params.get("page"));
  return Number.isInteger(page) ? Math.min(Math.max(page, 1), MAX_PAGES) : 1;
}

/** Consulta canónica: sin valores por defecto, para no duplicar entradas en caché. */
export function singleStoreQuery({ segment, store, sort }: SingleStoreFilters, page = 1) {
  const params = new URLSearchParams();
  if (segment) params.set("segment", segment);
  if (store) params.set("store", store);
  if (sort !== DEFAULT_SORT) params.set("sort", sort);
  if (page > 1) params.set("page", String(page));
  return params.toString();
}

export function singleStoreHref(filters: SingleStoreFilters, page = 1) {
  const query = singleStoreQuery(filters, page);
  return query ? `${SINGLE_STORE_PATH}?${query}` : SINGLE_STORE_PATH;
}

/** Dirección tras cambiar algún filtro de la URL actual; vuelve a la primera página. */
export function changedHref(search: string, changes: Partial<SingleStoreFilters>, page = 1) {
  return singleStoreHref({ ...readFilters(new URLSearchParams(search)), ...changes }, page);
}

/** Une las páginas sin repetir: el catálogo pudo cambiar entre una y otra. */
export function mergeItems(pages: SingleStorePage[]): SingleStoreItem[] {
  return [...new Map(pages.flatMap(page => page.items).map(item => [item.product.id, item])).values()];
}

/**
 * Completa las páginas de una consulta hasta la pedida: sólo pide las que
 * faltan y nunca más de las que existen.
 */
export async function loadPages(
  filters: SingleStoreFilters,
  wanted: number,
  known: SingleStorePage[],
  fetchPage: (query: string) => Promise<SingleStorePage>,
) {
  const pages = known.length ? [...known] : [await fetchPage(singleStoreQuery(filters))];
  const missing = Math.min(wanted, pages[0].totalPages) - pages.length;
  const next = pages.length + 1;
  pages.push(...await Promise.all(Array.from({ length: Math.max(0, missing) }, (_, index) => fetchPage(singleStoreQuery(filters, next + index)))));
  return pages;
}

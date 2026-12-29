import { api, ApiError } from "@/shared/api/client";
import type { Comparison, ProductDetailResult } from "@/shared/api/types";
import { loadDeals } from "@/features/catalog/domain/homeData";
import { bestMatchFirst, busyText, comparisonCard, dealCard, resultText, storeCard, storeCardsText, storeRows, type Answer, type Picked, type PickTopic } from "./chat";
import { cheaperResult, compareResult, enoughGifts, giftCards, giftParams, giftResult, giftWantsLasting, pickResults, worthResult } from "./guides";

const VISIBLE = 3;
const VISIBLE_STORE_CARDS = 4;
const SEARCH_LIMIT = 10; // tope del backend
const catalogLink = (query: string) => `/dashboard?q=${encodeURIComponent(query)}`;

export async function offersAnswer(): Promise<Answer> {
  // Misma petición que la portada: si ya se hizo en esta visita, se reutiliza.
  const deals = (await loadDeals()).filter(deal => deal.savings > 0).slice(0, VISIBLE);
  if (!deals.length) return { text: "Hoy no hay ofertas con ahorro comparable. Prueba buscando un perfume.", empty: true };
  return {
    text: "Estas son las mejores ofertas de hoy.",
    cards: deals.map(dealCard),
    link: { href: "/ofertas", label: "Ver todas las ofertas" },
  };
}

export async function cheapestAnswer(signal: AbortSignal): Promise<Answer> {
  const params = new URLSearchParams({ sort: "price", presentation: "individual", comparison: "multiple", pageSize: "12" });
  const { items } = await api.searchCatalog(params, { signal, authenticated: false });
  const cards = items.map(comparisonCard).filter(card => !card.soldOut && card.price).slice(0, VISIBLE);
  if (!cards.length) return { text: "No pude ordenar los precios ahora. Prueba buscando un perfume.", empty: true };
  return {
    text: "Estos son los perfumes con el precio más bajo hoy. Si buscas uno en particular, escríbeme su nombre.",
    cards,
    link: { href: "/dashboard?sort=price&presentation=individual", label: "Ver más perfumes baratos" },
  };
}

export async function favoritesAnswer(favorites: string[]): Promise<Answer> {
  const none = { text: "Aún no guardas perfumes. Toca el corazón de un perfume y lo verás aquí.", empty: true };
  if (!favorites.length) return none;
  // Sólo se piden los últimos guardados; el resto está en /favoritos.
  const recent = favorites.slice(-VISIBLE).reverse();
  const items = await api.comparisonsByIds(recent);
  if (!items.length) return favorites.length > VISIBLE
    ? { text: "Tus favoritos están guardados en su página.", link: { href: "/favoritos", label: "Ver mis favoritos" } }
    : { text: "Los perfumes que guardaste ya no están en el catálogo.", empty: true };
  const position = (item: (typeof items)[number]) => recent.findIndex(id => id === item.product.id || item.product.aliases?.includes(id));
  return {
    text: favorites.length === 1 ? "Este es el perfume que guardaste." : favorites.length > VISIBLE ? "Estos son los últimos perfumes que guardaste." : "Estos son los perfumes que guardaste.",
    cards: items.sort((a, b) => position(a) - position(b)).map(comparisonCard),
    link: { href: "/favoritos", label: "Ver mis favoritos" },
  };
}

// Todavía puede no estar desplegado: tras un 404 no se vuelve a preguntar en esta visita.
let assistantMissing = false;

const noResults = (query: string): Answer => ({ text: `No encontré “${query}”. Prueba con otra escritura, una marca o mira las ofertas de hoy.`, empty: true });

/** Desde una sugerencia va directo a la ficha; por texto busca en todo el inventario. */
export async function searchAnswer(query: string, signal: AbortSignal, productId?: string): Promise<Answer> {
  if (productId) {
    const detail = await loadDetail(productId, signal);
    const card = comparisonCard(detail);
    return { text: resultText(card, detail.prices), cards: [card], stores: storeRows(detail.prices, detail.affiliateLinks) };
  }
  if (!assistantMissing) {
    try {
      return await assistantAnswer(query, signal);
    } catch (reason) {
      // 400: el texto no tiene nada que buscar, por ejemplo sólo signos.
      if (reason instanceof ApiError && reason.status === 400) return noResults(query);
      if (!(reason instanceof ApiError && reason.status === 404)) throw reason;
      assistantMissing = true;
    }
  }
  return catalogAnswer(query, signal);
}

const loadDetail = (id: string, signal: AbortSignal) => api.productPrices(encodeURIComponent(id), { signal, authenticated: false });

async function assistantAnswer(query: string, signal: AbortSignal): Promise<Answer> {
  const results = await api.assistantSearch(query, SEARCH_LIMIT, signal);
  const catalog = bestMatchFirst(results.filter(item => item.type === "catalog"), query);
  const storeCards = results.filter(item => item.type === "store").map(storeCard).slice(0, VISIBLE_STORE_CARDS);
  if (catalog.length) return {
    ...await comparedAnswer(catalog, signal),
    storeCards,
    link: catalog.length > VISIBLE ? { href: catalogLink(query), label: "Ver más en el comparador" } : undefined,
  };
  if (!storeCards.length) return noResults(query);
  return { text: storeCardsText(storeCards), storeCards };
}

async function catalogAnswer(query: string, signal: AbortSignal): Promise<Answer> {
  const result = await api.searchCatalog(new URLSearchParams({ q: query, pageSize: "6" }), { signal, authenticated: false });
  if (!result.items.length) return noResults(query);
  return {
    ...await comparedAnswer(bestMatchFirst(result.items, result.correctedQuery ?? result.text ?? query), signal, result.correctedQuery),
    link: result.total > VISIBLE ? { href: catalogLink(query), label: `Ver los ${result.total} resultados` } : undefined,
  };
}

async function comparedAnswer([first, ...rest]: Comparison[], signal: AbortSignal, correctedQuery?: string | null): Promise<Answer> {
  // La ficha trae el precio de Mercado Libre; si falla, la búsqueda igual responde.
  const detail = await loadDetail(first.product.id, signal).catch(() => null);
  const prices = detail?.prices ?? first.prices;
  const card = comparisonCard({ product: first.product, prices });
  return {
    text: resultText(card, prices, correctedQuery),
    cards: [card],
    stores: storeRows(prices, detail?.affiliateLinks),
    others: rest.slice(0, VISIBLE - 1).map(comparisonCard),
  };
}

// ---------- Flujos guiados: como máximo dos peticiones por respuesta ----------

const GIFT_POOL = 24;

export async function giftAnswer(gift: number[], signal: AbortSignal): Promise<Answer> {
  const load = async (extra: Record<string, string> = {}) => {
    const params = new URLSearchParams({ ...giftParams(gift), pageSize: String(GIFT_POOL), ...extra });
    return (await api.searchCatalog(params, { signal, authenticated: false })).items;
  };
  const items = await load();
  const cards = giftCards(items, gift);
  // Si no hay más páginas, pedir sólo EDP no agregaría nada nuevo.
  if (!giftWantsLasting(gift) || enoughGifts(cards, gift) || items.length < GIFT_POOL) return giftResult(cards, gift);
  const lasting = await load({ concentration: "EDP" }).catch(() => []);
  return giftResult(giftCards([...items, ...lasting], gift), gift);
}

/** Lo escrito a mitad de un flujo: muestra candidatos para elegir. */
export async function pickAnswer(topic: PickTopic, picked: Picked[], query: string, signal: AbortSignal): Promise<Answer> {
  return pickResults(topic, picked, query, (await api.suggest(query, signal)).products);
}

/** `open` es la ficha que la persona tiene abierta: si es el mismo perfume, no se pide de nuevo. */
export async function cheaperAnswer(perfume: Picked, signal: AbortSignal, open?: ProductDetailResult | null): Promise<Answer> {
  const known = open?.product.id === perfume.id ? open.dupes : null;
  const [dupes, similar] = await Promise.allSettled([
    known ?? api.productDupes(perfume.id, { signal, authenticated: false }),
    api.similarProducts(perfume.id),
  ]);
  // Con una de las dos basta para responder, salvo que no traiga nada.
  const failed = [dupes, similar].find(result => result.status === "rejected");
  const answer = cheaperResult(perfume, dupes.status === "fulfilled" ? dupes.value : null, similar.status === "fulfilled" ? similar.value : []);
  if (failed && !answer.cards) throw failed.reason;
  return answer;
}

const detailOf = (id: string, signal: AbortSignal, open?: ProductDetailResult | null) =>
  open?.product.id === id ? open : loadDetail(id, signal);

export async function worthAnswer(perfume: Picked, signal: AbortSignal, open?: ProductDetailResult | null): Promise<Answer> {
  return worthResult(await detailOf(perfume.id, signal, open));
}

export async function compareAnswer([first, second]: Picked[], signal: AbortSignal, open?: ProductDetailResult | null): Promise<Answer> {
  return compareResult(await Promise.all([detailOf(first.id, signal, open), detailOf(second.id, signal, open)]));
}

export function errorText(reason: unknown) {
  if (reason instanceof ApiError && reason.status === 429) return busyText(reason.retryAfter || 60);
  return "No pude consultar los precios. Revisa tu conexión y prueba otra vez.";
}

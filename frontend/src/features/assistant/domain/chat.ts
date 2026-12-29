import type { AffiliateLink, ApiPrice, ApiProduct, AssistantStoreItem, Comparison, DealOfDay } from "@/shared/api/types";
import { concentrationLabel, money, shortName, sizeLabel, summarizeOffers } from "@/features/catalog/domain/display";
import { mercadoLibreLinks, storeLabel } from "@/features/catalog/domain/stores";

// Estado y textos de NichoBot. Todo lo de este archivo es puro: las peticiones
// viven en answers.ts y el DOM en los componentes.

/** Flujos que parten eligiendo uno o dos perfumes. */
export type PickTopic = "cheaper" | "worth" | "compare";
export type Topic = "offers" | "ask" | "brand" | "cheapest" | "favorites" | "contact" | "search" | "gift" | PickTopic;
export type ChipTopic = Exclude<Topic, "search">;

/** Perfume elegido en un flujo; el precio es el que ya se le mostró. */
export type Picked = { id: string; title: string; meta: string; brand: string; price: number | null };

/** Lo avanzado en un flujo. Viaja en cada pregunta, así "Reintentar" lo conserva. */
export type TurnContext = {
  productId?: string;
  /** Opción elegida en cada paso del buscador de regalos. */
  gift?: number[];
  picked?: Picked[];
  /** Texto escrito para elegir un perfume. */
  query?: string;
};

export type Option = { label: string; detail?: string; topic: ChipTopic; context: TurnContext };

export type ProductCard = {
  id: string;
  title: string;
  meta: string;
  image: Pick<ApiProduct, "imageUrl" | "imageUrls">;
  price: number | null;
  store: string;
  savings: number;
  savingsPct: number;
  soldOut: boolean;
  /** Diferencia de precio con el perfume elegido. */
  note?: string;
};

/** Una de las dos columnas al comparar. Las filas vienen en el mismo orden. */
export type CompareColumn = Pick<ProductCard, "id" | "title" | "image" | "price" | "store" | "soldOut"> & { rows: { label: string; value: string }[] };

/** Perfume que tiene una sola tienda: se compra allá, no hay ficha propia. */
export type StoreCard = {
  title: string;
  meta: string;
  imageUrl: string | null;
  store: string;
  price: number | null;
  soldOut: boolean;
  /** Precio normal, sólo con stock, verificado y mayor que el actual. */
  listPrice: number | null;
  discountPct: number;
  /** El precio exige la tarjeta de la tienda. */
  cardOnly: boolean;
  /** null si la tienda no entregó un enlace válido. */
  href: string | null;
};

export type StoreRow = { name: string; price: number | null };

export type Answer = {
  text: string;
  cards?: ProductCard[];
  /** Comparación de tiendas del primer perfume. */
  stores?: { rows: StoreRow[]; hidden: number };
  others?: ProductCard[];
  storeCards?: StoreCard[];
  link?: { href: string; label: string };
  /** Siguiente paso de un flujo: cada opción es una pregunta nueva. */
  options?: Option[];
  facts?: { label: string; value: string }[];
  compare?: [CompareColumn, CompareColumn];
  empty?: boolean;
};

export type Turn = TurnContext & {
  id: number;
  topic: Topic;
  /** Lo que "dijo" la persona: el texto buscado o la etiqueta del botón. */
  said: string;
  status: "loading" | "done" | "error";
  answer?: Answer;
  error?: string;
};

export type ChatAction =
  | ({ type: "start"; id: number; topic: Topic; said: string } & TurnContext)
  | { type: "answer"; id: number; answer: Answer }
  | { type: "fail"; id: number; error: string };

const MAX_TURNS = 12;

/** Una pregunta nueva reemplaza a la que seguía cargando; las respuestas tardías se ignoran. */
export function chatReducer(turns: Turn[], action: ChatAction): Turn[] {
  switch (action.type) {
    case "start": {
      const { id, topic, said, productId, gift, picked, query } = action;
      return [...turns.filter(turn => turn.status !== "loading"), { id, topic, said, productId, gift, picked, query, status: "loading" as const }].slice(-MAX_TURNS);
    }
    case "answer":
    case "fail":
      return turns.map(turn => {
        if (turn.id !== action.id || turn.status !== "loading") return turn;
        return action.type === "answer"
          ? { ...turn, status: "done", answer: action.answer }
          : { ...turn, status: "error", error: action.error };
      });
  }
}

export const CHIP_LABELS: Record<ChipTopic, string> = {
  offers: "🔥 Ofertas de hoy",
  ask: "🔍 Buscar perfume",
  cheapest: "💰 El más barato",
  favorites: "♡ Mis favoritos",
  contact: "✉️ Contacto",
  brand: "Buscar por marca",
  gift: "🎁 Un regalo",
  cheaper: "✨ Parecido más barato",
  worth: "📉 ¿Conviene hoy?",
  compare: "⚖️ Comparar dos",
};

export const WELCOME_CHIPS = ["offers", "ask", "cheapest", "favorites"] as const;
export const GUIDE_CHIPS = ["gift", "cheaper", "worth", "compare"] as const;

export const PICKS_NEEDED: Record<PickTopic, number> = { cheaper: 1, worth: 1, compare: 2 };
export const isPickTopic = (topic: Topic): topic is PickTopic => topic in PICKS_NEEDED;

/** El flujo espera un perfume: lo que se escriba ahora es para elegirlo. */
export function isPicking(turn?: Turn): turn is Turn & { topic: PickTopic } {
  return Boolean(turn && turn.status !== "loading" && isPickTopic(turn.topic) && (turn.picked?.length ?? 0) < PICKS_NEEDED[turn.topic]);
}

export function followUps(turn: Turn): ChipTopic[] {
  if (turn.status === "loading") return [];
  // A mitad de un flujo sólo se ofrece salir a la búsqueda normal.
  if (isPicking(turn)) return ["ask"];
  if (turn.topic === "gift") return turn.answer?.cards ? ["offers", "ask"] : [];
  if (isPickTopic(turn.topic)) return GUIDE_CHIPS.filter(topic => topic !== turn.topic && topic !== "gift");
  if (turn.topic === "search") return turn.answer?.empty ? ["brand", "offers"] : ["ask", "offers", "favorites"];
  if (turn.topic === "ask" || turn.topic === "brand") return [];
  return (["offers", "ask", "cheapest", "contact"] as const).filter(topic => topic !== turn.topic).slice(0, 3);
}

export function loadingText(topic: Topic, storeCount?: number) {
  if (topic === "offers") return "Buscando las ofertas de hoy…";
  if (topic === "favorites") return "Buscando tus favoritos…";
  if (topic === "worth") return "Revisando sus precios…";
  if (topic === "compare") return "Comparando precios…";
  return storeCount ? `Buscando en ${storeCount} tiendas…` : "Buscando en las tiendas…";
}

/** Foco con flechas dentro de un grupo de botones; null si la tecla no mueve. */
export function nextChipIndex(key: string, index: number, count: number) {
  if (!count) return null;
  if (key === "ArrowRight" || key === "ArrowDown") return (index + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/** Tope de peticiones propias, muy por debajo del límite del backend (600 cada 15 min). */
export function createBudget(max = 20, windowMs = 60_000, now: () => number = Date.now) {
  let spent: number[] = [];
  return {
    /** 0 si hay cupo (y lo consume); si no, los segundos que faltan. */
    take(cost = 1) {
      const time = now();
      spent = spent.filter(at => time - at < windowMs);
      if (spent.length + cost <= max) {
        for (let i = 0; i < cost; i++) spent.push(time);
        return 0;
      }
      return Math.max(1, Math.ceil((spent[spent.length + cost - max - 1] + windowMs - time) / 1000));
    },
  };
}

export function busyText(seconds: number) {
  const wait = seconds > 90 ? `${Math.ceil(seconds / 60)} minutos` : seconds === 1 ? "1 segundo" : `${seconds} segundos`;
  return `Hay muchas búsquedas seguidas. Espera ${wait} y prueba de nuevo.`;
}

// ---------- Datos de la API → tarjetas ----------

const productTitle = (product: Pick<ApiProduct, "name" | "brand">) => {
  const name = shortName(product.name, product.brand);
  return product.brand && product.brand !== "Sin marca" ? `${product.brand} ${name}` : name;
};

export const productHref = (id: string) => `/perfumes/${encodeURIComponent(id)}`;

export function baseCard(product: Pick<ApiProduct, "id" | "name" | "brand" | "imageUrl" | "imageUrls"> & { unit?: string }) {
  return {
    id: product.id,
    title: productTitle(product),
    meta: [concentrationLabel(product.name), sizeLabel(product.unit, product.name)].filter(Boolean).join(" · "),
    image: { imageUrl: product.imageUrl, imageUrls: product.imageUrls },
  };
}

/** El ahorro viene calculado por el backend (criterio conservador); aquí no se recalcula. */
export function dealCard({ deal, minPrice, savings, savingsPct }: DealOfDay): ProductCard {
  const best = deal.offers?.find(offer => offer.available && offer.price === minPrice);
  return { ...baseCard(deal), price: minPrice, store: best ? storeLabel(best.source) : "", savings, savingsPct, soldOut: false };
}

export function comparisonCard({ product, prices }: Pick<Comparison, "product" | "prices">): ProductCard {
  const { best, soldOut } = summarizeOffers(prices);
  return { ...baseCard(product), price: best?.price ?? null, store: best?.storeName ?? "", savings: 0, savingsPct: 0, soldOut };
}

const VISIBLE_STORES = 4;

/** Mercado Libre primero sólo si el perfume tiene su enlace, con precio o sin él; después las demás con stock, de menor a mayor. */
export function storeRows(prices: ApiPrice[], links?: Pick<AffiliateLink, "active" | "productId" | "manualPrice">[]) {
  const linked = mercadoLibreLinks(links);
  const manual = linked.filter(link => link.manualPrice).map(link => link.manualPrice!);
  const byStore = new Map<string, StoreRow>();
  for (const price of [...prices].sort((a, b) => a.price - b.price)) {
    if (price.available === false || !(price.price > 0) || /mercado\s*libre/i.test(price.storeName)) continue;
    if (!byStore.has(price.storeName)) byStore.set(price.storeName, { name: price.storeName, price: price.price });
  }
  const stores = [...byStore.values()];
  return {
    rows: [...(linked.length ? [{ name: "Mercado Libre", price: manual.length ? Math.min(...manual) : null }] : []), ...stores.slice(0, VISIBLE_STORES)],
    hidden: Math.max(0, stores.length - VISIBLE_STORES),
  };
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** "yara" debe abrir Yara y no Yara Moi: gana el nombre exacto; si no, el orden del backend. */
export function bestMatchFirst(items: Comparison[], query: string) {
  const wanted = plain(query);
  const index = items.findIndex(({ product }) => [shortName(product.name, product.brand), productTitle(product)].some(name => plain(name) === wanted));
  return index > 0 ? [items[index], ...items.filter((_, i) => i !== index)] : items;
}

// ---------- Búsqueda del asistente ----------

/** El backend limpia el nombre como en Telegram: "Lattafa Yara · EDP 100 ml". */
export function storeCard({ name, brand, store, price, list_price, list_price_verified, discount_pct, price_condition, available, image_url, product_url }: AssistantStoreItem): StoreCard {
  // Agotado, el precio es el último visto: no se anuncia como descuento.
  const onSale = available && price !== null;
  const [title, ...meta] = name.split(" · ");
  return {
    title: !brand || plain(title).includes(plain(brand)) ? title : `${brand} ${title}`,
    meta: meta.join(" · "),
    imageUrl: image_url,
    store: store ? storeLabel(store) : "",
    price,
    soldOut: !available,
    listPrice: onSale && list_price_verified && list_price && list_price > price ? list_price : null,
    discountPct: onSale ? discount_pct ?? 0 : 0,
    cardOnly: onSale && price_condition === "card_only",
    // El enlace viene de datos de tiendas: sólo se abre si es una web de verdad.
    href: product_url && /^https?:\/\//i.test(product_url) ? product_url : null,
  };
}

export function storeCardsText(cards: StoreCard[]) {
  if (cards.every(card => card.soldOut)) return cards.length === 1 ? "Lo encontré en una sola tienda, pero hoy está sin stock." : `Encontré ${cards.length} opciones, pero hoy están sin stock.`;
  return cards.length === 1 ? "Lo encontré en una sola tienda." : `Encontré ${cards.length} opciones. Cada una está en una sola tienda.`;
}

export function resultText(card: ProductCard, prices: ApiPrice[], correctedQuery?: string | null) {
  const prefix = correctedQuery ? `Busqué “${correctedQuery}”. ` : "";
  if (card.soldOut) return `${prefix}Lo encontré, pero hoy está sin stock en todas las tiendas.`;
  if (card.price === null) return `${prefix}Lo encontré, pero todavía no tiene precio.`;
  const count = new Set(prices.filter(price => price.available !== false && price.price > 0).map(price => price.storeName)).size;
  return count > 1
    ? `${prefix}Lo tienen ${count} tiendas. El mejor precio está en ${card.store}: ${money.format(card.price)}.`
    : `${prefix}Hoy solo lo tiene ${card.store}, a ${money.format(card.price)}.`;
}

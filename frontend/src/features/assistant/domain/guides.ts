import type { ApiProduct, Comparison, DupeItem, DupeResult, ProductDetailResult, SuggestProduct } from "@/shared/api/types";
import { concentrationLabel, genderLabel, money, segmentLabel, sizeLabel, summarizeOffers } from "@/features/catalog/domain/display";
import { dateLabel, priceInsight, verdictText, type PriceInsight } from "@/features/catalog/domain/priceInsight";
import { perfumeSegmentForBrand } from "@/features/catalog/domain/segment";
import { countStores, mercadoLibreLinks } from "@/features/catalog/domain/stores";
import { baseCard, comparisonCard, PICKS_NEEDED, productHref, type Answer, type CompareColumn, type Option, type Picked, type PickTopic, type ProductCard } from "./chat";

// Lógica pura de los flujos guiados: regalos, parecido más barato, "¿conviene
// hoy?" y comparar dos. Las peticiones viven en answers.ts.

const VISIBLE = 3;

// ---------- Buscador de regalos ----------

type GiftStep = { question: string; options: { label: string; params: Record<string, string> }[] };

/** Sólo preguntas que el catálogo puede responder: no hay datos de ocasión. */
export const GIFT_STEPS: GiftStep[] = [
  { question: "¡Vamos por ese regalo! ¿Para quién es?", options: [
    { label: "Mujer", params: { gender: "Femenino" } },
    { label: "Hombre", params: { gender: "Masculino" } },
    { label: "Unisex / no sé", params: { gender: "Unisex" } },
  ] },
  { question: "¿Cuál es tu presupuesto?", options: [
    { label: "Hasta $30.000", params: { maxPrice: "30000" } },
    { label: "$30–60 mil", params: { minPrice: "30000", maxPrice: "60000" } },
    { label: "$60–100 mil", params: { minPrice: "60000", maxPrice: "100000" } },
    { label: "Más de $100 mil", params: { minPrice: "100000" } },
  ] },
  { question: "¿Qué estilo prefieres?", options: [
    { label: "Diseñador", params: { segment: "designer" } },
    { label: "Nicho", params: { segment: "niche" } },
    { label: "Árabe", params: { segment: "arabic" } },
    { label: "Me da igual", params: {} },
  ] },
  { question: "¿Que dure mucho en la piel?", options: [
    { label: "Sí", params: {} },
    { label: "Me da igual", params: {} },
  ] },
];
const STYLE_STEP = 2;
const ANY_STYLE = GIFT_STEPS[STYLE_STEP].options.length - 1;

/** `gift` guarda la opción elegida en cada paso; con todas, se busca. */
export const giftReady = (gift: number[] = []) => gift.length >= GIFT_STEPS.length;
export const giftWantsLasting = (gift: number[]) => gift[GIFT_STEPS.length - 1] === 0;

export function giftStep(gift: number[] = []): Answer {
  const { question, options } = GIFT_STEPS[gift.length];
  return { text: question, options: options.map(({ label }, index) => ({ label, topic: "gift", context: { gift: [...gift, index] } })) };
}

export function giftParams(gift: number[]) {
  const params: Record<string, string> = { presentation: "individual", comparison: "all" };
  gift.forEach((choice, step) => Object.assign(params, GIFT_STEPS[step].options[choice].params));
  return params;
}

/** EDP, Parfum y Extrait son las concentraciones que más duran. */
const isLasting = (card: ProductCard) => /^(?:EDP|Parfum|Extrait)\b/.test(card.meta);

/** Sólo con stock y dentro del presupuesto real; un probador no se regala, y el mismo perfume no se repite. */
export function giftCards(items: Comparison[], gift: number[]) {
  const { minPrice, maxPrice } = giftParams(gift);
  const titles = new Set<string>();
  const cards = items.filter(({ product }) => !/\btester\b/i.test(product.name)).map(comparisonCard).filter(card => {
    const title = card.title.toLowerCase();
    if (card.soldOut || !card.price || titles.has(title)) return false;
    if (card.price < Number(minPrice ?? 0) || card.price > Number(maxPrice ?? Infinity)) return false;
    titles.add(title);
    return true;
  });
  return giftWantsLasting(gift) ? [...cards.filter(isLasting), ...cards.filter(card => !isLasting(card))] : cards;
}

export const enoughGifts = (cards: ProductCard[], gift: number[]) =>
  (giftWantsLasting(gift) ? cards.filter(isLasting) : cards).length >= VISIBLE;

export function giftResult(allCards: ProductCard[], gift: number[]): Answer {
  const cards = allCards.slice(0, VISIBLE);
  const chosen = gift.slice(0, -1).map((choice, step) => GIFT_STEPS[step].options[choice].label);
  if (gift[STYLE_STEP] === ANY_STYLE) chosen.pop();
  const summary = chosen.join(", ");
  if (!cards.length) return {
    text: `Hoy no encontré perfumes con stock para: ${summary}.`,
    empty: true,
    options: gift[STYLE_STEP] === ANY_STYLE ? undefined
      : [{ label: "Probar con cualquier estilo", topic: "gift", context: { gift: gift.map((choice, step) => step === STYLE_STEP ? ANY_STYLE : choice) } }],
  };
  const lasting = giftWantsLasting(gift);
  const count = cards.length === 1 ? "Encontré 1 opción" : `Encontré ${cards.length} opciones`;
  const note = !lasting ? "" : cards.every(isLasting)
    ? " Son EDP, Parfum o Extrait, las que más suelen durar."
    : " No todas son EDP o Parfum, las que más suelen durar.";
  const params = new URLSearchParams(giftParams(gift));
  // El catálogo filtra por una sola concentración: EDP es la más común de las que duran.
  if (lasting && cards.some(card => card.meta.startsWith("EDP"))) params.set("concentration", "EDP");
  return {
    text: `${count} con stock para: ${summary}.${note}`,
    cards,
    link: { href: `/dashboard?${params}`, label: "Ver más" },
  };
}

// ---------- Elegir un perfume ----------

export function pickedFromDetail({ product, prices }: Pick<ProductDetailResult, "product" | "prices">): Picked {
  const card = comparisonCard({ product, prices });
  return { id: card.id, title: card.title, meta: card.meta, brand: product.brand, price: card.price };
}

export function pickedFromSuggestion(product: SuggestProduct): Picked {
  const { id, title, meta } = baseCard(product);
  return { id, title, meta, brand: product.brand, price: product.minPrice || null };
}

export const pickedName = ({ title, meta }: Picked) => [title, meta].filter(Boolean).join(" · ");

const pickOption = (topic: PickTopic, picked: Picked[], perfume: Picked, detail?: string): Option =>
  ({ label: pickedName(perfume), detail, topic, context: { picked: [...picked, perfume] } });

const PICK_QUESTIONS: Record<PickTopic, string> = {
  cheaper: "¿Qué perfume te gusta? Escribe su nombre abajo y busco parecidos más baratos.",
  worth: "¿Qué perfume quieres comprar? Escribe su nombre abajo y reviso su historial.",
  compare: "Elige el primer perfume. Escribe su nombre abajo.",
};

/** Pregunta el perfume que falta; si hay una ficha abierta, ofrece ese. */
export function pickPrompt(topic: PickTopic, picked: Picked[] = [], open?: Picked | null): Answer {
  const offerOpen = open && !picked.some(perfume => perfume.id === open.id);
  return {
    text: picked.length ? `Ya tengo ${pickedName(picked[0])}. ¿Con cuál lo comparo? Escribe el nombre abajo.` : PICK_QUESTIONS[topic],
    options: offerOpen ? [pickOption(topic, picked, open, "El que estás viendo")] : undefined,
  };
}

export function pickResults(topic: PickTopic, picked: Picked[] = [], query: string, products: SuggestProduct[]): Answer {
  const options = products.map(pickedFromSuggestion)
    .filter(perfume => !picked.some(({ id }) => id === perfume.id))
    .map(perfume => pickOption(topic, picked, perfume, perfume.price ? `desde ${money.format(perfume.price)}` : undefined));
  if (!options.length) return { text: `No encontré “${query}”. Prueba con otra escritura.`, empty: true };
  return { text: options.length === 1 ? "¿Es este?" : "¿Cuál de estos es?", options };
}

export const picksReady = (topic: PickTopic, picked: Picked[] = []) => picked.length >= PICKS_NEEDED[topic];

// ---------- Uno parecido pero más barato ----------

const dupeCard = ({ product, minPrice, stores }: DupeItem, relation: string): ProductCard => {
  const card = baseCard(product);
  return {
    ...card, meta: [card.meta, relation].filter(Boolean).join(" · "), price: minPrice,
    store: `${stores} ${stores === 1 ? "tienda" : "tiendas"}`, savings: 0, savingsPct: 0, soldOut: false,
  };
};

export function cheaperResult(picked: Picked, dupes: DupeResult | null, similar: Comparison[]): Answer {
  const seen = new Set([picked.id]);
  const byPrice = (a: ProductCard, b: ProductCard) => a.price! - b.price!;
  // Primero otros perfumes; después el mismo en otro formato.
  const inspired = [
    ...(dupes?.alternatives ?? []).map(item => dupeCard(item, "Inspirado en él")),
    ...(dupes?.inspirations ?? []).map(item => dupeCard(item, "Su inspiración")),
  ].filter(card => card.price).sort(byPrice);
  const versions = similar.map(item => {
    const card = comparisonCard(item);
    return { ...card, meta: [card.meta, "Otra versión"].filter(Boolean).join(" · ") };
  }).filter(card => card.price && !card.soldOut).sort(byPrice);
  const all = [...inspired, ...versions].filter(card => !seen.has(card.id) && seen.add(card.id));

  const name = pickedName(picked);
  const limit = picked.price;
  const cheaper = limit ? all.filter(card => card.price! < limit) : [];
  const shown = (cheaper.length ? cheaper : all).slice(0, VISIBLE)
    .map(card => limit && card.price! < limit ? { ...card, note: `Cuesta ${money.format(limit - card.price!)} menos` } : card);
  const reference = shown.some(card => inspired.some(({ id }) => id === card.id))
    ? " El parecido es una referencia de tiendas y comunidad, no una equivalencia oficial." : "";
  if (cheaper.length) return { text: `Esto encontré más barato que ${name}, que está en ${money.format(limit!)}.${reference}`, cards: shown };
  const none = limit ? `No encontré uno parecido más barato que ${name}.` : `${name} no tiene un precio con qué comparar.`;
  if (shown.length) return { text: `${none} ${shown.length === 1 ? "Este es similar" : "Estos son similares"}.${reference}`, cards: shown };
  const params = new URLSearchParams({ segment: perfumeSegmentForBrand(picked.brand), ...(limit ? { maxPrice: String(limit) } : {}) });
  return { text: `${none} Puedes mirar otros de su mismo estilo.`, empty: true, link: { href: `/dashboard?${params}`, label: "Ver otros del mismo estilo" } };
}

// ---------- ¿Conviene comprarlo hoy? ----------

export function worthResult(detail: ProductDetailResult): Answer {
  const card = comparisonCard(detail);
  const insight = priceInsight(detail.prices, detail.storeHistory ?? []);
  const base = { cards: [card], link: { href: productHref(card.id), label: "Ver en FullFragance" } };
  if (insight) return {
    ...base,
    text: verdictText(insight),
    facts: [
      { label: "Precio habitual", value: money.format(insight.typical) },
      { label: "Más bajo", value: `${money.format(insight.lowest)}, el ${dateLabel(insight.lowestDate)}` },
    ],
  };
  if (card.price && !card.soldOut) return { ...base, text: `Todavía no tenemos suficientes fechas registradas para saber si conviene. Hoy el mejor precio es ${money.format(card.price)} en ${card.store}.` };
  if (mercadoLibreLinks(detail.affiliateLinks).length) return { ...base, cards: undefined, text: "Está en Mercado Libre, pero las demás tiendas no tienen stock hoy y no puedo comparar su precio. Revísalo en la ficha." };
  return { ...base, text: card.soldOut ? "Hoy está sin stock en todas las tiendas. Cuando vuelva podré decirte si conviene." : "Todavía no tiene precio en las tiendas que seguimos." };
}

// ---------- Comparar dos ----------

const SHORT_VERDICT: Record<PriceInsight["verdict"], string> = {
  lowest: "Buen momento",
  below: "Bajo lo habitual",
  typical: "Precio habitual",
  above: "Sobre lo habitual",
  flat: "Precio sin cambios",
};

function compareColumn({ product, prices, affiliateLinks, storeHistory }: ProductDetailResult): CompareColumn {
  const { best, soldOut } = summarizeOffers(prices);
  const meli = mercadoLibreLinks(affiliateLinks);
  // El mismo conteo de la ficha: incluye Mercado Libre si hay enlace.
  const stores = countStores([...new Set(prices.map(price => price.storeId || price.storeName))], meli);
  const insight = priceInsight(prices, storeHistory ?? []);
  const { id, title, image } = baseCard(product);
  const buyable = best && !soldOut;
  // Sin stock en las tiendas, el precio manual de Mercado Libre es el respaldo:
  // nunca le gana a una tienda comparada, igual que en la ficha.
  const manual = meli.flatMap(link => link.manualPrice ? [link.manualPrice] : []);
  const price = buyable ? best.price : manual.length ? Math.min(...manual) : null;
  return {
    id, title, image,
    price,
    store: buyable ? best.storeName : meli.length ? "Mercado Libre" : "",
    soldOut: soldOut && !meli.length,
    rows: [
      { label: "Tiendas", value: stores ? String(stores) : "Sin dato" },
      { label: "Formato", value: formatLabel(product) },
      { label: "Público", value: genderLabel(product.gender) || "Sin dato" },
      { label: "Categoría", value: segmentLabel(product.brand) },
      { label: "¿Conviene hoy?", value: insight ? SHORT_VERDICT[insight.verdict] : price ? "Falta historial" : "Sin precio hoy" },
    ],
  };
}

const formatLabel = (product: ApiProduct) => [concentrationLabel(product.name), sizeLabel(product.unit, product.name)].filter(Boolean).join(" · ") || "Sin dato";

export function compareResult(details: [ProductDetailResult, ProductDetailResult]): Answer {
  const compare = details.map(compareColumn) as [CompareColumn, CompareColumn];
  const [a, b] = compare;
  const name = (index: 0 | 1) => {
    // Dos tamaños del mismo perfume se distinguen por su formato.
    const format = compare[index].rows.find(row => row.label === "Formato")!.value;
    return a.title === b.title && format !== "Sin dato" ? `${compare[index].title} ${format}` : compare[index].title;
  };
  const text = a.price && b.price
    ? a.price === b.price ? `Los dos cuestan lo mismo: ${money.format(a.price)}.`
      : `${name(a.price < b.price ? 0 : 1)} es más barato, por ${money.format(Math.abs(a.price - b.price))}.`
    : "Así se ven lado a lado. Hoy no hay precio en tiendas para los dos.";
  return { text, compare };
}

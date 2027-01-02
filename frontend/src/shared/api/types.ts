export type User = { id: string; name: string; email: string; role?: "admin" | "customer"; hasPassword?: boolean; favorites: string[]; scentPreferences: { scores: Record<string, number> } | null };
export type ApiOffer = { source: string; sku: string; price: number; available: boolean; productUrl: string; priceIsMock?: boolean };
export type CatalogStats = { products: number; comparable: number; stores: string[] };
export type StoreRating = { storeId: string; average: number | null; count: number };
export type GiftListItem = {
  id: string;
  name: string;
  brand: string;
  unit: string;
  imageUrl: string | null;
  minPrice: number | null;
  bestStore: { storeId: string; storeName: string; price: number } | null;
  prices: ApiPrice[];
};
export type GiftListResult = {
  ids: string[];
  items: GiftListItem[];
  summary: {
    count: number;
    pricedCount: number;
    cheapestTotal: number;
    bestSingleStore: { storeId: string; storeName: string; total: number; count: number } | null;
    savingsPct: number | null;
  };
};
export type ApiNote = { id: string; name: string; family: string; description: string };

export type NoteRecommendationProduct = {
  id: string;
  name: string;
  brand: string;
  unit: string;
  imageUrl: string | null;
  minPrice: number | null;
  storeCount: number;
  notes: string[];
  notesInferred: boolean;
};

export type NoteRecommendation = {
  product: NoteRecommendationProduct;
  score: number;
  matchedNotes: ApiNote[];
  reason: string;
};

export type NotesRecommendationResult = {
  ids: string[];
  selectedNotes: ApiNote[];
  total: number;
  items: NoteRecommendation[];
  gender: "" | "Masculino" | "Femenino" | "Unisex";
  limit: number;
};
export type ApiProduct = {
  id: string;
  name: string;
  brand: string;
  unit: string;
  basePrice: number;
  category: string;
  gender: string;
  notes: string[];
  /** true si las notas se dedujeron del nombre: sirven para recomendar, no se muestran. */
  notesInferred?: boolean;
  olfactoryNotes?: ApiNote[];
  description?: string;
  source?: string;
  sourceUrl?: string | null;
  imageUrl?: string | null;
  imageUrls?: string[];
  available?: boolean;
  priceIsMock?: boolean;
  isSet?: boolean;
  matchedStores?: number;
  aliases?: string[];
  offers?: ApiOffer[];
};
export type DealOfDay = {
  deal: ApiProduct;
  minPrice: number;
  maxPrice: number;
  savings: number;
  savingsPct: number;
};
export type PriceDrop = {
  deal: ApiProduct;
  /** Precio actual en la tienda con la mayor baja */
  price: number;
  /** Precio habitual: mediana de los últimos 30 días */
  refPrice: number;
  savings: number;
  dropPct: number;
  /** El precio actual iguala o mejora el mínimo de los últimos 30 días */
  isLowest: boolean;
  source: string;
  historyDays: number;
};
export type ApiPrice = { storeId: string; storeName: string; price: number; available?: boolean; productUrl?: string };
export type PriceHistoryPoint = { date: string; minPrice: number; maxPrice: number; storeName: string; available: boolean };
export type StorePriceHistoryPoint = { date: string; price: number; storeId: string; storeName: string; available: boolean };

export type ProductDetailResult = {
  dupes?: DupeResult | null;
  affiliateLinks?: AffiliateLink[];
  product: ApiProduct;
  prices: ApiPrice[];
  minPrice: number;
  maxPrice: number;
  history: PriceHistoryPoint[];
  /** Observaciones diarias sin agregar, para comparar cada tienda en el gráfico. */
  storeHistory?: StorePriceHistoryPoint[];
};

export type DupeRelation = {
  id: string;
  originalProductId: string;
  dupeProductId: string;
  source: "tienda" | "verificado";
  verified: boolean;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
};
export type DupeItem = {
  id: string;
  product: Pick<ApiProduct, "id" | "name" | "brand" | "unit" | "imageUrl" | "imageUrls">;
  source: "tienda" | "verificado";
  verified: boolean;
  sharedNotes: ApiNote[];
  minPrice: number | null;
  stores: number;
  savings: number | null;
};
export type DupeResult = { productId: string; inspirations: DupeItem[]; alternatives: DupeItem[] };

export type AffiliateLink = {
  id: string;
  name: string;
  affiliateUrl: string;
  productId: string | null;
  manualPrice: number | null;
  priceUpdatedAt: string | null;
  category: "perfume" | "set" | "body mist";
  active: boolean;
};
export type AffiliateMatch = {
  id: string;
  name: string;
  status: "matched" | "ambiguous" | "unmatched";
  productId: string | null;
  candidates: Pick<ApiProduct, "id" | "name" | "brand" | "unit">[];
};

export type Comparison = {
  product: ApiProduct;
  prices: ApiPrice[];
  minPrice: number | null;
  maxPrice: number | null;
};

/** Perfume de la ruleta: sólo tiendas con stock, de menor a mayor precio. */
export type RouletteItem = {
  id: string;
  name: string;
  brand: string;
  unit: string;
  gender: string;
  segment: "designer" | "niche" | "arabic";
  imageUrl?: string | null;
  imageUrls?: string[];
  minPrice: number | null;
  offers: { storeId: string; storeName: string; price: number; productUrl?: string | null }[];
  affiliateLinks: Pick<AffiliateLink, "id" | "affiliateUrl" | "manualPrice">[];
};

export type RoulettePool = { total: number; items: RouletteItem[]; seed: number; page: number; hasMore: boolean };

export type CatalogSearchResult = {
  items: Comparison[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Perfumes en 2+ tiendas dentro de los filtros activos (sin el de comparación). */
  comparableTotal: number;
  /** Resultados con los filtros activos, ignorando el filtro de comparación. */
  unfilteredTotal: number;
  facets: { brands: string[]; categories: string[]; stores: string[] };
  /** Filtros que el backend dedujo del texto ("hombre", "bajo 30 mil"). */
  intent?: IntentChip[];
  /** Texto que quedó tras sacar la intención. */
  text?: string;
  /** Búsqueda corregida si el texto tenía errores de tipeo. */
  correctedQuery?: string | null;
};

/** Perfume que hoy está en exactamente una tienda. */
export type SingleStoreItem = Comparison & { onlyStore: string };
export type SingleStorePage = {
  items: SingleStoreItem[];
  /** Como máximo 240. */
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Hay más perfumes de los que muestra la lista. */
  limited: boolean;
  /** Tiendas con perfumes en la categoría elegida. */
  stores: string[];
};

export type IntentChip = { key: "segment" | "gender" | "minPrice" | "maxPrice" | "presentation" | "sort"; value: string; label: string };

export type SuggestProduct = {
  id: string;
  name: string;
  brand: string;
  imageUrl?: string | null;
  imageUrls?: string[];
  minPrice: number;
  storeCount: number;
};

export type SuggestResult = {
  query: string;
  text: string;
  correctedQuery: string | null;
  chips: IntentChip[];
  total: number;
  brands: { name: string; count: number }[];
  products: SuggestProduct[];
};

/**
 * Búsqueda de NichoBot sobre todo el inventario: primero los perfumes del
 * comparador y después los que tiene una sola tienda, que no tienen ficha aquí.
 */
export type AssistantStoreItem = {
  type: "store";
  name: string;
  brand: string | null;
  store: string | null;
  price: number | null;
  list_price: number | null;
  available: boolean;
  /** null si el precio normal no está verificado o no hay descuento. */
  discount_pct: number | null;
  list_price_verified: boolean;
  /** "card_only": sólo pagando con la tarjeta de la tienda. */
  price_condition: string | null;
  image_url: string | null;
  product_url: string | null;
};
export type AssistantResult = (Comparison & { type: "catalog" }) | AssistantStoreItem;

export type Recommendation = { product: ApiProduct; score: number | null; matchedNotes: ApiNote[]; reason: string };
export type SyncJob = { id: string; source: string; status: "running" | "completed" | "partial" | "failed"; currentPage: number; totalPages: number; scanned: number; imported: number; targetProducts: number | null; error: string | null; phase?: "queued" | "scraping" | "saving" | "completed" | "partial" | "failed"; scrapeDurationMs?: number | null; saveDurationMs?: number | null };
export type OutboundClickMetrics = {
  total: number;
  mercadolibre: number;
  byStore: { store: string; clicks: number }[];
  byProduct: { productId: string; clicks: number; mercadolibre: number }[];
};
export type AdminMetrics = {
  outboundClicks: { last7Days: OutboundClickMetrics; last30Days: OutboundClickMetrics };
  users: { total: number; newToday: number; newLast7Days: number };
  views: { today: number; last7Days: number; previous7Days: number; uniquePages: number; allTime: number; series: { date: string; views: number }[]; monthly: { month: string; views: number }[]; topPages: { page: string; views: number }[] };
  ads: { currentMonth: string; revenueCLP: number; source: "manual"; connected: boolean };
};

export interface Review {
  id: string;
  name: string;
  body: string;
  approved: boolean;
  createdAt: string;
}

type ProviderBase = { configured: boolean; ok?: boolean; error?: string; checkedAt?: string };
export type UsageBytes = { usedBytes: number; limitBytes: number | null };
export type AdminHealth = {
  checkedAt: string;
  backend: { status: "ok"; startedAt: string; uptimeSec: number; memory: { rssMb: number; heapUsedMb: number }; node: string; commit: string | null; branch: string | null };
  database: { status: "ok" | "down"; latencyMs: number | null; computeState: string | null; lastActiveAt: string | null; error?: string };
  catalog: {
    cached: boolean; building: boolean; products: number | null; lastBuildAt: string | null; lastBuildMs: number | null;
    lastRevalidationAt: string | null; revalidateEveryMs: number;
    stores: { source: string; loaded: boolean; origin: "snapshot" | "rows" | null; rows: number | null; loadedAt: string | null; lastSyncAt: string | null }[];
  };
  scheduler: { enabled: boolean; active: boolean; schedule: string; timezone: string; lastRunAt: string | null; nextRunAt: string | null };
  syncJobs: { source: string; status: string; imported: number; startedAt: string; finishedAt: string | null; error: string | null }[];
  providers: {
    neon: ProviderBase & {
      plan?: string | null; region?: string | null; periodStart?: string | null; periodEnd?: string | null;
      transfer?: UsageBytes; storage?: UsageBytes; compute?: { usedHours: number; activeHours: number; limitHours: number };
      computeLastActiveAt?: string | null;
    };
    render: ProviderBase & {
      name?: string | null; suspended?: boolean; suspenders?: string[]; plan?: string | null; region?: string | null; dashboardUrl?: string | null;
      deploy?: { status: string; commit: string | null; message: string | null; finishedAt: string | null } | null;
      bandwidth?: (UsageBytes & { since: string }) | { error: string };
      instanceHoursLimit?: number;
    };
    vercel: ProviderBase & {
      deploy?: { state: string | null; commit: string | null; message: string | null; branch: string | null; createdAt: string | null; url: string | null } | null;
      usage?: { since: string; items: { name: string; unit: string; used: number; cost: number; limit: number | null }[] } | { error: string };
    };
  };
};

export type RipleyImportExample = { sku: string; brand: string | null; name: string; price: number | null; previousPrice?: number | null };
export type RipleyImportPreview = {
  hash: string;
  scrapedAt: string;
  scraperVersion: string;
  counts: { total: number; current: number; added: number; updated: number; removed: number; unmatched: number; invalid: number };
  removedPercent: number;
  requiresForce: boolean;
  examples: {
    added: RipleyImportExample[];
    updated: RipleyImportExample[];
    removed: RipleyImportExample[];
    unmatched: RipleyImportExample[];
    invalid: { row: number; sku: string | null; name: string | null; reason: string }[];
  };
};
export type RipleyImportResult = { ok: true; importId: string; hash: string; forced: boolean; summary: Omit<RipleyImportPreview, "hash">; warning: string | null };

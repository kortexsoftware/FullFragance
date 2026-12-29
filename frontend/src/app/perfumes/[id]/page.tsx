import { cache } from "react";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Header } from "@/shared/components/Header";
import { Footer } from "@/shared/components/Footer";
import { AdBanner } from "@/shared/components/AdBanner";
import { AdSidebarLayout } from "@/shared/components/AdSidebarLayout";
import { ProductDetail } from "@/features/catalog/components/ProductDetail";
import { countStores, mercadoLibreLinks } from "@/features/catalog/domain/stores";
import { MIN_INDEXED_STORES } from "@/features/catalog/domain/indexing";
import { api, ApiError, originalProductImageUrl } from "@/shared/api/client";
import type { ProductDetailResult } from "@/shared/api/types";

const SITE_URL = "https://fullfragance.cl";
const money = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });

type ProductLoad = { data: ProductDetailResult | null; status: number };

// Tiendas con precio: decide si la ficha se indexa y lleva anuncios.
function productStoreCount(data: ProductDetailResult) {
  return data.product.matchedStores ?? new Set(data.prices.map(price => price.storeName)).size;
}

// ISR bajo demanda: no construimos miles de fichas en cada deploy.
export const revalidate = 120;
export const maxDuration = 10;
export function generateStaticParams() { return []; }

async function fetchProduct(id: string): Promise<ProductLoad> {
  try {
    const [data, dupes] = await Promise.all([api.productPrices(id), api.productDupes(id).catch(() => null)]);
    // La descripción es texto de la tienda: no se publica ni viaja en el HTML.
    return { data: { ...data, product: { ...data.product, description: undefined }, dupes }, status: 200 };
  } catch (reason) {
    return { data: null, status: reason instanceof ApiError ? reason.status : 0 };
  }
}

// La lista de IDs vigentes permite detectar fichas retiradas y se renueva cada
// hora. El detalle público se renueva cada dos minutos.
// Si no se pudo obtener la lista (cold start), no se descarta nada.
async function currentProductIds(): Promise<Set<string> | null> {
  try {
    return new Set(await api.catalogIds());
  } catch {
    return null;
  }
}

// generateMetadata y la página comparten esta llamada: cache() la hace una
// sola vez por request.
const loadProduct = cache(async (id: string): Promise<ProductLoad> => {
  const [result, ids] = await Promise.all([fetchProduct(id), currentProductIds()]);
  if (result.data && ids && !ids.has(result.data.product.id)) return { data: null, status: 404 };
  return result;
});

// Un perfume agrupado entre tiendas responde también a los ids de cada tienda
// (aliases). Se redirige al id principal, el del sitemap, para que Google vea
// una sola URL por perfume.
function redirectAlias(id: string, data: ProductDetailResult) {
  if (data.product.id !== id) permanentRedirect(`/perfumes/${encodeURIComponent(data.product.id)}`);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { data, status } = await loadProduct(id);

  // Un fallo temporal no debe reemplazar una ficha válida en la caché ISR.
  // Next conserva la última versión correcta y vuelve a intentar regenerarla.
  if (!data && status !== 404) {
    throw new Error(`Backend no disponible al renderizar /perfumes/${id} (status ${status})`);
  }

  // Un producto inexistente no se indexa.
  if (!data) return { title: "Detalle de perfume", robots: { index: false } };
  redirectAlias(id, data);

  const { product, minPrice } = data;
  const title = `${product.brand} ${product.name}`.trim();
  const priceText = minPrice > 0 ? ` desde ${money.format(minPrice)}` : "";
  // Crawlers cannot run the client image fallback after a CDN failure.
  const image = originalProductImageUrl(product.imageUrl);
  const url = `/perfumes/${id}`;
  // El texto cuenta las mismas tiendas que la ficha, con Mercado Libre.
  const storeCount = countStores([...new Set(data.prices.map(price => price.storeName))], mercadoLibreLinks(data.affiliateLinks));
  const description = `Compara ${title} en ${storeCount} ${storeCount === 1 ? "tienda" : "tiendas"} de Chile${priceText}. Revisa su historial de precios y si hoy está más barato que de costumbre.`;
  return {
    // "<perfume> precio" es la búsqueda más común de quien ya eligió perfume.
    title: `${title}: precio en Chile`,
    description,
    alternates: { canonical: url },
    robots: productStoreCount(data) < MIN_INDEXED_STORES ? { index: false, follow: true } : undefined,
    openGraph: {
      type: "website",
      locale: "es_CL",
      siteName: "FullFragance",
      url,
      title: `${title} | FullFragance`,
      description,
      images: image ? [{ url: image }] : undefined,
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title: `${title} | FullFragance`,
      description,
      images: image ? [image] : undefined,
    },
  };
}

function structuredData(id: string, { product, prices, dupes }: ProductDetailResult) {
  const url = `${SITE_URL}/perfumes/${id}`;
  const name = `${product.brand} ${product.name}`.trim();
  const buyable = prices.filter(price => price.available !== false && price.price > 0);
  const pool = buyable.length ? buyable : prices.filter(price => price.price > 0);
  const amounts = pool.map(price => price.price);

  const productLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name,
    url,
    brand: { "@type": "Brand", name: product.brand },
    isSimilarTo: dupes && [...dupes.inspirations, ...dupes.alternatives].length ?
      [...dupes.inspirations, ...dupes.alternatives].map(({ product: related }) => ({
        "@type": "Product", name: related.name, brand: { "@type": "Brand", name: related.brand },
        url: `${SITE_URL}/perfumes/${encodeURIComponent(related.id)}`,
      })) : undefined,
    image: originalProductImageUrl(product.imageUrl) || undefined,
    offers: amounts.length
      ? {
          "@type": "AggregateOffer",
          priceCurrency: "CLP",
          lowPrice: Math.min(...amounts),
          highPrice: Math.max(...amounts),
          offerCount: pool.length,
          availability: buyable.length ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        }
      : undefined,
  };

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Catálogo", item: `${SITE_URL}/dashboard` },
      { "@type": "ListItem", position: 2, name: product.brand, item: `${SITE_URL}/dashboard?brand=${encodeURIComponent(product.brand)}` },
      { "@type": "ListItem", position: 3, name, item: url },
    ],
  };

  // Escapar "<" evita que una descripción con "</script>" rompa la página.
  return JSON.stringify([productLd, breadcrumbLd]).replace(/</g, "\\u003c");
}

export default async function PerfumePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { data, status } = await loadProduct(id);
  const monetizable = Boolean(data && productStoreCount(data) >= MIN_INDEXED_STORES);

  if (status === 404) notFound();
  if (data) redirectAlias(id, data);
  if (!data && status !== 404) {
    throw new Error(`Backend no disponible al renderizar /perfumes/${id} (status ${status})`);
  }

  return (
    <>
      {data && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData(id, data) }} />
      )}
      <Header active="catalog" />
      <AdSidebarLayout left={false} right={monetizable}>
        {/* La ficha completa viaja en el HTML y se conserva durante el ISR. */}
        <ProductDetail key={id} productId={id} initialResult={data} />
      </AdSidebarLayout>
      {monetizable && (
        <section className="container" style={{ paddingTop: "18px" }} aria-label="Publicidad">
          <AdBanner
            format="strip"
            slotId={process.env.NEXT_PUBLIC_AD_SLOT_PRODUCT_STRIP}
          />
        </section>
      )}
      <Footer compact={!monetizable} />
    </>
  );
}

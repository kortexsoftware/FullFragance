import type { MetadataRoute } from "next";
import { GUIDES } from "@/features/guides/guides";
import { CAMPAIGNS, campaignStatus } from "@/features/campaigns/campaigns";
import { MIN_INDEXED_STORES } from "@/features/catalog/domain/indexing";
import { apiUrl } from "@/shared/api/client";

const SITE_URL = "https://fullfragance.cl";

// El catálogo se actualiza una vez al día; no hace falta
// regenerar el sitemap en cada crawl de Google.
export const revalidate = 3600;

async function fetchProductIds(): Promise<string[]> {
  try {
    const res = await fetch(`${apiUrl()}/catalog/ids?minStores=${MIN_INDEXED_STORES}`, { next: { revalidate, tags: ["catalog"] }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { ids: string[] };
    return data.ids;
  } catch {
    // Si el backend está despertando (cold start del plan free), no rompemos
    // el sitemap: Google reintentará en el próximo crawl.
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticEntries: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/dashboard`, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE_URL}/ofertas`, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE_URL}/solo-en-una-tienda`, changeFrequency: "daily", priority: 0.7 },
    { url: `${SITE_URL}/ruleta`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/tiendas`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/listas`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/notas`, changeFrequency: "weekly", priority: 0.7 },
    // La campaña en curso sube de prioridad para que Google la recorra más.
    ...CAMPAIGNS.map(campaign => ({
      url: `${SITE_URL}/ofertas/${campaign.slug}`,
      changeFrequency: "daily" as const,
      priority: campaignStatus(campaign, new Date()).active ? 0.9 : 0.6,
    })),
    { url: `${SITE_URL}/guias`, changeFrequency: "weekly", priority: 0.8 },
    ...GUIDES.map(guide => ({
      url: `${SITE_URL}/guias/${guide.slug}`,
      lastModified: guide.updated ?? guide.published,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    { url: `${SITE_URL}/como-comparamos`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/sobre-nosotros`, changeFrequency: "yearly", priority: 0.4 },
    { url: `${SITE_URL}/politica-de-datos`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/politica-de-uso`, changeFrequency: "yearly", priority: 0.2 },
  ];

  const productIds = await fetchProductIds();
  const productEntries: MetadataRoute.Sitemap = [...new Set(productIds)].filter(id => typeof id === "string" && id.length > 0).map((id) => ({
    url: `${SITE_URL}/perfumes/${encodeURIComponent(id)}`,
    changeFrequency: "daily",
    priority: 0.7,
  }));

  return [...staticEntries, ...productEntries];
}

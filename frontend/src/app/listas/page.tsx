import type { Metadata } from "next";
import { Footer } from "@/shared/components/Footer";
import { Header } from "@/shared/components/Header";
import { PageHeader } from "@/shared/components/PageHeader";
import { FeatureTabs } from "@/shared/components/FeatureTabs";
import { api } from "@/shared/api/client";
import { cleanGiftIds, cleanGiftText, giftListPreview, MAX_MESSAGE, MAX_NAME } from "@/features/gift-lists/domain/giftLists";
import { GiftListBuilder } from "@/features/gift-lists/components/GiftListBuilder";

export const revalidate = 3600;

const baseMetadata: Metadata = {
  title: "Arma una lista de regalos de perfumes | FullFragance",
  description:
    "Elige los perfumes que quieres regalar, comparte la lista por enlace o WhatsApp y mira los precios vigentes en cada tienda de Chile.",
  alternates: { canonical: "/listas" },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const params = await searchParams;
  const ids = cleanGiftIds(first(params.ids));
  // Los enlaces compartidos pueden tener miles de combinaciones: no los indexamos,
  // pero sí mostramos una vista previa fiel al abrirlos en WhatsApp o redes.
  if (!ids.length) return baseMetadata;
  const name = cleanGiftText(first(params.nombre), MAX_NAME);
  const message = cleanGiftText(first(params.mensaje), MAX_MESSAGE);
  const result = await api.giftList(ids).catch(() => null);
  const preview = giftListPreview(ids, name, message, result?.summary);
  return {
    ...baseMetadata,
    title: preview.title,
    description: preview.description,
    robots: { index: false, follow: true },
    openGraph: { title: preview.title, description: preview.description, images: [{ url: preview.ogImage, width: 1200, height: 630, alt: preview.title }] },
    twitter: { card: "summary_large_image", title: preview.title, description: preview.description, images: [preview.ogImage] },
  };
}

export default async function GiftListsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const initialIds = cleanGiftIds(first(params.ids));
  const added = cleanGiftIds(first(params.add));
  for (const id of added) {
    if (!initialIds.includes(id) && initialIds.length < 30) initialIds.push(id);
  }
  const initialName = cleanGiftText(first(params.nombre), MAX_NAME);
  const initialMessage = cleanGiftText(first(params.mensaje), MAX_MESSAGE);
  const initialResult = initialIds.length ? await api.giftList(initialIds).catch(() => null) : null;

  return <>
    <Header />
    <main>
      <PageHeader
        title="Listas para regalar"
        description="Elige los perfumes, ponle un nombre a tu lista y compártela. Quien la abra verá los precios actualizados de cada tienda, sin crear cuenta."
      />
      <div className="container">
        <FeatureTabs active="listas" />
        <GiftListBuilder
          initialIds={initialIds}
          initialName={initialName}
          initialMessage={initialMessage}
          initialResult={initialResult}
        />
      </div>
    </main>
    <Footer compact />
  </>;
}

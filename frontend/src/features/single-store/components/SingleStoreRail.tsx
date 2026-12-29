import { api } from "@/shared/api/client";
import { ProductRail } from "@/features/catalog/components/ProductRail";
import { productPreview } from "@/features/catalog/domain/productPreview";
import { SINGLE_STORE_PATH } from "../domain/singleStore";

const VISIBLE_ITEMS = 10;

/** Fila de la home. Pide lo mismo que la página completa, así comparten caché. */
export async function SingleStoreRail() {
  const page = await api.singleStore().catch(() => null);
  if (!page?.items.length) return null;

  return (
    <ProductRail
      id="single-store-title"
      title="En una sola tienda"
      href={SINGLE_STORE_PATH}
      linkLabel="Ver todos"
      items={page.items.slice(0, VISIBLE_ITEMS).map(item => ({
        product: productPreview(item.product),
        price: item.minPrice,
        note: `Solo en ${item.onlyStore}`,
      }))}
      emptyText=""
    />
  );
}

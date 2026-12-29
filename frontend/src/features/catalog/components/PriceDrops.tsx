import type { PriceDrop } from "@/shared/api/types";
import { api } from "@/shared/api/client";
import { productPreview } from "../domain/productPreview";
import { ProductRail, type RailItem } from "./ProductRail";

const VISIBLE_DROPS = 12;

function toRailItem({ deal, price, refPrice, dropPct, isLowest }: PriceDrop): RailItem {
  return {
    product: productPreview(deal),
    price,
    // El tachado es el precio habitual del perfume, no el de otra tienda.
    oldPrice: refPrice,
    savingsPct: dropPct,
    note: isLowest ? "Precio más bajo en 30 días" : "Bajo su precio habitual",
  };
}

/**
 * Perfumes cuyo precio de hoy está más bajo que su mediana histórica. A
 * diferencia de "Ofertas de hoy" (tienda cara vs. barata el mismo día), aquí se
 * compara contra el propio historial del perfume.
 */
export async function PriceDrops() {
  const drops = await api.priceDrops().catch(() => []);
  const items = drops.slice(0, VISIBLE_DROPS).map(toRailItem);

  // Sin historial suficiente la sección no aporta nada: se oculta.
  if (items && !items.length) return null;

  return (
    <ProductRail
      id="price-drops-title"
      title="Mayores bajas de precio"
      href="/como-comparamos"
      linkLabel="Cómo lo medimos"
      items={items}
      emptyText=""
    />
  );
}

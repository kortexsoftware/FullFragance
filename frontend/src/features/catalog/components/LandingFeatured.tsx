import { api } from "@/shared/api/client";
import { bestOfferPrice } from "../domain/homeData";
import { productPreview } from "../domain/productPreview";
import { ProductRail, type RailItem } from "./ProductRail";

export async function LandingFeatured() {
  const products = await api.featuredProducts().catch(() => []);
  const items: RailItem[] = products.map(product => ({
    product: productPreview(product),
    price: bestOfferPrice(product),
    stores: product.matchedStores ?? product.offers?.length,
  }));

  return (
    <ProductRail
      id="featured-title"
      title="Los más comparados"
      href="/dashboard"
      linkLabel="Ver catálogo"
      items={items}
      emptyText="La vitrina aparece apenas el catálogo responda."
    />
  );
}

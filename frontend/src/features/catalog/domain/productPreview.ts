import type { ApiProduct } from "@/shared/api/types";

export type ProductPreview = Pick<ApiProduct, "id" | "name" | "brand" | "imageUrl" | "imageUrls">;

// Sólo viajan al navegador los campos que dibujan estas tarjetas y fotos.
export function productPreview({ id, name, brand, imageUrl, imageUrls }: ApiProduct): ProductPreview {
  return { id, name, brand, imageUrl, imageUrls };
}

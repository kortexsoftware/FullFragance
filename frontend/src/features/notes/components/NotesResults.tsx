"use client";

import Link from "next/link";
import type { NoteRecommendation } from "@/shared/api/types";
import { productImageCandidates } from "@/shared/api/client";
import { useImageFallback } from "@/shared/hooks/useImageFallback";
import { BrandIcon } from "@/shared/components/BrandIcon";
import styles from "./notes.module.css";

const money = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });

function ResultCard({ item }: { item: NoteRecommendation }) {
  const { product, matchedNotes, reason } = item;
  const candidates = productImageCandidates({ imageUrl: product.imageUrl ?? undefined, imageUrls: [] });
  const { image, markFailed } = useImageFallback(candidates);
  return (
    <article className={styles.card}>
      <Link className={styles.cardMedia} href={`/perfumes/${encodeURIComponent(product.id)}`}>
        {image ? <img src={image} alt="" loading="lazy" onError={() => markFailed(image)} /> : <span className={styles.placeholder}><BrandIcon size={48} /></span>}
      </Link>
      <div className={styles.cardBody}>
        <p className={styles.brand}>{product.brand}</p>
        <h3 className={styles.name}><Link href={`/perfumes/${encodeURIComponent(product.id)}`}>{product.name}</Link></h3>
        <p className={styles.meta}>{product.unit}{product.storeCount > 0 ? ` · ${product.storeCount} ${product.storeCount === 1 ? "tienda" : "tiendas"}` : ""}</p>
        <div className={styles.matchRow} aria-label="Notas que coinciden">
          {matchedNotes.map(note => <span key={note.id} className={styles.match}>{note.name}</span>)}
        </div>
        <p className={styles.reason}>{reason}</p>
        <div className={styles.cardFooter}>
          <strong className={styles.price}>{product.minPrice ? `Desde ${money.format(product.minPrice)}` : "Sin precio"}</strong>
          <Link className={styles.cardLink} href={`/perfumes/${encodeURIComponent(product.id)}`}>Ver precios</Link>
        </div>
      </div>
    </article>
  );
}

export function NotesResults({ items, loading }: { items: NoteRecommendation[]; loading: boolean }) {
  if (loading) return <p className={styles.state}>Buscando perfumes que coincidan con tus notas…</p>;
  if (!items.length) return null;
  return (
    <div className={styles.grid} aria-label="Perfumes recomendados">
      {items.map(item => <ResultCard key={item.product.id} item={item} />)}
    </div>
  );
}

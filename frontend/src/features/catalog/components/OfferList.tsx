"use client";

import { useState } from "react";
import type { AffiliateLink } from "@/shared/api/types";
import { OutboundLink } from "@/shared/analytics/OutboundLink";
import type { OutboundClick } from "@/shared/analytics/outboundClicks";
import { money } from "../domain/display";
import { isCollaboratorStore } from "../domain/stores";
import styles from "./ProductDetail.module.css";
import d from "./detailV2.module.css";

export type DisplayedOffer = { key: string; storeId: string; storeName: string; price: number | null; available?: boolean; isBest: boolean; affiliate: boolean; href: string };

const VISIBLE_OFFERS = 5;

function storeInitials(name: string) {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? name).slice(0, 2)).toUpperCase();
}

/** Filas de Mercado Libre: iguales a las demás tiendas y nunca marcadas como mejor precio. */
export function affiliateOffers(links: Pick<AffiliateLink, "id" | "affiliateUrl" | "manualPrice">[]): DisplayedOffer[] {
  return links.map(link => ({
    key: `affiliate-${link.id}`,
    storeId: "mercadolibre",
    storeName: "Mercado Libre",
    price: link.manualPrice,
    available: true,
    isBest: false,
    affiliate: true,
    href: link.affiliateUrl,
  }));
}

type OfferListProps = {
  offers: DisplayedOffer[];
  productId: string;
  productName: string;
  updated?: string | null;
  total: number;
  verified?: boolean;
  /** Aclaración bajo la lista cuando hay un enlace de Mercado Libre. */
  affiliateNote?: boolean;
  /** Página que registra el clic; por defecto, la ficha. */
  page?: OutboundClick["page"];
};

/** Lista de tiendas: Mercado Libre primero; las demás de la más barata a la más cara. */
export function OfferList({ offers, productId, productName, updated = null, total, verified = false, affiliateNote = true, page }: OfferListProps) {
  const [expanded, setExpanded] = useState(false);
  const hidden = Math.max(0, offers.length - VISIBLE_OFFERS);
  return (
    <section className={d.offers} aria-labelledby="offers-title">
      <div className={d.offersHead}>
        <h2 id="offers-title">{total === 1 ? "Precio en 1 tienda" : `Precios en ${total} tiendas`}</h2>
        {updated && <span>Actualizado {updated}</span>}
      </div>
      {offers.length ? (
        <div className={d.offerBox}>
          <ol className={d.offerList} data-expanded={expanded}>
            {offers.map(price => {
              const available = price.available !== false;
              const note = price.price === null ? "Precio en la tienda" : price.isBest ? "Mejor precio" : available ? "En stock" : "Sin stock";
              return (
                <li key={price.key} className={`${d.offerRow} ${available ? "" : d.offerSoldOut}`}>
                  <span className={d.initials} aria-hidden="true">{storeInitials(price.storeName)}</span>
                  <span className={d.offerStore}>
                    <strong>{price.storeName}</strong>
                    {isCollaboratorStore(price.storeId) && <span className={styles.collaboratorBadge}>Colaboradora</span>}
                    <small className={price.isBest ? d.noteBest : undefined}>{note}</small>
                  </span>
                  <strong className={d.offerPrice}>{price.price === null ? "Ver precio" : money.format(price.price)}</strong>
                  <OutboundLink
                    store={price.storeId}
                    productId={productId}
                    page={page ?? (price.affiliate ? "detail" : "comparison")}
                    className={`${d.offerLink} ${isCollaboratorStore(price.storeId) ? d.offerLinkGold : ""}`}
                    href={price.href}
                    target="_blank"
                    rel={price.affiliate ? "sponsored noopener noreferrer" : "noopener noreferrer"}
                    aria-label={`Ver ${productName} en ${price.storeName}`}
                  >
                    <span className={d.offerLinkText}>Ver tienda</span>
                    <svg className={d.chevron} width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M8 4l6 6-6 6" /></svg>
                  </OutboundLink>
                </li>
              );
            })}
          </ol>
          {hidden > 0 && (
            <button type="button" className={d.moreStores} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
              {expanded ? "Ver menos tiendas" : hidden === 1 ? "Ver la tienda restante" : <><span className={d.desktopText}>Ver las {hidden} tiendas restantes</span><span className={d.mobileText}>Ver {hidden} tiendas más</span></>}
            </button>
          )}
        </div>
      ) : (
        <p className={styles.noOffers}>Todavía no hay precios disponibles.</p>
      )}
      {verified && (
        <p className={d.matchNote}>Verificamos que es el mismo perfume, formato y concentración en cada tienda.</p>
      )}
      {affiliateNote && offers.some(offer => offer.affiliate) && (
        <p className={d.matchNote}>Mercado Libre aparece primero y su enlace es de afiliado: podemos recibir una comisión si compras ahí. No cambia el precio que pagas ni participa en el mejor precio.</p>
      )}
    </section>
  );
}

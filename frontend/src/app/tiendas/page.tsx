import type { Metadata } from "next";
import { Footer } from "@/shared/components/Footer";
import { Header } from "@/shared/components/Header";
import { api } from "@/shared/api/client";
import { RATEABLE_STORES } from "@/features/store-ratings/domain/ratings";
import { StoreRatings } from "@/features/store-ratings/components/StoreRatings";
import guideStyles from "../guias/guides.module.css";
import styles from "./tiendas.module.css";

const SITE_URL = "https://fullfragance.cl";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Califica las tiendas de perfumes en Chile | FullFragance",
  description:
    "Comparte tu experiencia con cada tienda de perfumes en Chile: califícala del 1 al 5 y ayuda a otros compradores a elegir dónde comprar.",
  alternates: { canonical: "/tiendas" },
};

const breadcrumb = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Inicio", item: SITE_URL },
    { "@type": "ListItem", position: 2, name: "Califica tiendas", item: `${SITE_URL}/tiendas` },
  ],
});

export default async function StoresPage() {
  const ratings = await api.storeRatings().catch(() => []);

  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumb }} />
    <Header />
    <main className={guideStyles.page}>
      <section className={`container ${guideStyles.hero}`}>
        <p className="eyebrow">Tu opinión</p>
        <h1>¿Cómo te fue comprando en cada tienda?</h1>
        <p>
          Califica del 1 al 5 a las tiendas que revisamos. No hace falta crear cuenta: tu voto se guarda,
          puedes cambiarlo o retirarlo cuando quieras y el promedio se muestra para todos.
        </p>
        <p className={styles.note}>
          Las estrellas reflejan la experiencia que cada persona declara, no un análisis automático de precios.
          Para comparar precios vigentes, usa el <a href="/dashboard">comparador</a>.
        </p>
      </section>
      <section className="container" aria-label="Calificar tiendas">
        <StoreRatings initialRatings={ratings} />
      </section>
      <p className={`container ${styles.footerNote}`}>
        Más de {RATEABLE_STORES.length} tiendas evaluables. Los votos son anónimos: no guardamos tu IP ni tus datos personales.
      </p>
    </main>
    <Footer />
  </>;
}

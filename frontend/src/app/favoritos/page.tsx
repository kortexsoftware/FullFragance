import type { Metadata } from "next";
import { Header } from "@/shared/components/Header";
import { FeatureTabs } from "@/shared/components/FeatureTabs";
import { Footer } from "@/shared/components/Footer";
import { PageHeader } from "@/shared/components/PageHeader";
import { FavoritesCatalog } from "@/features/catalog/components/FavoritesCatalog";
import styles from "./favorites.module.css";

export const metadata: Metadata = { title: "Mis favoritos" };

export default function FavoritesPage() {
  return (
    <>
      <Header />
      <main>
        <PageHeader
          title="Mis favoritos"
          description="Guarda los perfumes que te gustan y compara sus precios. Sin cuenta, quedan guardados en este navegador."
        />
        <div className={`container ${styles.main}`}>
          <FeatureTabs active="favoritos" />
          <p className={styles.giftCta}>
            ¿Regalando perfumes? <a href="/listas">Arma una lista para regalar y compártela</a> con los precios de hoy.
          </p>
          <FavoritesCatalog className={styles.grid} />
        </div>
      </main>
      <Footer compact />
    </>
  );
}

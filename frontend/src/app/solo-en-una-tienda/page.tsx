import type { Metadata } from "next";
import { Footer } from "@/shared/components/Footer";
import { Header } from "@/shared/components/Header";
import { api } from "@/shared/api/client";
import { SingleStoreExplorer } from "@/features/single-store/components/SingleStoreExplorer";
import styles from "./singleStore.module.css";

// La primera lista viaja en la página (ISR); un cambio en el catálogo la renueva
// antes. Con filtros o ?page= la respuesta lleva noindex (ver next.config.ts).
export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Perfumes que están en una sola tienda",
  description:
    "Perfumes con stock en una sola de las tiendas de Chile que comparamos. Filtra por tienda y categoría, y ordena por precio o por los más nuevos.",
  alternates: { canonical: "/solo-en-una-tienda" },
};

export default async function SingleStorePage() {
  const initial = await api.singleStore().catch(() => null);
  return (
    <>
      <Header />
      <main className="container">
        <header className={styles.intro}>
          <h1>Perfumes en una sola tienda</h1>
          <p>De todas las tiendas que revisamos, hoy solo una los tiene disponibles.</p>
        </header>
        <SingleStoreExplorer initial={initial} />
      </main>
      <Footer />
    </>
  );
}

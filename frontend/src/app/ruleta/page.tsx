import type { Metadata } from "next";
import { Footer } from "@/shared/components/Footer";
import { Header } from "@/shared/components/Header";
import { api } from "@/shared/api/client";
import { Roulette } from "@/features/roulette/components/Roulette";
import { DEFAULT_FILTERS, rouletteQuery } from "@/features/roulette/domain/roulette";
import styles from "./ruleta.module.css";

// El grupo inicial viaja en la página (ISR): el primer giro no consulta el backend.
// Se renueva junto con la ventana del backend; el primer giro sigue siendo local.
export const revalidate = 300;

export const metadata: Metadata = {
  title: "Ruleta de perfumes: descubre uno a ciegas",
  description:
    "¿No sabes qué perfume probar? Elige presupuesto, categoría y público, gira la ruleta y descubre un perfume disponible en tiendas de Chile, con su mejor precio.",
  alternates: { canonical: "/ruleta" },
};

export default async function RoulettePage() {
  const pool = await api.roulettePool(rouletteQuery(DEFAULT_FILTERS), revalidate).catch(() => null);
  return (
    <>
      <Header />
      <main className="container">
        <header className={styles.intro}>
          <h1>¿No sabes qué probar? Gira la ruleta</h1>
          <p>Elige tu presupuesto y deja que la suerte te muestre un perfume nuevo.</p>
        </header>
        <Roulette initialPool={pool} />
      </main>
      <Footer />
    </>
  );
}

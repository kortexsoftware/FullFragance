import type { ApiPrice, StorePriceHistoryPoint } from "@/shared/api/types";
import { money } from "../domain/display";
import { dateLabel, priceInsight, verdictText } from "../domain/priceInsight";
import styles from "./ProductDetail.module.css";
import d from "./detailV2.module.css";

/** Lectura del historial propio: si el precio de hoy es bueno o conviene esperar. */
export function PriceInsightPanel({ prices, storeHistory }: { prices: ApiPrice[]; storeHistory: StorePriceHistoryPoint[] }) {
  const insight = priceInsight(prices, storeHistory);
  if (!insight) return null;
  const facts = [
    { label: "Precio habitual", value: money.format(insight.typical) },
    { label: "Más bajo", value: money.format(insight.lowest) },
    { label: "Más alto", value: money.format(insight.highest) },
    { label: "Más veces la más barata", value: insight.leader ? `${insight.leader.storeName} (${insight.leader.dates} de ${insight.dates} fechas)` : "Empate entre tiendas" },
  ];
  return (
    <section className={d.insight} aria-labelledby="insight-title">
      <h2 id="insight-title">¿Conviene comprarlo hoy?</h2>
      <p>{verdictText(insight)}</p>
      <dl className={styles.facts}>
        {facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}
      </dl>
      <p className={d.matchNote}>Calculado con el precio más barato con stock de {insight.dates} fechas que registramos desde el {dateLabel(insight.since)}. El habitual es la mediana.</p>
    </section>
  );
}

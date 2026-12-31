const money = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });

export function productShareData(id: string, name: string, price?: number): ShareData {
  const priceText = price && Number.isFinite(price) && price > 0 ? ` desde ${money.format(price)}` : "";
  return {
    title: `${name} | FullFragance`,
    text: `Mira ${name}${priceText} en FullFragance. Compara precios y tiendas.`,
    url: `https://fullfragance.cl/perfumes/${encodeURIComponent(id)}`,
  };
}

type ShareBrowser = Pick<Navigator, "share" | "clipboard">;

export async function shareProduct(data: ShareData, browser: ShareBrowser): Promise<"shared" | "copied" | "cancelled" | "manual"> {
  if (typeof browser.share === "function") {
    try {
      await browser.share(data);
      return "shared";
    } catch (error) {
      if (error && typeof error === "object" && "name" in error && error.name === "AbortError") return "cancelled";
    }
  }
  try {
    await browser.clipboard.writeText(data.url!);
    return "copied";
  } catch {
    return "manual";
  }
}

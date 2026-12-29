import type { ProductDetailResult } from "@/shared/api/types";

// La ficha abierta comparte sus datos con NichoBot: así puede ofrecer "este
// perfume" y responder sin volver a pedir lo que la página ya tiene.
let current: ProductDetailResult | null = null;
const listeners = new Set<() => void>();

export function setCurrentPerfume(value: ProductDetailResult | null) {
  if (current === value) return;
  current = value;
  listeners.forEach(listener => listener());
}

export const currentPerfume = () => current;

export function subscribeCurrentPerfume(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

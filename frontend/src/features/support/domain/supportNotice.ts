const DISMISSED_KEY = "fullfragance_support_dismissed_at";
const SEEN_KEY = "fullfragance_support_seen";
export const SUPPORT_DELAY_MS = 8000;
const HIDDEN_FOR_MS = 30 * 24 * 60 * 60 * 1000;

/** Una vez por visita y no antes de 30 días desde que se cerró. */
export function canShowSupport(now = Date.now()) {
  try {
    if (sessionStorage.getItem(SEEN_KEY)) return false;
    const dismissedAt = Number(localStorage.getItem(DISMISSED_KEY));
    return !dismissedAt || now - dismissedAt >= HIDDEN_FOR_MS;
  } catch {
    // Sin almacenamiento no se puede recordar el cierre: mejor no insistir.
    return false;
  }
}

export function markSupportSeen() {
  try { sessionStorage.setItem(SEEN_KEY, "1"); } catch { /* Se muestra igual. */ }
}

export function dismissSupport(now = Date.now()) {
  try { localStorage.setItem(DISMISSED_KEY, String(now)); } catch { /* Se cierra igual. */ }
}

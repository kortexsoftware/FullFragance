// Shopify responde HTTP 429 con Retry-After cuando limita /products.json.
// Se espera exactamente lo que pide la tienda, un número acotado de veces.
const DEFAULT_WAIT_SECONDS = 60;
const MAX_WAIT_SECONDS = 300;

/**
 * Milisegundos a esperar antes de reintentar, o null si hay que rendirse:
 * se agotaron los reintentos o la tienda pide más de lo que se puede retener
 * un cupo de la cola (nunca se reintenta antes de lo que ella indicó).
 */
function shopifyRetryDelayMs(retryAfter, retryCount, maxRetries) {
  if (retryCount >= maxRetries) return null;
  const seconds = Number(retryAfter);
  const asked = !retryAfter ? DEFAULT_WAIT_SECONDS
    : Number.isFinite(seconds) ? seconds
    : (Date.parse(retryAfter) - Date.now()) / 1000;
  const wait = Number.isFinite(asked) ? Math.max(1, Math.ceil(asked)) : DEFAULT_WAIT_SECONDS;
  return wait > MAX_WAIT_SECONDS ? null : wait * 1000;
}

module.exports = { shopifyRetryDelayMs };

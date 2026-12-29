const crypto = require("node:crypto");
const database = require("../data/pgDatabase");

const TRUST_DAYS = 30;
const TRUST_MS = TRUST_DAYS * 24 * 60 * 60 * 1000;
// 32 random bytes in base64url.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const newToken = () => crypto.randomBytes(32).toString("base64url");

function tokenHash(token) {
  return typeof token === "string" && TOKEN_PATTERN.test(token)
    ? crypto.createHash("sha256").update(token).digest("hex") : null;
}

const BROWSERS = [[/\bEdgA?\//, "Edge"], [/\bOPR\//, "Opera"], [/\b(?:Firefox|FxiOS)\//, "Firefox"],
  [/\bSamsungBrowser\//, "Samsung Internet"], [/\b(?:Chrome|CriOS)\//, "Chrome"], [/\bSafari\//, "Safari"]];
const SYSTEMS = [[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "Mac"], [/CrOS/, "ChromeOS"], [/Linux/, "Linux"]];

// A short readable label; the raw user agent is never stored.
function deviceLabel(userAgent) {
  const value = String(userAgent || "").slice(0, 512);
  const find = list => list.find(([pattern]) => pattern.test(value))?.[1];
  return `${find(BROWSERS) || "Navegador desconocido"} en ${find(SYSTEMS) || "equipo desconocido"}`;
}

/** Issues a trust token. Only its hash is stored, so it can be returned once. */
async function create(userId, userAgent) {
  const now = Date.now();
  const token = newToken();
  const id = crypto.randomUUID();
  await database.query("DELETE FROM trusted_devices WHERE expires_at <= $1", [new Date(now)]);
  await database.query(
    `INSERT INTO trusted_devices (id, user_id, token_hash, label, created_at, expires_at, last_used_at)
     VALUES ($1, $2, $3, $4, $5, $6, $5)`,
    [id, userId, tokenHash(token), deviceLabel(userAgent), new Date(now), new Date(now + TRUST_MS)]
  );
  console.info(`[trusted-device] creado usuario=${userId} dispositivo=${id}`);
  return token;
}

/**
 * Accepts an unexpired token issued to this same user, once: it is replaced by
 * the returned one, so a copied cookie stops working. Null when not accepted.
 * The expiry does not move.
 */
async function use(userId, token) {
  const hash = tokenHash(token);
  if (!hash) return null;
  const nextToken = newToken();
  const result = await database.query(
    `UPDATE trusted_devices SET last_used_at = $3, token_hash = $4
     WHERE token_hash = $1 AND user_id = $2 AND expires_at > $3 RETURNING id`,
    [hash, userId, new Date(), tokenHash(nextToken)]
  );
  return result.rows.length === 1 ? nextToken : null;
}

async function list(userId, currentToken) {
  const result = await database.query(
    `SELECT id, token_hash, label, created_at, expires_at, last_used_at FROM trusted_devices
     WHERE user_id = $1 AND expires_at > $2 ORDER BY last_used_at DESC`,
    [userId, new Date()]
  );
  const current = tokenHash(currentToken);
  return result.rows.map(row => ({
    id: row.id,
    label: row.label,
    createdAt: new Date(row.created_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
    lastUsedAt: new Date(row.last_used_at).toISOString(),
    current: row.token_hash === current,
  }));
}

async function revokeAll(userId, reason) {
  const result = await database.query("DELETE FROM trusted_devices WHERE user_id = $1", [userId]);
  const count = result.rowCount || 0;
  if (count) console.info(`[trusted-device] revocados usuario=${userId} cantidad=${count} motivo=${reason}`);
  return count;
}

module.exports = { TRUST_DAYS, create, use, list, revokeAll, deviceLabel };

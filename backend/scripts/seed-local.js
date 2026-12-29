/**
 * Llena la base LOCAL con datos inventados y una cuenta administradora.
 * Uso: npm run db:local:seed (ver README). Nunca corre contra otro servidor.
 */
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const localEnv = require("./local-env");

const SEED_MARK = "local_seed";
const HISTORY_DAYS = 30;

const STORES = ["falabella-cl", "ripley-cl", "paris-cl", "abc-cl", "hites-cl", "preunic-cl", "alisha-cl",
  "silk-cl", "elite-cl", "cosmetic-cl", "avinari-cl", "leparis-cl", "lodoro-cl", "dreams-cl"];
// Marcas reales para que funcionen los filtros; las fragancias son inventadas.
const BRANDS = {
  designer: ["Dior", "Carolina Herrera", "Versace", "Paco Rabanne", "Giorgio Armani", "Calvin Klein", "Lancôme",
    "Givenchy", "Hugo Boss", "Yves Saint Laurent", "Montblanc", "Burberry"],
  arabic: ["Lattafa", "Armaf", "Afnan", "Al Haramain", "Rasasi", "Maison Alhambra", "Khadlaj", "Zimaya"],
  niche: ["Creed", "Xerjoff", "Mancera", "Byredo", "Nishane", "Kilian"],
};
const BASE_PRICE = { designer: 62000, arabic: 24000, niche: 145000 };
const FIRST = ["Marea", "Bruma", "Faro", "Quebrada", "Araucaria", "Volcán", "Copihue", "Salar", "Lluvia", "Glaciar",
  "Camanchaca", "Alerce", "Puerto", "Cordillera"];
const SECOND = ["Austral", "Dorada", "Secreta", "Nocturna", "Imperial", "Serena", "Salvaje", "Eterna", "Mineral",
  "Lejana", "Radiante"];
const CONCENTRATIONS = ["EDP", "EDT"];
const VOLUMES = [50, 80, 100];
const GENDERS = ["Hombre", "Mujer", "Unisex"];
const NOTES = ["bergamota", "limón", "jazmín", "lavanda", "cedro", "sándalo", "vetiver", "vainilla", "canela",
  "pimienta", "ámbar", "manzana", "pera", "incienso"];
const REVIEWS = [
  ["Camila R.", "Encontré el mismo perfume mucho más barato en otra tienda. Muy útil."],
  ["Matías P.", "El historial de precios me ayudó a esperar una oferta de verdad."],
  ["Fernanda S.", "Fácil de usar desde el teléfono. Me gustaría ver más tamaños."],
  ["Diego L.", "Comparé tres tiendas en un minuto y compré tranquilo."],
  ["Valentina M.", "Buena página, los filtros por marca funcionan bien."],
  ["Ignacio T.", "Me sirvió para descubrir perfumes árabes que no conocía."],
  ["Josefa A.", "Sería bueno recibir un aviso cuando baje un precio."],
  ["Tomás V.", "Vi un perfume agotado en una tienda y disponible en otra."],
];

// Aleatorio con semilla fija: cada seed produce el mismo catálogo.
function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Catálogo inventado: products por tienda + el SKU usado como caso de prueba de Mercado Libre. */
function buildCatalog() {
  const random = randomFrom(20260101);
  const pick = list => list[Math.floor(random() * list.length)];
  const products = [];
  const meliSkus = [];
  let number = 0;
  for (const [segment, brands] of Object.entries(BRANDS)) {
    for (const [brandIndex, brand] of brands.entries()) {
      for (let line = 0; line < 12; line += 1) {
        number += 1;
        const name = `${FIRST[line]} ${SECOND[(line + brandIndex) % SECOND.length]}`;
        const concentration = pick(CONCENTRATIONS);
        const volume = pick(VOLUMES);
        const gender = pick(GENDERS);
        const base = BASE_PRICE[segment] * (0.7 + random() * 0.8) * (0.6 + volume / 250);
        const notes = [...NOTES].sort(() => random() - 0.5).slice(0, 4);
        // 1 de cada 4 está en una sola tienda; 1 de cada 12, agotado en todas.
        const single = number % 4 === 0;
        const soldOut = number % 12 === 5;
        const stores = [...STORES].sort(() => random() - 0.5).slice(0, single ? 1 : 2 + Math.floor(random() * 5));
        const sku = `LOCAL-${String(number).padStart(4, "0")}`;
        if (number % 10 === 3) meliSkus.push(sku);
        for (const source of stores) {
          products.push({
            source, sku, brand,
            name: `${brand} ${name} ${concentration} ${volume} ml ${gender}`,
            presentation: `${volume} ml`,
            price: Math.round(base * (0.9 + random() * 0.3) / 1000) * 1000 - 10,
            available: !soldOut && random() > 0.08,
            url: `https://example.com/tienda-de-prueba/${source}/${sku.toLowerCase()}`,
            description: `Fragancia de prueba con notas de ${notes.slice(0, 3).join(", ")} y ${notes[3]}. Producto inventado para desarrollo.`,
          });
        }
      }
    }
  }
  return { products, meliSkus };
}

/** Un precio diario por oferta. Una de cada seis estaba más cara antes, para tener bajas de precio. */
function buildHistory(products, today = new Date()) {
  const random = randomFrom(7);
  const rows = { source: [], sku: [], day: [], price: [], available: [] };
  for (const product of products) {
    const before = random() < 1 / 6 ? 1.15 + random() * 0.3 : 1;
    for (let ago = HISTORY_DAYS - 1; ago > 0; ago -= 1) {
      const factor = (ago > 2 ? before : 1) * (0.97 + random() * 0.06);
      rows.source.push(product.source);
      rows.sku.push(product.sku);
      rows.day.push(new Date(today.getTime() - ago * 86400000).toISOString().slice(0, 10));
      rows.price.push(Math.round(product.price * factor / 10) * 10);
      rows.available.push(product.available);
    }
  }
  return rows;
}

/** Guarda la clave en .env.local (ignorado por Git) para reutilizarla en cada seed y reset. */
function saveTotpSecret(file, secret) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const line = `LOCAL_ADMIN_TOTP_SECRET=${secret}`;
  const pattern = /^LOCAL_ADMIN_TOTP_SECRET=.*$/m;
  const separator = text && !text.endsWith("\n") ? "\n" : "";
  fs.writeFileSync(file, pattern.test(text) ? text.replace(pattern, line) : `${text}${separator}${line}\n`, { mode: 0o600 });
}

async function seedAdmin(query, { email, password, totpSecret }) {
  const bcrypt = require("bcryptjs");
  const otp = require("otplib");
  const security = require("../src/services/loginSecurity");
  const { withAccount } = require("../src/models/loginSecurityRepository");
  await query(
    `INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, 'Admin local', $2, $3, 'admin')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin'`,
    [randomUUID(), email, await bcrypt.hash(password, 12)]
  );
  // Se reutiliza la clave de .env.local o la que ya tiene la base; sólo se
  // genera una si no existe ninguna.
  return withAccount(email, state => {
    const existing = totpSecret || (state.mfa && security.decrypt(state.mfa.secret, email));
    const secret = existing || otp.generateSecret();
    state.mfa = { secret: security.encrypt(secret, email), recoveryHashes: [] };
    state.password = {};
    state.totp = {};
    return { secret, isNew: !existing, uri: otp.generateURI({ issuer: "FullFragance LOCAL", label: email, secret }) };
  });
}

async function main() {
  localEnv.loadLocalEnv();
  const { normalizedEmail, validPassword } = require("../src/utils/validation");
  const email = normalizedEmail(process.env.LOCAL_ADMIN_EMAIL);
  const password = process.env.LOCAL_ADMIN_PASSWORD;
  if (!email || !validPassword(password)) {
    throw new Error("Completa LOCAL_ADMIN_EMAIL y LOCAL_ADMIN_PASSWORD (10 o más caracteres, con letras y números) en backend/.env.local.");
  }

  const { query, initDatabase, getPool } = require("../src/data/pgDatabase");
  await initDatabase(); // Crea las tablas con el mismo código que usa el servidor.
  try {
    const mark = await query("SELECT value FROM app_metadata WHERE key = $1", [SEED_MARK]);
    const existing = await query("SELECT (SELECT COUNT(*) FROM scraped_products) + (SELECT COUNT(*) FROM users) AS total");
    if (!mark.rows.length && Number(existing.rows[0].total) > 0) {
      throw new Error("Cancelado: esta base ya tiene datos que no creó este script. Usa la de docker-compose.dev.yml.");
    }
    await query("INSERT INTO app_metadata (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
      [SEED_MARK, new Date().toISOString()]);

    const { products, meliSkus } = buildCatalog();
    const { replaceProducts } = require("../src/data/catalogDatabase");
    for (const source of STORES) await replaceProducts(source, products.filter(product => product.source === source));
    await query("TRUNCATE price_history, reviews RESTART IDENTITY");
    const history = buildHistory(products);
    await query(
      `INSERT INTO price_history (source, sku, observed_on, price, available, observed_at)
       SELECT source, sku, day, price, available, day FROM unnest($1::text[], $2::text[], $3::date[], $4::int[], $5::boolean[])
         AS row(source, sku, day, price, available)`,
      [history.source, history.sku, history.day, history.price, history.available]
    );
    await query(`INSERT INTO price_history (source, sku, observed_on, price, available)
      SELECT source, sku, CURRENT_DATE, price, available FROM scraped_products ON CONFLICT DO NOTHING`);
    for (const [index, [name, body]] of REVIEWS.entries()) {
      await query("INSERT INTO reviews (name, body, approved, created_at) VALUES ($1, $2, $3, now() - $4 * interval '1 day')",
        [name, body, index < 6, index * 3]);
    }

    // El id público lo decide el agrupador del catálogo, no el seed.
    const catalog = (await require("../src/models/catalogRepository").getProducts()).filter(product => product.offers?.length);
    const affiliates = require("../src/models/affiliateRepository");
    let meli = 0;
    for (const sku of meliSkus) {
      const product = catalog.find(item => item.offers.some(offer => offer.sku === sku));
      if (!product) continue;
      await affiliates.save({ id: `local-${sku.toLowerCase()}`, name: `${product.brand} ${product.name}`,
        affiliateUrl: `https://meli.la/prueba${sku.slice(-4)}`, productId: product.id, category: "perfume",
        manualPrice: null, priceUpdatedAt: null, active: true });
      meli += 1;
    }

    const totp = await seedAdmin(query, { email, password, totpSecret: process.env.LOCAL_ADMIN_TOTP_SECRET });
    const storesOf = product => new Set(product.offers.map(offer => offer.source)).size;
    console.log(`\nBase local lista:
  Perfumes: ${catalog.length} (${products.length} ofertas en ${STORES.length} tiendas)
  En una sola tienda: ${catalog.filter(product => storesOf(product) === 1).length}
  Agotados en todas: ${catalog.filter(product => product.offers.every(offer => !offer.available)).length}
  Con enlace de Mercado Libre sin precio: ${meli}
  Días con precio por oferta: ${HISTORY_DAYS}
  Reseñas: ${REVIEWS.length}
  Administrador: ${email} (contraseña en backend/.env.local)`);
    if (!process.env.LOCAL_ADMIN_TOTP_SECRET) saveTotpSecret(localEnv.ENV_FILE, totp.secret);
    if (!totp.isNew) console.log("\nAutenticador: sigue sirviendo la clave LOCAL_ADMIN_TOTP_SECRET de backend/.env.local.\n");
    else console.log(`\nAgrega esta cuenta a tu app autenticadora (se muestra solo ahora):\n  Clave: ${totp.secret}\n  ${totp.uri}\n`);
  } finally { await getPool().end(); }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });

module.exports = { buildCatalog, buildHistory, saveTotpSecret, STORES };

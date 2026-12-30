const { normalize, normalizeBrand, cleanBrand, knownBrandAliases, normalizedProductName, inferBrandFromName } = require("../models/productMatcher");

const GENERIC = new Set([
  "todos", "todos los productos", "todos los perfumes", "tienda total", "home page",
  "all products", "perfumes", "perfumeria", "ofertas", "novedades", "hombre", "mujer", "unisex", "arabes",
]);
const SHORT_ALIASES = new Map([
  ["ch", "Carolina Herrera"], ["ysl", "Yves Saint Laurent"], ["jpg", "Jean Paul Gaultier"],
]);
const PREFIX = /^(?:(?:perfume|perfumes|fragancia|tester|testers|set|estuche|pack|miniatura|decant)\s+)*/;

function createBrandResolver(storedBrands = []) {
  const aliases = new Map();
  const canonical = new Map();
  const known = new Set();
  const add = (alias, brand) => {
    const key = normalize(alias);
    if (!key) return;
    if (!aliases.has(key)) aliases.set(key, new Set());
    aliases.get(key).add(brand);
  };
  for (const [brand, names] of knownBrandAliases()) {
    known.add(brand);
    for (const name of [brand, ...names]) {
      add(name, brand);
      canonical.set(normalizeBrand(name), brand);
    }
  }
  for (const [alias, brand] of SHORT_ALIASES) {
    add(alias, brand);
    canonical.set(normalizeBrand(alias), brand);
  }
  for (const value of storedBrands) {
    const brand = cleanBrand(value);
    if (!brand || GENERIC.has(normalize(brand))) continue;
    const resolved = canonical.get(normalizeBrand(brand)) || brand;
    canonical.set(normalizeBrand(brand), resolved);
    add(brand, resolved);
  }
  const entries = [...aliases].sort(([left], [right]) => right.length - left.length);

  return title => {
    // Shares the matcher's accent/punctuation handling and removal of inspired-by references.
    const value = normalizedProductName({ name: title });
    if (!value) return null;
    const padded = ` ${value} `;
    const prefixLength = value.match(PREFIX)[0].length;
    const hits = [];
    for (const [alias, brands] of entries) {
      const start = padded.indexOf(` ${alias} `);
      if (start < 0) continue;
      if (brands.size !== 1) return null;
      const brand = [...brands][0];
      // A newly learned name inside the perfume name is not enough evidence
      // of its manufacturer. Require a brand prefix or explicit de/by label.
      if (!known.has(brand) && start !== prefixLength && !/(?:^| )(?:de|by)$/.test(value.slice(0, start).trimEnd())) continue;
      hits.push({ alias, brand, start, end: start + alias.length });
    }
    // Curated perfume-name references (e.g. Acqua di Gio) stay in the existing matcher.
    if (!hits.length) return inferBrandFromName(value);
    const specific = hits.filter(hit => !hits.some(other =>
      other.alias.length > hit.alias.length && other.start <= hit.start && other.end >= hit.end));
    const brands = new Set(specific.map(hit => hit.brand));
    if (brands.size === 1) return specific[0].brand;
    // A separator between two houses is ambiguous. Separators in a brand,
    // scent name or the sizes of a gift set do not make its maker ambiguous.
    for (const separator of String(title).matchAll(/[+/&]/g)) {
      const position = normalize(String(title).slice(0, separator.index)).length;
      if (specific.some(left => left.end <= position && specific.some(right =>
        right.start >= position && left.brand !== right.brand))) return null;
    }
    const leading = specific.filter(hit => hit.start === prefixLength && !SHORT_ALIASES.has(hit.alias));
    if (leading.length) return leading[0].brand;
    // A short alias is accepted only when no different brand competes with it.
    return null;
  };
}

async function loadCatalogBrandResolver(source) {
  const brands = await require("../data/catalogDatabase").listStoredBrands(source);
  return createBrandResolver(brands);
}

module.exports = { createBrandResolver, loadCatalogBrandResolver };

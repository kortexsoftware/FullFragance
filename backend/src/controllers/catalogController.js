const catalogRepository = require("../models/catalogRepository");
const { getBestDeals } = require("../models/bestDeals");
const catalogSearch = require("../models/catalogSearch");
const { getPriceDrops } = require("../models/priceDrops");
const { getRoulettePool } = require("../models/roulette");
const { getSingleStorePage } = require("../models/singleStore");
const { getGiftList } = require("../models/giftList");
const { getRecommendationsByNotes } = require("../models/notesByPreference");

// El catálogo se refresca por cron cada varias horas, así que el navegador y el
// CDN pueden servirlo sin volver a golpear el backend durante la navegación.
function catalogCacheHeader(res, maxAge = 60, staleWhileRevalidate = 300) {
  res.set("Cache-Control", `public, max-age=${maxAge}, stale-while-revalidate=${staleWhileRevalidate}`);
}

async function listNotes(_req, res, next) {
  try {
    const notes = await catalogRepository.getOlfactoryNotes();
    catalogCacheHeader(res);
    res.json({ notes });
  } catch (err) {
    next(err);
  }
}

async function listProducts(_req, res, next) {
  try {
    const products = await catalogRepository.getProducts();
    catalogCacheHeader(res);
    res.json({ products });
  } catch (err) {
    next(err);
  }
}

async function featuredProducts(_req, res, next) {
  try {
    const allProducts = await catalogRepository.getProducts();
    const products = allProducts
      .filter((product) => product.available && product.basePrice > 0)
      .sort((first, second) => {
        const comparison = (second.matchedStores || 0) - (first.matchedStores || 0);
        return comparison || first.basePrice - second.basePrice;
      })
      .slice(0, 10);
    catalogCacheHeader(res, 3600);
    res.json({ products });
  } catch (err) {
    next(err);
  }
}

async function dealOfDay(_req, res, next) {
  try {
    const best = (await getBestDeals())[0];

    catalogCacheHeader(res, 3600);
    if (!best) return res.json({ deal: null });
    res.json({
      deal: best.product,
      minPrice: best.minPrice,
      maxPrice: best.maxPrice,
      savings: best.savings,
      savingsPct: best.savingsPct,
    });
  } catch (err) {
    next(err);
  }
}

async function dealsOfDay(_req, res, next) {
  try {
    const deals = await getBestDeals();
    catalogCacheHeader(res, 3600);
    res.json({
      deals: deals.map(({ product, minPrice, maxPrice, savings, savingsPct }) => ({
        deal: product,
        minPrice,
        maxPrice,
        savings,
        savingsPct,
      })),
    });
  } catch (err) {
    next(err);
  }
}

// Perfumes cuyo precio actual está más bajo que su precio habitual histórico.
async function priceDrops(_req, res, next) {
  try {
    const drops = await getPriceDrops();
    catalogCacheHeader(res, 3600);
    res.json({ drops });
  } catch (err) {
    next(err);
  }
}

// Grupo al azar para la ruleta. Se comparte unos minutos: cada giro se resuelve
// en el navegador con estos mismos perfumes.
async function roulette(req, res, next) {
  try {
    const pool = await getRoulettePool(req.query);
    res.set("Cache-Control", "public, max-age=300, s-maxage=300, stale-while-revalidate=300");
    res.json(pool);
  } catch (err) {
    next(err);
  }
}

// Perfumes que hoy vende una sola tienda. La CDN lo guarda una hora; el navegador
// sólo cinco minutos, para no mezclar páginas viejas y nuevas al cargar más.
async function singleStore(req, res, next) {
  try {
    const result = await getSingleStorePage(req.query);
    res.set("Cache-Control", "public, max-age=300, s-maxage=3600, stale-while-revalidate=300");
    res.json(result);
  } catch (err) {
    next(err);
  }
}

// Lista para regalar: precios vigentes de los perfumes elegidos y cuánto
// conviene comprarlos juntos en una sola tienda.
async function giftList(req, res, next) {
  try {
    const result = await getGiftList(req.query.ids);
    catalogCacheHeader(res, 300);
    res.json(result);
  } catch (err) {
    next(err);
  }
} 

// Perfumes que más coinciden con notas olfativas elegidas por el usuario.
async function recommendationsByNotes(req, res, next) {
  try {
    const result = await getRecommendationsByNotes(req.query.notes, {
      gender: req.query.gender,
      limit: req.query.limit,
    });
    catalogCacheHeader(res, 300);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

// Búsqueda paginada del catálogo: filtros, orden y opciones de los selectores
// se resuelven aquí y sólo viaja la página pedida.
async function searchProducts(req, res, next) {
  try {
    const result = await catalogSearch.searchCatalog(req.query);
    catalogCacheHeader(res);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function suggest(req, res, next) {
  try {
    const result = await catalogSearch.suggest(req.query.q);
    catalogCacheHeader(res);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function similarProducts(req, res, next) {
  try {
    const items = await catalogSearch.similarComparables(req.params.productId);
    if (!items) return res.status(404).json({ error: "Producto no encontrado." });
    catalogCacheHeader(res);
    res.json({ items });
  } catch (err) {
    next(err);
  }
}

// Ids para el sitemap: evita descargar el catálogo completo sólo para listar URLs.
async function productIds(req, res, next) {
  try {
    const minStores = Math.min(Math.max(Number.parseInt(req.query.minStores, 10) || 1, 1), 20);
    const ids = await catalogSearch.catalogIds({ minStores });
    catalogCacheHeader(res);
    res.json({ ids });
  } catch (err) {
    next(err);
  }
}

async function stats(_req, res, next) {
  try {
    const result = await catalogSearch.catalogStats();
    catalogCacheHeader(res);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = { listNotes, listProducts, featuredProducts, dealOfDay, dealsOfDay, priceDrops, roulette, singleStore, giftList, recommendationsByNotes, searchProducts, suggest, productIds, stats, similarProducts, catalogCacheHeader };

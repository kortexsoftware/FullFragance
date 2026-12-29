// El catálogo guarda también los perfumes de una sola tienda. Las secciones que
// prometen comparar u ofrecer (bajas de precio, ruleta, recomendaciones) usan
// este filtro para mostrar sólo los que están en 2 o más.
const MIN_COMPARABLE_STORES = 2;

function isComparable(product) {
  return (product.matchedStores ?? product.offers?.length ?? 0) >= MIN_COMPARABLE_STORES;
}

module.exports = { isComparable };

// Tiendas que muestra un perfume. Es la regla de la ficha (offersByStore y
// countStores en el frontend): una por tienda con precio, y Mercado Libre suma
// una sola vez si hay algún enlace vigente, tenga precio o no. El test
// single-store.test.cjs del frontend compara ambas para que no se separen.
function countStores(prices, meliLinks) {
  return new Set(prices.map((price) => price.storeId || price.storeName)).size + (meliLinks.length ? 1 : 0);
}

module.exports = { countStores };

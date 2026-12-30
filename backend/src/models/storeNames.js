// Nombre público y storeId de cada tienda del catálogo. Fuente única para la
// API de precios y para las calificaciones de tiendas.
const SOURCE_STORES = {
  "falabella-cl": { storeId: "falabella-online", storeName: "Falabella" },
  "ripley-cl": { storeId: "ripley-online", storeName: "Ripley" },
  "alisha-cl": { storeId: "alisha-online", storeName: "Alisha Perfumes" },
  "silk-cl": { storeId: "silk-online", storeName: "Silk Perfumes" },
  "elite-cl": { storeId: "elite-online", storeName: "Elite Perfumes" },
  "cosmetic-cl": { storeId: "cosmetic-online", storeName: "Cosmetic" },
  "avinari-cl": { storeId: "avinari-online", storeName: "Avinari" },
  "paris-cl": { storeId: "paris-online", storeName: "Paris" },
  "abc-cl": { storeId: "abc-online", storeName: "ABC" },
  "preunic-cl": { storeId: "preunic-online", storeName: "Preunic" },
  "lodoro-cl": { storeId: "lodoro-online", storeName: "L'Odoro" },
  "leparis-cl": { storeId: "leparis-online", storeName: "Le Paris Parfums" },
  "dreams-cl": { storeId: "dreams-online", storeName: "Dreams Parfums" },
  "hites-cl": { storeId: "hites-online", storeName: "Hites" },
};

function storeNameFor(source) {
  return SOURCE_STORES[source]?.storeName ?? String(source ?? "").replace(/-cl$/, "");
}

module.exports = { SOURCE_STORES, storeNameFor };

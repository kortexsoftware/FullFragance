# Ahorro de consumo del backend

Rama local: `BenjaminCantero/optimizar-backend`. Base autorizada:
`origin/migracion-completa` (`ee50798e`), porque `main` solo tenía README.
Todos los cambios propios están dentro de `backend/`.

1. **Respuestas públicas.** Portada a una hora en
   `src/controllers/catalogController.js:42` y `src/controllers/reviewController.js:29`;
   catálogo y búsqueda a 60 s en `src/controllers/catalogController.js:8`;
   detalle e historial a 120 s en `src/controllers/priceController.js:75`.
   Se permite reutilizar la respuesta 300 s mientras se renueva. Express genera
   ETag y responde 304 cuando corresponde (`src/app.js:20`). El valor general
   sigue siendo privado y sin almacenamiento para sesiones, administración y
   escrituras (`src/app.js:22`); los errores lo restablecen
   (`src/middleware/errorHandler.js:9`). CORS permite revalidar y leer ETag.

2. **Cálculos guardados en memoria.** Ofertas por una hora e historial por
   cinco minutos para hasta 100 perfumes (`src/models/priceCaches.js:3`).
   Se reutilizan en `src/models/bestDeals.js:46` y `src/models/priceService.js:209`.
   Las peticiones simultáneas comparten trabajo; los fallos no se guardan.
   La invalidación existente después de actualizar precios también vacía estas
   cachés (`src/models/catalogRepository.js:40`), sin permitir que una lectura
   anterior restaure datos viejos (`src/utils/ttlCache.js:12`).

3. **Visitas.** Un INSERT agrupa hasta 100 visitas durante 25 ms y espera a
   guardarlas antes del 204 (`src/models/analyticsRepository.js:17`). El máximo
   de cuatro lotes simultáneos limita carga y memoria; la sobrecarga responde
   503. El respaldo local entiende el nuevo INSERT (`src/data/pgDatabase.js:531`).
   Se acepta `sampleRate` entre 0 y 1, sin cero, enviado por el frontend
   (`src/controllers/analyticsController.js:29`). El muestreo lo decide el emisor;
   las cifras cuentan eventos recibidos sin extrapolarlos. Los clics de salida
   conservan su escritura y conteo actuales.

4. **Monitoreo barato.** `/api/health` devuelve el estado del proceso sin
   consultar SQL; `/api/health/db` hace `SELECT 1`, con error genérico y 503
   si falla (`src/app.js:86`). El diagnóstico de administrador permanece.

5. **Imágenes.** Caché LRU de 32 imágenes y 20 MiB durante 24 horas
   (`src/controllers/imageController.js:9`), compartiendo las descargas de
   una misma imagen. Se mantienen el límite de cuatro descargas y la validación
   de origen y contenido. La respuesta permite siete días de caché
   (`src/controllers/imageController.js:51`). No se marca `immutable`: las URLs
   externas no garantizan contenido versionado.

6. **Arranque y cron.** `CATALOG_WARMUP_ENABLED=false` evita el precalentamiento
   (`src/config/env.js:276`, `src/server.js:16`). Por defecto permanece activo.
   El cron ya tenía `SCRAPER_CRON_ENABLED`, y se preserva su comportamiento
   real: se activa solo con `true` (`src/config/env.js:277`). La planificación,
   zona horaria y separación entre tiendas no cambian. Los controles y sus
   valores se documentan en `README.md:44`; no se cambiaron variables de Render.

## Verificación

- `NODE_ENV=test DATABASE_URL='' PGHOST=127.0.0.1 PGPORT=1 npm test`:
  311 pruebas, 310 aprobadas, cero fallidas y una omitida. La omitida es la
  integración PostgreSQL de observaciones, que necesita una base de pruebas.
- Pruebas nuevas de cabeceras, ETag/304, rutas privadas, TTL, invalidación,
  límite de memoria, historial, lotes de visitas, muestreo y caché de imágenes.
- `npm run lint` no puede ejecutarse: el backend no define ese script ni un
  linter. Como comprobación adicional, `node --check` pasó para los 149 archivos
  JavaScript de `src/`, `test/` y `scripts/`. `git diff --check` también pasó.
- Las pruebas existentes de afiliados, precios y stock pasaron. No se cambió
  el orden ni la presentación de Mercado Libre, ni la regla de agotado.

## Pendientes y límites

Falta ejecutar la integración con una base PostgreSQL de pruebas y configurar
un linter si se desea exigirlo como control. El dueño debe decidir las variables
en Render y aprobar cualquier publicación; no se hizo push, PR ni despliegue.
No se consultaron archivos de entorno ni datos de usuarios, ni se escribió en
producción. El ahorro monetario real requiere medir tráfico después de publicar.
Las cachés son por proceso y las respuestas ya guardadas en un navegador/CDN
pueden seguir vigentes hasta vencer su tiempo de caché.

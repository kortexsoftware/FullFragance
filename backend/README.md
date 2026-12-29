# Backend: consumo por visita

## Caché de respuestas y cálculos

Las lecturas públicas usan `Cache-Control: public` y ETag débil generado por
Express. La portada (destacados, ofertas, bajas de precio y reseñas) dura 3600 s;
el catálogo y búsquedas, 60 s; el detalle con historial, 120 s. Todas permiten
300 s de `stale-while-revalidate`. Las rutas privadas, sesiones, escrituras y
errores responden `private, no-store`. Un ETag ahorra transferencia al revalidar;
la consulta al origen sigue ejecutándose si el navegador/CDN no tiene caché fresca.

Las mejores ofertas se calculan una vez por hora; el historial agregado se guarda
5 minutos para hasta 100 perfumes. Las lecturas simultáneas comparten su cálculo.
La invalidación existente del catálogo, tras actualizar precios por scraper o
administración, también vacía estas dos cachés. Cada proceso tiene su propia
caché: no requiere Redis y el TTL limita la antigüedad entre instancias. Una
respuesta ya almacenada en el navegador/CDN puede seguir visible hasta su TTL.

El proxy de imágenes guarda hasta 32 imágenes y 20 MiB, con expulsión LRU y TTL
de 24 horas. Comparte descargas simultáneas de una misma imagen y conserva el
límite de cuatro descargas. La respuesta se puede guardar siete días, con un día
de `stale-while-revalidate`. No usa `immutable`: las URLs de Ripley no incluyen
una versión verificable y la tienda puede reemplazar su contenido.

## Analytics

Las visitas concurrentes se agrupan en un INSERT parametrizado cada 25 ms o
100 eventos. La respuesta 204 espera la escritura; un error de base se devuelve
al cliente. Hay como máximo cuatro lotes en curso; la sobrecarga devuelve 503.
Los clics de salida conservan su escritura inmediata y conteo exacto.

`POST /api/analytics/page-view` acepta `{ "page": "/", "sampleRate": 0.1 }`.
El frontend decide qué visitas envía: el backend valida una tasa entre 0 y 1
(excluye 0) y no vuelve a muestrear. Omitirla conserva el envío completo. Las
métricas cuentan eventos recibidos, sin extrapolar visitas ni ingresos por la
tasa; si se activa muestreo representan una muestra. No cambia el esquema SQL.

## Monitoreo y arranque en Render

- `GET /api/health`: comprueba que el proceso responde, sin consultar la base.
- `GET /api/health/db`: consulta `SELECT 1`; devuelve 503 si falla, sin detalles
  de conexión. Usarlo con menor frecuencia evita mantener la base despierta.
- `GET /api/health/admin`: conserva el diagnóstico autenticado existente.

Variables que el dueño puede configurar en Render:

| Variable | Valor por defecto actual | Efecto |
| --- | --- | --- |
| `CATALOG_WARMUP_ENABLED` | activo si no es `false` | Precalienta catálogo y búsqueda al arrancar; `false` evita ese trabajo. No inicia scrapers. |
| `SCRAPER_CRON_ENABLED` | inactivo salvo `true` | Conserva el control ya existente: `true` programa scrapers, `false` los deshabilita. |
| `SCRAPER_CRON_SCHEDULE` | `0 4 * * *` | Frecuencia de sincronización. |
| `SCRAPER_CRON_TIMEZONE` | `America/Santiago` | Zona horaria del cron. |
| `SCRAPER_CRON_STAGGER_MS` | `60000` | Separación entre inicios de tiendas. |

Estos valores conservan el comportamiento del código base. No se modificaron
variables del despliegue. Deshabilitar cron no impide las sincronizaciones
manuales del administrador; el precalentamiento es independiente del cron.

## Verificación local

`npm ci --ignore-scripts` instala dependencias y `NODE_ENV=test npm test` ejecuta
las pruebas. Para aislar la base, usar `DATABASE_URL='' PGHOST=127.0.0.1 PGPORT=1`;
las pruebas que necesitan persistencia usan dobles o el respaldo de pruebas.
El proyecto no trae una tarea de lint; se puede comprobar sintaxis de los
archivos JavaScript con `node --check`.

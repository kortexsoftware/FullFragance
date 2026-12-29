# Backend: consumo por visita

## Caché de respuestas y cálculos

Las lecturas públicas usan `Cache-Control: public` y ETag débil generado por
Express. La portada (destacados, ofertas y bajas de precio) dura 3600 s;
el catálogo, búsquedas, reseñas y detalle con historial, 60 s. El detalle y las
reseñas permiten 60 s de `stale-while-revalidate`; las demás lecturas, 300 s.
Las rutas privadas, sesiones, escrituras y
errores responden `private, no-store`. Un ETag ahorra transferencia al revalidar;
la consulta al origen sigue ejecutándose si el navegador/CDN no tiene caché fresca.

Las mejores ofertas se calculan una vez por hora; el historial agregado se guarda
5 minutos para hasta 100 perfumes. Las lecturas simultáneas comparten su cálculo.
La invalidación existente del catálogo, tras actualizar precios por scraper o
administración, también vacía estas dos cachés. Guardar o activar un afiliado,
incluido su precio manual, también las invalida tras persistirlo. Las reseñas
públicas se guardan 60 s en memoria y se invalidan al aprobar o borrar.
Cada proceso tiene su propia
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
Al recibir `SIGTERM` o `SIGINT`, el servidor deja de aceptar conexiones, vacía
las visitas pendientes, espera las peticiones y escrituras en curso y cierra
PostgreSQL antes de salir. El cierre tiene un límite de 25 segundos; un cierre
forzado (`SIGKILL`) no puede ejecutar ese vaciado.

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
| `CATALOG_MIN_STORES` | `1` | Tiendas mínimas para guardar un perfume al sincronizar. `1` guarda todos; `2` deja fuera los de una sola tienda. |
| `SCRAPER_CRON_STAGGER_MS` | `60000` | Separación entre inicios de tiendas. |

Estos valores conservan el comportamiento del código base. No se modificaron
variables del despliegue. Deshabilitar cron no impide las sincronizaciones
manuales del administrador; el precalentamiento es independiente del cron.

## Revalidación del frontend

Configurar estas dos variables en el backend si el frontend expone su webhook:

| Variable | Valor |
| --- | --- |
| `FRONTEND_REVALIDATE_URL` | URL completa del endpoint, por ejemplo `https://sitio.example/api/revalidate`. |
| `REVALIDATE_SECRET` | Secreto compartido con el frontend; se envía en `x-revalidate-secret`. |

Se envía un `POST` con `{ "tags": [...] }`, sin esperar su resultado para
responder al administrador ni completar el scraper. Cada petición tiene un
timeout de 1500 ms, no sigue redirecciones y lleva hasta 64 etiquetas distintas.
Si falta alguna variable, no hay llamadas ni reconstrucción adicional del
catálogo y se registra un aviso una sola vez. Los fallos de entrega solo generan
avisos genéricos; no se registran secretos, URLs ni cuerpos de respuesta.

- Scrapers manuales y programados: `home`, `catalog` y `perfume:<id>` de la
  tienda afectada, incluidos los alias y las identidades anteriores conocidas.
  Con la integración activa, se comparte la reconstrucción del catálogo para
  resolver los IDs agrupados; no se bloquea la sincronización por ese trabajo.
- Afiliados y precios manuales: `home` y `perfume:<id>`; al reasignar o quitar
  un perfume también se avisa a la identidad anterior.
- Aprobar o borrar reseñas: `reviews` y `home`.

Solo se avisa después de guardar correctamente. La entrega es de mejor esfuerzo:
si el frontend falla o el proceso se interrumpe, el TTL de las cachés sigue siendo
el respaldo de frescura.

## Verificación local

`npm ci --ignore-scripts` instala dependencias y `NODE_ENV=test npm test` ejecuta
las pruebas. Para aislar la base, usar `DATABASE_URL='' PGHOST=127.0.0.1 PGPORT=1`;
las pruebas que necesitan persistencia usan dobles o el respaldo de pruebas.
El proyecto no trae una tarea de lint; se puede comprobar sintaxis de los
archivos JavaScript con `node --check`.

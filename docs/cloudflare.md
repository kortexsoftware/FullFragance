# Cloudflare delante de la API y las imágenes

Estos cambios preparan la API en Render y las fotos en R2. El sitio sigue en
Vercel. Sin configurar las opciones nuevas, el sitio funciona como antes.
No se cambia el diseño, el orden de Mercado Libre, el stock, las tarjetas de
alternativas ni la posición de NichoBot.

Esta guía es para que el dueño haga la configuración a mano. Este trabajo no
crea cuentas, registros DNS, reglas ni despliegues. No pongas secretos en Git,
en una captura, en el navegador ni en variables que comiencen con NEXT_PUBLIC.

## 1. Preparar el dominio de la API

1. Agrega en Render un dominio personalizado para la API, por ejemplo el
   subdominio `api` de tu dominio. Copia el registro de comprobación que indique
   Render y continúa con DNS antes de esperar el certificado.
2. En Cloudflare DNS crea el registro que indique Render para ese subdominio.
   El destino debe ser el servicio de Render, nunca la web de Vercel. Usa
   primero nube gris (**DNS only**); espera la verificación del dominio y el
   certificado en Render. Solo entonces cambia a nube naranja (**Proxied**).
3. Usa SSL/TLS **Full (strict)**; el origen debe tener HTTPS válido. No uses
   Flexible. Conserva los registros de correo y comprobación de otros servicios.
4. Para el dominio de la web y `www`, conserva exactamente los destinos que
   indique Vercel y usa nube gris: **DNS only**. Esta propuesta no pone el proxy
   de Cloudflare delante de Vercel. No uses una regla general de caché para todo
   el dominio.

## 2. Proteger la identidad de las visitas

1. Genera en privado un secreto aleatorio de al menos 32 caracteres; máximo
   512. Guárdalo como secreto del servicio de Render bajo el nombre
   `CF_ORIGIN_SECRET`. No lo agregues a Vercel ni al Worker de fotos.
2. En Cloudflare abre Rules, Transform Rules, modificación de encabezados de
   solicitud. Crea una regla que coincida **solo con el hostname de la API**.
3. Selecciona **Set static** para `x-origin-secret` y pega el mismo secreto.
   Debe reemplazar cualquier valor enviado por el visitante; no uses Add.
   No elimines ni cambies `CF-Connecting-IP`.
4. Activa `TRUST_CLOUDFLARE` en Render después de publicar la regla. El código
   solo acepta el IP de Cloudflare si la opción está activa, el secreto
   coincide y la dirección es válida. Sin eso conserva el comportamiento
   anterior de Express. No cambies `TRUST_PROXY` si Render ya funciona.

Las opciones booleanas nuevas solo se activan con el texto literal `true`.
Una petición directa a Render no puede elegir su IP mediante
`CF-Connecting-IP` sin conocer el secreto. Esta comprobación **no bloquea el
acceso directo al origen**: las peticiones directas mantienen las reglas
actuales de IP, acceso y límites. Si el dueño quiere cerrar ese acceso, debe
hacerlo por separado con las herramientas de red disponibles en su plan.

Referencia: [modificación de encabezados de solicitud](https://developers.cloudflare.com/rules/transform/request-header-modification/).

## 3. Caché pública de la API

1. Activa `CLOUDFLARE_CACHE_ENABLED` en Render. Hasta ese momento no se añaden
   encabezados CDN nuevos. Con la opción activa, las respuestas públicas
   correctas llevan `CDN-Cache-Control` con `s-maxage`. El navegador conserva
   el tiempo actual; Cloudflare puede reutilizar la respuesta durante ese mismo
   tiempo: normalmente 60 segundos, 3600 para destacados y ofertas, y 604800
   para el proxy antiguo de Ripley.
2. En Cache Rules crea una regla **Eligible for cache** solo para GET/HEAD
   públicos del hostname de la API. Respeta el TTL de los encabezados del
   origen; no fuerces un TTL que ignore `no-store`. Conserva la query completa
   en la clave: búsquedas, filtros, paginación e IDs deben quedar separados.
3. Limita la regla a estas rutas completas bajo `/api`: `/products`, `/reviews`,
   `/season`, `/prices/<id>`, `/images/ripley` y `/images/ripley/<sku>`; y bajo
   `/api/catalog`: `/notes`, `/search`, `/suggest`, `/ids`, `/stats`,
   `/similar/<id>`, `/featured`, `/deals-of-day`, `/deal-of-day`, `/price-drops`,
   `/roulette`.
   No incluyas rutas que solo compartan un prefijo; `/reviews/admin` no es
   `/reviews`. Para `/api/prices` sin ID usa bypass: mezcla búsquedas públicas
   con una lectura administrativa. El código puede marcar las búsquedas como
   públicas, pero la regla conservadora deja esa ruta fuera.
4. Crea una regla de **Bypass cache** con prioridad final, para el hostname de
   API, si existe `Cookie` o `Authorization`, si el método no es GET/HEAD, o si
   la ruta no está en la lista anterior. Comprueba el orden en el panel: ninguna
   regla posterior debe volver a habilitar caché para estas peticiones.
5. Excluye siempre auth, users, admin, scrapers, analytics/metrics,
   analytics/ad-revenue, health, affiliates/admin, dupes, session-api y
   api-proxy. No caches inicios de sesión, métricas ni cambios de datos.
   No agregues una regla que quite `Set-Cookie` para poder cachear respuestas.

El backend también fuerza `private, no-store` y `CDN-Cache-Control: no-store`
para rutas privadas, errores, respuestas con `Set-Cookie` y solicitudes con
Cookie o Authorization. En lecturas públicas permitidas no se entregan cookies
ni Authorization a los controladores. Los administradores siguen entrando por
`/session-api` en el sitio: Next conserva la cookie HttpOnly en su propio
origen y envía el token a Render. No hace falta ampliar el dominio de la cookie
ni permitir credenciales CORS entre subdominios.

Referencia: [ajustes de Cache Rules](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/).

## 4. Frenar rastreadores abusivos

1. En WAF crea reglas solo para el hostname de API. Usa las detecciones de bots
   y límites disponibles en tu plan para tráfico repetitivo de catálogo,
   búsquedas e imágenes. Empieza observando los eventos y ajusta con tráfico
   real antes de endurecerlas.
2. Bloquea rastreadores que hayas identificado como abusivos. No confíes solo
   en el User-Agent: cualquiera puede copiarlo. Conserva los bots de buscadores
   verificados si los necesitas.
3. Para JSON consumido por JavaScript prefiere límites o bloqueo de abuso;
   un desafío interactivo puede romper `fetch` y las lecturas de Next. Evita
   desafíos generales sobre toda la API y prueba el acceso desde Vercel.
4. Conserva el acceso a los webhooks y tareas que ya uses (por ejemplo
   Telegram), manteniendo su autenticación. Nunca los hagas cacheables.
   Las reglas de Cloudflare solo cubren su dominio proxied, no la URL directa
   de Render.

## 5. Crear R2 y desplegar el Worker de fotos

1. Crea un bucket R2 privado. No habilites un bucket público: el Worker decide
   qué se puede descargar y guardar.
2. En `cloudflare/images-worker` ejecuta `npm ci` en tu equipo. Se requiere
   Node 22.19.0 o superior compatible con las versiones fijadas. Ejecuta `npm test`.
3. En `wrangler.toml` reemplaza los nombres de ejemplo del bucket y del Worker,
   y el `namespace_id` del limitador por un entero positivo propio, distinto
   de los que uses para otros limitadores de tu cuenta. Conserva los bindings
   `IMAGES` e `IMAGE_DOWNLOAD_LIMITER`. Este último permite 30 descargas nuevas
   por IP cada 60 segundos; sin él el Worker no inicia descargas. Es un límite
   aproximado por ubicación de Cloudflare, no un presupuesto mundial estricto.
   Conserva `global_fetch_strictly_public` para impedir conexiones a IPs privadas
   incluso si cambia el DNS de una tienda permitida.
   No pongas claves ni IDs de cuenta en ese archivo. La opción `IMAGES_ENABLED`
   viene apagada.
4. Revisa `src/policy.js`: contiene hosts exactos de las 14 tiendas y sus CDN,
   sin comodines. Las URLs que no coincidan se rechazan, incluso si pertenecen
   a una tienda conocida con un host nuevo. La carga de prueba cuenta esas
   URLs como omitidas, sin mostrarlas. Revisa cualquier host nuevo antes de
   ampliar la lista.
5. Solo después de aprobar el código, autentica Wrangler con tu cuenta y haz
   tú el despliegue con `npx wrangler deploy`. Este comando sube código y no
   forma parte de las pruebas. Agrega un dominio personalizado al Worker en
   Cloudflare (subdominio de imágenes). `workers_dev` viene desactivado.
6. Activa `IMAGES_ENABLED` en la configuración del Worker cuando el bucket y
   dominio estén listos. Si usas el panel para cambiarla, conserva también ese
   ajuste en tu copia local antes de futuros despliegues de Wrangler: el archivo
   de ejemplo contiene la opción apagada.
7. Prueba `/img?u=...` con una URL HTTPS de imagen permitida, codificada con
   `encodeURIComponent`. La primera lectura descarga y guarda; las siguientes
   leen R2. El Worker envía el referer de Ripley, no reenvía cookies ni tokens,
   rechaza redirecciones, IPs literales, otros hosts, SVG, tipos que no sean
   fotos, firmas de archivo falsas, archivos vacíos y archivos mayores de 5 MB.
   Compara Content-Type con los bytes JPEG, PNG, WebP, GIF o AVIF antes de
   guardar; si no coinciden, no guarda la respuesta. El límite también se
   comprueba cuando la tienda no informa el tamaño. Hay un plazo de descarga
   de 15 segundos. HEAD consulta solo metadatos de objetos existentes en R2 y
   devuelve 404 si aún no están guardados; usa GET para monitores de descarga.
8. Para reducir también lecturas de R2, crea una Cache Rule **Eligible for
   cache** solo en ese hostname y la ruta exacta `/img`, GET/HEAD, sin Cookie
   ni Authorization. Si tu plan permite elegir parámetros de la clave, incluye
   únicamente `u` e ignora los demás. El Worker siempre calcula la clave R2 solo
   con la URL canonizada de `u`, sin usar otros parámetros de la solicitud.
   Respeta el encabezado del origen. Mantén bypass final para Cookie, Authorization,
   otros métodos y errores; nunca fuerces el almacenamiento de errores.
   Agrega también una regla de Rate Limiting para ese hostname y ruta `/img`,
   por IP, para frenar abuso de solicitudes aunque sean aciertos de R2. El
   binding del código limita las descargas nuevas; la regla del borde limita
   también lecturas repetitivas. Empieza con un umbral acorde al tamaño de tu
   catálogo y revisa eventos antes de endurecerlo para usuarios de redes compartidas.
9. Configura `NEXT_PUBLIC_IMAGE_CDN_URL` en Vercel con el origen HTTPS de ese
   dominio, sin `/img`, query ni fragmento. Reconstruye el frontend: las variables
   NEXT_PUBLIC se incorporan durante el build. La CSP actual ya permite imágenes
   HTTPS; `next/image` conserva su configuración sin optimización.
   Si una foto falla en el Worker, las tarjetas prueban las URLs anteriores y
   las originales de tienda; para Ripley también prueban el proxy existente.
   Los metadatos Open Graph, Twitter y datos estructurados usan la ruta anterior
   directamente porque los rastreadores no ejecutan el respaldo de JavaScript.

La clave R2 es SHA-256 de la URL normalizada, sin fragmento, dentro de `images/`.
Se conservan solo `width`, `height`, `w`, `h`, `quality`, `q`, `sw`, `sh`,
`format`, `fmt` y `v` de la URL de tienda, ordenados y sin repetidos; el resto
se descarta antes de descargar y calcular el hash. Se toma el primer valor si
un parámetro se repite. Una query de seguimiento distinta no crea otro objeto.
No incluye cookies ni datos de usuarios. El caché de las fotos dura un año y es
inmutable. Si una tienda reemplaza una foto manteniendo la misma URL, el dueño
debe borrar ese objeto de R2 y purgar la URL completa del Worker en Cloudflare;
las copias que ya tenga un navegador pueden durar hasta su vencimiento. Para
un cambio inmediato usa una URL de imagen nueva. El Worker no transforma fotos.
Configura alertas de consumo y límites de abuso para evitar descargas de muchas
URLs distintas en los hosts permitidos.

Referencia: [binding de límites de solicitudes](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

## 6. Carga inicial opcional de imágenes

El dueño ejecuta el script; no se ha conectado a ninguna base de producción ni
se ha hecho esta carga durante el desarrollo.

1. Usa una conexión de PostgreSQL con permisos **solo SELECT** sobre
   `scraped_products` y configura `BACKFILL_DATABASE_URL` en el entorno de tu
   terminal privada. No uses el usuario de escritura de la aplicación ni pegues
   la conexión en una línea que vayas a compartir.
2. En `cloudflare/images-worker`, ejecuta `npm run backfill` o
   `npm run backfill -- --dry-run`. Lee URLs distintas con SELECTs cortos,
   paginados por URL, en una conexión de solo lectura; valida los hosts y muestra
   solo contadores. No mantiene una transacción abierta entre lotes. No hace
   solicitudes al Worker ni escribe en R2 o PostgreSQL.
3. Revisa los contadores `allowed` y `skipped`. Investiga las omitidas por tu
   cuenta si corresponde; no amplíes la lista para aceptar cualquier dominio.
4. Configura `IMAGE_CDN_URL` en esa terminal con el mismo origen HTTPS del
   Worker. Cuando decidas cargar, ejecuta `npm run backfill -- --apply`.
   Hace solicitudes de una en una al Worker, con plazo de 30 segundos; nunca
   escribe en PostgreSQL. R2 recibe imágenes a través del mismo código validado.
   Espera 2,1 segundos antes de cada solicitud para quedar por debajo de 30 por
   minuto. Puede tardar varias horas; otras personas de la misma IP pueden
   consumir parte del cupo. Si recibe un límite o falla una imagen, la cuenta
   como fallida y puedes volver a ejecutar la carga después.
5. Puedes repetir la carga: el hash de la URL hace que una imagen existente se
   reutilice. No se sobrescriben los objetos encontrados. Si hay fallos,
   `failed` los cuenta y el proceso termina con error para que puedas reintentar.
   Cada SELECT termina antes de empezar las descargas: no queda un cursor ni
   una transacción reteniendo la limpieza de PostgreSQL durante las esperas.

## 7. Variables que debe revisar el dueño

Los nombres siguientes son la lista de configuración; no contiene valores ni
secretos. Conserva las demás variables existentes del proyecto.

| Lugar | Nombres |
| --- | --- |
| Render, nuevas | `TRUST_CLOUDFLARE`, `CF_ORIGIN_SECRET`, `CLOUDFLARE_CACHE_ENABLED` |
| Render, existentes | `FRONTEND_ORIGINS`, `TRUST_PROXY`, `API_INTERNAL_TOKEN` |
| Vercel, nueva opcional | `NEXT_PUBLIC_IMAGE_CDN_URL` |
| Vercel, existentes | `NEXT_PUBLIC_API_URL`, `API_INTERNAL_URL`, `API_INTERNAL_TOKEN` |
| Worker | `IMAGES_ENABLED` |
| Terminal privada del dueño, solo para carga | `BACKFILL_DATABASE_URL`, `IMAGE_CDN_URL` |

`NEXT_PUBLIC_API_URL` debe apuntar a la API por Cloudflare e incluir `/api`.
Revisa también `API_INTERNAL_URL`: si conserva el destino directo de Render,
las lecturas del servidor de Next evitan Cloudflare. Apúntala al mismo subdominio
proxied para aprovechar el caché. `API_INTERNAL_TOKEN` sigue siendo el secreto
compartido ya usado entre Next y Render; no se reemplaza por CF_ORIGIN_SECRET.
`FRONTEND_ORIGINS` debe contener los orígenes HTTPS del sitio que realmente
uses, sin rutas. No agregues el origen de API como frontend ni un comodín.

## 8. Comprobar y poder volver atrás

1. En local ejecuta `npm test` en backend, `npm test`, `npm run lint` y
   `npm run build` en frontend, y `npm test` en cloudflare/images-worker.
   Las pruebas del Worker usan Miniflare con R2 local y respuestas simuladas;
   no requieren cuenta, secretos ni recursos de Cloudflare.
   En la base revisada, el lint general ya falla en
   `frontend/src/features/admin/components/MonitoringSection.tsx:41` por
   `react-hooks/set-state-in-effect`; no lo causa la configuración de Cloudflare.
   Si sigue apareciendo ese mismo error, corresponde a una corrección aparte.
2. Después de tu configuración, comprueba dos GET iguales de catálogo sin
   credenciales: misma respuesta, `CDN-Cache-Control` público y un HIT cuando
   la regla y el nodo de caché lo permitan. Comprueba búsquedas distintas para
   confirmar que no comparten respuesta. Los límites de Render se aplican en
   misses; limita también el tráfico en Cloudflare si lo necesitas.
3. Repite con Cookie y con Authorization; debe haber bypass y no-store. Prueba
   auth, admin, métricas, scrapers y sesiones: nunca deben producir un HIT.
   Confirma que funcionan entrar, salir, favoritos y cambios administrativos.
4. Comprueba una foto Ripley, otra tienda y una alternativa. Prueba una URL
   rechazada y confirma que no se almacena. Revisa Mercado Libre primero cuando
   tenga enlace, agotado solo cuando no hay stock en ninguna tienda, tarjetas
   pequeñas y NichoBot a la izquierda.
5. Para volver atrás, quita `NEXT_PUBLIC_IMAGE_CDN_URL` y reconstruye Vercel;
   se recupera el comportamiento de fotos anterior. Apaga
   `CLOUDFLARE_CACHE_ENABLED`, desactiva las reglas de caché y purga las
   respuestas ya guardadas: apagar la opción del origen no borra el caché previo.
   Apaga `TRUST_CLOUDFLARE` si retiras la regla del secreto. Puedes devolver las
   URLs de API a Render y reconstruir Vercel; no hay migración de base de datos.

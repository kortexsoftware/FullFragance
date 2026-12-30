# Base de datos local de prueba

Sirve para probar el sitio y el panel sin tocar la base real. Todo es inventado:
312 perfumes en 14 tiendas, 30 días de precios, reseñas y una cuenta
administradora. Necesitas Docker abierto y Node 20 o superior.

## Primera vez

Desde la carpeta `backend`:

```bash
npm install
cp .env.local.example .env.local   # completa el correo y la contraseña del admin local
npm run db:local:up                # enciende la base (127.0.0.1:5439)
npm run db:local:seed              # crea las tablas, los datos y el admin
```

`.env.local` está ignorado por Git: no lo subas. La contraseña necesita 10 o más
caracteres, con letras y números.

El admin local también usa autenticador, igual que en producción. Si dejas
`LOCAL_ADMIN_TOTP_SECRET` vacío, el primer seed genera una clave, la muestra **una
sola vez** y la guarda en `.env.local`: agrégala a mano en tu app autenticadora
(«ingresar clave de configuración»). Los siguientes seed y reset usan la misma.

## Abrir el sitio con la base local

En dos terminales:

```bash
cd backend && npm run dev:local
cd frontend && NEXT_PUBLIC_API_URL=http://localhost:3000/api npm run dev
```

Entra a <http://localhost:3001/admin/login> con los datos de `.env.local`.
`dev:local` usa siempre la base local, aunque `backend/.env` tenga otra, y apaga
Telegram, los avisos al frontend y la sincronización automática. Las
sincronizaciones que inicies a mano en el panel sí consultan las tiendas reales.

## Otros comandos

| Comando | Qué hace |
| --- | --- |
| `npm run db:local:seed` | Vuelve a dejar los datos de prueba y la contraseña de `.env.local`. Conserva tu autenticador. |
| `npm run db:local:reset` | **Borra toda la base local** y la crea de nuevo con datos. Conserva tu autenticador. |
| `docker compose -f ../docker-compose.dev.yml stop` | Apaga la base sin borrar nada. |

El seed se niega a correr si la base no está en `localhost` o `127.0.0.1`, si
`NODE_ENV` es `production` o si la base ya tiene datos que no creó él.
Si el login responde «Demasiados intentos», reinicia `dev:local`.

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
| `SCRAPER_DISABLED_STORES` | vacío (todas activas) | Tiendas que este servidor no consulta, separadas por coma (`ripley` o `ripley-cl`). Vale para el cron, el panel y `sync:store`. No borra lo guardado ni impide subir el archivo de Ripley. |
| `SCRAPER_RATE_LIMIT_RETRIES` | `3` | Esperas por consulta cuando una tienda responde HTTP 429; después la corrida queda parcial. |
| `SCRAPER_MIN_CATALOG_RATIO` | `0.7` | Si una sincronización trae menos de esta fracción de lo guardado, conserva el catálogo anterior y queda «Parcial» con el motivo en el panel. Si una tienda se achicó de verdad, usa `0` para esa sincronización. No aplica a la subida de Ripley, que tiene su propio límite. |
| `CATALOG_MIN_STORES` | `1` | Tiendas mínimas para guardar un perfume al sincronizar. `1` guarda todos; `2` deja fuera los de una sola tienda. |
| `SCRAPER_CRON_STAGGER_MS` | `60000` | Separación entre inicios de tiendas. |

Estos valores conservan el comportamiento del código base. No se modificaron
variables del despliegue. Deshabilitar cron no impide las sincronizaciones
manuales del administrador; el precalentamiento es independiente del cron.

## Actualizar Ripley desde tu PC

Ripley bloquea al servidor de Render, pero no a una conexión de casa. Por eso sus
precios se leen en tu PC y se suben en el panel. El PC no necesita claves ni
acceso a la base de datos.

**Preparación (una sola vez).** Instala [Node.js 20 o superior](https://nodejs.org)
y [Python 3.10 o superior](https://www.python.org/downloads/). Python sólo se usa si
Ripley rechaza la lectura normal. Luego, en una terminal dentro de la carpeta del proyecto:

```bash
# Linux
cd backend
npm install
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

```powershell
# Windows (PowerShell)
cd backend
npm install
py -m venv .venv
.venv\Scripts\pip install -r requirements.txt
```

**Cada vez que quieras actualizar** (igual en Linux y Windows):

1. Dentro de `backend`, ejecuta `npm run scrape:ripley`. Al final muestra cuántos
   productos leyó, los errores y la ruta del archivo `ripley-AAAA-MM-DD.json`.
2. En el sitio entra a **Administración > Subir Ripley** y elige ese archivo. Sirve por 48 horas.
3. Revisa la vista previa y presiona **Confirmar**. Hasta ese momento no cambia nada.

Si una página falla, el comando no genera el archivo, porque los perfumes que
faltan se borrarían del sitio: espera unos minutos y repite. Con
`npm run scrape:ripley -- --incompleto` se guarda de todas formas. Para una prueba
corta usa `npm run scrape:ripley -- --paginas 1`; ese archivo termina en `-prueba.json` y no se debe subir.

Si el archivo quitaría más del 30 % de los productos guardados de Ripley, el panel
pide marcar «Forzar». Cada carga queda en la tabla `catalog_imports`: quién, cuándo,
huella SHA-256 del archivo, cantidades y resultado. El backend acepta hasta 10 MB,
pero Vercel corta en 4,5 MB, así que el panel avisa desde los 4 MB (unos 8.000 productos).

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

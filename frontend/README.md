# FullFragance — Frontend

Next.js 16 (App Router), React 19 y TypeScript.

## Desarrollo

```bash
npm install
npm run dev     # http://localhost:3001
```

Por defecto usa la API en `http://localhost:3000/api`. Para trabajar con datos de producción sin backend local, define en `.env.local`:

```env
NEXT_PUBLIC_API_URL=/api-proxy
DEV_API_PROXY_TARGET=https://<backend-en-render>   # sin /api
```

## Rutas

El listado completo, con lo que se indexa y lo que no, está en [../docs/MAPA-DEL-SITIO.md](../docs/MAPA-DEL-SITIO.md).

## Arquitectura

Organización **feature-first**:

- `src/app`: rutas, metadata, `sitemap.ts`, `robots.ts` e imagen para redes (`opengraph-image.tsx`).
- `src/features`: módulos de negocio (`admin`, `auth`, `catalog`, `guides`, `olfactory-test`, `profile`).
- `src/shared`: API, componentes compartidos, navegación, búsqueda, tema y analítica.

Los Server Components son el valor por defecto. Las páginas públicas que muestran catálogo (home, guías, fichas, "Cómo comparamos") piden los datos en el servidor y se regeneran cada hora, para que el contenido llegue en el HTML.

## Despliegue en Vercel

El proyecto usa la rama `main`, Root Directory `frontend` y el preset Next.js.
`vercel.json` configura el build, los encabezados de caché y el Ignored Build
Step `node scripts/vercel-ignore.cjs`. No necesita un adaptador de Netlify.
El script omite cambios exclusivamente en `backend/` o commits con
`[skip vercel]`; construye si faltan las referencias de Vercel o el historial.
Mantener habilitadas las variables de sistema de Vercel para disponer de
`VERCEL_GIT_PREVIOUS_SHA` y `VERCEL_GIT_COMMIT_SHA`.

Los archivos con hash bajo `/_next/static` duran un año; el logo sin hash se
revalida tras un día y `/admin` no se almacena. No hay una regla global de
Cache-Control para HTML: Vercel conserva el ISR nativo de Next.js (una hora
en inicio y 120 segundos en fichas generadas bajo demanda).

Configurar `REVALIDATE_SECRET` como secreto de servidor en Vercel y Render,
con el mismo valor. En Render, `FRONTEND_REVALIDATE_URL` debe apuntar a
`/api/revalidate` del frontend. El endpoint POST usa Node.js, valida el secreto
en `x-revalidate-secret` y expira etiquetas con `revalidateTag`; no requiere
reconstruir el sitio. En previews protegidas, Render necesita acceso al webhook
para validar la integración. `API_INTERNAL_TOKEN` también debe coincidir en
ambos servicios y nunca llevar el prefijo `NEXT_PUBLIC_`.

Referencias: [Ignored Build Step](https://vercel.com/docs/project-configuration/vercel-json#ignorecommand)
y [cabeceras de Vercel](https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for).

## SEO

- La canónica se define página por página (`alternates.canonical`); el layout no define una global.
- Los títulos llevan el sufijo `| FullFragance` desde la plantilla del layout: no repetirlo en cada página.
- El sitemap incluye páginas estáticas, guías y sólo los perfumes en 2 o más tiendas.
- Datos estructurados: `Organization` y `WebSite` en el layout, `Product` en las fichas y `Article` en las guías.

## Anuncios

`GoogleAdsense` carga el script con `NEXT_PUBLIC_ADSENSE_ID`. `AdSlot` sólo crea su `<ins>` cuando el bloque es visible, porque `adsbygoogle.push({})` llena el siguiente bloque vacío de la página. Sin AdSense configurado, `AdBanner` muestra anuncios propios de demostración.

## Comandos

```bash
npm run lint
npm run build
npm run start
```

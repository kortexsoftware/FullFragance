# Migración de servicios a `kortexsoftware/FullFragance`

Estado al 28 de diciembre de 2026. La idea es **cambiar el repositorio conectado, no crear servicios nuevos**: así se conservan URL, variables, base de datos y dominio.

## Inventario

| Servicio | Uso | Depende del repositorio | Qué hacer |
|---|---|---|---|
| Neon | PostgreSQL de producción | No | Nada |
| Render | Backend (`fullfragance-backend.onrender.com`) | Sí | Reconectar |
| Vercel | Frontend | Sí, conectado a `main` | Root Directory `frontend` |
| Cloudflare | DNS, Worker antiguo del frontend y Worker de cierre | No, se publica con Wrangler o la API | Apuntar el dominio al final |
| GitHub Actions | Mantener despierto el backend y ofertas diarias de Telegram | Sí, hoy también en los dos repos anteriores | Mover secretos y apagar los anteriores |
| Google OAuth, Turnstile, AdSense, Search Console | Dependen del dominio | No | Nada mientras no cambie el dominio |

## Orden del cambio

La cuenta dueña de `kortexsoftware` debe autorizar las apps de GitHub de Render y Vercel en este repositorio.

1. **Pulir en una rama.** Ningún servicio publica desde aquí todavía.
2. **Pasar a `main`.** Las tareas programadas de GitHub sólo corren desde la rama principal.
3. **Render.** En el servicio actual, cambiar el repositorio y la rama; mantener `backend` como directorio raíz. Comprobar `/api/health` y `/api/catalog/stats`.
4. **Vercel.** En el proyecto actual, enlazar este repositorio y la rama `main`. Cada publicación en producción gasta créditos: hacerlo una vez, con saldo suficiente. Configurar Root Directory `frontend` y comprobar el preview antes de pasar a producción.
5. **GitHub Actions.** Crear los secretos `BACKEND_PUBLIC_URL` y `TELEGRAM_WEBHOOK_SECRET`. Desactivar los dos flujos en los repositorios anteriores y sólo después crear la variable `TELEGRAM_DAILY_ENABLED=true` aquí, para no publicar ofertas duplicadas.
6. **Dominio.** Conectar `fullfragance.cl` y `www` a Vercel desde el DNS de Cloudflare, quitando antes esos dominios del Worker `fullfragance-frontend`. Borrar las rutas de `fullfragance-mantenimiento`. Esperar el certificado HTTPS.
7. **Cierre.** Actualizar los repositorios citados en `docs/telegram-bot.md` y archivar los anteriores cuando todo lleve unos días estable.

El cierre temporal termina solo el 1 de enero de 2027 a las 00:00 de Chile. Si el paso 6 no está listo, extender la fecha en `cloudflare/mantenimiento.js` y volver a publicar ese Worker.

## Variables

Los valores están en cada servicio, no en Git. Al reconectar el repositorio no se pierden; conviene guardar una copia en un gestor de contraseñas antes de empezar. Las listas están en `backend/.env.production.example` y `frontend/.env.example`. `API_INTERNAL_TOKEN` debe ser igual en Render y en el hosting del frontend.

## Volver atrás

Reconectar el repositorio anterior en Render o Vercel y publicar de nuevo. La base de datos no cambia durante esta migración.

`DEPLOY.md` todavía contiene referencias antiguas a Supabase; la base actual está en Neon. Los ajustes del frontend están en `frontend/README.md`.

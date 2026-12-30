# Cobertura de la ruleta en la base local

Medición del 29 de diciembre de 2026 (Chile), sólo contra Docker en 127.0.0.1:5439. Se usó una transacción de lectura REPEATABLE READ para comparar ambas reglas sobre los mismos datos; otro proceso actualizó el catálogo durante el trabajo. No se consultó producción, Render, archivos .env ni datos de usuarios.

Foto final: 18,848 ofertas y 12,914 perfumes agrupados. Sin filtros, antes había 2,804 candidatos pero cada grupo sólo incluía 60; ahora hay 8,536 candidatos alcanzables en páginas de 200.

Filtros que excluyen perfumes, medidos por separado sobre todo el catálogo (se superponen; no se suman):

- Dos tiendas: 9,804. Es la mayor restricción.
- Sin stock con precio real: 3,229.
- Sets, packs y estuches: 1,502.
- Sin foto: 59.
- Precio simulado: 0.

La ruleta admite una tienda con stock o un enlace activo de Mercado Libre, conservando foto y exclusión de sets y precios simulados. Un enlace sin precio conocido participa en “Sin límite”; los presupuestos requieren un precio real conocido. No se inventa un precio para esos enlaces.

## Conteos por combinación

“Antes” aplica las reglas anteriores sobre esta misma foto. “Grupo anterior” es lo que cabía en la respuesta antigua. “Después” es el conjunto completo alcanzable; “Páginas” cuenta páginas de hasta 200. Todas las combinaciones pasaron la comprobación de cobertura exacta sin identificadores duplicados.

| Presupuesto | Categoría | Público | Antes | Grupo anterior | Después | Páginas |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Sin límite | Todas | Todos | 2804 | 60 | 8536 | 43 |
| Sin límite | Todas | Unisex | 337 | 60 | 916 | 5 |
| Sin límite | Todas | Hombre | 1069 | 60 | 2426 | 13 |
| Sin límite | Todas | Mujer | 1211 | 60 | 3096 | 16 |
| Sin límite | Árabe | Todos | 649 | 60 | 1706 | 9 |
| Sin límite | Árabe | Unisex | 226 | 60 | 449 | 3 |
| Sin límite | Árabe | Hombre | 181 | 60 | 377 | 2 |
| Sin límite | Árabe | Mujer | 146 | 60 | 371 | 2 |
| Sin límite | Nicho | Todos | 16 | 16 | 143 | 1 |
| Sin límite | Nicho | Unisex | 10 | 10 | 56 | 1 |
| Sin límite | Nicho | Hombre | 1 | 1 | 15 | 1 |
| Sin límite | Nicho | Mujer | 1 | 1 | 16 | 1 |
| Sin límite | Diseñador | Todos | 2139 | 60 | 6687 | 34 |
| Sin límite | Diseñador | Unisex | 101 | 60 | 411 | 3 |
| Sin límite | Diseñador | Hombre | 887 | 60 | 2034 | 11 |
| Sin límite | Diseñador | Mujer | 1064 | 60 | 2709 | 14 |
| Hasta $30.000 | Todas | Todos | 1101 | 60 | 4109 | 21 |
| Hasta $30.000 | Todas | Unisex | 231 | 60 | 557 | 3 |
| Hasta $30.000 | Todas | Hombre | 384 | 60 | 1043 | 6 |
| Hasta $30.000 | Todas | Mujer | 411 | 60 | 1327 | 7 |
| Hasta $30.000 | Árabe | Todos | 505 | 60 | 1285 | 7 |
| Hasta $30.000 | Árabe | Unisex | 181 | 60 | 341 | 2 |
| Hasta $30.000 | Árabe | Hombre | 144 | 60 | 299 | 2 |
| Hasta $30.000 | Árabe | Mujer | 126 | 60 | 302 | 2 |
| Hasta $30.000 | Nicho | Todos | 0 | 0 | 3 | 1 |
| Hasta $30.000 | Nicho | Unisex | 0 | 0 | 3 | 1 |
| Hasta $30.000 | Nicho | Hombre | 0 | 0 | 0 | 0 |
| Hasta $30.000 | Nicho | Mujer | 0 | 0 | 0 | 0 |
| Hasta $30.000 | Diseñador | Todos | 596 | 60 | 2821 | 15 |
| Hasta $30.000 | Diseñador | Unisex | 50 | 50 | 213 | 2 |
| Hasta $30.000 | Diseñador | Hombre | 240 | 60 | 744 | 4 |
| Hasta $30.000 | Diseñador | Mujer | 285 | 60 | 1025 | 6 |
| $30.001–60.000 | Todas | Todos | 598 | 60 | 1711 | 9 |
| $30.001–60.000 | Todas | Unisex | 58 | 58 | 172 | 1 |
| $30.001–60.000 | Todas | Hombre | 224 | 60 | 506 | 3 |
| $30.001–60.000 | Todas | Mujer | 267 | 60 | 623 | 4 |
| $30.001–60.000 | Árabe | Todos | 134 | 60 | 364 | 2 |
| $30.001–60.000 | Árabe | Unisex | 43 | 43 | 99 | 1 |
| $30.001–60.000 | Árabe | Hombre | 37 | 37 | 75 | 1 |
| $30.001–60.000 | Árabe | Mujer | 20 | 20 | 64 | 1 |
| $30.001–60.000 | Nicho | Todos | 0 | 0 | 2 | 1 |
| $30.001–60.000 | Nicho | Unisex | 0 | 0 | 1 | 1 |
| $30.001–60.000 | Nicho | Hombre | 0 | 0 | 1 | 1 |
| $30.001–60.000 | Nicho | Mujer | 0 | 0 | 0 | 0 |
| $30.001–60.000 | Diseñador | Todos | 464 | 60 | 1345 | 7 |
| $30.001–60.000 | Diseñador | Unisex | 15 | 15 | 72 | 1 |
| $30.001–60.000 | Diseñador | Hombre | 187 | 60 | 430 | 3 |
| $30.001–60.000 | Diseñador | Mujer | 247 | 60 | 559 | 3 |

## Cambios

- backend/src/models/roulette.js:10, :24, :70, :83 y :123: grupos de 200, semilla que cambia cada cinco minutos, filtros sin mínimo de dos tiendas, ofertas de Mercado Libre y páginas de una mezcla determinista completa. Sólo acepta la ventana actual y la anterior; normaliza otras semillas a la actual y páginas fuera de rango a la última antes de crear claves de caché.
- backend/src/models/priceCaches.js:5: cachés de cinco minutos por filtros, semilla y página, con límites de entradas y bytes.
- backend/src/controllers/catalogController.js:103: Cache-Control público con max-age=300, s-maxage=300 y stale-while-revalidate=300. La ruta /api/catalog/roulette ya existía y no necesitó cambios.
- frontend/src/features/roulette/domain/roulette.ts:33, :58 y :65: cursor canónico, recorrido de páginas y selección sólo entre perfumes sin mostrar. El reset vuelve a guardar la precarga por defecto.
- frontend/src/features/roulette/components/Roulette.tsx:52, :93 y :102: conserva vistos al cambiar filtros, anuncia “Ya viste todos los perfumes de estos filtros” y reinicia al volver a girar. Los vistos duran mientras la página permanece abierta. Si una página ya estaba vista, pide girar de nuevo en vez de encadenar cargas.
- frontend/src/shared/api/client.ts:159 y frontend/src/shared/api/types.ts:127: conserva total, semilla, página y continuación en el cliente.
- frontend/src/app/ruleta/page.tsx:11: ISR de cinco minutos con la primera página incluida; el primer giro no hace una petición adicional.
- backend/scripts/measure-roulette-local.js:1: medición reproducible y verificación de los 48 conjuntos contra la base local, sólo lectura.

## Costo y comprobaciones

No hay petición por giro mientras queden perfumes nuevos en la página cargada. Se pide la página siguiente al agotarla: alrededor de una petición pública cacheable por cada 200 resultados nuevos; el primer grupo por defecto viaja en el HTML. Si se cambia de filtros con muchos perfumes ya vistos, se pide como máximo una página por giro, sin bucles de solicitudes. Una mezcla vencida se recorre otra vez desde la página cero en un giro posterior, conservando los identificadores ya vistos.

La mezcla se hace una vez en memoria por filtros y semilla; el mazo guarda sólo identificadores y su caché tiene un máximo de 24 MiB de datos serializados. Los productos se resuelven sólo para la página de hasta 200 elementos; sus respuestas tienen otro máximo de 16 MiB. No usa ORDER BY random(). La selección y el recorrido no hacen consultas SQL adicionales con el catálogo ya cargado; la reconstrucción y revalidación del catálogo siguen siendo las existentes.

La comprobación local cubrió 48 combinaciones y 280 páginas; lecturas SQL adicionales: 0. Crear el índice en frío tomó 4167 ms. EXPLAIN ANALYZE de la lectura existente para Silk terminó con: Execution Time: 10.662 ms.

Pruebas tras la revisión: backend 448, con 447 aprobadas y una omitida; ninguna fallida. Pruebas frontend: 181 aprobadas. Cubren semillas y páginas canónicas, máximo de una carga por giro, reinicio conservando la precarga, mazos formados sólo por ids y expulsión al superar el límite de memoria. Sintaxis JavaScript y git diff --check aprobados. Lint frontend sólo falla por el error previo permitido en MonitoringSection.tsx:41; no se modificó. Build frontend aprobado, usando una dirección local cerrada para evitar toda consulta al servicio desplegado; /ruleta quedó con revalidación de cinco minutos. La comprobación local posterior a la revisión volvió a recorrer las 48 combinaciones y 280 páginas, con cero SQL adicional en caliente.

La cobertura exacta se verifica con un catálogo fijo. Si cambia el stock o se sincronizan perfumes entre páginas, cambia el conjunto elegible; el cliente sigue descartando identificadores ya mostrados.

## Entrega

Rama: BenjaminCantero/ruleta-todo. El hash del commit local se entrega en el mensaje final.

No hubo push, PR, publicación ni cambios en Render o Vercel. El dueño debe aprobar antes de subir. Al publicar, Render debe desplegar antes que Vercel: el cliente nuevo necesita los metadatos de paginación del backend nuevo.

Para repetir la medición desde backend sin variables heredadas:

```sh
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test node scripts/measure-roulette-local.js --verify-coverage
```

Plan completo de la consulta local:

```text
Limit  (cost=4383.05..4820.11 rows=3746 width=1263) (actual time=6.153..10.307 rows=4495 loops=1)
  Buffers: shared hit=3259
  ->  Gather Merge  (cost=4383.05..4820.11 rows=3746 width=1263) (actual time=6.151..10.129 rows=4495 loops=1)
        Workers Planned: 2
        Workers Launched: 2
        Buffers: shared hit=3259
        ->  Sort  (cost=3383.02..3387.70 rows=1873 width=1263) (actual time=4.017..4.113 rows=1498 loops=3)
              Sort Key: last_seen_at DESC, sku COLLATE "C"
              Sort Method: quicksort  Memory: 1725kB
              Buffers: shared hit=3259
              Worker 0:  Sort Method: quicksort  Memory: 1484kB
              Worker 1:  Sort Method: quicksort  Memory: 1473kB
              ->  Parallel Seq Scan on scraped_products  (cost=0.00..3281.21 rows=1873 width=1263) (actual time=0.359..2.124 rows=1498 loops=3)
                    Filter: ((source)::text = 'silk-cl'::text)
                    Rows Removed by Filter: 4784
                    Buffers: shared hit=3169
Planning:
  Buffers: shared hit=87
Planning Time: 0.508 ms
Execution Time: 10.662 ms
```

# Alisha, Silk, Elite y Le Paris por Shopify UCP

Los cuatro scrapers usan `/api/ucp/mcp`: el sitemap aporta la lista completa de
URLs y `search_catalog` resuelve lotes de hasta 250 handles, siguiendo cursores.
El recorrido y los controles del protocolo se comparten con Avinari en
`backend/src/services/shopifyUcpCatalog.js`.

Alisha, Silk y Elite conservan la colección `perfumes`, comprobada en las
colecciones del producto UCP. Le Paris conserva el catálogo público completo,
como su antiguo `/collections/all/products.json`.

Por cada lote se consultan ambos estados de disponibilidad. En UCP,
`filters.available: false` significa **sólo agotados**, no «incluir agotados».
El [esquema oficial de Shopify](https://shopify.dev/ucp/schemas/2026-04-08/shopify_catalog.json) lo define como filtro, con `true` como valor por
defecto. Una respuesta de agotados por sí sola deja fuera productos con stock.
Avinari mantiene su comportamiento anterior en esta extracción; cambiar su
política de stock queda fuera de esta migración.

Las respuestas se convierten al formato Shopify anterior y pasan por los mismos
normalizadores de cada tienda. Se mantienen la selección de la primera variante
disponible, precio CLP, SKU o ID de variante, presentación, nombre, imagen, URL
y descripción. Las reglas que extraen concentración y emparejan productos no
cambian.

UCP no entrega `vendor` en las respuestas grabadas. Si tampoco declara marca,
se usa la lista conocida del emparejador junto con las marcas distintas que ya
guardan las demás tiendas. La consulta lee sólo `brand` de `scraped_products`,
excluye la tienda que se sincroniza y se conserva durante todo el recorrido;
la siguiente corrida vuelve a leerla. No consulta datos de usuarios.

El resolver compartido de `shopifyBrandResolver.js` normaliza tildes,
mayúsculas, guiones y entidades HTML con las funciones del emparejador. Prioriza
las coincidencias largas sobre las contenidas en ellas, por ejemplo Carolina
Herrera frente a Herrera. Una marca que encabeza el título tiene prioridad
sobre nombres de otras marcas que formen parte del perfume. Las marcas aprendidas
de la base deben aparecer como fabricante al inicio o tras «de»/«by»; encontrar
su nombre aislado dentro del nombre del perfume no basta. Se descartan las
referencias «inspirado en…» y los paquetes que separan marcas distintas con
`+`, `/` o `&`; estos signos dentro de una marca, del nombre o de los tamaños de
un estuche no provocan un descarte. CH, YSL y JPG se aceptan como palabras
completas sólo cuando no compiten con otra marca.

Si no hay una coincidencia clara, queda `null`: nunca se toma una colección
promocional ni una descripción como marca. Al Wataniah en Silk es un caso real
cubierto por prueba: la lista fija no lo reconoce, y se aprende cuando otra
tienda ya lo guarda. Un fallo al leer las marcas detiene la corrida para
conservar el catálogo anterior; no activa solicitudes al respaldo HTTP.

Si UCP falla antes de completar la primera página, se puede usar el método
anterior. Una vez elegido el respaldo, continúa con él hasta terminar el
recorrido. No se mezclan páginas de ambos métodos. Un fallo posterior, o agotar
el límite de HTTP 429, detiene la corrida para que el guardado conserve el
catálogo anterior. Se mantiene el guard de corridas parciales y del mínimo del
70 % en `catalogSyncJob.js`, además del tope configurado de reintentos y de
esperas de Shopify. Un `Retry-After` superior al tope hace fallar la solicitud;
no se adelanta el reintento ni se cambia de protocolo para esquivarlo.

## Verificación exclusivamente local

`backend/scripts/verify-shopify-ucp.js` fija la conexión a la base Docker en
`127.0.0.1:5439/fullfragance_local`, no carga archivos `.env`, desactiva avisos e
integraciones y no inicia un servidor HTTP. Graba sólo respuestas públicas de
catálogo fuera del repositorio y guarda el catálogo inicial para compararlo.

Con esa base ya encendida y preparada, desde la raíz:

```sh
node backend/scripts/verify-shopify-ucp.js alisha /tmp/fullfragance-ucp-recordings
```

Se ejecuta una vez por tienda, reemplazando `alisha` por `silk`, `elite` o
`leparis`. El directorio debe ser nuevo para una verificación independiente.
Si se interrumpe el proceso, reutilizar el directorio reanuda desde las
respuestas ya grabadas sin volver a descargarlas. También se puede validar una
corrección sólo contra las grabaciones:

```sh
node backend/scripts/verify-shopify-ucp.js alisha /tmp/fullfragance-ucp-recordings --replay-only
node backend/scripts/report-shopify-ucp.js /tmp/fullfragance-ucp-recordings/baseline-catalog.json /tmp/fullfragance-ucp-report.json
```

`--replay-only` rechaza cualquier solicitud que falte en las grabaciones. El
informe usa el agrupador real del catálogo para contar productos emparejados en
dos o más tiendas, y muestra productos sin marca antes y después. Si la base
inicial contiene datos inventados, esa comparación no demuestra equivalencia
con el catálogo de producción.

Las pruebas de `backend/test/shopifyUcpCatalog.test.js` usan respuestas públicas
grabadas de las cuatro tiendas, sin solicitudes reales. Cubren stock, selección
de variante, campos del normalizador anterior, alcance de la colección,
respaldo, interrupciones y el tope de HTTP 429. Las pruebas existentes de Avinari
siguen cubriendo sitemap, lotes, cursores y checkpoints.

El cambio necesita despliegue del backend en Render para entrar en producción.
Esta verificación no publica código ni modifica Render o la base de producción.

## Resultado inicial de 09cc06e, 29 de diciembre de 2026

| Tienda | Guardados antes | Guardados con UCP | Tiempo del recorrido | Sin marca antes → ahora | Emparejados antes → ahora |
| --- | ---: | ---: | ---: | ---: | ---: |
| Alisha | 75 | 2.330 | 429 s | 0 → 996 | 62 → 547 |
| Silk | 87 | 4.495 | 581 s | 0 → 1.149 | 66 → 1.258 |
| Elite | 56 | 1.419 | 915 s | 0 → 219 | 48 → 786 |
| Le Paris | 69 | 1.107 | 166 s | 0 → 376 | 58* → 269 |

«Emparejado» significa que el agrupador real del sitio coloca ese producto con
un producto de otra tienda. El antes considera las 14 tiendas guardadas en la
base local; el después considera las cuatro tiendas actualizadas y las otras
diez sin cambios. No se cambiaron las reglas del emparejador.

La proporción emparejada local pasó de 82,7 % a 23,5 % en Alisha; de 75,9 % a
28,0 % en Silk; de 85,7 % a 55,4 % en Elite; y de 84,1 % a 24,3 % en Le Paris.
Las marcas desconocidas quedan fuera del emparejamiento según la regla existente.
La referencia inicial era inventada y los nuevos productos son reales: estas
cifras no permiten medir una regresión frente al catálogo de producción.

*La referencia de Le Paris se reconstruyó con el seed determinista de 69
productos después de su primera sincronización; no quedó una copia original de
sus filas anteriores. Las filas iniciales de Alisha, Silk y Elite sí se guardaron
y se comprobaron contra ese mismo seed. El número anterior de 69 productos de Le
Paris se observó antes del cambio, y sus 58 emparejamientos son los del seed
reconstruido.*

Se recorrieron 3.318 URLs de Alisha, 4.646 de Silk, 7.429 de Elite y 1.107 de Le
Paris. UCP respondió HTTP 200 en las 28, 38, 60 y 10 búsquedas, respectivamente.
Se excluyeron productos fuera de la colección anterior: 988 en Alisha, 147 en
Silk y 6.010 en Elite. Silk tenía además cuatro SKU repetidos, que el guardado
deduplicó con su regla existente.

Hubo una interrupción inicial para corregir la validación demasiado estricta
de URLs ausentes en UCP. Alisha y Le Paris llegaron a intentar el respaldo y
recibieron un HTTP 429 cada una; se respetó la espera de 60 segundos. El recorrido
se reanudó usando las respuestas completas ya grabadas y sin repetir esas
solicitudes. Los tiempos de la tabla corresponden al recorrido reanudado,
incluyendo la lectura con pausa de esas grabaciones; no incluyen la interrupción
previa. La regla final de marcas se aplicó después sólo con grabaciones, sin
nuevas llamadas reales, y conservó las mismas cantidades de productos.

Validación final: backend 413 pruebas pasan y una está omitida; frontend 175
pruebas pasan; build del frontend correcto; sintaxis de los archivos nuevos
correcta. Lint sólo falla en el error previo permitido de
`frontend/src/features/admin/components/MonitoringSection.tsx:41`.

Rama: `BenjaminCantero/ucp-shopify`. El cambio se entrega mediante commit local,
sin push, PR ni despliegue. Render deberá desplegar el backend después de la
aprobación del dueño.

## Mejora de marcas posterior a 09cc06e

Se reprodujeron las mismas grabaciones, sin llamadas nuevas a las tiendas, en
la base Docker local de `127.0.0.1:5439`. Se conservaron los 2.330 productos de
Alisha, 4.495 de Silk, 1.419 de Elite y 1.107 de Le Paris. No cambiaron nombres,
SKU ni reglas de emparejamiento.

| Tienda | Sin marca antes | Sólo nueva resolución fija | Con marcas de otras tiendas | Emparejados antes | Sólo resolución fija | Con base local |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Alisha | 996 | 966 | 743 | 547 | 561 | 601 |
| Silk | 1.149 | 1.036 | 753 | 1.258 | 1.304 | 1.408 |
| Elite | 219 | 160 | 107 | 786 | 818 | 845 |
| Le Paris | 376 | 345 | 139 | 269 | 282 | 322 |

La lista fija contiene las mismas marcas del emparejador, sin ampliar esa
tabla. La normalización de sus nombres canónicos, alias y selección más precisa
recuperó 30 marcas en Alisha, 113 en Silk, 59 en Elite y 31 en Le Paris:
233 productos en total. También corrigió 70 asignaciones previas, como Zimaya
Grandeur, que antes se clasificaba como Grandeur, y Rayhaan Lion, que se
clasificaba como Jean Paul Gaultier por su referencia de inspiración.

Las marcas guardadas en la base local aportaron otras 223, 283, 53 y 206
asignaciones, respectivamente: 765 en total. Entre ellas aparecen Al Wataniah,
Abercrombie & Fitch, Chanel y Mancera. El resultado final tiene 998 productos
sin marca menos y 316 productos emparejados más. El aporte de la resolución fija
al emparejamiento es 105 productos; el aporte adicional de las marcas locales,
211. Los catálogos de las otras diez tiendas se mantuvieron fijos en la
comparación para aislar el cambio de estas cuatro.

La base local es de pruebas y contiene datos inventados; estas cifras no
demuestran una mejora de producción. En producción la consulta usará las marcas
que realmente estén guardadas para las demás tiendas. El aporte de 765
asignaciones corresponde a la lista local disponible durante esta prueba;
no se puede prometer la misma cifra en producción sin consultar esa base, que
se mantuvo fuera de alcance.

`backend/scripts/compare-shopify-brands.js` reproduce esta comparación con una
copia inicial del catálogo público y la base local ya actualizada; su red está
desactivada. Usa el agrupador real, verifica que no cambien SKU y nombres, y
separa el aporte de la resolución fija del aporte de la base. Ejemplo:

```sh
node backend/scripts/compare-shopify-brands.js /tmp/fullfragance-brand-before.json /tmp/fullfragance-brand-comparison.json
```

Las pruebas agregadas usan trece títulos reales grabados de las cuatro tiendas,
incluidos fabricantes cuyo nombre se confunde con el del perfume, referencias de
inspiración, marcas contenidas en otras marcas y estuches con varios tamaños.
También verifican normalización, siglas ambiguas, consulta de sólo lectura,
exclusión de la propia tienda y una lectura cacheada por corrida. La revisión de
OpenCode sobre 09cc06e no se interrumpió.

Validación de esta mejora: backend 435 pruebas pasan, una omitida y ninguna
fallida; frontend 175 pasan; build correcto. Lint mantiene únicamente el error
previo permitido en `MonitoringSection.tsx:41`. El guardado protegido y el tope
de HTTP 429 permanecen sin cambios.

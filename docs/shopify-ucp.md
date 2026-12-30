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
se usa únicamente `inferBrandFromName(title)`, la lista conocida del emparejador.
Si no reconoce la marca, queda `null`: nunca se toma una colección promocional
ni una descripción como marca. Al Wataniah en Silk es un caso real cubierto por
prueba; hoy esa marca no está en la lista conocida y queda sin marca.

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

## Resultado local del 29 de diciembre de 2026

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

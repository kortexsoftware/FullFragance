La imagen en mosaico era un fallo de captura/composición al alternar el viewport de móvil a escritorio en el navegador integrado de Orca. No se encontró un fallo de ISR, CSS, layout ni hidratación de la ficha. No se cambió código de la aplicación para resolverlo.

El PNG anterior `after-perfume-1440.png` sí estaba corrupto: repetía franjas de aproximadamente 488 píxeles, incluso la cabecera, y cortaba la foto. Esa medida coincide aproximadamente con la superficie móvil anterior ampliada por el zoom del navegador. El mecanismo interno exacto de reutilización de la superficie de captura no se inspeccionó; el artefacto queda aislado a la captura porque, sin cambiar código, una captura estable de la misma página muestra el contenido completo y el DOM sólo contiene un main y un h1.

También se detectó un problema de medida en la evidencia anterior: al pedir 1440×1000 a la CLI, esa pestaña con zoom de escritorio devolvía `innerWidth=1800`, `innerHeight=1250`, `devicePixelRatio≈0.8`, y el PNG medía 1800×1250. Por ello, el nombre anterior y el texto del informe original no bastaban para afirmar un viewport CSS de 1440. La nueva captura de escritorio verifica 1440×1000 tanto en el DOM como en la cabecera PNG; se compensó el zoom desde el viewport de Orca, sin cambiar CSS. En móvil se usó emulación móvil y se verificaron 390×1200 reales; la altura adicional permite mostrar precio y primeras tiendas en una sola imagen.

Las dos capturas nuevas usan la misma ficha del before: Yara de Lattafa, `/perfumes/falabella-80060231`. Se fijaron dos pestañas independientes, una por tamaño, se cargó la página después de establecer su viewport y se esperó al buscador hidratado. Se comprobó el PNG final con una inspección visual después de copiarlo, evitando el último recapturado automático que había reemplazado una imagen correcta por otra en mosaico.

Pruebas de render:

- Producción local, puerto 3102: HTTP 200, `x-nextjs-cache: HIT`, `Cache-Control: s-maxage=120, stale-while-revalidate=31535880`. Tras reiniciar el servidor contra el build vigente, el buscador se hidrata y la ficha contiene una sola columna de producto y una lista de tiendas, sin mosaico. Ese servidor se había dejado ejecutando mientras se reconstruía `.next`; se reinició para eliminar referencias antiguas a chunks durante la comprobación. No se requirió un cambio de la aplicación.
- Las capturas finales usan el servidor de desarrollo del puerto 3101 con el proxy local, igual que las capturas before; así las consultas públicas del navegador no quedan bloqueadas por el CORS del backend de producción. La prueba del ISR se hizo por separado contra el servidor de producción.
- En ambos tamaños: título Yara, un solo main y h1, buscador hidratado y visible, precio visible `$23.310`, sección `Precios en 11 tiendas` visible y primeras filas de tiendas visibles. NichoBot permanece visible en el lado izquierdo: x≈24 en escritorio y x=16 en móvil. No hay desbordamiento horizontal de la ficha.
- Medidas, cajas de los elementos y filas de tiendas: [perfume-render-checks.json](/home/beeinx/orca/workspaces/FullFragance/optimizar-frontend/frontend/verification/perfume-render-checks.json).
- No se repitieron pruebas, lint ni build porque este seguimiento sólo cambia capturas y documentación; el código del commit anterior permanece intacto.

Capturas nuevas, inspeccionadas después de guardarlas:

- [Escritorio, 1440×1000](/home/beeinx/orca/workspaces/FullFragance/optimizar-frontend/frontend/verification/after-perfume-1440.png).
- [Móvil, 390×1200](/home/beeinx/orca/workspaces/FullFragance/optimizar-frontend/frontend/verification/after-perfume-390.png).

Los before originales no se modificaron. Este seguimiento reemplaza la evidencia defectuosa de la ficha y corrige la afirmación de sus medidas en el informe inicial. Commit local, sin push ni PR; el hash del nuevo commit se entrega al coordinador.

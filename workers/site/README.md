# empty-sunset-29f9 (sitio estático de lunivosv.com)

`src/index.js` es el Worker publicado (con el tema de Año Nuevo 2027) más `src/overlay.mjs`, que permite
mostrar una versión guardada en KV (`lunivo-web`) sin volver a publicar el Worker. Si KV falla o no hay
versión activa, se entregan los archivos subidos con el Worker, como antes.

## Cambios pedidos desde Telegram

1. `/cambio …` en el bot guarda la solicitud (`change:<id>`) e inicia la tarea «Cambios de la web por
   Telegram» de Claude Code, a la que solo le envía el número.
2. La sesión usa `scripts/web-change.py` (copiar, revisar, vista previa, avisar) y
   `scripts/check-web-preview.cjs` (prueba en celular y computadora, claro y oscuro).
3. La vista previa vive en `workers/preview`; recorre el mismo camino que la web real.
4. Solo el botón «Publicar» cambia `active`. «Deshacer» vuelve a la versión anterior.

No se pueden cambiar por esta vía: administración, precios, inventario, fotos de equipos, páginas
`/modelos/` ni los Workers. Para volver a mano a los archivos del Worker: escribir `none` en las claves
`active` y `current` de KV.

Pruebas: `node --test workers/site/site.test.mjs workers/telegram/*.test.mjs` y
`python3 -m unittest tests/test_web_change.py`.

## Copia de lo publicado

`published/` guarda los archivos de la última versión publicada desde una sesión de trabajo (2026-12-29:
filtro de presupuesto y una tarjeta por proveedor, versión `818f7cf7d9e5e49d71c5d8d82a240876`). Es solo un respaldo: la web lee los
de KV. Para volver a la versión anterior al filtro, pon `active` y `current` en `none`.

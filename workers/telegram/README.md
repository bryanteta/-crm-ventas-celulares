# lunivo-telegram (Cloudflare Worker)

Bot privado de Telegram para consultar el inventario de la web y cambiar precio, estado
(apartado, oculto) y comentario público de un equipo.

- Lee y escribe con la misma API que el panel (`/admin/*` de `lunivo-inventory` y `/admin-api/listing`
  de `lunivo-share`), así que valen sus validaciones, controles de conflicto y respaldos.
- Los precios piden confirmación. No cambia cantidades ni el inventario del proveedor, y no tiene
  acceso al CRM (Firestore).
- Fotos: se reciben como foto de Telegram (no como archivo, para no publicar la ubicación), se guardan
  en KV como `photo:<hash>.jpg`, se sirven en `/telegram/foto/<hash>.jpg` y se agregan al equipo igual
  que las del panel (hasta ocho). Borrar esas claves de KV rompe las fotos publicadas.
- Menú fijo bajo el chat (Nuevos, Buscar, Apartados, Resumen). Llega con `/start`, `/ayuda` y el resumen
  de cada mañana.
- Novedades: cada persona las recibe una sola vez, con el menú, en su siguiente mensaje (`news` en KV y
  `newsVersion` en el código).
- Las búsquedas y «Nuevos» muestran fotos; si la búsqueda encuentra un solo equipo, lo abre directamente.
- Al abrir un equipo se ve su tarjeta de Lunivo (la de `/equipo/…`). «Texto para el cliente»
  (`src/sales.mjs`) prepara un mensaje con precio, cuotas de `payment-plans.json`, garantía y enlace, sin
  proveedor ni datos internos. No se ofrece si el equipo está apartado u oculto.
- Avisos (cada persona elige los suyos con `/avisos`, clave `prefs`):
  - Equipos nuevos, con su proveedor (excepto para «Solo consultar»): cada 30 minutos, de 8:10 a. m. a 8:40 p. m. de El Salvador. Avisa una vez por equipo
    visible, según la fecha de llegada que usa «Agregados recientemente» (`arrived` en KV).
  - Resumen de buenos días (`src/daily.mjs`): en la primera revisión desde las 8:00 a. m. Compara con el
    inventario del resumen anterior (`morning` en KV): qué entró, qué ya no está, apartados y lo que lleva
    más de 30 días. «Ya no están» no significa vendido por Lunivo: el proveedor dejó de listarlos.
  - Equipos sin foto: mismo horario, una vez por equipo (`alerted`).
  - Caída de la web: cada 5 minutos, día y noche. Abre la portada, `catalog.js` e `inventory.json` por la
    dirección pública. Avisa tras tres fallos seguidos y otra vez cuando vuelve (`web-down`; la última
    revisión, cada hora, en `web-check`). El bot también vive en Cloudflare: si falla Cloudflare entero, no
    puede avisar. `/web` hace la revisión en el momento.
- Solo responde en chats privados a personas autorizadas, con tres niveles (`src/people.mjs`):
  - Dueño (`allowed`): todo.
  - Administrar equipos (`people`): consulta y cambia equipos; no pide cambios de diseño ni invita.
  - Solo consultar (`people`): no cambia nada ni ve equipos ocultos, proveedor o precio automático.
  - El dueño invita con `/invitar` (enlace de un solo uso, 7 días, `invite:<sha256 del código>`) y quita
    accesos con `/accesos`. Los permisos se comprueban en cada mensaje y botón.
- Telegram firma cada aviso con un secreto derivado de la clave del bot; lo demás se rechaza.

## Claves (Cloudflare → Workers → lunivo-telegram → Settings → Variables and Secrets, tipo Secret)

- `TELEGRAM_BOT_TOKEN`: la que entrega @BotFather.
- `CATALOG_ADMIN_TOKEN`: la misma clave que abre el panel de administración.

- `CLAUDE_FIRE_TOKEN`: la que entrega el activador API de la tarea «Cambios de la web por Telegram» en
  claude.ai/code/routines. Solo sirve para iniciar esa tarea. Ver `workers/site/README.md`.

Después de guardarlas o cambiarlas, abrir una vez `https://lunivosv.com/telegram/activar`.
Para apagar el bot, borrar `TELEGRAM_BOT_TOKEN` o revocarla en @BotFather.

Pruebas: `node --test workers/telegram/*.test.mjs`. Publicar: `npx wrangler@4.160.1 deploy` en esta carpeta.

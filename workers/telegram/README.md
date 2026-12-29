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
- Avisos: cada 30 minutos, de 8:10 a. m. a 8:40 p. m. de El Salvador, avisa una vez por cada equipo
  visible sin foto (`alerted` en KV). `/avisos` los silencia o activa (`alerts-off`).
- Solo responde en chats privados a las personas autorizadas (KV `lunivo-telegram`, clave `allowed`).
  Una persona se autoriza con un código de un solo uso: se guarda `invite:<sha256 del código>` y la
  persona abre `https://t.me/<bot>?start=<código>`.
- Telegram firma cada aviso con un secreto derivado de la clave del bot; lo demás se rechaza.

## Claves (Cloudflare → Workers → lunivo-telegram → Settings → Variables and Secrets, tipo Secret)

- `TELEGRAM_BOT_TOKEN`: la que entrega @BotFather.
- `CATALOG_ADMIN_TOKEN`: la misma clave que abre el panel de administración.

- `CLAUDE_FIRE_TOKEN`: la que entrega el activador API de la tarea «Cambios de la web por Telegram» en
  claude.ai/code/routines. Solo sirve para iniciar esa tarea. Ver `workers/site/README.md`.

Después de guardarlas o cambiarlas, abrir una vez `https://lunivosv.com/telegram/activar`.
Para apagar el bot, borrar `TELEGRAM_BOT_TOKEN` o revocarla en @BotFather.

Pruebas: `node --test workers/telegram/*.test.mjs`. Publicar: `npx wrangler@4.160.1 deploy` en esta carpeta.

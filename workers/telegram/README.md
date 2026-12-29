# lunivo-telegram (Cloudflare Worker)

Bot privado de Telegram para consultar el inventario de la web y cambiar precio, estado
(apartado, oculto) y comentario público de un equipo.

- Lee y escribe con la misma API que el panel (`/admin/*` de `lunivo-inventory` y `/admin-api/listing`
  de `lunivo-share`), así que valen sus validaciones, controles de conflicto y respaldos.
- Los precios piden confirmación. No cambia cantidades, fotos ni el inventario del proveedor, y no
  tiene acceso al CRM (Firestore).
- Solo responde en chats privados a las personas autorizadas (KV `lunivo-telegram`, clave `allowed`).
  Una persona se autoriza con un código de un solo uso: se guarda `invite:<sha256 del código>` y la
  persona abre `https://t.me/<bot>?start=<código>`.
- Telegram firma cada aviso con un secreto derivado de la clave del bot; lo demás se rechaza.

## Claves (Cloudflare → Workers → lunivo-telegram → Settings → Variables and Secrets, tipo Secret)

- `TELEGRAM_BOT_TOKEN`: la que entrega @BotFather.
- `CATALOG_ADMIN_TOKEN`: la misma clave que abre el panel de administración.

Después de guardarlas o cambiarlas, abrir una vez `https://lunivosv.com/telegram/activar`.
Para apagar el bot, borrar `TELEGRAM_BOT_TOKEN` o revocarla en @BotFather.

Pruebas: `node --test workers/telegram/bot.test.mjs`. Publicar: `npx wrangler@4.160.1 deploy` en esta carpeta.

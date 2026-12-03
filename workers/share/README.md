# lunivo-share (Cloudflare Worker)

Builds the share pages (`/equipo/<id>/`) and `share-pages.json` on each request from the
live inventory (`lunivo-inventory`) plus the saved price edits, so a shared link always
shows the current price. It also adds `&precio=` to links from `catalog.js` so WhatsApp
fetches a fresh preview after a price change.

Deployed as script `lunivo-share`, bindings: `ASSETS` → service `empty-sunset-29f9`
(the site), `INVENTORY` → service `lunivo-inventory`. Zone routes on lunivosv.com and
www.lunivosv.com: `/equipo/*`, `/share-pages.json*`, `/catalog.js*`, `/inventory.json*`,
`/customizations.json*`.

Backup: KV namespace `lunivo-respaldo` (binding `BACKUP`). A cron every 30 minutes copies the
live inventory and price edits there; the site's fallback files are served from it.

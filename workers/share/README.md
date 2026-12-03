# lunivo-share (Cloudflare Worker)

Builds the share pages (`/equipo/<id>/`) and `share-pages.json` on each request from the
live inventory (`lunivo-inventory`) plus the saved price edits, so a shared link always
shows the current price. It also adds `&precio=` to links from `catalog.js` so WhatsApp
fetches a fresh preview after a price change.

Deployed as script `lunivo-share`, bindings: `ASSETS` → service `empty-sunset-29f9`
(the site), `INVENTORY` → service `lunivo-inventory`. Zone routes on lunivosv.com and
www.lunivosv.com: `/equipo/*`, `/share-pages.json*`, `/catalog.js*`.

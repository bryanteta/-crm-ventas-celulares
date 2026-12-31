# lunivo-share (Cloudflare Worker)

Runs in front of the static site (`empty-sunset-29f9`) on lunivosv.com and www.lunivosv.com
for the routes listed in `wrangler.jsonc`. Everything else is served by the static site.

What it does:

- **Share pages** `/equipo/<name>/` (for example `/equipo/iphone-15-pro-256gb-azul-730usd/`),
  built on each request from the live inventory (`lunivo-inventory`), the saved price edits
  and the listing below, so a preview always shows the current price. The price is part of
  the link, so WhatsApp fetches a new preview after a price change. Words such as the
  battery are added only when two different devices would get the same name, and defects
  never go in the link. Older links (`/equipo/<20-hex-id>/`, or a name with an old price)
  still open the closest available device. `share-pages.json` lists the link of every device.
- **Preview images** `/og/<photo>.jpg?v=N`: 1200×630 images (photo, model, color, Lunivo brand)
  stored in KV as `og:<photo>`, one per catalog photo, plus `og:lunivo` for devices without a
  photo. They are made ahead of time with `og/make.cjs` (Playwright) because the free plan
  cannot render images on request. After making them again, upload them to KV and raise
  `cardVersion` in `src/index.mjs`.
  Devices whose photos were chosen in the admin get a card named `c-<16 hex of sha256(first
  photo URL)>`, made with `og/make-custom.cjs`; until one exists, their first photo is used.
  `scripts/publish-share-cards.cjs` finds every visible device without a card, makes the missing
  ones and, with `--apply`, uploads them. Run it after adding photos.
- **Listing** (KV key `listing`): devices marked *Apartado* or *Oculto* and a public comment,
  edited from the admin. Public copy at `/listing.json`. Kept apart from the price edits
  because the installed Android app reads those with a strict format.
- **Admin** `/admin` (files in `src/admin/`): prices, photos, status and comments. The admin
  key is checked by `lunivo-inventory` (`/admin/session`), which also limits failed attempts;
  listing changes go through `/admin-api/listing`.
- **Catalog changes** (`/catalog.js`, `/styles.css`): adds the listing (hidden devices, the
  *Apartado* tag, comments in cards, details and WhatsApp), the readable share links, and
  "Consultar stock" only for devices whose provider stopped answering (`sourceCheckedAt`
  from `lunivo-inventory`). Each change applies only if the uploaded file still matches.
- **Warranty strip** (`/`, `/index.html`, plus `/styles.css` and `/catalog.js`): adds the
  warranty and gift notice above the header until the static site carries it. Routes do not
  match URLs with a query (`?equipo=`, `?utm_…`), so catalog.js adds it there too.
- **Backup** (KV namespace `lunivo-respaldo`, binding `BACKUP`): every 30 minutes the live
  inventory and price edits are copied to KV; `/inventory.json` and `/customizations.json`
  are served from there when the inventory service fails.

Deploy: `npx wrangler@4.160.1 deploy` from this folder with a Cloudflare API token
(Workers Scripts and Workers Routes edit, Workers KV edit).

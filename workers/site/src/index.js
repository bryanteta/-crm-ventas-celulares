import { fileName, savedFile } from "./overlay.mjs";
import nyIndex from "./ny-index.txt";
import nyTheme from "./ny-theme.txt";
import nyStyles from "./ny-styles.txt";
import nyFont from "./ny-font.bin";
// Tema de Ano Nuevo 2027. Para retirarlo, volver a activar la version 70ba9c97 de este Worker.
var nyFiles = {
  "/": [nyIndex, "text/html; charset=utf-8", "public, max-age=0, must-revalidate"],
  "/theme.js": [nyTheme, "text/javascript; charset=utf-8", "public, max-age=0, must-revalidate"],
  "/new-year.css": [nyStyles, "text/css; charset=utf-8", "public, max-age=86400"],
  "/assets/fonts/great-vibes.woff2": [nyFont, "font/woff2", "public, max-age=604800"]
};
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/customization-core.cjs
var require_customization_core = __commonJS({
  "src/customization-core.cjs"(exports, module) {
    (function(root, factory) {
      const api = factory();
      if (typeof module === "object" && module.exports) module.exports = api;
      else root.LunivoCatalogCustomizations = api;
    })(typeof globalThis !== "undefined" ? globalThis : exports, function() {
      "use strict";
      function specification(p) {
        return JSON.stringify([p.manufacturer, p.model, p.capacity, p.color, p.condition, p.grade, p.battery, p.cycles ?? null, p.sim || "Por confirmar", p.box ?? null, p.ram || "", [...p.observations || []].sort()]);
      }
      __name(specification, "specification");
      function identity(p) {
        return JSON.stringify([...JSON.parse(specification(p)), [...p.sourceInitials || []].sort()]);
      }
      __name(identity, "identity");
      async function key(p) {
        const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity(p)));
        return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
      }
      __name(key, "key");
      function imageUrl(value) {
        if (typeof value !== "string" || value.length > 2048 || /[\u0000-\u0020]/.test(value)) return false;
        try {
          const u = new URL(value), host = u.hostname.toLowerCase();
          return u.protocol === "https:" && !u.username && !u.password && !u.hash && !/^localhost$|\.localhost$|\.local$|\.internal$|^\[|^\d+(?:\.\d+){0,3}$/.test(host);
        } catch {
          return false;
        }
      }
      __name(imageUrl, "imageUrl");
      function patch(value) {
        if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((k) => !["priceCents", "images"].includes(k))) throw Error("Edici\xF3n inv\xE1lida.");
        const priceCents = value.priceCents ?? null;
        if (priceCents !== null && (!Number.isSafeInteger(priceCents) || priceCents < 100 || priceCents > 1e7)) throw Error("El precio debe estar entre $1.00 y $100,000.00.");
        if (!Array.isArray(value.images) || value.images.length > 8) throw Error("Puedes guardar hasta ocho im\xE1genes.");
        const seen = /* @__PURE__ */ new Set(), images = value.images.map((art, i) => {
          if (!art || Object.keys(art).some((k) => !["url", "width", "height", "label"].includes(k)) || !imageUrl(art.url) || !Number.isSafeInteger(art.width) || !Number.isSafeInteger(art.height) || art.width < 100 || art.height < 100 || art.width > 2e4 || art.height > 2e4 || seen.has(art.url)) throw Error("Revisa los enlaces y las dimensiones de las im\xE1genes.");
          if (art.label !== void 0 && (typeof art.label !== "string" || art.label.length > 60)) throw Error("Nombre de imagen inv\xE1lido.");
          seen.add(art.url);
          return { url: art.url, width: art.width, height: art.height, label: art.label?.trim() || "Vista " + (i + 1) };
        });
        return { priceCents, images };
      }
      __name(patch, "patch");
      function state(value) {
        if (value?.version !== 1 || !Number.isSafeInteger(value.revision) || value.revision < 0 || !value.overrides || typeof value.overrides !== "object" || Array.isArray(value.overrides) || Object.keys(value.overrides).length > 1e3 || value.updatedAt !== null && !Number.isFinite(Date.parse(value.updatedAt))) throw Error("Configuraci\xF3n del cat\xE1logo inv\xE1lida.");
        const overrides = {};
        for (const [id, edit] of Object.entries(value.overrides)) {
          if (!/^[a-f0-9]{32}$/.test(id)) throw Error("Dispositivo de edici\xF3n inv\xE1lido.");
          overrides[id] = patch(edit);
        }
        return { version: 1, revision: value.revision, updatedAt: value.updatedAt, overrides };
      }
      __name(state, "state");
      function empty() {
        return { version: 1, revision: 0, updatedAt: null, overrides: {} };
      }
      __name(empty, "empty");
      function apply(p, edit) {
        const price = p.automaticPriceCents ?? p.priceCents;
        const result = { ...p, priceCents: edit?.priceCents ?? price, automaticPriceCents: price };
        delete result.customImages;
        if (edit?.images?.length) result.customImages = edit.images.map((a) => ({ ...a }));
        return result;
      }
      __name(apply, "apply");
      function chooseSnapshot(previous, published, live) {
        if (live) return { state: state(live), liveSeen: true };
        if (previous?.liveSeen) return previous;
        const current = previous?.state || empty();
        return { state: published && published.revision >= current.revision ? state(published) : current, liveSeen: false };
      }
      __name(chooseSnapshot, "chooseSnapshot");
      const providerNames = Object.freeze({ T: "TecnoShop", S: "Split", J: "Javier" });
      function context(p) {
        const result = {};
        for (const field of ["manufacturer", "model", "capacity", "color", "condition", "grade", "battery", "cycles", "sim", "box", "ram", "observations", "sourceInitials"]) if (p[field] !== void 0) result[field] = p[field];
        return JSON.parse(JSON.stringify(result));
      }
      __name(context, "context");
      function priceRanges(rows) {
        const ranges = /* @__PURE__ */ new Map();
        for (const row of rows) {
          const price = row.product.priceCents, range = ranges.get(row.key);
          if (range) {
            range.min = Math.min(range.min, price);
            range.max = Math.max(range.max, price);
          } else ranges.set(row.key, { min: price, max: price });
        }
        return ranges;
      }
      __name(priceRanges, "priceRanges");
      function backup(value) {
        if (value?.format === "lunivo-catalog-backup") {
          if (value.version !== 1 || Object.keys(value).some((k) => !["format", "version", "exportedAt", "customizations", "adminMetadata"].includes(k))) throw Error("Respaldo inv\xE1lido.");
          const metadata = value.adminMetadata || {};
          if (typeof metadata !== "object" || Array.isArray(metadata) || Object.keys(metadata).length > 1e3) throw Error("Contexto de respaldo inv\xE1lido.");
          return { customizations: state(value.customizations), adminMetadata: metadata };
        }
        return { customizations: state(value), adminMetadata: {} };
      }
      __name(backup, "backup");
      function importImpact(current, incoming, currentMetadata = {}, incomingMetadata = {}) {
        const result = { total: 0, added: 0, overwritten: 0, newer: 0, unknownDates: 0 };
        for (const key2 of Object.keys(incoming.overrides)) {
          result.total++;
          if (!Object.hasOwn(current.overrides, key2)) {
            result.added++;
            continue;
          }
          result.overwritten++;
          const old = currentMetadata[key2]?.savedAt, next = incomingMetadata[key2]?.savedAt;
          const before = typeof old === "string" ? Date.parse(old) : NaN, after = typeof next === "string" ? Date.parse(next) : NaN;
          if (!Number.isFinite(before) || !Number.isFinite(after)) result.unknownDates++;
          else if (before > after) result.newer++;
        }
        return result;
      }
      __name(importImpact, "importImpact");
      return { specification, identity, key, imageUrl, patch, state, empty, apply, chooseSnapshot, providerNames, context, priceRanges, backup, importImpact };
    });
  }
});

// src/index.mjs
var import_customization_core = __toESM(require_customization_core(), 1);
var origin = "https://lunivosv.com";
var escape = /* @__PURE__ */ __name((value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]), "escape");
var money = /* @__PURE__ */ __name((cents) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100), "money");
var hex = /* @__PURE__ */ __name(async (text, length) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, length), "hex");
var signature = /* @__PURE__ */ __name((p) => hex(import_customization_core.default.specification(p), 24), "signature");
async function json(env, source, path) {
  try {
    const response = source === "live" ? await env.INVENTORY.fetch(new Request("https://lunivo-inventory" + path, { headers: { accept: "application/json" } })) : await env.ASSETS.fetch(new Request(origin + path));
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
__name(json, "json");
async function catalog(env) {
  const [liveInventory, liveEdits, savedInventory, savedEdits] = await Promise.all([
    env.INVENTORY ? json(env, "live", "/inventory.json") : null,
    env.INVENTORY ? json(env, "live", "/customizations.json") : null,
    json(env, "saved", "/inventory.json"),
    json(env, "saved", "/customizations.json")
  ]);
  const inventory = liveInventory?.products ? liveInventory : savedInventory;
  if (!inventory?.products) return null;
  let edits = import_customization_core.default.empty();
  try {
    edits = import_customization_core.default.chooseSnapshot(null, savedEdits, liveEdits).state;
  } catch {
  }
  const keys = await Promise.all(inventory.products.map((p) => import_customization_core.default.key(p)));
  return inventory.products.map((p, i) => import_customization_core.default.apply(p, edits.overrides[keys[i]]));
}
__name(catalog, "catalog");
async function sharePage(env, id) {
  const products = await catalog(env);
  const p = products?.find((item) => item.id === id && item.available !== false);
  if (!p) return null;
  const images = (await json(env, "saved", "/product-images.json"))?.products || {};
  const route = "/equipo/" + p.id + "/", url = origin + route, sig = await signature(p);
  const title = `${p.model} ${p.capacity} \xB7 ${money(p.priceCents)} \xB7 LUNIVO`;
  const description = [p.condition, p.color, p.grade ? "Categor\xEDa " + p.grade : "", p.manufacturer === "Samsung" ? "Bater\xEDa en excelentes condiciones" : p.battery ? "Bater\xEDa " + p.battery : "", ...p.observations || []].filter(Boolean).join(" \xB7 ") + ". Precio promocional al contado. Consulta disponibilidad y condiciones de compra.";
  const picture = images[p.model + "|" + p.color];
  const exact = picture && /^assets\/products\/[a-z0-9-]+\.(?:png|jpg|webp)$/.test(picture.path);
  const image = p.customImages?.[0]?.url || origin + "/" + (exact ? picture.path : "assets/logo.png");
  const target = "/?" + new URLSearchParams({ equipo: p.id, version: sig });
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title><meta name="description" content="${escape(description)}"><link rel="canonical" href="${escape(url)}">
<meta property="og:type" content="product"><meta property="og:site_name" content="Lunivo"><meta property="og:locale" content="es_SV"><meta property="og:url" content="${escape(url)}">
<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}">
<meta property="og:image" content="${escape(image)}"><meta property="og:image:secure_url" content="${escape(image)}"><meta property="og:image:alt" content="${escape(exact ? p.model + " " + p.color + " \xB7 imagen de referencia" : "Lunivo \xB7 foto de este color pendiente")}">
${exact ? `<meta property="og:image:width" content="${Number(picture.width)}"><meta property="og:image:height" content="${Number(picture.height)}">` : ""}
<meta property="product:price:amount" content="${(p.priceCents / 100).toFixed(2)}"><meta property="product:price:currency" content="USD">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escape(title)}"><meta name="twitter:description" content="${escape(description)}"><meta name="twitter:image" content="${escape(image)}">
<script>location.replace(${JSON.stringify(target)});<\/script></head>
<body><main><h1>${escape(title)}</h1><img referrerpolicy="no-referrer" src="${escape(image)}" alt="${escape(p.model + " \xB7 " + p.color)}" width="400" style="max-width:100%;height:auto"><p>${escape(description)}</p><a href="${escape(target)}">Ver este dispositivo en Lunivo</a></main></body></html>
`;
}
__name(sharePage, "sharePage");
async function shareManifest(env) {
  const products = await catalog(env);
  if (!products) return env.ASSETS.fetch(new Request(origin + "/share-pages.json"));
  const manifest = { version: 1, products: {} };
  for (const p of products) if (/^[a-f0-9]{20}$/.test(p.id)) manifest.products[p.id] = { path: "/equipo/" + p.id + "/", signature: await signature(p) };
  return new Response(JSON.stringify(manifest), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" } });
}
__name(shareManifest, "shareManifest");
var shareLine = "if(preview&&preview.path==='/equipo/'+device.id+'/'){url.pathname=preview.path;url.searchParams.delete('equipo');}";
async function catalogScript(request, env) {
  const response = await env.ASSETS.fetch(request);
  if (!response.ok || request.method !== "GET") return response;
  const code = await response.text();
  const patched = code.includes(shareLine) ? code.replace(shareLine, shareLine + "url.searchParams.set('precio',String(device.priceCents));") : code;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("etag");
  headers.set("cache-control", "public, max-age=0, must-revalidate");
  return new Response(patched, { status: response.status, headers });
}
__name(catalogScript, "catalogScript");
var index_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" || request.method === "HEAD") {
      const name = fileName(url.pathname);
      if (name) {
        const saved = await savedFile(request, env, name);
        if (saved) return saved;
      }
      const ny = Object.hasOwn(nyFiles, url.pathname) ? nyFiles[url.pathname] : null;
      if (ny) return new Response(request.method === "HEAD" ? null : ny[0], { headers: { "content-type": ny[1], "cache-control": ny[2], "x-content-type-options": "nosniff" } });
      // These files used to skip this Worker, so they must stay exactly as uploaded.
      if (name) return env.ASSETS.fetch(request);
      const share = url.pathname.match(/^\/equipo\/([a-f0-9]{20})\/?$/);
      if (share) {
        const html = await sharePage(env, share[1]).catch(() => null);
        if (html) return new Response(request.method === "HEAD" ? null : html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60", "x-content-type-options": "nosniff" } });
        const params = new URLSearchParams(url.search);
        params.set("equipo", share[1]);
        return Response.redirect(url.origin + "/?" + params, 302);
      }
      if (url.pathname === "/share-pages.json") return shareManifest(env);
      if (url.pathname === "/catalog.js") return catalogScript(request, env);
    }
    return env.ASSETS.fetch(request);
  }
};
export {
  index_default as default
};
//# sourceMappingURL=index.js.map

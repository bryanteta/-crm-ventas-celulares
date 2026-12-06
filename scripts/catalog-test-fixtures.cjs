'use strict';
// Public UI regressions exercise the automatic catalog. Admin edits are tested
// separately against the real Worker so a live shop edit cannot change fixtures.
const installed=new WeakSet();
async function withoutCustomizations(page){if(installed.has(page))return;installed.add(page);await page.route('**/customizations.json',r=>r.fulfill({json:{version:1,revision:0,updatedAt:null,overrides:{}}}));}
// Frozen copy of catalogo/inventory.json (2026-12-06). The live file is rewritten every
// refresh, so scripts that assert counts, filters and hero picks read this copy instead.
// Dates move with the clock: updatedAt becomes "now" and every addedAt keeps its distance
// to it, so the list is never shown as stale and "recent" devices stay the same.
const FIXTURE=require('node:path').join(__dirname,'..','tests','fixtures','catalog-inventory.json');
function frozenInventory(now=Date.now()){const data=JSON.parse(require('node:fs').readFileSync(FIXTURE,'utf8')),shift=now-Date.parse(data.updatedAt),move=v=>new Date(Date.parse(v)+shift).toISOString();return{...data,updatedAt:move(data.updatedAt),products:data.products.map(p=>p.addedAt?{...p,addedAt:move(p.addedAt)}:p)};}
async function withFrozenInventory(page,data=frozenInventory()){await withoutCustomizations(page);await page.route('**/inventory-source.json',r=>r.fulfill({json:{version:1,endpoint:''}}));await page.route('**/inventory.json',r=>r.fulfill({json:data}));return data;}
module.exports={withoutCustomizations,frozenInventory,withFrozenInventory};

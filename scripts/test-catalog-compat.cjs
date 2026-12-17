'use strict';
// Older phones (iOS before 16 has no AbortSignal.timeout, before 15.4 no Object.hasOwn)
// and plain http (no crypto.subtle) must still load the catalog, with the same
// device keys as a current browser so saved prices still apply.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const {withFrozenInventory}=require('./catalog-test-fixtures.cjs');
const base=process.env.CATALOG_TEST_URL||'http://127.0.0.1:8000/catalogo/';
const strip=()=>{Object.defineProperty(crypto,'subtle',{value:undefined,configurable:true});delete AbortSignal.timeout;delete Object.hasOwn;};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const seen={};
  for(const mode of ['current','old']){
   const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   if(mode==='old')await page.addInitScript(strip);
   const data=await withFrozenInventory(page);await page.goto(base);await page.locator('.card').first().waitFor({timeout:20000});
   seen[mode]=await page.evaluate(async products=>({cards:document.querySelectorAll('.card').length,native:/native/.test(String(crypto.subtle.digest)),keys:await Promise.all(products.map(p=>window.LunivoCatalogCustomizations.key(p)))}),data.products.slice(0,40));
   await page.locator('.view').first().click();
   assert.match(new URL(await page.locator('#consult').getAttribute('href')).searchParams.get('text'),/🔗 Ver equipo: \S+$/);
   assert.deepEqual(errors,[]);await page.close();
  }
  assert(seen.old.cards>0);assert.equal(seen.old.cards,seen.current.cards);
  assert.equal(seen.current.native,true);assert.equal(seen.old.native,false);
  assert.deepEqual(seen.old.keys,seen.current.keys);
  console.log('PASS: catalog loads without AbortSignal.timeout, Object.hasOwn or crypto.subtle, with identical device keys.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});

// Renders one 800x800 square preview per catalog photo into og/out-square, named
// sq-<photo>.jpg, plus sq-lunivo.jpg for devices without a photo. WhatsApp shows
// these in its small preview, which crops the wide 1200x630 cards to a square.
// Usage: node og/make-square.cjs [filter]   (reads the live catalog photos;
// photos are fetched by Node and passed in, so the browser needs no network)
const {chromium}=require('playwright');const fs=require('fs'),path=require('path');
const site=process.env.LUNIVO_SITE||'https://lunivosv.com/',only=process.argv[2],out=path.join(__dirname,'out-square');
(async()=>{fs.mkdirSync(out,{recursive:true});
const data=(await (await fetch(site+'product-images.json')).json()).products;
const b=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});const p=await b.newPage({viewport:{width:800,height:800},deviceScaleFactor:1});
const dataUrl=async file=>{const r=await fetch(site+file);if(!r.ok)throw Error(file+': HTTP '+r.status);return 'data:'+r.headers.get('content-type')+';base64,'+Buffer.from(await r.arrayBuffer()).toString('base64');};
await p.goto('file://'+path.join(__dirname,'square.html'));await p.evaluate(src=>window.setLogo(src),await dataUrl('assets/logo.png'));let n=0;const done=new Set();
for(const a of Object.values(data)){if(!/^assets\/products\/[a-z0-9-]+\.(png|jpg|webp)$/.test(a.path||''))continue;const name=path.basename(a.path).replace(/\.[a-z]+$/,'');if(done.has(name)||only&&!name.includes(only))continue;done.add(name);
 await p.evaluate(x=>window.draw(x),{src:await dataUrl(a.path),framing:a.framing});
 await p.screenshot({path:path.join(out,'sq-'+name+'.jpg'),type:'jpeg',quality:86});n++;}
if(!only||'lunivo'.includes(only)){await p.evaluate(()=>window.drawGeneric());await p.screenshot({path:path.join(out,'sq-lunivo.jpg'),type:'jpeg',quality:86});n++;}
console.log('imágenes',n);await b.close();})();

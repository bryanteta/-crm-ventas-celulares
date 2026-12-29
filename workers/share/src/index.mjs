// Lunivo public site. Static files come from ./public; share pages are built on
// each request from the live inventory and the saved price edits, so a link
// preview always shows the current price instead of the one at upload time.
import custom from './customization-core.cjs';
import adminHtml from './admin/admin.html';
import adminScript from './admin/admin.js.txt';
import adminStyles from './admin/admin.css.txt';

const origin='https://lunivosv.com';
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:cents%100?2:0}).format(cents/100);
const hex=async(text,length)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,length);
const signature=p=>hex(custom.specification(p),24);

// Backup copies kept in KV, refreshed by the scheduled task below. If the
// inventory service fails, the site falls back to these instead of the
// files uploaded on 2026-11-28.
const backupFiles={'/inventory.json':'inventory','/customizations.json':'customizations'};
async function backup(env,path){
  try{return env.BACKUP&&backupFiles[path]?await env.BACKUP.get(backupFiles[path],'json'):null;}catch{return null;}
}

async function json(env,source,path){
  try{
    if(source==='saved'){const kept=await backup(env,path);if(kept)return kept;}
    const response=source==='live'
      ? await env.INVENTORY.fetch(new Request('https://lunivo-inventory'+path,{headers:{accept:'application/json'}}))
      : await env.ASSETS.fetch(new Request(origin+path));
    return response.ok?await response.json():null;
  }catch{return null;}
}

const validInventory=d=>d?.schemaVersion===1&&Array.isArray(d.products)&&d.products.length>0&&Number.isFinite(Date.parse(d.updatedAt))&&d.products.every(p=>/^[a-f0-9]{20}$/.test(p?.id)&&Number.isSafeInteger(p.priceCents)&&p.priceCents>0);
const validEdits=d=>{try{custom.state(d);return true;}catch{return false;}};

// Copy the live inventory and price edits into KV. Only valid data replaces a
// backup, and an unchanged file costs no write.
async function refreshBackup(env){
  const result={};
  for(const [path,key] of Object.entries(backupFiles)){
    const live=await json(env,'live',path);
    const ok=key==='inventory'?validInventory(live):validEdits(live);
    if(!ok){result[key]='sin cambios: el servicio no respondió bien';continue;}
    const text=JSON.stringify(live),stored=await env.BACKUP.get(key);
    if(stored===text){result[key]='al día';continue;}
    if(stored&&key==='inventory'&&Date.parse(JSON.parse(stored).updatedAt)>Date.parse(live.updatedAt)){result[key]='se conserva una copia más reciente';continue;}
    await env.BACKUP.put(key,text);await env.BACKUP.put(key+':savedAt',new Date().toISOString());result[key]='actualizado';
  }
  return result;
}

async function savedFile(env,path){
  const kept=await backup(env,path);
  if(kept)return new Response(JSON.stringify(kept),{headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-cache','x-lunivo-backup':'kv'}});
  return env.ASSETS.fetch(new Request(origin+path));
}

// Listing: which devices are reserved or hidden, and the comment shown on the
// web. Kept apart from the price edits because the Android app reads those
// with a strict format and cannot be updated.
const emptyListing=()=>({version:1,revision:0,updatedAt:null,items:{}});
const listingKey=/^[a-f0-9]{32}$/;
function cleanItem(value){
  if(value==null)return null;
  if(typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['status','note'].includes(k)))throw Error('Estado inválido.');
  const result={};
  if(value.status!==undefined){if(!['reserved','hidden'].includes(value.status))throw Error('Estado inválido.');result.status=value.status;}
  if(value.note!==undefined){
    if(typeof value.note!=='string')throw Error('Comentario inválido.');
    const note=value.note.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
    if(note.length>300)throw Error('El comentario puede tener hasta 300 caracteres.');
    if(note)result.note=note;
  }
  return Object.keys(result).length?result:null;
}
function cleanListing(value){
  if(value?.version!==1||!Number.isSafeInteger(value.revision)||value.revision<0||!value.items||typeof value.items!=='object'||Array.isArray(value.items))throw Error('Estados inválidos.');
  const entries=Object.entries(value.items);if(entries.length>2000)throw Error('Demasiados estados guardados.');
  const items={};for(const [key,item]of entries){if(!listingKey.test(key))throw Error('Equipo inválido.');const clean=cleanItem(item);if(clean)items[key]=clean;}
  return {version:1,revision:value.revision,updatedAt:typeof value.updatedAt==='string'?value.updatedAt:null,items};
}
async function readListing(env){
  const saved=env.BACKUP?await env.BACKUP.get('listing','json'):null;
  return saved?cleanListing(saved):emptyListing();
}
async function publicListing(env){
  try{return await readListing(env);}catch{return emptyListing();}
}
function decorate(p,item){
  const result={...p};delete result.listingStatus;delete result.listingNote;
  if(item?.status==='reserved')result.listingStatus='reserved';
  if(item?.note)result.listingNote=item.note;
  return result;
}

// Same choice as the catalog page: the live service first, the uploaded copy as fallback.
async function catalog(env){
  const [liveInventory,liveEdits,savedInventory,savedEdits]=await Promise.all([
    env.INVENTORY?json(env,'live','/inventory.json'):null,
    env.INVENTORY?json(env,'live','/customizations.json'):null,
    json(env,'saved','/inventory.json'),
    json(env,'saved','/customizations.json')
  ]);
  const inventory=liveInventory?.products?liveInventory:savedInventory;
  if(!inventory?.products)return null;
  let edits=custom.empty();
  try{edits=custom.chooseSnapshot(null,savedEdits,liveEdits).state;}catch{}
  const [keys,listing]=await Promise.all([Promise.all(inventory.products.map(p=>custom.key(p))),publicListing(env)]);
  return inventory.products.map((p,i)=>listing.items[keys[i]]?.status==='hidden'?null:decorate(custom.apply(p,edits.overrides[keys[i]]),listing.items[keys[i]])).filter(Boolean);
}

// Readable share links: /equipo/iphone-17-pro-max-256gb-naranja-1230usd.
// The price is part of the link so WhatsApp shows a fresh preview after a
// price change. Words such as the battery are added only when two different
// devices would otherwise get the same link.
const slug=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/(\d)\s+(gb|tb)\b/g,'$1$2').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
const priceWord=cents=>(cents%100?(cents/100).toFixed(2):String(cents/100))+'usd';
const baseWords=p=>[slug(p.model),slug(p.capacity),slug(p.color)].filter(Boolean).join('-');
// Only friendly words: defects stay out of the link, they are shown on the page.
const extraWords=p=>[p.manufacturer!=='Samsung'&&p.battery?'bateria-'+slug(p.battery):'',slug(p.condition),p.grade?'categoria-'+slug(p.grade):''];
function sharePaths(products){
  const groups=new Map(),paths=new Map();
  for(const p of products){const key=baseWords(p)+'|'+p.priceCents;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);}
  for(const group of groups.values()){
    const words=group.map(extraWords),differs=words[0].map((_,i)=>new Set(words.map(w=>w[i])).size>1);
    const names=group.map((p,n)=>[baseWords(p),...words[n].filter((w,i)=>differs[i]&&w),priceWord(p.priceCents)].join('-'));
    const owners=new Map();group.forEach((p,n)=>{const spec=custom.specification(p);if(!owners.has(names[n]))owners.set(names[n],new Set());owners.get(names[n]).add(spec);});
    // The ending "/" was added on 2026-12-03 so apps that kept an older preview fetch the new image.
    group.forEach((p,n)=>paths.set(p.id,'/equipo/'+(owners.get(names[n]).size>1?[baseWords(p),p.id.slice(0,4),priceWord(p.priceCents)].join('-'):names[n])+'/'));
  }
  return paths;
}
// An older link may name a price or words that changed since: show the closest
// device that is still available, with its current price.
function findBySlug(products,paths,name){
  const exact=products.find(p=>paths.get(p.id)==='/equipo/'+name+'/');if(exact)return exact;
  const price=name.match(/-(\d+(?:\.\d{2})?)usd$/),rest=price?name.slice(0,price.index):name,cents=price?Math.round(Number(price[1])*100):null;
  let best=null,score=-1;
  for(const p of products){
    const base=baseWords(p);if(rest!==base&&!rest.startsWith(base+'-'))continue;
    const wanted=rest.slice(base.length).split('-').filter(Boolean),have=new Set(extraWords(p).join('-').split('-'));
    const points=wanted.filter(w=>have.has(w)).length*2+(p.priceCents===cents?1:0);
    if(points>score||points===score&&p.priceCents<best.priceCents){best=p;score=points;}
  }
  return best;
}

// Wide 1200x630 preview images (photo, model and Lunivo brand), one per catalog
// photo, made ahead of time and kept in KV. Without one, the photo is used.
const cardName=path=>path.split('/').pop().replace(/\.[a-z]+$/,'');
// Raise when the images are made again, so Meta and caches fetch the new ones.
const cardVersion=3;
let cardIndex=null,cardIndexAt=0;
async function previewCards(env){
  if(cardIndex&&Date.now()-cardIndexAt<10*60*1000)return cardIndex;
  try{cardIndex=new Set((await env.BACKUP.get('og:index','json'))||[]);cardIndexAt=Date.now();}catch{cardIndex=cardIndex||new Set();}
  return cardIndex;
}
// Product photos added after the last publish of the static site live in KV:
// each file under img:<file> and their entries in img:manifest. They are merged
// into product-images.json (the published entries win) and served from
// /assets/products/ until the static site carries them itself.
const imageTypes={jpg:'image/jpeg',png:'image/png',webp:'image/webp'};
let addedMemo=null;
async function addedImages(env){
  if(addedMemo&&Date.now()-addedMemo.at<60000)return addedMemo.products;
  let products={};
  try{const data=JSON.parse(await env.BACKUP.get('img:manifest',{cacheTtl:60})||'null');if(data&&typeof data.products==='object')products=data.products;}catch{}
  addedMemo={at:Date.now(),products,files:new Set(Object.values(products).flatMap(item=>[item.path,...(item.gallery||[]).map(g=>g.path)]))};
  return products;
}
function mergeImages(data,added){
  if(!data||typeof data.products!=='object')return data;
  for(const [key,item] of Object.entries(added)){if(!data.products[key])data.products[key]=item;if(data.unavailable)delete data.unavailable[key];}
  return data;
}
async function imageManifest(request,env){
  const response=await env.ASSETS.fetch(fullRequest(request));
  if(!response.ok||request.method!=='GET')return response;
  const added=await addedImages(env);
  if(!Object.keys(added).length)return response;
  const data=mergeImages(await response.json(),added);
  return new Response(JSON.stringify(data),{headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-cache','x-content-type-options':'nosniff'}});
}
async function productPhoto(request,env,ctx,name,extension){
  const cache=caches.default,key=new Request(new URL('/assets/products/'+name,request.url).href);
  await addedImages(env);
  if(!addedMemo.files.has('assets/products/'+name))return env.ASSETS.fetch(request);
  const hit=await cache.match(key);if(hit)return hit;
  const bytes=await env.BACKUP.get('img:'+name,{type:'arrayBuffer',cacheTtl:300});
  if(!bytes)return env.ASSETS.fetch(request);
  const response=new Response(bytes,{headers:{'content-type':imageTypes[extension],'cache-control':'public, max-age=86400','x-content-type-options':'nosniff'}});
  ctx.waitUntil(cache.put(key,response.clone()));
  return response;
}

async function previewImage(request,env,ctx,name){
  const cache=caches.default,key=new Request(new URL('/og/'+name+'.jpg?v='+cardVersion,request.url).href);
  const hit=await cache.match(key);if(hit)return hit;
  const bytes=await env.BACKUP.get('og:'+name,'arrayBuffer');
  if(!bytes)return new Response('No encontrado',{status:404});
  const response=new Response(bytes,{headers:{'content-type':'image/jpeg','cache-control':'public, max-age=86400','x-content-type-options':'nosniff'}});
  ctx.waitUntil(cache.put(key,response.clone()));
  return response;
}

async function sharePage(env,match){
  const products=(await catalog(env))?.filter(item=>item.available!==false);
  if(!products)return null;
  const paths=sharePaths(products);
  const p=match.id?products.find(item=>item.id===match.id):findBySlug(products,paths,match.slug);
  if(!p)return null;
  const images=mergeImages(await json(env,'saved','/product-images.json'),await addedImages(env))?.products||{};
  const route=paths.get(p.id),url=origin+route,sig=await signature(p);
  const title=`${p.model} ${p.capacity} · ${money(p.priceCents)} · LUNIVO`;
  const description=(p.listingStatus==='reserved'?'Apartado · ':'')+[p.condition,p.color,p.grade?'Categoría '+p.grade:'',p.manufacturer==='Samsung'?'Batería en excelentes condiciones':p.battery?'Batería '+p.battery:'',...(p.observations||[]),p.listingNote||''].filter(Boolean).join(' · ')+'. Precio promocional al contado. Catálogo actualizado en tiempo real.';
  const picture=images[p.model+'|'+p.color];
  const exact=picture&&/^assets\/products\/[a-z0-9-]+\.(?:png|jpg|webp)$/.test(picture.path);
  // Photos chosen in the admin get their own card, named after the first photo's
  // address (c-<sha256 prefix>), once one has been made and listed in og:index.
  const own=!!p.customImages?.length,cards=await previewCards(env),ownCard=own?'c-'+await hex(p.customImages[0].url,16):'';
  const card=own?cards.has(ownCard):exact?cards.has(cardName(picture.path)):true;
  const image=own&&!card?p.customImages[0].url:origin+'/'+(card?'og/'+(own?ownCard:exact?cardName(picture.path):'lunivo')+'.jpg?v='+cardVersion:picture.path);
  const target='/?'+new URLSearchParams({equipo:p.id,version:sig});
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title><meta name="description" content="${escape(description)}"><link rel="canonical" href="${escape(url)}">
<meta property="og:type" content="product"><meta property="og:site_name" content="Lunivo"><meta property="og:locale" content="es_SV"><meta property="og:url" content="${escape(url)}">
<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}">
<meta property="og:image" content="${escape(image)}"><meta property="og:image:secure_url" content="${escape(image)}"><meta property="og:image:alt" content="${escape(exact||own?p.model+' '+p.color+' · imagen de referencia':'Lunivo · foto de este color pendiente')}">
${card?'<meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">':exact&&!p.customImages?.length?`<meta property="og:image:width" content="${Number(picture.width)}"><meta property="og:image:height" content="${Number(picture.height)}">`:''}
<meta property="product:price:amount" content="${(p.priceCents/100).toFixed(2)}"><meta property="product:price:currency" content="USD">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escape(title)}"><meta name="twitter:description" content="${escape(description)}"><meta name="twitter:image" content="${escape(image)}">
<script>location.replace(${JSON.stringify(target)});</script></head>
<body><main><h1>${escape(title)}</h1><img referrerpolicy="no-referrer" src="${escape(image)}" alt="${escape(p.model+' · '+p.color)}" width="400" style="max-width:100%;height:auto"><p>${escape(description)}</p><a href="${escape(target)}">Ver este dispositivo en Lunivo</a></main></body></html>\n`;
}

// Every available device gets a share page, including ones added after the upload.
async function shareManifest(env){
  const products=await catalog(env);
  if(!products)return env.ASSETS.fetch(new Request(origin+'/share-pages.json'));
  const manifest={version:1,products:{}};
  const available=products.filter(p=>p.available!==false&&/^[a-f0-9]{20}$/.test(p.id)),paths=sharePaths(available);
  for(const p of available)manifest.products[p.id]={path:paths.get(p.id),signature:await signature(p)};
  return new Response(JSON.stringify(manifest),{headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-cache'}});
}

// The uploaded catalog page predates this fix. Add the price to every shared
// link, so WhatsApp and others fetch a fresh preview after a price change.
const shareLine="if(preview&&preview.path==='/equipo/'+device.id+'/'){url.pathname=preview.path;url.searchParams.delete('equipo');}";
// Reserved and hidden devices and their comments. Each change is applied only
// if the whole set matches the uploaded file; otherwise the page stays as it was.
const listingPatches=[
  ["  async function customizeInventory(inventory){",
   "  // A provider that stopped answering keeps its last devices; show \"Consultar stock\" only for those.\n  const sourceStale=d=>{const times=catalog&&catalog.sourceCheckedAt;if(!times||!Array.isArray(d.sourceInitials))return false;return d.sourceInitials.some(i=>times[i]&&Date.now()-Date.parse(times[i])>2*60*60*1000);};\n  let lastListing={};\n  async function readListing(){try{const r=await fetch('/listing.json',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(5000)});if(r.ok){const d=await r.json();if(d&&d.items&&typeof d.items==='object'&&!Array.isArray(d.items))lastListing=d.items;}}catch{}return lastListing;}\n  async function customizeInventory(inventory){"],
  ["    const keys=await Promise.all(inventory.products.map(p=>customizationCore.key(p)));\n    return {...inventory,products:inventory.products.map((p,i)=>customizationCore.apply(p,lastCustomizations.overrides[keys[i]]))};",
   "    const [keys,listing]=await Promise.all([Promise.all(inventory.products.map(p=>customizationCore.key(p))),readListing()]);\n    return {...inventory,products:inventory.products.map((p,i)=>{const item=listing[keys[i]]||{};if(item.status==='hidden')return null;const r=customizationCore.apply(p,lastCustomizations.overrides[keys[i]]);delete r.listingStatus;delete r.listingNote;if(item.status==='reserved')r.listingStatus='reserved';if(typeof item.note==='string'&&item.note)r.listingNote=item.note;return r;}).filter(Boolean)};"],
  ["[...p.observations].sort(),p.priceCents]);","[...p.observations].sort(),p.priceCents,p.listingStatus||'',p.listingNote||'']);"],
  ["      card.querySelector('.variant-specs').textContent=details.join(' · ');",
   "      card.querySelector('.variant-specs').textContent=details.join(' · ');\n      if(device.listingNote){const note=document.createElement('p');note.className='listing-note';note.textContent=device.listingNote;card.querySelector('.variant-specs').after(note);}\n      card.classList.toggle('is-reserved',device.listingStatus==='reserved');"],
  ["      card.querySelector('.availability').textContent=stale?","      card.querySelector('.availability').textContent=device.listingStatus==='reserved'?'● Apartado':stale||sourceStale(device)?"],
  ["    if(Number.isSafeInteger(p.quantity))specs.push(['Disponibles',String(p.quantity)]);","    if(Number.isSafeInteger(p.quantity)&&!sourceStale(p))specs.push(['Disponibles',String(p.quantity)]);"],
  ["    if(p.observations.length)specs.push(['A tener en cuenta',p.observations.join(' · ')]);",
   "    if(p.observations.length)specs.push(['A tener en cuenta',p.observations.join(' · ')]);\n    if(p.listingNote)specs.push(['Comentario',p.listingNote]);\n    if(p.listingStatus==='reserved')specs.unshift(['Disponibilidad','Apartado']);"],
  ["    if(p.observations.length)deviceLines.push('📝 Observaciones: '+p.observations.join(', '));",
   "    if(p.observations.length)deviceLines.push('📝 Observaciones: '+p.observations.join(', '));\n    if(p.listingNote)deviceLines.push('💬 Comentario: '+p.listingNote);\n    if(p.listingStatus==='reserved')deviceLines.push('⏳ En la web aparece como apartado');"]
];
// The uploaded catalog page predates the device link in the WhatsApp message.
// Add it so Lunivo can open the exact device the customer asked about. Skipped
// once the static site carries it (catalog.js then builds it with deviceLink).
const whatsappLinkPatches=[
  ["  async function shareDevice(device){",
   "  // Same link as the share button: readable page when the manifest has one.\n  function whatsappDeviceLink(device){\n    const url=new URL(location.href);url.search='';url.hash='';url.searchParams.set('equipo',device.id);\n    if(deviceSignatures.has(device.id))url.searchParams.set('version',deviceSignatures.get(device.id));\n    const page=previewPages[device.id];\n    if(page&&/^\\/equipo\\/[a-z0-9.-]+\\/?$/.test(page.path||'')){url.pathname=page.path;url.search='';}\n    return url.href;\n  }\n  async function shareDevice(device){"],
  ["deviceLines.join('\\n'),paymentLines.join('\\n'),'¿Cómo realizo la compra?']",
   "deviceLines.join('\\n'),paymentLines.join('\\n'),'¿Cómo realizo la compra?','🔗 Ver equipo: '+whatsappDeviceLink(p)]"]
];
// Older phones and plain http (see the comment inside). Added at the top of the
// uploaded catalog.js until the static site carries it; the inventory fallback
// on the same site also gets more time for slow connections.
const compatScript="// Compatibility for older phones and plain http (lunivo-compat): iOS before 16\n// lacks AbortSignal.timeout, iOS before 15.4 lacks Object.hasOwn, and crypto.subtle\n// exists only on https. Without them the inventory never loads.\n(()=>{\n  if(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout!=='function')AbortSignal.timeout=ms=>{const c=new AbortController();setTimeout(()=>{try{c.abort(new DOMException('Tiempo agotado','TimeoutError'));}catch{c.abort();}},ms);return c.signal;};\n  if(typeof Object.hasOwn!=='function')Object.hasOwn=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);\n  const c=globalThis.crypto;if(!c||c.subtle&&typeof c.subtle.digest==='function')return;\n  const K=new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);\n  const sha256=bytes=>{const n=bytes.length,total=((n+9+63)>>6)<<6,m=new Uint8Array(total);m.set(bytes);m[n]=0x80;const v=new DataView(m.buffer);v.setUint32(total-8,Math.floor(n/0x20000000));v.setUint32(total-4,n*8>>>0);\n    const H=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]),W=new Uint32Array(64),r=(x,s)=>x>>>s|x<<32-s;\n    for(let o=0;o<total;o+=64){for(let i=0;i<16;i++)W[i]=v.getUint32(o+i*4);for(let i=16;i<64;i++){const a=W[i-15],b=W[i-2];W[i]=(r(a,7)^r(a,18)^a>>>3)+W[i-7]+(r(b,17)^r(b,19)^b>>>10)+W[i-16];}\n      let [a,b,cc,d,e,f,g,h]=H;for(let i=0;i<64;i++){const t1=h+(r(e,6)^r(e,11)^r(e,25))+(e&f^~e&g)+K[i]+W[i]>>>0,t2=(r(a,2)^r(a,13)^r(a,22))+(a&b^a&cc^b&cc)>>>0;h=g;g=f;f=e;e=d+t1>>>0;d=cc;cc=b;b=a;a=t1+t2>>>0;}\n      H[0]+=a;H[1]+=b;H[2]+=cc;H[3]+=d;H[4]+=e;H[5]+=f;H[6]+=g;H[7]+=h;}\n    const out=new DataView(new ArrayBuffer(32));H.forEach((x,i)=>out.setUint32(i*4,x));return out.buffer;};\n  const subtle={digest:async(algorithm,data)=>{const name=typeof algorithm==='string'?algorithm:algorithm&&algorithm.name;if(String(name).toUpperCase()!=='SHA-256')throw new Error('Algoritmo no disponible');return sha256(data instanceof ArrayBuffer?new Uint8Array(data):new Uint8Array(data.buffer,data.byteOffset,data.byteLength));}};\n  try{Object.defineProperty(c,'subtle',{value:subtle,configurable:true});}catch{}\n})();\n";
const fallbackTimeout="signal:AbortSignal.timeout(inventoryEndpoint===url?5000:15000)";
// Crop for photos saved in the admin whose file is mostly empty margin (same code as
// catalogo/catalog.js). Skipped once the static site carries it.
const customFramePatch=[
  "  function pictureFor(device){\n    if(device.customImages?.length){const gallery=device.customImages.map(a=>({...a,",
  "  // Photos saved in the admin have no crop data. These official Samsung files (900×900)\n  // leave the phone at a third of the height, so the empty margins are cropped here.\n  const customFraming={549145858:[355,289,187,325],549145860:[355,289,187,325],549145861:[359,289,187,325],549145846:[359,289,187,325],549145859:[349,298,203,303],549145862:[349,298,203,303]};\n  function customFrame(art){\n    const id=/^https:\\/\\/images\\.samsung\\.com\\/.*-(\\d{9})\\?\\$900_900_PNG\\$$/.exec(art.url)?.[1],f=id&&art.width===900&&art.height===900&&customFraming[id];\n    return f?{framing:{x:f[0],y:f[1],width:f[2],height:f[3]}}:{};\n  }\n  function pictureFor(device){\n    if(device.customImages?.length){const gallery=device.customImages.map(a=>({...a,...customFrame(a),"
];
function patchCatalog(code){
  let result=code;
  if(!code.includes('customFraming')&&code.split(customFramePatch[0]).length===2)result=result.replace(customFramePatch[0],()=>customFramePatch[1]);
  if(!code.includes('lunivo-compat')){result=result.startsWith("'use strict';\n")?"'use strict';\n"+compatScript+result.slice(14):compatScript+result;result=result.replace(fallbackTimeout,()=>"signal:AbortSignal.timeout(inventoryEndpoint===url?5000:25000)");}
  if(!code.includes('🔗 Ver equipo')&&whatsappLinkPatches.every(([from])=>code.split(from).length===2))for(const [from,to]of whatsappLinkPatches)result=result.replace(from,()=>to);
  if(listingPatches.every(([from])=>code.split(from).length===2))for(const [from,to]of listingPatches)result=result.replace(from,()=>to);
  // Readable link from the manifest; the old numbered link stays as fallback.
  if(result.includes(shareLine))result=result.replace(shareLine,()=>shareLine+"else if(preview&&/^\\/equipo\\/[a-z0-9.-]+\\/?$/.test(preview.path||'')){url.pathname=preview.path;url.search='';}");
  // Pages whose URL has a query (?equipo=…, ?utm_…) skip the home page route,
  // so the script adds the warranty strip when the page came without it.
  if(!code.includes('perks-bar'))result+='\n;(function(){if(document.querySelector(\'.perks-bar\'))return;var h=document.querySelector(\'header.header\');if(h)h.insertAdjacentHTML(\'beforebegin\','+JSON.stringify(perksBar)+');})();\n';
  // Swatch for colors added after the last publish of the static site.
  if(!result.includes("'Verde menta':"))result=result.replace("Verde:'#799582',",()=>"Verde:'#799582','Verde menta':'#a8d5ba',");
  return result;
}
const listingStyles=`
/* Reserved devices and comments (lunivo-share) */
.card .listing-note{font-size:11px;line-height:1.7;margin:-13px 0 15px;color:var(--muted);overflow-wrap:anywhere}
.card.is-reserved .availability{color:#92400e;background:#fdf1d6}
.card.is-reserved .product-image{opacity:.82}
:root[data-theme="dark"] .card.is-reserved .availability{background:#3a2c0b;color:#fcd34d}
@media(max-width:720px){.card .listing-note{font-size:10px}}
`;
// Warranty and gift strip above the header (same markup and rules as
// catalogo/index.html and catalogo/hero.css). Added here until the static
// site carries it; skipped once the uploaded page already has it.
const perksBar='<aside class="perks-bar" aria-label="Garantía y regalos al comprar en Lunivo"><ul class="perks-list"><li><svg class="ui-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3 5 6v5c0 4.4 3 8.4 7 10 4-1.6 7-5.6 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg><span><strong>Garantía:</strong> 1 año en <span class="perks-wide">teléfonos </span>nuevos<span class="perks-sep" aria-hidden="true"> · </span>3 meses en seminuevos</span></li><li><svg class="ui-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12M12 8S10.5 4 8 4a2 2 0 0 0 0 4m4 0s1.5-4 4-4a2 2 0 0 1 0 4"/></svg><span><strong>De regalo:</strong> cargador <span class="perks-wide">completo </span>(cubo y cable) y protector de pantalla</span></li></ul></aside>';
const perksStyles=`
/* Warranty and gift strip shown above the header. Phones get a thin full-width band. */
.perks-bar{max-width:1200px;margin:12px auto 0;padding:0 32px}
.perks-list{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 30px;margin:0;padding:11px 18px;list-style:none;border:1px solid #d4e3fa;border-radius:14px;background:#eaf2ff;color:var(--ink);font-size:12px;line-height:1.5}
.perks-list li{display:inline-flex;align-items:center;gap:8px;min-width:0}
.perks-list .ui-icon{flex:0 0 16px;fill:none;stroke:var(--accent);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.perks-list strong{font-weight:750}
.perks-sep{margin:0 2px;font-weight:700;color:var(--accent)}
:root[data-theme="dark"] .perks-list{border-color:#2a3c57;background:#13223a}
@media(max-width:720px){
 .perks-bar{max-width:none;margin:0;padding:0}
 .perks-list{flex-direction:column;gap:3px;padding:8px 12px;border:0;border-radius:0;background:#14213b;color:#fff;font-size:11px;line-height:1.45;text-align:center}
 .perks-list li{display:block;text-wrap:balance}
 .perks-list .ui-icon{display:inline-block;width:13px;height:13px;margin-right:6px;vertical-align:-2px;stroke:#8bc0ff}
 .perks-sep{color:#8bc0ff}
 .perks-wide{display:none}
 :root[data-theme="dark"] .perks-list{background:#16263f;border-bottom:1px solid #2a3c57}
}
@media(max-width:350px){.perks-list{font-size:10.5px;padding:7px 10px}}
`;
const pageHeader='<header class="header">';
function patchPage(html){return html.includes('perks-bar')||html.split(pageHeader).length!==2?html:html.replace(pageHeader,()=>perksBar+'\n'+pageHeader);}
// Ask the static site for the whole file: a "not modified" answer would let the
// browser keep its old copy, which lacks the changes added here.
function fullRequest(request){const headers=new Headers(request.headers);headers.delete('if-none-match');headers.delete('if-modified-since');return new Request(request.url,{method:request.method,headers});}
async function stylesheet(request,env){
  const response=await env.ASSETS.fetch(fullRequest(request));
  if(!response.ok||request.method!=='GET')return response;
  const headers=new Headers(response.headers);headers.delete('content-length');headers.delete('etag');headers.delete('last-modified');headers.set('cache-control','no-cache');
  const text=await response.text();
  return new Response(text+listingStyles+(text.includes('.perks-bar')?'':perksStyles),{status:response.status,headers});
}
async function homePage(request,env){
  const response=await env.ASSETS.fetch(fullRequest(request));
  if(!response.ok||request.method!=='GET'||!(response.headers.get('content-type')||'').includes('text/html'))return response;
  const headers=new Headers(response.headers);headers.delete('content-length');headers.delete('etag');headers.delete('last-modified');headers.set('cache-control','no-cache');
  return new Response(patchPage(await response.text()),{status:response.status,headers});
}
async function catalogScript(request,env){
  const response=await env.ASSETS.fetch(fullRequest(request));
  if(!response.ok||request.method!=='GET')return response;
  const patched=patchCatalog(await response.text());
  const headers=new Headers(response.headers);headers.delete('content-length');headers.delete('etag');headers.delete('last-modified');headers.set('cache-control','no-cache');
  return new Response(patched,{status:response.status,headers});
}

const jsonResponse=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...extra}});
async function listingFile(request,env,ctx){
  const cache=caches.default,key=new Request(new URL('/listing.json',request.url).href);
  const hit=await cache.match(key);if(hit)return hit;
  const listing=await publicListing(env);
  const response=new Response(JSON.stringify({version:1,revision:listing.revision,updatedAt:listing.updatedAt,items:listing.items}),{headers:{'content-type':'application/json; charset=utf-8','cache-control':'public, max-age=15','x-content-type-options':'nosniff','access-control-allow-origin':'*'}});
  ctx.waitUntil(cache.put(key,response.clone()));
  return response;
}
// The admin key is checked by the inventory service, which also limits failed attempts.
async function adminCheck(request,env){
  const headers=new Headers({authorization:request.headers.get('authorization')||''});
  const ip=request.headers.get('cf-connecting-ip');if(ip)headers.set('CF-Connecting-IP',ip);
  try{const r=await env.INVENTORY.fetch(new Request('https://lunivo-inventory/admin/session',{headers}));if(r.ok)return null;const data=await r.json().catch(()=>({}));return jsonResponse({error:data.error||'La clave no es válida.'},r.status===429||r.status===401?r.status:503);}
  catch{return jsonResponse({error:'No se pudo comprobar la clave. Intenta nuevamente.'},503);}
}
async function readBody(request,limit){
  const text=await request.text();if(text.length>limit)throw Object.assign(Error('Los datos son demasiado grandes.'),{status:413});
  try{return JSON.parse(text);}catch{throw Error('Datos inválidos.');}
}
async function saveListing(env,request,listing){
  listing.revision++;listing.updatedAt=new Date().toISOString();cleanListing(listing);
  await env.BACKUP.put('listing',JSON.stringify(listing));
  await caches.default.delete(new Request(new URL('/listing.json',request.url).href)).catch(()=>{});
  return listing;
}
async function adminListing(request,env,path){
  const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return jsonResponse({error:'Origen no autorizado.'},403);
  const denied=await adminCheck(request,env);if(denied)return denied;
  try{
    const listing=await readListing(env);
    if(request.method==='GET'&&path==='/admin-api/listing')return jsonResponse(listing);
    if(request.method!=='PUT')return jsonResponse({error:'Operación no permitida.'},405);
    if(path==='/admin-api/listing'){
      const body=await readBody(request,16*1024);
      if(!listingKey.test(body?.key))throw Error('Equipo inválido.');
      if(body.expectedRevision!==listing.revision||JSON.stringify(listing.items[body.key]||null)!==JSON.stringify(cleanItem(body.expectedItem)))return jsonResponse({error:'Hubo otro cambio mientras editabas. Usa «Recargar y conservar mis cambios».'},409);
      const item=cleanItem(body.item);
      if(item)listing.items[body.key]=item;else delete listing.items[body.key];
      return jsonResponse(await saveListing(env,request,listing));
    }
    if(path==='/admin-api/listing/import'){
      const body=await readBody(request,1024*1024);
      if(body?.expectedRevision!==listing.revision)return jsonResponse({error:'Hubo otro cambio. Recarga la lista y vuelve a intentarlo.'},409);
      const snapshot=body.snapshot;
      if(snapshot?.format!=='lunivo-listing-backup'||snapshot.version!==1||!snapshot.listing?.items||typeof snapshot.listing.items!=='object'||Array.isArray(snapshot.listing.items))throw Error('El archivo no es un respaldo de estados.');
      for(const [key,value]of Object.entries(snapshot.listing.items)){if(!listingKey.test(key))throw Error('Equipo inválido en el respaldo.');const item=cleanItem(value);if(item)listing.items[key]=item;}
      return jsonResponse(await saveListing(env,request,listing));
    }
    return jsonResponse({error:'No encontrado.'},404);
  }catch(error){return jsonResponse({error:error.message||'No se pudo completar la operación.'},error.status||400);}
}
const adminFiles={
  '/admin':[adminHtml,'text/html; charset=utf-8'],'/admin/':[adminHtml,'text/html; charset=utf-8'],'/admin.html':[adminHtml,'text/html; charset=utf-8'],
  '/admin.js':[adminScript,'text/javascript; charset=utf-8'],'/admin.css':[adminStyles,'text/css; charset=utf-8']
};
function adminFile(request,path){
  const [body,type]=adminFiles[path];
  return new Response(request.method==='HEAD'?null:body,{headers:{'content-type':type,'cache-control':'no-cache','x-content-type-options':'nosniff','x-frame-options':'DENY','x-robots-tag':'noindex, nofollow','referrer-policy':'no-referrer'}});
}

export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url);
    if(url.pathname.startsWith('/admin-api/listing'))return adminListing(request,env,url.pathname);
    if(request.method==='GET'||request.method==='HEAD'){
      if(adminFiles[url.pathname])return adminFile(request,url.pathname);
      if(url.pathname==='/listing.json')return listingFile(request,env,ctx);
      const og=url.pathname.match(/^\/og\/([a-z0-9-]{1,120})\.jpg$/);if(og)return previewImage(request,env,ctx,og[1]);
      if(url.pathname==='/'||url.pathname==='/index.html')return homePage(request,env);
      if(url.pathname==='/styles.css')return stylesheet(request,env);
      if(url.pathname==='/product-images.json')return imageManifest(request,env);
      const photo=url.pathname.match(/^\/assets\/products\/([a-z0-9-]{1,160}\.(jpg|png|webp))$/);if(photo)return productPhoto(request,env,ctx,photo[1],photo[2]);
      const share=url.pathname.match(/^\/equipo\/([a-f0-9]{20})\/?$/),named=!share&&url.pathname.match(/^\/equipo\/([a-z0-9][a-z0-9.-]{2,160})\/?$/);
      if(named){
        const html=await sharePage(env,{slug:named[1].replace(/\/$/,'')}).catch(()=>null);
        if(html)return new Response(request.method==='HEAD'?null:html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'public, max-age=60','x-content-type-options':'nosniff'}});
        return Response.redirect(url.origin+'/',302);
      }
      if(share){
        const html=await sharePage(env,{id:share[1]}).catch(()=>null);
        if(html)return new Response(request.method==='HEAD'?null:html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'public, max-age=60','x-content-type-options':'nosniff'}});
        // Sold or unknown devices: the catalog explains that the device is no longer available.
        const params=new URLSearchParams(url.search);params.set('equipo',share[1]);
        return Response.redirect(url.origin+'/?'+params,302);
      }
      if(url.pathname==='/share-pages.json')return shareManifest(env);
      if(url.pathname==='/catalog.js')return catalogScript(request,env);
      if(backupFiles[url.pathname])return savedFile(env,url.pathname);
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(event,env,ctx){
    ctx.waitUntil(refreshBackup(env).then(r=>console.log('Respaldo',JSON.stringify(r))));
  }
};

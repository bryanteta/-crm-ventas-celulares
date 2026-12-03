// Lunivo public site. Static files come from ./public; share pages are built on
// each request from the live inventory and the saved price edits, so a link
// preview always shows the current price instead of the one at upload time.
import custom from './customization-core.cjs';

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
  const keys=await Promise.all(inventory.products.map(p=>custom.key(p)));
  return inventory.products.map((p,i)=>custom.apply(p,edits.overrides[keys[i]]));
}

async function sharePage(env,id){
  const products=await catalog(env);
  const p=products?.find(item=>item.id===id&&item.available!==false);
  if(!p)return null;
  const images=(await json(env,'saved','/product-images.json'))?.products||{};
  const route='/equipo/'+p.id+'/',url=origin+route,sig=await signature(p);
  const title=`${p.model} ${p.capacity} · ${money(p.priceCents)} · LUNIVO`;
  const description=[p.condition,p.color,p.grade?'Categoría '+p.grade:'',p.manufacturer==='Samsung'?'Batería en excelentes condiciones':p.battery?'Batería '+p.battery:'',...(p.observations||[])].filter(Boolean).join(' · ')+'. Precio promocional al contado. Consulta disponibilidad y condiciones de compra.';
  const picture=images[p.model+'|'+p.color];
  const exact=picture&&/^assets\/products\/[a-z0-9-]+\.(?:png|jpg|webp)$/.test(picture.path);
  const image=p.customImages?.[0]?.url||origin+'/'+(exact?picture.path:'assets/logo.png');
  const target='/?'+new URLSearchParams({equipo:p.id,version:sig});
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title><meta name="description" content="${escape(description)}"><link rel="canonical" href="${escape(url)}">
<meta property="og:type" content="product"><meta property="og:site_name" content="Lunivo"><meta property="og:locale" content="es_SV"><meta property="og:url" content="${escape(url)}">
<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}">
<meta property="og:image" content="${escape(image)}"><meta property="og:image:secure_url" content="${escape(image)}"><meta property="og:image:alt" content="${escape(exact?p.model+' '+p.color+' · imagen de referencia':'Lunivo · foto de este color pendiente')}">
${exact?`<meta property="og:image:width" content="${Number(picture.width)}"><meta property="og:image:height" content="${Number(picture.height)}">`:''}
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
  for(const p of products)if(/^[a-f0-9]{20}$/.test(p.id))manifest.products[p.id]={path:'/equipo/'+p.id+'/',signature:await signature(p)};
  return new Response(JSON.stringify(manifest),{headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-cache'}});
}

// The uploaded catalog page predates this fix. Add the price to every shared
// link, so WhatsApp and others fetch a fresh preview after a price change.
const shareLine="if(preview&&preview.path==='/equipo/'+device.id+'/'){url.pathname=preview.path;url.searchParams.delete('equipo');}";
async function catalogScript(request,env){
  const response=await env.ASSETS.fetch(request);
  if(!response.ok||request.method!=='GET')return response;
  const code=await response.text();
  const patched=code.includes(shareLine)?code.replace(shareLine,shareLine+"url.searchParams.set('precio',String(device.priceCents));"):code;
  const headers=new Headers(response.headers);headers.delete('content-length');headers.delete('etag');headers.set('cache-control','public, max-age=0, must-revalidate');
  return new Response(patched,{status:response.status,headers});
}

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(request.method==='GET'||request.method==='HEAD'){
      const share=url.pathname.match(/^\/equipo\/([a-f0-9]{20})\/?$/);
      if(share){
        const html=await sharePage(env,share[1]).catch(()=>null);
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

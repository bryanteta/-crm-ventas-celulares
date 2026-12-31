'use strict';
// Crea las tarjetas 1200x630 que se ven al compartir un equipo (WhatsApp, Facebook…) y que
// todavía no existen. Solo agrega: nunca reemplaza una tarjeta publicada.
//   node scripts/publish-share-cards.cjs CARPETA            guarda las imágenes para revisarlas
//   node scripts/publish-share-cards.cjs CARPETA --apply    publica las imágenes de esa carpeta
// En una sesión en la nube, antepón NODE_USE_ENV_PROXY=1. Las tarjetas quedan en KV (og:<nombre> y og:index); las entrega workers/share.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const custom=require('../workers/share/src/customization-core.cjs');
const site='https://lunivosv.com/',KV='https://api.cloudflare.com/client/v4/accounts/6fce55b9aa09296387398060737c9892/storage/kv/namespaces/7ed00824b2404dc483351253793291b1/values/';
const out=process.argv[2],apply=process.argv.includes('--apply');
if(!out||out.startsWith('--')){console.error('Uso: publish-share-cards.cjs CARPETA [--apply]');process.exit(2);}
const headers={'user-agent':'Mozilla/5.0 (Lunivo preview cards)'};
async function get(url){const r=await fetch(url,{headers,signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error(r.status+' '+url);return r;}
const json=async name=>(await get(site+name)).json();
async function kv(method,name,body){const r=await fetch(KV+encodeURIComponent(name),{method,body,headers:{authorization:'Bearer '+(process.env.CLOUDFLARE_API_TOKEN||'placeholder'),'content-type':'application/octet-stream'},signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error(`KV ${method} ${name}: ${r.status}`);return r;}
async function pending(){
  const [inventory,edits,listing,images,index]=await Promise.all([json('inventory.json'),json('customizations.json'),json('listing.json'),json('product-images.json'),kv('GET','og:index').then(r=>r.json())]);
  const jobs=new Map(),noPhoto=new Set();
  for(const p of inventory.products){
    const key=await custom.key(p);if(p.available===false||listing.items[key]?.status==='hidden')continue;
    const own=edits.overrides[key]?.images?.[0]?.url,picture=images.products[p.model+'|'+p.color];
    if(!own&&!picture){noPhoto.add(p.model+' '+p.color);continue;}
    // Same names as sharePage() in workers/share/src/index.mjs.
    const name=own?'c-'+crypto.createHash('sha256').update(own).digest('hex').slice(0,16):picture.path.split('/').pop().replace(/\.[a-z]+$/,'');
    if(index.includes(name))continue;
    jobs.set(name,{name,url:own||site+picture.path,framing:own?null:picture.framing,model:p.model,color:!own&&picture.modelReference?p.color+' · foto ilustrativa':p.color,manufacturer:/^iPhone/i.test(p.model)?'iPhone':p.model.split(' ')[0]});
  }
  return {jobs:[...jobs.values()],index,noPhoto};
}
async function render(jobs){
  const folder=path.join(__dirname,'../workers/share/og'),browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:1200,height:630},deviceScaleFactor:1});
    const logo='data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'../catalogo/assets/logo.png')).toString('base64');
    await page.setContent(fs.readFileSync(path.join(folder,'card.html'),'utf8').replace("img.src='../lunivo-web/'+a.path",'img.src=a.path').replace('../lunivo-web/assets/logo.png',logo));
    const files=await Promise.all(jobs.map(async job=>{try{const r=await get(job.url);return `data:${r.headers.get('content-type')};base64,`+Buffer.from(await r.arrayBuffer()).toString('base64');}catch(error){console.log('No se pudo descargar la foto de',job.model,job.color+':',error.message);return null;}}));
    let made=0;
    for(const [i,job]of jobs.entries()){
      if(!files[i])continue;
      // Without a saved frame, use the box of the pixels that are neither transparent nor almost white.
      const framing=job.framing||await page.evaluate(async src=>{const im=new Image();im.src=src;await im.decode();const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;const g=c.getContext('2d');g.drawImage(im,0,0);const d=g.getImageData(0,0,c.width,c.height).data;let x0=c.width,y0=c.height,x1=-1,y1=-1;
        for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const o=(y*c.width+x)*4;if(d[o+3]>12&&Math.min(d[o],d[o+1],d[o+2])<240){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}}
        return x1>=x0?{x:x0,y:y0,width:x1-x0+1,height:y1-y0+1}:null;},files[i]);
      await page.evaluate(a=>window.draw(a),{...job,path:files[i],framing});
      // Off-white photo backgrounds become white, so no grey box shows on the card.
      await page.evaluate(()=>{const c=document.getElementById('c'),g=c.getContext('2d'),im=g.getImageData(0,0,c.width,c.height),d=im.data;for(let o=0;o<d.length;o+=4){if(d[o+3]===0)continue;const m=Math.min(d[o],d[o+1],d[o+2]);if(m>=244)d[o]=d[o+1]=d[o+2]=255;else if(m>=232){const t=(m-232)/12;for(let k=0;k<3;k++)d[o+k]=Math.round(d[o+k]+(255-d[o+k])*t);}}g.putImageData(im,0,0);});
      await page.screenshot({path:path.join(out,job.name+'.jpg'),type:'jpeg',quality:86});console.log(job.name,'·',job.model,job.color);made++;
    }
    return made;
  }finally{await browser.close();}
}
(async()=>{
  const {jobs,noPhoto}=await pending();fs.mkdirSync(out,{recursive:true});
  if(noPhoto.size)console.log('Sin foto (usan la tarjeta general):',[...noPhoto].join(', '));
  if(!jobs.length){console.log('Todos los equipos con foto tienen tarjeta.');return;}
  if(!apply){const made=await render(jobs);console.log(`${made} tarjetas en ${out}. Revísalas y repite con --apply.`);return;}
  const ready=jobs.filter(j=>fs.existsSync(path.join(out,j.name+'.jpg')));
  if(ready.length!==jobs.length)console.log('Sin revisar, no se publican:',jobs.filter(j=>!ready.includes(j)).map(j=>j.model+' '+j.color).join(', '));
  if(!ready.length)return;
  for(const j of ready){const data=fs.readFileSync(path.join(out,j.name+'.jpg'));if(data.length<5000||data[0]!==0xff||data[1]!==0xd8)throw Error(j.name+': no es una imagen válida');await kv('PUT','og:'+j.name,data);}
  // Read the list again right before saving it, and only add names.
  const raw=await (await kv('GET','og:index')).text(),index=JSON.parse(raw);if(!Array.isArray(index))throw Error('La lista de tarjetas no tiene el formato esperado.');
  await kv('PUT','og:index:previous',raw);
  await kv('PUT','og:index',JSON.stringify([...new Set([...index,...ready.map(j=>j.name)])].sort()));
  console.log(`Publicadas ${ready.length} tarjetas. La web las usa en unos 10 minutos.`);
})().catch(error=>{console.error('✗ '+error.message);process.exit(1);});

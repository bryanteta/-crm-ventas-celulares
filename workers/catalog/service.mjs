import feeds from '../../feeds-core.js';
import catalog from '../../scripts/catalog-core.cjs';

const SAMUEL='https://script.google.com/macros/s/AKfycbweF6GVeLUBF6zIiUuPS6CsVSzKyabDV1kHrXgehpmQKnXVa40yqGPw6ltA3fjebQCLxw/exec?fn=getCatalogo&a=%5B%5D';
const SPLIT='https://split-crm.splitelsalvador.workers.dev/api/v1/inventario';
// Split turned off the API above on 2026-12-05; its reseller page lists the same
// inventory. The key goes in the address, so the page is never followed on redirect.
const SPLIT_PAGE='https://split-crm.splitelsalvador.workers.dev/revendedores?k=';
export const INTERVAL=5*60*1000;
const MAX_BYTES=4*1024*1024;
async function readProvider(url,headers,fetcher,google=false){
  for(let redirect=0;redirect<=4;redirect++){
    const response=await fetcher(url,{headers,redirect:'manual',signal:AbortSignal.timeout(20000)});
    if(response.status>=300&&response.status<400){
      await response.body?.cancel();
      const next=new URL(response.headers.get('location'),url);
      if(!google||next.protocol!=='https:'||!['script.google.com','script.googleusercontent.com'].includes(next.hostname)||redirect===4)throw Error('Invalid provider redirect');
      url=next.href;continue;
    }
    if(!response.ok)throw Error('Provider unavailable');
    if(Number(response.headers.get('content-length'))>MAX_BYTES)throw Error('Provider response too large');
    const reader=response.body.getReader(),chunks=[];let length=0;
    while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_BYTES){await reader.cancel();throw Error('Provider response too large');}chunks.push(value);}
    const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    return new TextDecoder().decode(bytes);
  }
}
// Each provider is read on its own: when one fails, the other still updates
// the catalog. The failed provider keeps its last public products (retail
// prices only, never provider responses) until it answers again, and its
// time is published in sourceCheckedAt so the web shows "Consultar stock" for
// them. Devices are never removed only because a provider is down.
const PROVIDERS=['samuel','split'],INITIALS={samuel:['T'],split:['S','J']},EMPTY={rows:[],total:0};
const entities={amp:'&',lt:'<',gt:'>',quot:'"','#39':"'",apos:"'",nbsp:' '};
const plain=html=>String(html).replace(/<[^>]*>/g,' ').replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi,(m,e)=>entities[e.toLowerCase()]??(e[0]==='#'?String.fromCodePoint(e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):Number(e.slice(1))):m)).replace(/\s+/g,' ').trim();
const piece=/^(?:\d+\s*(?:GB|TB|mm)|bater[ií]a\b.*|(?:nuevo|seminuevo|usado|reacondicionado|sellado|open box)\b.*)$/i;
// Turns Split's reseller page into the answer its API gave, so the same checks
// and the same retail rules apply. Each section declares how many devices it
// lists; a page that does not match is refused and the last copy is kept.
export function splitPage(html,now=Date.now()){
  if(typeof html!=='string'||!/Precios para revendedores/i.test(html))throw Error('La página de Split cambió de formato. Se conserva la lista anterior.');
  const sections=html.split(/<h2\b[^>]*>/i).slice(1),items=[],seen=new Map();
  if(!sections.length)throw Error('La página de Split no trae inventario.');
  for(const section of sections){
    const heading=section.match(/^([\s\S]*?)<\/h2>/i);if(!heading)throw Error('La página de Split cambió de formato.');
    const title=plain(heading[1]),declared=title.match(/(\d+)\s*$/),name=title.replace(/\d+\s*$/,'').trim();
    const origin=/^Inventario SPLIT$/i.test(name)?'SPLIT':/^Inventario Javier\b/i.test(name)?'JAVIER':null;
    if(!origin||!declared)throw Error('La página de Split tiene una sección desconocida.');
    const rows=[...section.matchAll(/<div class="it"[^>]*>\s*<div>\s*<b>([\s\S]*?)<\/b>\s*<div class="s">([\s\S]*?)<\/div>\s*<\/div>\s*<div class="p">([\s\S]*?)<\/div>/gi)];
    if(rows.length!==Number(declared[1])||(section.match(/class="it"/g)||[]).length!==rows.length)throw Error('La página de Split llegó incompleta. Se conserva la lista anterior.');
    for(const [,modelHtml,subHtml,priceHtml]of rows){
      const modelo=plain(modelHtml),parts=plain(subHtml).split(/\s*·\s*/).filter(Boolean),precio=plain(priceHtml).replace(/^\$\s*/,'');
      // Javier's lines have no separators ("Negro 128/100% CAJA"): his API gave
      // that whole line as the detail and the first words as the color.
      const loose=parts.length===1&&!piece.test(parts[0])?parts[0].match(/^(\D+?)\s+\d/):null;
      const color=loose?loose[1]:parts.length&&!piece.test(parts[0])?parts.shift():'';
      const detalle=loose?parts[0]:parts.join(' · '),key=JSON.stringify([origin,modelo,color,detalle,precio]),n=(seen.get(key)||0)+1;seen.set(key,n);
      items.push({id:key+'#'+n,origen:origin,modelo,detalle,color,precio});
    }
  }
  const stamp=html.match(/Actualizado\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/),local=stamp?Date.parse(stamp[1]+'T'+stamp[2]+':00-06:00'):NaN;
  const actualizado=new Date(Number.isFinite(local)&&local<=now+5*60*1000?local:now).toISOString();
  return {actualizado,moneda:'USD',total:items.length,items};
}
async function readSource(name,token,fetcher,pageKey){
  if(name==='samuel')return feeds.samuelApi(await readProvider(SAMUEL,{Accept:'application/json'},fetcher,true));
  if(typeof pageKey==='string'&&pageKey.trim())return feeds.split(splitPage(await readProvider(SPLIT_PAGE+encodeURIComponent(pageKey.trim()),{Accept:'text/html'},fetcher)));
  if(typeof token!=='string'||!token.trim())throw Error('Provider secret missing');
  return feeds.split(await readProvider(SPLIT,{Accept:'application/json','X-API-Key':token},fetcher));
}
const order=(a,b)=>'TSJ'.indexOf(a)-'TSJ'.indexOf(b);
// Public products of one provider, taken from an older combined snapshot. Used
// once, when no separate copy was saved yet; shared variants keep only the
// part the other provider confirms.
// Last time each provider answered before separate copies were saved: Split
// stopped answering on 2026-12-04, and the first separated run published a
// later time for it. Only used while no separate copy exists.
const LAST_KNOWN={split:'2026-12-04T20:36:05.531Z'};
export function sourceFromSnapshot(name,snapshot){
  if(snapshot?.schemaVersion!==1||!Array.isArray(snapshot.products)||!Number.isFinite(Date.parse(snapshot.updatedAt)))return null;
  const mine=INITIALS[name],times=[snapshot.updatedAt,snapshot.sourceCheckedAt?.[mine[0]],LAST_KNOWN[name]].filter(t=>Number.isFinite(Date.parse(t)));
  const checkedAt=times.reduce((a,b)=>Date.parse(a)<=Date.parse(b)?a:b);
  return {checkedAt,products:snapshot.products.filter(p=>Array.isArray(p.sourceInitials)&&p.sourceInitials.length&&p.sourceInitials.every(i=>mine.includes(i))).map(({addedAt,...p})=>p)};
}
export async function collectSources(token,{fetcher=fetch,now=Date.now,previous=null,skipped=[],notices=[],saved={},splitPageKey=''}={}){
  const results=await Promise.allSettled(PROVIDERS.map(name=>readSource(name,token,fetcher,splitPageKey)));
  const checked=now(),checkedAt=new Date(checked).toISOString(),parts={},fresh=[],failed=[];
  results.forEach((result,i)=>{
    const name=PROVIDERS[i];
    if(result.status==='fulfilled'){
      try{const built=catalog.buildCatalog({version:1,checkedAt,providers:{samuel:EMPTY,split:EMPTY,[name]:result.value}},checked,null,skipped,notices);parts[name]={checkedAt,products:built.products};fresh.push(name);return;}
      catch{}
    }
    failed.push(name);
    const old=saved[name];
    if(old&&Array.isArray(old.products)&&Number.isFinite(Date.parse(old.checkedAt)))parts[name]=old;
  });
  if(!fresh.length)throw Error('Providers unavailable');
  const products=new Map(),sourceCheckedAt={};
  for(const name of PROVIDERS){
    const part=parts[name];if(!part)continue;
    for(const initial of INITIALS[name])sourceCheckedAt[initial]=part.checkedAt;
    for(const p of part.products){
      const existing=products.get(p.id);
      if(existing){existing.quantity+=p.quantity;for(const s of p.sourceInitials)if(!existing.sourceInitials.includes(s))existing.sourceInitials.push(s);existing.sourceInitials.sort(order);}
      else{const {addedAt,...copy}=p;products.set(p.id,{...copy,sourceInitials:[...p.sourceInitials]});}
    }
  }
  if(previous?.schemaVersion===1&&Array.isArray(previous.products)){
    const known=new Map(previous.products.map(p=>[p.id,p]));
    const identity=p=>JSON.stringify([p.manufacturer,p.model,p.capacity,p.color,p.condition,p.grade,p.battery,p.cycles??null,p.sim,p.box??null,p.ram||'',p.observations]);
    const variants=new Map(previous.products.map(p=>[identity(p),p]));
    for(const p of products.values()){
      const old=known.get(p.id)||variants.get(identity(p)),date=old?.addedAt;
      if(Number.isFinite(Date.parse(date))&&Date.parse(date)<=checked)p.addedAt=date;
      else if(!old)p.addedAt=checkedAt;
    }
  }
  const output={schemaVersion:1,brand:'Lunivo',currency:'USD',updatedAt:checkedAt,sourceCheckedAt,products:[...products.values()].sort((a,b)=>a.model.localeCompare(b.model,'es',{numeric:true})||a.priceCents-b.priceCents)};
  return {output,parts,fresh,failed};
}
export async function collectCatalog(token,{fetcher=fetch,now=Date.now,previous=null,skipped=[]}={}){
  if(typeof token!=='string'||!token.trim())throw Error('Provider secret missing');
  const [samuel,split]=await Promise.all([
    readProvider(SAMUEL,{Accept:'application/json'},fetcher,true),
    readProvider(SPLIT,{Accept:'application/json','X-API-Key':token},fetcher)
  ]);
  const checked=now();
  return catalog.buildCatalog({version:1,checkedAt:new Date(checked).toISOString(),providers:{samuel:feeds.samuelApi(samuel),split:feeds.split(split)}},checked,previous,skipped);
}

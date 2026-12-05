import feeds from '../../feeds-core.js';
import catalog from '../../scripts/catalog-core.cjs';

const SAMUEL='https://script.google.com/macros/s/AKfycbweF6GVeLUBF6zIiUuPS6CsVSzKyabDV1kHrXgehpmQKnXVa40yqGPw6ltA3fjebQCLxw/exec?fn=getCatalogo&a=%5B%5D';
const SPLIT='https://split-crm.splitelsalvador.workers.dev/api/v1/inventario';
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
async function readSource(name,token,fetcher){
  if(name==='samuel')return feeds.samuelApi(await readProvider(SAMUEL,{Accept:'application/json'},fetcher,true));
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
export async function collectSources(token,{fetcher=fetch,now=Date.now,previous=null,skipped=[],saved={}}={}){
  const results=await Promise.allSettled(PROVIDERS.map(name=>readSource(name,token,fetcher)));
  const checked=now(),checkedAt=new Date(checked).toISOString(),parts={},fresh=[],failed=[];
  results.forEach((result,i)=>{
    const name=PROVIDERS[i];
    if(result.status==='fulfilled'){
      try{const built=catalog.buildCatalog({version:1,checkedAt,providers:{samuel:EMPTY,split:EMPTY,[name]:result.value}},checked,null,skipped);parts[name]={checkedAt,products:built.products};fresh.push(name);return;}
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

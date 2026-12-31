// Good-morning summary, once a day. KV `morning` {day,units,hidden} is the inventory of
// the last summary: today's is compared with it to know what came in and what left.
import {devices,escape,money,title} from './core.mjs';
import {recipients,tell} from './people.mjs';
const zone='America/El_Salvador',day=864e5;
const part=(now,options)=>new Intl.DateTimeFormat('es-SV',{timeZone:zone,...options}).format(now);
const today=now=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const hour=now=>Number(new Intl.DateTimeFormat('en-US',{timeZone:zone,hour:'2-digit',hourCycle:'h23'}).format(now));
function stock(variants){
  const units={},hidden=new Set();
  for(const v of variants){units[title(v)]=(units[title(v)]||0)+v.quantity;if(v.item?.status==='hidden')hidden.add(title(v));}
  return {units,hidden:[...hidden]};
}
// Compared by model, capacity and color: a new battery reading or price is not a sale.
function difference(from,to,skip){
  return Object.entries(to).map(([name,n])=>[name,n-(from[name]||0)]).filter(([name,n])=>n>0&&!skip.has(name)).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'es',{numeric:true}));
}
function section(heading,rows,limit=6){
  const total=rows.reduce((n,[,units])=>n+units,0);
  return rows.length?['',`${heading}: <b>${devices(total)}</b>`,...rows.slice(0,limit).map(([name,n])=>`• ${escape(name)}${n>1?` (${n})`:''}`),...(rows.length>limit?[`… y ${rows.length-limit} modelos más`]:[])]:[];
}
export function text({variants},before,role,{now,missing=0}){
  const current=stock(variants),viewer=role==='viewer',skip=new Set(viewer?[...current.hidden,...(before.hidden||[])]:[]);
  const shown=variants.filter(v=>v.item?.status!=='hidden'),reserved=shown.filter(v=>v.item?.status==='reserved');
  const came=difference(before.units,current.units,skip),left=difference(current.units,before.units,skip);
  const old=shown.filter(v=>v.added&&now-v.added>30*day&&v.item?.status!=='reserved').sort((a,b)=>a.added-b.added);
  return ['☀️ <b>Buenos días</b>',escape(part(now,{weekday:'long',day:'numeric',month:'long'})),'',`📱 En la web: <b>${devices(shown.reduce((n,v)=>n+v.quantity,0))}</b> en ${shown.length} opciones`,
    ...section('🆕 Entraron',came),...section('📤 Ya no están',left),...(came.length||left.length?[]:['','😴 Sin movimientos desde el último resumen.']),
    ...(reserved.length?['',`⏳ Apartados: <b>${reserved.length}</b>`,...reserved.slice(0,6).map(v=>'• '+escape(title(v))),...(reserved.length>6?[`… y ${reserved.length-6} más`]:[])]:[]),
    ...(old.length?['','🐢 Llevan más tiempo sin salir:',...old.slice(0,3).map(v=>`• ${escape(title(v))} · ${money(v.price)} · ${Math.floor((now-v.added)/day)} días`)]:[]),
    ...(missing&&!viewer?['',`📷 Sin foto: ${missing} (/sinfoto)`]:[])].join('\n');
}
// `load` gives the inventory and `missing` counts devices without a photo.
export async function morning(env,{load,missing,keyboard,now=Date.now()}){
  const before=await env.ACCESS.get('morning','json'),date=today(now);
  if(before&&(before.day===date||hour(now)<8||hour(now)>=12))return 0;
  const data=await load(),save=()=>env.ACCESS.put('morning',JSON.stringify({day:date,...stock(data.variants)}));
  // The first time there is nothing to compare with.
  if(!before){await save();return 0;}
  const to=await recipients(env,'day');if(!to.length){await save();return 0;}
  const count=await missing(data).catch(()=>0),delivered=await tell(env,to,role=>({text:text(data,before,role,{now,missing:count}),reply_markup:keyboard}));
  if(delivered)await save();
  return delivered;
}

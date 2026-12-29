// Watches lunivosv.com from outside, as a visitor sees it. The compatibility flag
// global_fetch_strictly_public makes these requests go through the public address.
// KV: `web-down` {at,problem} while it fails, `web-check` {at,problem} about once an hour.
import {escape} from './core.mjs';
import {recipients,tell} from './people.mjs';
const site='https://lunivosv.com';
const parts=[
  ['/','La página principal',text=>text.includes('id="products"')],
  ['/catalog.js','El programa del catálogo',text=>text.length>5000],
  ['/inventory.json','La lista de equipos',text=>JSON.parse(text).products.length>0]
];
// Returns null when everything works, or the first problem in plain words.
export async function check(){
  const problems=await Promise.all(parts.map(async([path,name,valid])=>{
    let response,text;
    try{response=await fetch(site+path,{headers:{'user-agent':'lunivo-vigilante','cache-control':'no-cache'},signal:AbortSignal.timeout(15000)});text=await response.text();}
    catch{return name+' no responde.';}
    if(!response.ok)return `${name} responde con error ${response.status}.`;
    try{if(valid(text))return null;}catch{}
    return name+' no llega bien.';
  }));
  return problems.find(Boolean)||null;
}
const wait=ms=>new Promise(done=>setTimeout(done,ms));
const duration=ms=>{const m=Math.max(1,Math.round(ms/60000)),h=Math.floor(m/60);return h?`${h} h ${m%60} min`:`${m} min`;};
const clock=at=>new Intl.DateTimeFormat('es-SV',{timeZone:'America/El_Salvador',timeStyle:'short'}).format(at);
export async function watch(env,{pause=20000,now=Date.now}={}){
  let problem=await check();
  // A single failure can be a hiccup of the network; three in a row are not.
  for(let i=0;i<2&&problem;i++){await wait(pause);problem=await check();}
  const down=await env.ACCESS.get('web-down','json'),last=await env.ACCESS.get('web-check','json');
  if(!last||now()-last.at>55*60000||last.problem!==problem)await env.ACCESS.put('web-check',JSON.stringify({at:now(),problem}));
  if(problem&&!down){
    const people=await recipients(env,'web'),sent=await tell(env,people,()=>({text:`🔴 <b>La web tiene un problema</b>\n${escape(problem)}\n\nLo comprobé tres veces seguidas (${escape(clock(now()))}). Te aviso cuando vuelva a funcionar.`,reply_markup:{inline_keyboard:[[{text:'🌐 Abrir la web',url:site+'/'}]]}}));
    if(sent||!people.length)await env.ACCESS.put('web-down',JSON.stringify({at:now(),problem}));
  }
  if(!problem&&down){
    await tell(env,await recipients(env,'web'),()=>({text:`🟢 <b>La web ya funciona</b>\nEstuvo con problemas unos ${duration(now()-down.at)}.`}));
    await env.ACCESS.delete('web-down');
  }
  return problem;
}
export async function report(env){
  const problem=await check(),last=await env.ACCESS.get('web-check','json');
  return {text:(problem?`🔴 <b>La web tiene un problema</b>\n${escape(problem)}`:'🟢 <b>La web funciona bien</b>\nRevisé la página principal, el catálogo y la lista de equipos.')+'\n\n'+(last?'La reviso sola cada 5 minutos, día y noche.':'La primera revisión automática todavía no ha corrido.')};
}

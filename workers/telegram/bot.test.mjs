// The bot runs here against the real inventory and share Workers; only Telegram is simulated.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {CatalogStore} from '../catalog/worker.mjs';
import bot,{search,parsePrice} from './src/index.mjs';
const adminKey='fixture-admin-key-'.repeat(4),owner=111,stranger=222,code='invitacion-de-prueba-123456';
globalThis.caches={default:{match:async()=>undefined,put:async()=>{},delete:async()=>true}};
const shareUrl=new URL('../share/src/',import.meta.url);
const shareCode=fs.readFileSync(new URL('index.mjs',shareUrl),'utf8').replace("'./customization-core.cjs'",JSON.stringify(new URL('customization-core.cjs',shareUrl).href)).replace(/^import (\w+) from '\.\/admin\/[^']+';$/gm,"const $1='';");
const share=(await import('data:text/javascript,'+encodeURIComponent(shareCode))).default;
const device=(id,model,capacity,color,priceCents,extra={})=>({id:id.repeat(20),manufacturer:model.startsWith('iPhone')?'Apple':'Samsung',model,capacity,color,condition:'Seminuevo',grade:'',battery:'100%',observations:[],cycles:null,sim:'Por confirmar',box:null,ram:'',priceCents,quantity:1,available:true,sourceInitials:['S'],addedAt:new Date().toISOString(),...extra});
const products=[device('1','iPhone 13','128 GB','Negro',35000,{quantity:2}),device('2','iPhone 13 Pro','256 GB','Azul',45000),device('3','Samsung S24 Ultra','256 GB','Gris',70000,{addedAt:'2026-01-01T00:00:00Z'})];
const kv=()=>{const rows=new Map();return {rows,get:async(key,type)=>{const value=rows.get(key)??null;return value!==null&&(type==='json'||type?.type==='json')?JSON.parse(value):value;},put:async(key,value)=>{rows.set(key,value);},delete:async key=>{rows.delete(key);}};};
const sha=async text=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))).toString('hex');

async function setup({pair=true}={}){
  const rows=new Map([['public',JSON.stringify({schemaVersion:1,brand:'Lunivo',currency:'USD',updatedAt:new Date().toISOString(),products})]]);
  const sql={exec(query,...args){if(query.startsWith('SELECT'))return {toArray:()=>rows.has(args[0])?[{data:rows.get(args[0])}]:[]};if(query.startsWith('INSERT'))rows.set(args[0],args[1]);return {toArray:()=>[]};}};
  const store=new CatalogStore({storage:{sql,setAlarm(){},getAlarm(){return null;}},waitUntil(){},blockConcurrencyWhile:f=>f()},{CATALOG_ADMIN_TOKEN:adminKey});
  const INVENTORY={fetch:request=>store.fetch(request)},BACKUP=kv(),shareEnv={INVENTORY,BACKUP,ASSETS:{fetch:async()=>new Response('{}',{status:404})}};
  const env={TELEGRAM_BOT_TOKEN:'1:fixture',CATALOG_ADMIN_TOKEN:adminKey,ACCESS:kv(),INVENTORY,SHARE:{fetch:request=>share.fetch(request,shareEnv,{waitUntil(){}})}};
  const sent=[];globalThis.fetch=async(url,options)=>{sent.push({method:String(url).split('/').pop(),...JSON.parse(options.body)});return Response.json({ok:true,result:{username:'fixture_bot'}});};
  const post=async(update,secret)=>{sent.length=0;const response=await bot.fetch(new Request('https://lunivosv.com/telegram/webhook',{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret??await sha('lunivo-webhook:'+env.TELEGRAM_BOT_TOKEN)},body:JSON.stringify(update)}),env);return {status:response.status,messages:sent.filter(m=>m.method!=='answerCallbackQuery')};};
  const chat={id:9,type:'private'};
  const say=async(text,{id=owner,reply,type='private'}={})=>(await post({message:{chat:{...chat,type},from:{id},text,...(reply?{reply_to_message:{from:{is_bot:true},text:reply}}:{})}})).messages.at(-1);
  const tap=async(data,id=owner)=>(await post({callback_query:{id:'q',from:{id},data,message:{message_id:5,chat}}})).messages.at(-1);
  await env.ACCESS.put('invite:'+await sha(code),'1');if(pair)await say('/start '+code);
  return {env,rows,BACKUP,post,say,tap,sent};
}
const buttons=message=>message.reply_markup.inline_keyboard.flat();
const press=(message,label)=>{const found=buttons(message).find(b=>b.text.includes(label));assert(found,'Falta el botón '+label);assert(Buffer.byteLength(found.callback_data)<=64);return found.callback_data;};
const saved=s=>JSON.parse(s.rows.get('customizations')||'{"overrides":{}}').overrides;

test('only the invited person gets answers; the invitation works once',async()=>{
  const s=await setup({pair:false});
  assert.equal((await s.say('iphone')).text,'Este bot es privado.');
  assert.equal((await s.say('/start '+'x'.repeat(30))).text,'Este bot es privado.');
  assert.match((await s.say('/start '+code)).text,/ya puede administrar/);
  assert.equal((await s.say('/start '+code,{id:stranger})).text,'Este bot es privado.');
  assert.equal(await s.tap('l|0|/resumen',stranger),undefined);
  assert.equal(await s.say('iphone',{type:'group'}),undefined);
  assert.match((await s.say('iphone')).text,/2 opciones · 3 equipos/);
});
test('requests that do not come from Telegram are rejected',async()=>{
  const s=await setup(),update={message:{chat:{id:9,type:'private'},from:{id:owner},text:'/resumen'}};
  const result=await s.post(update,'otro');assert.equal(result.status,401);assert.deepEqual(result.messages,[]);
  assert.equal((await bot.fetch(new Request('https://lunivosv.com/telegram/webhook'),s.env)).status,404);
});
test('search understands everyday questions without mixing numbers',()=>{
  const variants=products.map(p=>({p})),models=text=>search(variants,text).map(v=>v.p.model);
  assert.deepEqual(models('¿Cuánto cuesta el iPhone 13 de 128 GB?'),['iPhone 13']);
  assert.deepEqual(models('13 pro'),['iPhone 13 Pro']);assert.deepEqual(models('s24'),['Samsung S24 Ultra']);
  assert.deepEqual(models('iphones azul'),['iPhone 13 Pro']);assert.deepEqual(models('iphone 1'),[]);assert.deepEqual(models('hay'),[]);
});
test('prices accept common formats and reject ambiguous ones',()=>{
  for(const [text,cents] of [['350',35000],['$349.50',34950],['1,200',120000],['1200 USD',120000],['349,5',34950]])assert.equal(parsePrice(text),cents,text);
  for(const text of ['1.200','abc','0','-5','350 o 400','9999999',''])assert.equal(parsePrice(text),null,text);
});
test('a price changes only after confirming, and can return to automatic',async()=>{
  const s=await setup();let m=await s.tap(press(await s.say('iphone 13 128'),'iPhone 13'));
  assert.match(m.text,/\$350\.00<\/b> \(automático\)/);assert.match(m.text,/2 unidades iguales/);
  const question=await s.tap(press(m,'Cambiar precio'));assert(question.reply_markup.force_reply);
  assert.match((await s.say('mucho',{reply:question.text})).text,/No entendí ese precio/);
  m=await s.say('340',{reply:question.text});assert.match(m.text,/\$350\.00 → <b>\$340\.00/);assert.match(m.text,/debajo del precio automático/);assert.deepEqual(saved(s),{});
  const confirm=press(m,'Sí, cambiar');m=await s.tap(confirm);assert.match(m.text,/Precio cambiado/);assert.equal(Object.values(saved(s))[0].priceCents,34000);
  // Pressing the old button again must not apply the change twice or fail.
  assert.match((await s.tap(confirm)).text,/ya es \$340\.00/);
  m=await s.tap(press(await s.tap(press(m,'Precio automático')),'Sí, volver'));assert.match(m.text,/\$350\.00<\/b> \(automático\)/);assert.deepEqual(saved(s),{});
});
test('changing the price keeps the photos chosen in the panel',async()=>{
  const s=await setup(),images=[{url:'https://cdn.example.com/a.jpg',width:900,height:900,label:'Frente'}];
  let m=await s.tap(press(await s.say('s24'),'S24'));const key=press(m,'Actualizar').split('|')[1];
  const put=await s.env.INVENTORY.fetch(new Request('https://x/admin/customizations',{method:'PUT',headers:{authorization:'Bearer '+adminKey,'content-type':'application/json'},body:JSON.stringify({key,productId:'3'.repeat(20),expectedRevision:0,expectedEdit:null,patch:{priceCents:69000,images}})}));assert.equal(put.status,200);
  m=await s.say('680',{reply:`#precio_${key}`});await s.tap(press(m,'Sí, cambiar'));assert.deepEqual(saved(s)[key],{priceCents:68000,images});
  m=await s.tap('A|'+key);assert.deepEqual(saved(s)[key],{priceCents:null,images});
});
test('a confirmation is refused when the price changed meanwhile',async()=>{
  const s=await setup(),key=press(await s.say('s24'),'S24').split('|')[1];
  assert.match((await s.tap(`P|${key}|50000|60000`)).text,/El precio cambió a \$700\.00/);assert.deepEqual(saved(s),{});
});
test('reserve, hide and public comments are saved without losing each other',async()=>{
  const s=await setup(),items=()=>Object.values(JSON.parse(s.BACKUP.rows.get('listing')).items);
  let m=await s.tap(press(await s.say('13 pro'),'13 Pro'));m=await s.tap(press(m,'Apartar'));assert.match(m.text,/apartado/);assert.deepEqual(items(),[{status:'reserved'}]);
  const question=await s.tap(press(m,'Comentario'));assert.match(question.text,/clientes/);
  m=await s.say('Incluye <caja>',{reply:question.text});assert.match(m.text,/Incluye &lt;caja&gt;/);assert.deepEqual(items(),[{status:'reserved',note:'Incluye <caja>'}]);
  assert.match((await s.say('/apartados')).text,/1 opciones/);
  m=await s.tap(press(m,'Ocultar'));assert.match(m.text,/Oculto/);assert.deepEqual(items(),[{status:'hidden',note:'Incluye <caja>'}]);
  assert.match((await s.say('/resumen')).text,/Total visible: 2 opciones · 3 equipos/);
  m=await s.tap(press(m,'Mostrar'));m=await s.tap(press(m,'Borrar comentario'));assert.deepEqual(items(),[]);
});
test('activation reports missing secrets and a wrong admin key without showing them',async()=>{
  const s=await setup(),open=async env=>{const r=await bot.fetch(new Request('https://lunivosv.com/telegram/activar'),env);return [r.status,await r.text()];};
  assert.deepEqual(await open({...s.env,TELEGRAM_BOT_TOKEN:''}),[503,'Falta guardar en Cloudflare: TELEGRAM_BOT_TOKEN.\n']);
  assert.match((await open({...s.env,CATALOG_ADMIN_TOKEN:'mal'}))[1],/clave de administración/);
  const [status,text]=await open(s.env);assert.equal(status,200);assert.match(text,/@fixture_bot/);
  const hook=s.sent.find(m=>m.method==='setWebhook');assert.equal(hook.url,'https://lunivosv.com/telegram/webhook');assert.equal(hook.secret_token.length,64);
  assert.match((await s.say('iphone')).text,/2 opciones/);
});

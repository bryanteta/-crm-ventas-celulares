// The bot runs here against the real inventory and share Workers; only Telegram is simulated.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {CatalogStore} from '../catalog/worker.mjs';
import bot,{search,parsePrice,alertMissing,alertNew,morning} from './src/index.mjs';
import {watch} from './src/health.mjs';
const adminKey='fixture-admin-key-'.repeat(4),owner=111,stranger=222,code='invitacion-de-prueba-123456';
globalThis.caches={default:{match:async()=>undefined,put:async()=>{},delete:async()=>true}};
const shareUrl=new URL('../share/src/',import.meta.url);
const shareCode=fs.readFileSync(new URL('index.mjs',shareUrl),'utf8').replace("'./customization-core.cjs'",JSON.stringify(new URL('customization-core.cjs',shareUrl).href)).replace(/^import (\w+) from '\.\/admin\/[^']+';$/gm,"const $1='';");
const share=(await import('data:text/javascript,'+encodeURIComponent(shareCode))).default;
const device=(id,model,capacity,color,priceCents,extra={})=>({id:id.repeat(20),manufacturer:model.startsWith('iPhone')?'Apple':'Samsung',model,capacity,color,condition:'Seminuevo',grade:'',battery:'100%',observations:[],cycles:null,sim:'Por confirmar',box:null,ram:'',priceCents,quantity:1,available:true,sourceInitials:['S'],addedAt:new Date().toISOString(),...extra});
const products=[device('1','iPhone 13','128 GB','Negro',35000,{quantity:2}),device('2','iPhone 13 Pro','256 GB','Azul',45000),device('3','Samsung S24 Ultra','256 GB','Gris',70000,{addedAt:'2026-01-01T00:00:00Z'})];
const kv=()=>{const rows=new Map();return {rows,get:async(key,type)=>{const value=rows.get(key)??null;if(value!==null&&type==='arrayBuffer')return value.buffer;return value!==null&&(type==='json'||type?.type==='json')?JSON.parse(value):value;},put:async(key,value)=>{rows.set(key,value);},delete:async key=>{rows.delete(key);}};};
let clock=0;const realNow=Date.now;Date.now=()=>realNow()+clock;
const jpeg=n=>new Uint8Array([0xff,0xd8,0xff,n]);
const sizes=(n,width=1280)=>[{file_id:'s'+n,width:90,height:90},{file_id:'f'+n,width,height:width}];
const sha=async text=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))).toString('hex');

async function setup({pair=true,photos=['iPhone 13|Negro']}={}){
  // Move past the one-minute memory of photo names left by the previous test.
  clock+=120000;
  const rows=new Map([['public',JSON.stringify({schemaVersion:1,brand:'Lunivo',currency:'USD',updatedAt:new Date().toISOString(),products})]]);
  const sql={exec(query,...args){if(query.startsWith('SELECT'))return {toArray:()=>rows.has(args[0])?[{data:rows.get(args[0])}]:[]};if(query.startsWith('INSERT'))rows.set(args[0],args[1]);return {toArray:()=>[]};}};
  const store=new CatalogStore({storage:{sql,setAlarm(){},getAlarm(){return null;}},waitUntil(){},blockConcurrencyWhile:f=>f()},{CATALOG_ADMIN_TOKEN:adminKey});
  const INVENTORY={fetch:request=>store.fetch(request)},BACKUP=kv(),shareEnv={INVENTORY,BACKUP,ASSETS:{fetch:async()=>new Response('{}',{status:404})}};
  const env={TELEGRAM_BOT_TOKEN:'1:fixture',CATALOG_ADMIN_TOKEN:adminKey,ACCESS:kv(),INVENTORY,SHARE:{fetch:request=>new URL(request.url).pathname==='/product-images.json'?Response.json({version:2,products:Object.fromEntries(photos.map(n=>[n,{model:n}])),unavailable:{'iPhone 13 Pro|Azul':{model:'iPhone 13 Pro'}}}):share.fetch(request,shareEnv,{waitUntil(){}})}};
  const sent=[];globalThis.fetch=async(url,options)=>{
    if(String(url).includes('/file/bot'))return new Response(jpeg(Number(String(url).split('/').pop().slice(1))));sent.push({method:String(url).split('/').pop(),...JSON.parse(options.body)});return Response.json({ok:true,result:{username:'fixture_bot',file_path:'photos/'+JSON.parse(options.body).file_id}});};
  const post=async(update,secret)=>{sent.length=0;const response=await bot.fetch(new Request('https://lunivosv.com/telegram/webhook',{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret??await sha('lunivo-webhook:'+env.TELEGRAM_BOT_TOKEN)},body:JSON.stringify(update)}),env);return {status:response.status,messages:sent.filter(m=>!['answerCallbackQuery','getFile'].includes(m.method))};};
  const chat={id:9,type:'private'};
  const say=async(text,{id=owner,reply,type='private'}={})=>(await post({message:{chat:{...chat,type},from:{id},text,...(reply?{reply_to_message:{from:{is_bot:true},text:reply}}:{})}})).messages.at(-1);
  const tap=async(data,id=owner,source)=>(await post({callback_query:{id:'q',from:{id},data,message:{message_id:5,chat,...(source?{reply_to_message:source}:{})}}})).messages.at(-1);
  const photo=async(n,{caption,reply,album,width,id=owner}={})=>(await post({message:{message_id:7,chat,from:{id},photo:sizes(n,width),caption,...(album?{media_group_id:album}:{}),...(reply?{reply_to_message:{from:{is_bot:true},text:reply}}:{})}})).messages.at(-1);
  await env.ACCESS.put('invite:'+await sha(code),'1');if(pair)await say('/start '+code);
  return {env,rows,BACKUP,post,say,tap,photo,sent};
}
const buttons=message=>message.reply_markup.inline_keyboard.flat();
const press=(message,label)=>{
  // A search with a single result opens the device instead of a list.
  const open=message.text.startsWith('<b>'+message.text.slice(3).split(' · ')[0])&&message.text.includes(label)&&!buttons(message).some(b=>b.text.includes(label))&&buttons(message).find(b=>b.text==='🔄 Actualizar');if(open)return open.callback_data;
  const found=buttons(message).find(b=>b.text.includes(label));assert(found,'Falta el botón '+label);assert(Buffer.byteLength(found.callback_data)<=64);return found.callback_data;};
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
test('devices without a photo are listed; hidden ones and those with own photos are not',async()=>{
  const s=await setup();let m=await s.say('/sinfoto');assert.match(m.text,/2 opciones/);
  assert.match((await s.tap(press(m,'S24'))).text,/⚠️ sin foto/);
  assert.match((await s.tap(press(await s.say('iphone 13 128'),'iPhone 13'))).text,/Fotos: automáticas/);
  await s.tap(press(await s.tap(press(m,'S24')),'Ocultar'));assert.match((await s.say('/sinfoto')).text,/1 opciones/);
  const none=await setup({photos:products.map(p=>p.model+'|'+p.color)});assert.match((await none.say('/sinfoto')).text,/Todos los equipos visibles tienen foto/);
});
test('an album answered to the question is saved in order, published and can be undone',async()=>{
  const s=await setup();let m=await s.tap(press(await s.say('s24'),'S24'));const key=press(m,'Actualizar').split('|')[1];
  const question=await s.tap(press(m,'Agregar fotos'));assert.match(question.text,/clientes las verán/);
  assert.match((await s.say('hola',{reply:question.text})).text,/necesito una foto/);
  await s.photo(1,{reply:question.text,album:'A'});m=await s.photo(2,{album:'A'});assert.match(m.text,/Foto 2 guardada/);
  const images=saved(s)[key].images;assert.deepEqual(images.map(i=>i.label),['Vista 1','Vista 2']);assert.equal(saved(s)[key].priceCents,null);
  const open=url=>bot.fetch(new Request(url),s.env,{waitUntil(){}}),file=await open(images[0].url);
  assert.equal(file.headers.get('content-type'),'image/jpeg');assert.deepEqual(new Uint8Array(await file.arrayBuffer()),jpeg(1));
  assert.equal((await open('https://lunivosv.com/telegram/foto/'+'0'.repeat(32)+'.jpg')).status,404);
  assert.match((await s.photo(2,{reply:question.text})).text,/Foto 2 guardada/);assert.equal(saved(s)[key].images.length,2);
  m=await s.tap(press(m,'Quitar esta foto'));assert.equal(saved(s)[key].images.length,1);
  m=await s.tap(press(await s.tap(press(m,'Quitar fotos')),'Sí, quitar'));assert.deepEqual(saved(s),{});
});
test('a loose photo is published only after choosing the device',async()=>{
  const s=await setup();let m=await s.photo(3,{caption:'s24 ultra'});assert.match(m.text,/De qué equipo/);assert.equal(m.reply_parameters.message_id,7);assert.deepEqual(saved(s),{});
  assert.match((await s.tap(press(m,'Cancelar'))).text,/No se cambió nada/);assert.deepEqual(saved(s),{});
  assert.match((await s.tap(press(m,'S24'))).text,/Ya no encuentro esa foto/);
  assert.match((await s.tap(press(m,'S24'),owner,{photo:sizes(3)})).text,/Foto 1 guardada/);assert.equal(Object.values(saved(s))[0].images.length,1);
  assert.equal(buttons(await s.photo(4)).length,2,'sin nombre ofrece solo el equipo sin foto y Cancelar');
});
test('small photos, files, strangers and a ninth photo do not change the web',async()=>{
  const s=await setup(),key=press(await s.say('s24'),'S24').split('|')[1],reply='#foto_'+key;
  assert.match((await s.photo(1,{reply,width:200})).text,/muy pequeña/);
  assert.match((await s.post({message:{chat:{id:9,type:'private'},from:{id:owner},document:{file_id:'d'}}})).messages[0].text,/como foto/);
  assert.equal((await s.photo(1,{reply,id:stranger})).text,'Este bot es privado.');assert.deepEqual(saved(s),{});
  for(let n=1;n<=8;n++)await s.photo(n,{reply});assert.match((await s.photo(9,{reply})).text,/ocho fotos/);assert.equal(saved(s)[key].images.length,8);
});
test('photos can be reused in equal devices without a photo',async()=>{
  products.push(device('4','Samsung S24 Ultra','512 GB','Gris',80000));
  try{
    const s=await setup(),key=press(await s.say('s24 256'),'256').split('|')[1];
    let m=await s.photo(1,{reply:'#foto_'+key});assert.match(m.text,/otra opción/);m=await s.tap(press(m,'Usar en las iguales'));assert.match(m.text,/copiadas/);
    const all=Object.values(saved(s));assert.equal(all.length,2);assert.deepEqual(all[0].images,all[1].images);
  }finally{products.pop();}
});
test('alerts tell once about each device, and can be silenced',async()=>{
  const s=await setup();s.sent.length=0;
  assert.equal(await alertMissing(s.env),2);assert.equal(s.sent.length,1);assert.equal(s.sent[0].chat_id,owner);assert.match(s.sent[0].text,/Hay 2 equipos sin foto/);
  assert.equal(await alertMissing(s.env),0);
  products.push(device('5','iPhone 15','128 GB','Rosa',50000));
  try{
    s.rows.set('public',JSON.stringify({schemaVersion:1,brand:'Lunivo',currency:'USD',updatedAt:new Date().toISOString(),products}));
    const other=await setup();await other.env.ACCESS.put('alerted',s.env.ACCESS.rows.get('alerted'));
    const menu=await other.say('/avisos');assert.match((await other.tap(press(menu,'sin foto'))).reply_markup.inline_keyboard[1][0].text,/silenciado/);assert.equal(await alertMissing(other.env),0);
    assert.match((await other.tap(press(menu,'sin foto'))).reply_markup.inline_keyboard[1][0].text,/activado/);other.sent.length=0;
    assert.equal(await alertMissing(other.env),1);assert.match(other.sent[0].text,/un equipo nuevo sin foto/);
  }finally{products.pop();}
});
// Real plans of the web and a card for the black iPhone 13, as in production.
function withWeb(s){
  const inner=s.env.SHARE,plans=JSON.parse(fs.readFileSync(new URL('../../catalogo/payment-plans.json',import.meta.url),'utf8'));
  s.BACKUP.rows.set('img:manifest',JSON.stringify({version:1,products:Object.fromEntries(['iPhone 13|Negro','iPhone 13 Pro|Azul'].map(n=>[n,{model:n.split('|')[0],color:n.split('|')[1],path:'assets/products/'+n.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.jpg',width:612,height:760}]))}));
  s.BACKUP.rows.set('og:index',JSON.stringify(['iphone-13-negro','iphone-13-pro-azul']));
  s.env.SHARE={fetch:async request=>{const path=new URL(request.url).pathname;if(path==='/payment-plans.json')return Response.json(plans);const response=await inner.fetch(request);if(!path.startsWith('/equipo/')||response.status!==200)return response;
    // The share page needs the manifest of the static site, which this fixture does not serve.
    const html=await response.text(),name=/<title>iPhone 13 1/.test(html)?'iphone-13-negro':/<title>iPhone 13 Pro/.test(html)?'iphone-13-pro-azul':'';return new Response(name?html.replace('/og/lunivo.jpg','/og/'+name+'.jpg'):html);}};
  return s;
}
test('the message for the customer has everything needed and nothing private',async()=>{
  const s=withWeb(await setup()),key=press(await s.say('iphone 13 128'),'iPhone 13').split('|')[1];
  let m=await s.tap('d|'+key);assert.equal(m.link_preview_options.url,'https://lunivosv.com/og/iphone-13-negro.jpg?v=3');assert(m.link_preview_options.show_above_text);
  m=await s.tap(press(m,'Texto para el cliente'));assert.equal(m.method,'sendMessage');assert.match(m.link_preview_options.url,/iphone-13-negro/);
  for(const part of [/<b>iPhone 13 · 128 GB · Negro<\/b>/,/Seminuevo/,/Batería 100%/,/De contado: \$350\.00/,/precio regular \$385\.00/,/3 de \$128\.33 · 6 de \$64\.16/,/18 de \$21\.38 · 24 de \$16\.04 \(Promerica, Davivienda y Cuscatlán\)/,/36 de \$10\.69 \(Cuscatlán\)/,/Garantía de 3 meses/,/https:\/\/lunivosv\.com\/equipo\/iphone-13-/])assert.match(m.text,part);
  assert.doesNotMatch(m.text,/Proveedor|Split|TecnoShop|automático|\*/);
  const send=buttons(m)[0].url,text=new URL(send).searchParams.get('text');assert(send.startsWith('https://api.whatsapp.com/send?text='));assert.match(text,/\*De contado: \$350\.00\*/);assert.match(text,/\/equipo\//);assert.doesNotMatch(text,/<b>/);
  // A viewer may send it too; a reserved or hidden device is not offered.
  const guest=333;await s.say('/start '+await inviteAs(s,'Solo consultar'),{id:guest});assert.match((await s.tap('m|'+key,guest)).text,/De contado/);
  await s.tap('s|'+key+'|r');assert.match((await s.tap('m|'+key)).text,/está apartado/);assert(!buttons(await s.tap('d|'+key)).some(b=>b.text.includes('cliente')));
  await s.tap('s|'+key+'|h');m=await s.tap('d|'+key);assert.equal(m.link_preview_options.is_disabled,true);assert.match((await s.tap('m|'+key)).text,/está oculto/);
});
test('searches and new devices show pictures, and one result opens the device',async()=>{
  const s=withWeb(await setup());let all=(await s.post({message:{chat:{id:9,type:'private'},from:{id:owner},text:'iphone'}})).messages;
  assert.deepEqual(all.map(m=>m.method),['sendMediaGroup','sendMessage']);assert.equal(all[0].media.length,2);assert.match(all[1].text,/2 opciones/);assert.equal(all[1].album,undefined);
  all=(await s.post({message:{chat:{id:9,type:'private'},from:{id:owner},text:'🆕 Nuevos'}})).messages;assert.deepEqual(all.map(m=>m.method),['sendMediaGroup','sendMessage']);
  const one=await s.say('iphone 13 pro');assert.match(one.text,/^<b>iPhone 13 Pro/);assert.match(one.link_preview_options.url,/iphone-13-pro-azul/);assert(buttons(one).some(b=>b.text.includes('cliente')));
});
test('each person hears the news and gets the menu once, without /start',async()=>{
  const s=await setup(),text=async()=>(await s.post({message:{chat:{id:9,type:'private'},from:{id:owner},text:'/resumen'}})).messages;
  await s.env.ACCESS.delete('news');let all=await text();assert.equal(all.length,2);assert.match(all[0].text,/novedades/);assert(all[0].reply_markup.is_persistent);assert.match(all[1].text,/Resumen de la web/);
  all=await text();assert.equal(all.length,1);
  await s.env.ACCESS.delete('news');assert.deepEqual((await s.post({message:{chat:{id:9,type:'private'},from:{id:stranger},text:'hola'}})).messages.map(m=>m.text),['Este bot es privado.']);
});
test('the fixed menu works, and is never taken as the answer to a question',async()=>{
  const s=await setup(),welcome=await s.say('/start');assert(welcome.reply_markup.is_persistent);
  const labels=welcome.reply_markup.keyboard.flat().map(b=>b.text);assert.equal(labels.length,4);
  assert.match((await s.say(labels[0])).text,/últimos 7 días/);assert.match((await s.say(labels[1])).text,/Qué equipo buscas/);assert.match((await s.say(labels[2])).text,/apartados/);assert.match((await s.say(labels[3])).text,/Resumen de la web/);
  const key=press(await s.say('s24'),'S24').split('|')[1];assert.match((await s.say(labels[0],{reply:'#comentario_'+key})).text,/últimos 7 días/);assert.equal(s.BACKUP.rows.has('listing'),false);
});
test('news come with the card of the device, or an album when there are several',async()=>{
  const s=withWeb(await setup());await s.env.ACCESS.put('arrived','{}');s.sent.length=0;
  assert.equal(await alertNew(s.env),2);assert.deepEqual(s.sent.map(m=>m.method),['sendMediaGroup','sendMessage']);assert.equal(s.sent[0].media.length,2);assert.match(s.sent[0].media[0].caption,/iPhone 13 · 128 GB · Negro · \$350\.00/);assert.equal(s.sent[1].album,undefined);
  const arrived=JSON.parse(s.env.ACCESS.rows.get('arrived')),[first]=Object.keys(arrived);delete arrived[first];await s.env.ACCESS.put('arrived',JSON.stringify(arrived));s.sent.length=0;
  assert.equal(await alertNew(s.env),1);assert.deepEqual(s.sent.map(m=>m.method),['sendMessage']);assert.match(s.sent[0].link_preview_options.url,/\/og\/iphone-13/);
  // If Telegram refuses the pictures, the news still arrive.
  await s.env.ACCESS.put('arrived','{}');const working=globalThis.fetch;s.sent.length=0;
  globalThis.fetch=async(url,options)=>String(url).endsWith('sendMediaGroup')?Response.json({ok:false},{status:400}):working(url,options);
  assert.equal(await alertNew(s.env),2);assert.deepEqual(s.sent.map(m=>m.method),['sendMessage']);
});
test('the morning summary is sent once a day with what came in and what left',async()=>{
  const s=await setup(),at=text=>Date.parse(text+':00Z');s.sent.length=0;
  assert.equal(await morning(s.env,at('2027-01-04T20:10')),0);assert.equal(s.sent.length,0);
  products.push(device('8','iPhone 15','128 GB','Rosa',50000));const [gone]=products.splice(1,1);
  try{
    const next=await setup();await next.env.ACCESS.put('morning',s.env.ACCESS.rows.get('morning'));await next.say('/start '+await inviteAs(next,'Solo consultar'),{id:guest});
    const hidden=press(await next.say('iphone 15'),'iPhone 15').slice(2);await next.tap('s|'+hidden+'|h');next.sent.length=0;
    assert.equal(await morning(next.env,at('2027-01-05T13:40')),0,'antes de las 8 no envía');
    assert.equal(await morning(next.env,at('2027-01-05T14:10')),2);
    const [mine,theirs]=next.sent;assert.match(mine.text,/Buenos días<\/b>\nmartes, 5 de enero/);assert.match(mine.text,/Entraron: <b>1 equipo<\/b>\n• iPhone 15 · 128 GB · Rosa/);assert.match(mine.text,/Ya no están: <b>1 equipo<\/b>\n• iPhone 13 Pro · 256 GB · Azul/);assert.match(mine.text,/S24 Ultra · 256 GB · Gris · \$700\.00 · \d+ días/);assert(mine.reply_markup.is_persistent);
    assert.equal(theirs.chat_id,guest);assert.doesNotMatch(theirs.text,/iPhone 15/);
    assert.equal(await morning(next.env,at('2027-01-05T14:40')),0);
    next.sent.length=0;assert.equal(await morning(next.env,at('2027-01-06T14:10')),2);assert.match(next.sent[0].text,/Sin movimientos/);
    // Too late in the day it waits for tomorrow; if Telegram fails it tries again.
    assert.equal(await morning(next.env,at('2027-01-07T18:10')),0);const working=globalThis.fetch;
    globalThis.fetch=async()=>Response.json({ok:false},{status:500});assert.equal(await morning(next.env,at('2027-01-08T14:10')),0);
    globalThis.fetch=working;assert.equal(await morning(next.env,at('2027-01-08T14:40')),2);
  }finally{products.splice(1,0,gone);products.pop();}
});
// Invites someone with the owner's buttons and returns the code of the link.
const inviteAs=async(s,label)=>/\?start=(\w+)/.exec((await s.tap(press(await s.say('/invitar'),label))).text)[1];
const guest=333;
test('new devices are announced once, without repeating what was already there',async()=>{
  const s=await setup();s.sent.length=0;
  assert.equal(await alertNew(s.env),0);assert.equal(s.sent.length,0);
  products.push(device('6','iPhone 16','128 GB','Verde',60000,{quantity:2,sourceInitials:['T','J']}),device('7','iPhone 11','64 GB','Rojo',20000,{addedAt:'2026-01-01T00:00:00Z'}));
  try{
    const other=await setup();await other.env.ACCESS.put('arrived',s.env.ACCESS.rows.get('arrived'));other.sent.length=0;
    assert.equal(await alertNew(other.env),1);assert.equal(other.sent.length,1);
    assert.match(other.sent[0].text,/Llegaron 2 equipos nuevos/);assert.match(other.sent[0].text,/iPhone 16 · 128 GB · Verde · <b>\$600\.00<\/b> \(2\)\n   🏪 Proveedor: <b>TecnoShop y Javier<\/b>/);assert.doesNotMatch(other.sent[0].text,/iPhone 11/);
    assert.equal(await alertNew(other.env),0);
    // If Telegram fails, the news is kept for the next time.
    const failed=await setup();await failed.env.ACCESS.put('arrived',s.env.ACCESS.rows.get('arrived'));const working=globalThis.fetch;
    globalThis.fetch=async()=>Response.json({ok:false},{status:500});assert.equal(await alertNew(failed.env),0);
    globalThis.fetch=working;assert.equal(await alertNew(failed.env),1);
  }finally{products.splice(-2);}
});
test('a viewer can look but not change anything, not even with copied buttons or replies',async()=>{
  const s=await setup(),device=press(await s.say('iphone 13 pro'),'Azul'),key=device.slice(2),link=await inviteAs(s,'Solo consultar');
  const joined=await s.post({message:{chat:{id:guest,type:'private'},from:{id:guest,first_name:'Ana <b>'},text:'/start '+link}});
  assert(joined.messages.some(m=>m.chat_id===owner&&/Ana &lt;b&gt;<\/b> ya entró/.test(m.text)));
  assert.match(joined.messages.at(-1).text,/ya puedes consultar/);assert.doesNotMatch(joined.messages.at(-1).text,/cambio|invitar/);
  const menu=joined.messages.find(m=>m.method==='setMyCommands');assert.equal(menu.scope.chat_id,guest);assert(!menu.commands.some(c=>['cambio','invitar','precios','ocultos'].includes(c.command)));
  const as={id:guest};let m=await s.tap(device,guest);
  assert.match(m.text,/\$450\.00/);assert.doesNotMatch(m.text,/Proveedor|automático/);assert.deepEqual(buttons(m).map(b=>b.text),['📤 Texto para el cliente','🔄 Actualizar']);
  for(const data of [`P|${key}|100|45000`,'s|'+key+'|h','p|'+key,'n|'+key,'f|'+key,'q|'+key,'Q|'+key,'A|'+key,'x|'+key,'u|'+key,'c|'+key,'g|'+key,'W|'+key,'X|'+key,'J|'+key,'U|'+key,'i|manager','k|'+guest,'K|'+owner,'l|0|/ocultos','l|0|/precios'])assert.match((await s.tap(data,guest)).text,/⚠️ .*(solo para consultar)/,data);
  for(const text of ['/ocultos','/precios'])assert.match((await s.say(text,as)).text,/solo para consultar/);
  for(const text of ['/cambio pon algo','/cambios','/invitar','/accesos'])assert.match((await s.say(text,as)).text,/quien administra/);
  for(const kind of ['precio','comentario','ajuste'])assert.match((await s.say('10',{...as,reply:`#${kind}_${key}`})).text,/solo para consultar/);
  assert.match((await s.photo(1,{...as,reply:'#foto_'+key})).text,/solo para consultar/);assert.deepEqual(saved(s),{});
  // What is hidden on the web is hidden for a viewer too.
  await s.tap('s|'+key+'|h');assert.match((await s.tap(device,guest)).text,/ya no está/);assert.match((await s.say('iphone 13 pro',as)).text,/No encontré/);assert.doesNotMatch((await s.say('/resumen',as)).text,/Ocultos/);
  assert.match((await s.tap('d|'+key)).text,/oculto/);
});
test('a manager edits devices but cannot change the design or invite; access can be removed',async()=>{
  const s=await setup(),device=press(await s.say('iphone 13 pro'),'Azul'),key=device.slice(2),link=await inviteAs(s,'Administrar');
  assert.match((await s.say('/start '+link,{id:guest})).text,/ya puede administrar/);
  assert.equal((await s.say('/start '+link,{id:stranger})).text,'Este bot es privado.');
  await s.tap('s|'+key+'|r',guest);assert.match((await s.tap('d|'+key)).text,/apartado/);
  for(const data of ['W|'+key,'X|'+key,'J|'+key,'U|'+key,'i|manager','K|'+owner])assert.match((await s.tap(data,guest)).text,/quien administra/,data);
  assert.match((await s.photo(1,{id:guest,caption:'/cambio usa este fondo'})).text,/quien administra/);
  assert.match((await s.say('ok',{id:guest,reply:'#ajuste_'+key})).text,/quien administra/);
  // A second invitation changes what the person can do.
  assert.match((await s.say('/start '+await inviteAs(s,'Solo consultar'),{id:guest})).text,/ya puedes consultar/);assert.match((await s.tap('p|'+key,guest)).text,/solo para consultar/);
  const list=await s.say('/accesos');assert.match(list.text,/Sin nombre: solo consulta/);
  await s.tap(press(await s.tap(press(list,'Quitar a')),'Sí, quitar'));
  assert.equal((await s.say('iphone',{id:guest})).text,'Este bot es privado.');assert.equal(await s.tap(device,guest),undefined);
  assert.match((await s.say('iphone')).text,/2 opciones/);
});
test('each person chooses their alerts; a viewer starts without the missing-photo one',async()=>{
  const s=await setup();await s.say('/start '+await inviteAs(s,'Solo consultar'),{id:guest});await s.env.ACCESS.put('arrived','{}');s.sent.length=0;
  assert.equal(await alertMissing(s.env),2);assert.deepEqual(s.sent.map(m=>m.chat_id),[owner]);s.sent.length=0;
  assert.equal(await alertNew(s.env),2);assert.deepEqual(s.sent.map(m=>m.chat_id),[owner,guest]);
  assert.match(s.sent[0].text,/Proveedor: <b>Split \(Saúl\)<\/b>/);assert.doesNotMatch(s.sent[1].text,/Proveedor|Split/);
  const menu=await s.say('/avisos',{id:guest});assert.deepEqual(buttons(menu).map(b=>b.text.slice(0,2)),['🔔','🔕','🔔','🔔']);
  await s.tap(press(menu,'nuevos'),guest);await s.env.ACCESS.put('arrived','{}');s.sent.length=0;
  assert.equal(await alertNew(s.env),2);assert.deepEqual(s.sent.map(m=>m.chat_id),[owner]);
});
test('a fall of the web is told once, after three failures, and again when it returns',async()=>{
  const s=await setup(),telegramOnly=globalThis.fetch,good={'/':'<main id="products">','/catalog.js':'x'.repeat(6000),'/inventory.json':'{"products":[1]}'};
  let web={},checks=0,time=Date.now();
  globalThis.fetch=async(url,options)=>{const u=new URL(url);if(u.host!=='lunivosv.com')return telegramOnly(url,options);if(u.pathname==='/')checks++;const reply=web[u.pathname]??good[u.pathname];if(reply==='caida')throw Error('sin conexion');return typeof reply==='number'?new Response('error',{status:reply}):new Response(reply);};
  const run=async()=>{s.sent.length=0;await watch(s.env,{pause:0,now:()=>time});return s.sent.map(m=>m.text);};
  assert.deepEqual(await run(),[]);assert.equal(checks,1);
  for(const [failure,words] of [[{'/':'caida'},/página principal no responde/],[{'/':522},/error 522/],[{'/catalog.js':''},/programa del catálogo no llega bien/],[{'/inventory.json':'{"products":[]}'},/lista de equipos no llega bien/],[{'/':'<h1>Otra página</h1>'},/página principal no llega bien/]]){
    web=failure;checks=0;const [text]=await run();assert.match(text,words);assert.equal(checks,3);
    time+=5*60000;assert.deepEqual(await run(),[]);
    assert.match((await s.say('/web')).text,/🔴/);
    time+=60*60000;web={};assert.match((await run())[0],/ya funciona<\/b>\nEstuvo con problemas unos 1 h 5 min/);assert.deepEqual(await run(),[]);
  }
  assert.match((await s.say('/web')).text,/🟢/);
  // One hiccup does not alert.
  web={'/':500};const slow=globalThis.fetch;let n=0;globalThis.fetch=async(url,o)=>{if(new URL(url).pathname==='/'&&++n>1)web={};return slow(url,o);};assert.deepEqual(await run(),[]);
});
test('each schedule runs its own job',async()=>{
  const s=await setup(),telegramOnly=globalThis.fetch,seen=[];
  globalThis.fetch=async(url,options)=>{const u=new URL(url);if(u.host!=='lunivosv.com')return telegramOnly(url,options);seen.push(u.pathname);return new Response({'/':'id="products"','/catalog.js':'x'.repeat(6000)}[u.pathname]||'{"products":[1]}');};
  const config=fs.readFileSync(new URL('wrangler.jsonc',import.meta.url),'utf8'),crons=JSON.parse(/"crons": (\[[^\]]+\])/.exec(config)[1]);assert.equal(crons.length,2);
  s.sent.length=0;await bot.scheduled({cron:crons[0]},s.env);assert.deepEqual(seen,[]);assert.equal(s.sent.length,1);assert(s.env.ACCESS.rows.has('arrived'));
  s.sent.length=0;await bot.scheduled({cron:crons[1]},s.env);assert.equal(seen.length,3);assert.equal(s.sent.length,0);assert(s.env.ACCESS.rows.has('web-check'));
});

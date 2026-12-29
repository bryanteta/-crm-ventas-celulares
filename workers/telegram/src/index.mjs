// Private Telegram bot for Lunivo: look up devices and edit price, status and
// comment. Every read and write goes through the same admin API as the web
// panel, so its validation, conflict checks and key also apply here.
const site='https://lunivosv.com',pageSize=8;
const encoder=new TextEncoder();
const hex=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const webhookSecret=env=>hex('lunivo-webhook:'+env.TELEGRAM_BOT_TOKEN);
const escape=value=>String(value??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const money=cents=>'$'+(cents/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
// Same rule as regularPrice in catalogo/catalog.js.
const regular=cents=>Number((BigInt(cents)*11n+500n)/1000n)*100;
class UserError extends Error{}

async function telegram(env,method,body={}){
  const response=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  // Editing a message to the same text is not a failure.
  if(!data.ok&&!/message is not modified/.test(data.description||''))throw Error('Telegram '+method+': '+(data.description||response.status));
  return data.result;
}
async function api(service,path,env,method='GET',body){
  let response,data;
  try{
    response=await service.fetch(new Request(site+path,{method,headers:{authorization:'Bearer '+env.CATALOG_ADMIN_TOKEN,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}));
    data=await response.json();
  }catch{throw new UserError('No pude conectar con la web. Intenta de nuevo en un momento.');}
  if(response.status===401)throw new UserError('La clave de administración del bot no es válida. Revísala en Cloudflare.');
  if(response.status===409)throw new UserError('Este equipo cambió mientras lo editabas. Ábrelo de nuevo y repite el cambio.');
  if(!response.ok)throw new UserError(data?.error||'La web no pudo completar la operación.');
  return data;
}

// One entry per variant (same key as the panel), with its manual price and status.
async function load(env){
  const [catalog,listing]=await Promise.all([api(env.INVENTORY,'/admin/catalog',env),api(env.SHARE,'/admin-api/listing',env)]);
  const variants=new Map();
  for(const p of catalog.products){
    if(p.available===false)continue;
    const key=p.customizationKey,known=variants.get(key);
    if(known){known.quantity+=p.quantity||0;known.automatic=Math.min(known.automatic,p.priceCents);continue;}
    const edit=catalog.customizations.overrides[key]||null,item=listing.items[key]||null;
    variants.set(key,{key,p,edit,item,quantity:p.quantity||0,automatic:p.priceCents});
  }
  for(const v of variants.values())v.price=v.edit?.priceCents??v.automatic;
  return {variants:[...variants.values()].sort((a,b)=>a.p.model.localeCompare(b.p.model,'es',{numeric:true})||a.price-b.price),listing,catalog};
}
const plain=text=>String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/(\d)\s+(gb|tb)\b/g,'$1$2').replace(/[^a-z0-9]+/g,' ').trim();
const filler=new Set('a al con cual cuales cuanto cuantos cuesta cuestan de del dame el en es esta estan hay la las los me mi muestra muestrame para por precio precios que quiero stock tenemos tiene tienen tienes un una vale valen y'.split(' '));
export function search(variants,text){
  const words=plain(text).split(' ').filter(w=>w&&!filler.has(w));
  if(!words.length)return [];
  return variants.filter(v=>{
    const have=plain([v.p.manufacturer,v.p.manufacturer==='Apple'?'iphone':'galaxy',v.p.model,v.p.capacity,v.p.color,v.p.condition].join(' ')).split(' ');
    // Numbers must match whole words: «13» is not «130». Capacity works with or without GB.
    return words.every(w=>have.some(h=>h===w||h===w+'gb'||h===w+'tb'||!/\d/.test(w)&&w.length>2&&h.startsWith(w.replace(/s$/,''))));
  });
}
export function parsePrice(text){
  let value=String(text||'').trim().replace(/^\$|usd$|\s+/gi,'');
  if(/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(value))value=value.replace(/,/g,'');
  if(!/^\d{1,6}([.,]\d{1,2})?$/.test(value))return null;
  const cents=Math.round(Number(value.replace(',','.'))*100);
  return cents>=100&&cents<=10000000?cents:null;
}
const title=v=>[v.p.model,v.p.capacity,v.p.color].filter(Boolean).join(' · ');
const mark=v=>v.item?.status==='hidden'?'🙈 ':v.item?.status==='reserved'?'⏳ ':'';
const button=(text,data)=>({text,callback_data:data});

function list(variants,heading,command,page){
  const pages=Math.max(1,Math.ceil(variants.length/pageSize)),current=Math.min(Math.max(0,page),pages-1);
  const rows=variants.slice(current*pageSize,(current+1)*pageSize).map(v=>[button(`${mark(v)}${title(v)} · ${money(v.price)}`,'d|'+v.key)]);
  const units=variants.reduce((n,v)=>n+v.quantity,0),nav=[];
  // Telegram accepts at most 64 bytes in a button.
  const turn=n=>`l|${n}|${command}`;
  if(encoder.encode(turn(99)).length<=64){if(current>0)nav.push(button('‹ Anterior',turn(current-1)));if(current<pages-1)nav.push(button('Siguiente ›',turn(current+1)));}
  if(nav.length)rows.push(nav);
  return {text:`<b>${escape(heading)}</b>\n${variants.length} opciones · ${units} equipos${pages>1?` · página ${current+1} de ${pages}`:''}${variants.length?'\nToca un equipo para verlo o editarlo.':''}`,reply_markup:{inline_keyboard:rows}};
}
const lists={
  '/apartados':['Equipos apartados',v=>v.item?.status==='reserved'],
  '/ocultos':['Equipos ocultos en la web',v=>v.item?.status==='hidden'],
  '/nuevos':['Llegaron en los últimos 7 días',v=>v.item?.status!=='hidden'&&Date.now()-Date.parse(v.p.addedAt)<7*864e5],
  '/precios':['Con precio puesto a mano',v=>v.edit?.priceCents!=null]
};
function listFor(data,command,page){
  const fixed=lists[command];
  return fixed?list(data.variants.filter(fixed[1]),fixed[0],command,page):list(search(data.variants,command),'Resultados para «'+command+'»',command,page);
}
async function detail(env,data,key,notice=''){
  const v=data.variants.find(item=>item.key===key);
  if(!v)throw new UserError('Ese equipo ya no está en el inventario.');
  const {p}=v,status=v.item?.status,lines=[];
  if(notice)lines.push(notice,'');
  lines.push(`<b>${escape(title(v))}</b>`,[p.condition,p.grade&&'Categoría '+p.grade,p.battery&&'Batería '+p.battery,p.cycles!=null&&p.cycles+' ciclos'].filter(Boolean).map(escape).join(' · '));
  if(p.observations?.length)lines.push('📝 '+escape(p.observations.join(', ')));
  lines.push('',`💰 Contado: <b>${money(v.price)}</b>${v.edit?.priceCents!=null?` (a mano; automático ${money(v.automatic)})`:' (automático)'}`,`💳 Regular: ${money(regular(v.price))}`,
    `📦 Disponibles: ${v.quantity}${p.sourceInitials?.length?' · Proveedor '+escape(p.sourceInitials.join(', ')):''}`,
    `🌐 En la web: ${status==='hidden'?'oculto':status==='reserved'?'apartado':'visible'}`);
  if(v.item?.note)lines.push('💬 Comentario público: '+escape(v.item.note));
  if(v.quantity>1)lines.push('',`Los cambios valen para las ${v.quantity} unidades iguales.`);
  if(status!=='hidden')try{const share=await(await env.SHARE.fetch(new Request(site+'/share-pages.json'))).json(),path=share.products?.[p.id]?.path;if(path)lines.push('',site+path);}catch{}
  const rows=[[button('💰 Cambiar precio','p|'+key),...(v.edit?.priceCents!=null?[button('↩️ Precio automático','a|'+key)]:[])],
    [status==='reserved'?button('✅ Quitar apartado','s|'+key+'|0'):button('⏳ Apartar','s|'+key+'|r'),status==='hidden'?button('👁 Mostrar en la web','s|'+key+'|0'):button('🙈 Ocultar','s|'+key+'|h')],
    [button('💬 Comentario','n|'+key),...(v.item?.note?[button('🗑 Borrar comentario','x|'+key)]:[])],[button('🔄 Actualizar','d|'+key)]];
  return {text:lines.join('\n'),reply_markup:{inline_keyboard:rows}};
}
function summary({variants,catalog}){
  const shown=variants.filter(v=>v.item?.status!=='hidden'),units=group=>group.reduce((n,v)=>n+v.quantity,0),count=test=>variants.filter(test).length;
  const brand=name=>{const group=shown.filter(v=>v.p.manufacturer===name);return `${group.length} opciones · ${units(group)} equipos`;};
  const below=variants.filter(v=>v.edit?.priceCents!=null&&v.edit.priceCents<v.automatic);
  const updated=new Intl.DateTimeFormat('es-SV',{timeZone:'America/El_Salvador',dateStyle:'short',timeStyle:'short'}).format(new Date(catalog.updatedAt));
  return {text:['<b>Resumen de la web</b>','',`📱 iPhone: ${brand('Apple')}`,`📱 Samsung: ${brand('Samsung')}`,`Total visible: ${shown.length} opciones · ${units(shown)} equipos`,'',
    `🆕 Llegaron en 7 días: ${count(lists['/nuevos'][1])}`,`⏳ Apartados: ${count(lists['/apartados'][1])}`,`🙈 Ocultos: ${count(lists['/ocultos'][1])}`,`✏️ Con precio a mano: ${count(lists['/precios'][1])}`,
    ...(below.length?[`⚠️ Por debajo del precio automático: ${below.length}`]:[]),'',`Inventario actualizado: ${escape(updated)}${catalog.cached?' (el proveedor no respondió después)':''}`].join('\n'),
    reply_markup:{inline_keyboard:[[button('🆕 Nuevos','l|0|/nuevos'),button('⏳ Apartados','l|0|/apartados')],[button('🙈 Ocultos','l|0|/ocultos'),button('✏️ Precios a mano','l|0|/precios')]]}};
}
const help=['<b>Bot de Lunivo</b>','','Escribe lo que buscas, por ejemplo:','• <i>iphone 13 128</i>','• <i>cuánto cuesta el s24 ultra</i>','','Toca un equipo para cambiar su precio, apartarlo, ocultarlo o ponerle un comentario.','','/resumen · cómo está la web hoy','/nuevos · llegaron esta semana','/apartados · equipos apartados','/ocultos · equipos que no se ven','/precios · con precio puesto a mano'].join('\n');

const find=(data,key)=>{const v=data.variants.find(item=>item.key===key);if(!v)throw new UserError('Ese equipo ya no está en el inventario.');return v;};
async function savePrice(env,data,v,priceCents){
  await api(env.INVENTORY,'/admin/customizations',env,'PUT',{key:v.key,productId:v.p.id,expectedRevision:data.catalog.customizations.revision,expectedEdit:v.edit,patch:{priceCents,images:v.edit?.images||[]}});
}
async function saveListing(env,data,v,changes){
  const next={...(v.item||{}),...changes};for(const name of Object.keys(next))if(!next[name])delete next[name];
  await api(env.SHARE,'/admin-api/listing',env,'PUT',{key:v.key,productId:v.p.id,expectedRevision:data.listing.revision,expectedItem:v.item,item:Object.keys(next).length?next:null});
}

// A question carries its own reference, so the bot does not need to remember it.
const question=/#(precio|comentario)_([a-f0-9]{32})/;
const ask=(kind,v,text,placeholder)=>({text:`${text}\n\n<b>${escape(title(v))}</b>\n<code>#${kind}_${v.key}</code>`,reply_markup:{force_reply:true,input_field_placeholder:placeholder}});

async function onText(env,message){
  const text=(message.text||'').trim(),asked=message.reply_to_message?.from?.is_bot&&question.exec(message.reply_to_message.text||'');
  if(asked&&!text.startsWith('/')){
    const data=await load(env),v=find(data,asked[2]);
    if(asked[1]==='comentario'){
      const note=text.replace(/\s+/g,' ');
      if(!note||note.length>300)throw new UserError('El comentario debe tener entre 1 y 300 caracteres. Toca «Comentario» otra vez.');
      await saveListing(env,data,v,{note});
      return detail(env,await load(env),v.key,'✅ Comentario guardado.');
    }
    const cents=parsePrice(text);
    if(!cents)throw new UserError('No entendí ese precio. Toca «Cambiar precio» y escribe solo el número, por ejemplo 350 o 349.50.');
    if(cents===v.price)return detail(env,data,v.key,'El precio ya era '+money(cents)+'.');
    const warnings=[];
    if(cents<v.automatic)warnings.push(`⚠️ Está por debajo del precio automático (${money(v.automatic)}).`);
    if(Math.abs(cents-v.price)>v.price*.25)warnings.push('⚠️ Es un cambio grande. Revisa que no falte o sobre un número.');
    return {text:[`¿Cambio el precio de <b>${escape(title(v))}</b>?`,'',`Contado: ${money(v.price)} → <b>${money(cents)}</b>`,`Regular: ${money(regular(cents))}`,...(warnings.length?['',...warnings]:[])].join('\n'),
      reply_markup:{inline_keyboard:[[button('✅ Sí, cambiar',`P|${v.key}|${cents}|${v.price}`),button('Cancelar','d|'+v.key)]]}};
  }
  const command=text.split(/[\s@]/)[0].toLowerCase();
  if(!text||command==='/start'||command==='/ayuda'||command==='/help')return {text:help};
  if(command==='/resumen')return summary(await load(env));
  if(command.startsWith('/')&&!lists[command])return {text:'No conozco esa orden.\n\n'+help};
  if(text.length>80)throw new UserError('Escribe algo más corto, por ejemplo: iphone 13 128.');
  const query=lists[command]?command:text.replace(/[|\n]/g,' '),result=listFor(await load(env),query,0);
  if(!lists[command]&&!result.reply_markup.inline_keyboard.length)return {text:`No encontré «${escape(text)}» en el inventario.\nPrueba con modelo y capacidad, por ejemplo: <i>iphone 13 128</i>.`};
  return result;
}
// Returns {reply} for a new message or {edit} to update the one with the button.
async function onButton(env,value){
  const [action,key,...rest]=value.split('|');
  if(action==='l')return {edit:listFor(await load(env),rest.join('|'),Number(key)||0)};
  if(!/^[a-f0-9]{32}$/.test(key||''))throw new UserError('Ese botón ya no es válido.');
  const data=await load(env),v=find(data,key),after=async notice=>({edit:await detail(env,await load(env),key,notice)});
  if(action==='d')return {edit:await detail(env,data,key)};
  if(action==='p')return {reply:ask('precio',v,`Responde a este mensaje con el nuevo precio de contado, en dólares. Ahora es ${money(v.price)}.`,'Ejemplo: 350')};
  if(action==='n')return {reply:ask('comentario',v,'Responde a este mensaje con el comentario. Lo verán los clientes en la web.','Ejemplo: Incluye caja original')};
  if(action==='P'){
    const [cents,before]=rest.map(Number);
    if(!Number.isSafeInteger(cents)||cents<100||cents>10000000)throw new UserError('Ese botón ya no es válido.');
    if(v.price===cents)return {edit:await detail(env,data,key,'✅ El precio ya es '+money(cents)+'.')};
    if(v.price!==before)throw new UserError(`El precio cambió a ${money(v.price)} mientras decidías. Ábrelo de nuevo.`);
    await savePrice(env,data,v,cents);return after(`✅ Precio cambiado: ${money(before)} → ${money(cents)}. En la web se ve en un minuto.`);
  }
  if(action==='a')return {edit:{text:`¿Vuelvo al precio automático de <b>${escape(title(v))}</b>?\n\n${money(v.price)} → <b>${money(v.automatic)}</b>`,reply_markup:{inline_keyboard:[[button('✅ Sí, volver','A|'+key),button('Cancelar','d|'+key)]]}}};
  if(action==='A'){if(v.edit?.priceCents!=null)await savePrice(env,data,v,null);return after('✅ Precio automático activado.');}
  if(action==='x'){if(v.item?.note)await saveListing(env,data,v,{note:''});return after('✅ Comentario borrado.');}
  if(action==='s'&&['r','h','0'].includes(rest[0])){
    const status={r:'reserved',h:'hidden',0:''}[rest[0]];
    if((v.item?.status||'')!==status)await saveListing(env,data,v,{status});
    return after({r:'✅ Marcado como apartado.',h:'✅ Oculto: ya no aparece en la web.',0:'✅ Visible en la web.'}[rest[0]]);
  }
  throw new UserError('Ese botón ya no es válido.');
}

const allowed=async(env,id)=>((await env.ACCESS.get('allowed','json'))||[]).includes(id);
// The invitation is a long random code that works once and expires.
async function pair(env,message){
  const code=/^\/start\s+([A-Za-z0-9_-]{20,64})$/.exec((message.text||'').trim())?.[1];
  if(!code)return false;
  const name='invite:'+await hex(code);
  if(!await env.ACCESS.get(name))return false;
  await env.ACCESS.delete(name);
  const ids=(await env.ACCESS.get('allowed','json'))||[];
  if(!ids.includes(message.from.id))await env.ACCESS.put('allowed',JSON.stringify([...ids,message.from.id]));
  return true;
}
async function onUpdate(env,update){
  const callback=update.callback_query,message=callback?callback.message:update.message,from=(callback||message)?.from;
  if(!message||!from||from.is_bot||message.chat?.type!=='private')return;
  const chat_id=message.chat.id,send=content=>telegram(env,'sendMessage',{chat_id,parse_mode:'HTML',link_preview_options:{is_disabled:true},...content});
  if(!await allowed(env,from.id)){
    // Strangers get no answer about the shop, only that the bot is private.
    if(callback)return telegram(env,'answerCallbackQuery',{callback_query_id:callback.id});
    return send({text:await pair(env,message)?'✅ Listo, este chat ya puede administrar Lunivo.\n\n'+help:'Este bot es privado.'});
  }
  try{
    if(!callback)return await send(await onText(env,message));
    await telegram(env,'answerCallbackQuery',{callback_query_id:callback.id}).catch(()=>{});
    const {reply,edit}=await onButton(env,callback.data||'');
    if(reply)await send(reply);else await telegram(env,'editMessageText',{chat_id,message_id:message.message_id,parse_mode:'HTML',link_preview_options:{is_disabled:true},...edit});
  }catch(error){
    if(!(error instanceof UserError))console.error(error.message);
    await send({text:'⚠️ '+escape(error instanceof UserError?error.message:'Algo falló. Abre el equipo de nuevo para comprobar cómo quedó.')});
  }
}

const page=(text,status=200)=>new Response(text+'\n',{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex'}});
async function activate(env){
  const missing=['TELEGRAM_BOT_TOKEN','CATALOG_ADMIN_TOKEN'].filter(name=>!env[name]?.trim());
  if(missing.length)return page('Falta guardar en Cloudflare: '+missing.join(' y ')+'.',503);
  try{
    const bot=await telegram(env,'getMe');
    await api(env.INVENTORY,'/admin/session',env);
    await telegram(env,'setWebhook',{url:site+'/telegram/webhook',secret_token:await webhookSecret(env),allowed_updates:['message','callback_query']});
    await telegram(env,'setMyCommands',{commands:[['resumen','Cómo está la web hoy'],['nuevos','Llegaron esta semana'],['apartados','Equipos apartados'],['ocultos','Equipos que no se ven'],['precios','Con precio puesto a mano'],['ayuda','Qué puedo hacer']].map(([command,description])=>({command,description}))});
    return page('Bot activado: @'+bot.username);
  }catch(error){return page(error instanceof UserError?error.message:'Telegram no aceptó la clave del bot. Revisa TELEGRAM_BOT_TOKEN.',502);}
}
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path==='/telegram/activar'&&request.method==='GET')return activate(env);
    if(path!=='/telegram/webhook'||request.method!=='POST')return page('No encontrado',404);
    if(!env.TELEGRAM_BOT_TOKEN||!env.CATALOG_ADMIN_TOKEN)return page('Sin activar',503);
    // Compare hashes so the time taken says nothing about the secret.
    if(await hex(request.headers.get('x-telegram-bot-api-secret-token')||'')!==await hex(await webhookSecret(env)))return page('No autorizado',401);
    // Always answer 200: Telegram repeats updates that fail and could repeat an edit.
    try{await onUpdate(env,await request.json());}catch(error){console.error(error.message);}
    return page('ok');
  }
};

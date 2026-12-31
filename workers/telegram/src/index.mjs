// Private Telegram bot for Lunivo: look up devices and edit price, status and
// comment. Every read and write goes through the same admin API as the web
// panel, so its validation, conflict checks and key also apply here.
import * as changes from './changes.mjs';
import {UserError,button,devices,encoder,escape,hex,money,regular,telegram,title} from './core.mjs';
import * as daily from './daily.mjs';
import * as health from './health.mjs';
import * as people from './people.mjs';
import {clientText,picture,publicPage} from './sales.mjs';
const site='https://lunivosv.com',pageSize=8;
const webhookSecret=env=>hex('lunivo-webhook:'+env.TELEGRAM_BOT_TOKEN);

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
// A viewer only gets what the web shows.
async function load(env,role='admin'){
  const [catalog,listing]=await Promise.all([api(env.INVENTORY,'/admin/catalog',env),api(env.SHARE,'/admin-api/listing',env)]);
  const variants=new Map();
  for(const p of catalog.products){
    if(p.available===false)continue;
    const key=p.customizationKey,known=variants.get(key);
    const added=Date.parse(p.addedAt)||0;
    if(known){known.quantity+=p.quantity||0;known.added=Math.max(known.added,added);known.automatic=Math.min(known.automatic,p.priceCents);continue;}
    const edit=catalog.customizations.overrides[key]||null,item=listing.items[key]||null;
    variants.set(key,{key,p,edit,item,added,quantity:p.quantity||0,automatic:p.priceCents});
  }
  for(const v of variants.values())v.price=v.edit?.priceCents??v.automatic;
  return {role,variants:[...variants.values()].filter(v=>role!=='viewer'||v.item?.status!=='hidden').sort((a,b)=>a.p.model.localeCompare(b.p.model,'es',{numeric:true})||a.price-b.price),listing,catalog};
}
// Names (modelo|color) with a photo on the web. The manifest is large, so only its
// keys are read instead of parsing it whole.
let photoMemo=null;
async function photoNames(env){
  if(photoMemo&&Date.now()-photoMemo.at<60000)return photoMemo.names;
  let text='';try{const response=await env.SHARE.fetch(new Request(site+'/product-images.json'));if(response.ok)text=await response.text();}catch{}
  const start=text.indexOf('"products"'),end=text.lastIndexOf('"unavailable"');
  const names=new Set(start<0?[]:[...text.slice(start,end>start?end:undefined).matchAll(/"([^"|\\]+\|[^"|\\]+)":\{/g)].map(m=>m[1]));
  if(!names.size)throw new UserError('No pude revisar las fotos de la web. Intenta de nuevo en un momento.');
  photoMemo={at:Date.now(),names};return names;
}
const sameFinish=v=>v.p.model+'|'+v.p.color;
const withoutPhoto=(variants,names)=>variants.filter(v=>v.item?.status!=='hidden'&&!v.edit?.images?.length&&!names.has(sameFinish(v)));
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
const mark=v=>v.item?.status==='hidden'?'🙈 ':v.item?.status==='reserved'?'⏳ ':'';

function list(variants,heading,command,page){
  const pages=Math.max(1,Math.ceil(variants.length/pageSize)),current=Math.min(Math.max(0,page),pages-1);
  const rows=variants.slice(current*pageSize,(current+1)*pageSize).map(v=>[button(`${mark(v)}${title(v)} · ${money(v.price)}`,'d|'+v.key)]);
  const units=variants.reduce((n,v)=>n+v.quantity,0),nav=[];
  // Telegram accepts at most 64 bytes in a button.
  const turn=n=>`l|${n}|${command}`;
  if(encoder.encode(turn(99)).length<=64){if(current>0)nav.push(button('‹ Anterior',turn(current-1)));if(current<pages-1)nav.push(button('Siguiente ›',turn(current+1)));}
  if(nav.length)rows.push(nav);
  return {text:`<b>${escape(heading)}</b>\n${variants.length} opciones · ${units} equipos${pages>1?` · página ${current+1} de ${pages}`:''}${variants.length?'\n👇 Toca un equipo para ver su foto, editarlo o preparar el texto para el cliente.':''}`,reply_markup:{inline_keyboard:rows}};
}
const lists={
  '/apartados':['Equipos apartados',v=>v.item?.status==='reserved'],
  '/ocultos':['Equipos ocultos en la web',v=>v.item?.status==='hidden'],
  '/nuevos':['Llegaron en los últimos 7 días',v=>v.item?.status!=='hidden'&&Date.now()-v.added<7*864e5],
  '/precios':['Con precio puesto a mano',v=>v.edit?.priceCents!=null]
};
function missingList(variants,page){
  if(!variants.length)return {text:'✅ Todos los equipos visibles tienen foto.',reply_markup:{inline_keyboard:[]}};
  const result=list(variants,'📷 Equipos sin foto','/sinfoto',page);
  return {...result,text:result.text.replace(/👇 Toca un equipo para ver .*\./,'Toca un equipo y luego «📷 Agregar fotos».')};
}
async function listFor(env,data,command,page){
  if(data.role!=='viewer')return listAll(env,data,command,page);
  if(['/ocultos','/precios'].includes(command))throw new UserError(lookOnly);
  const result=await listAll(env,data,command,page);
  return {...result,text:result.text.replace(/(?:👇 )?Toca un equipo (?:para ver|y luego) .*\./,'👇 Toca un equipo para ver su foto y preparar el texto para el cliente.')};
}
const lookOnly='Tu acceso es solo para consultar. Pide ese cambio a quien administra el bot.',adminOnly='Eso solo lo puede hacer quien administra el bot.';
async function listAll(env,data,command,page){
  if(command==='/sinfoto')return missingList(withoutPhoto(data.variants,await photoNames(env)),page);
  const fixed=lists[command];
  return fixed?list(command==='/nuevos'?latest(data):data.variants.filter(fixed[1]),fixed[0],command,page):list(search(data.variants,command),'Resultados para «'+command+'»',command,page);
}
const latest=data=>data.variants.filter(lists['/nuevos'][1]).sort((a,b)=>b.added-a.added);
async function detail(env,data,key,notice=''){
  const v=data.variants.find(item=>item.key===key);
  if(!v)throw new UserError('Ese equipo ya no está en el inventario.');
  const {p}=v,status=v.item?.status,lines=[],viewer=data.role==='viewer';
  if(notice)lines.push(notice,'');
  lines.push(`<b>${escape(title(v))}</b>`,[p.condition,p.grade&&'Categoría '+p.grade,p.battery&&'Batería '+p.battery,p.cycles!=null&&p.cycles+' ciclos'].filter(Boolean).map(escape).join(' · '));
  if(p.observations?.length)lines.push('📝 '+escape(p.observations.join(', ')));
  lines.push('',`💰 Contado: <b>${money(v.price)}</b>${viewer?'':v.edit?.priceCents!=null?` (a mano; automático ${money(v.automatic)})`:' (automático)'}`,`💳 Regular: ${money(regular(v.price))}`,
    `📦 Disponibles: ${v.quantity}${!viewer&&p.sourceInitials?.length?' · Proveedor '+escape(p.sourceInitials.join(', ')):''}`,
    `🌐 En la web: ${status==='hidden'?'oculto':status==='reserved'?'apartado':'visible'}`);
  const own=v.edit?.images?.length||0;let photos=own?`${own} puestas a mano`:'';
  if(!own)try{photos=(await photoNames(env)).has(sameFinish(v))?'automáticas':'⚠️ sin foto';}catch{}
  if(photos)lines.push('📷 Fotos: '+photos);
  if(v.item?.note)lines.push('💬 Comentario público: '+escape(v.item.note));
  if(v.quantity>1&&!viewer)lines.push('',`Los cambios valen para las ${v.quantity} unidades iguales.`);
  const {link,image}=status==='hidden'?{}:await publicPage(env,p);if(link)lines.push('',link);
  const client=status?[]:[[button('📤 Texto para el cliente','m|'+key)]];
  const rows=viewer?[...client,[button('🔄 Actualizar','d|'+key)]]:[...client,[button('💰 Cambiar precio','p|'+key),...(v.edit?.priceCents!=null?[button('↩️ Precio automático','a|'+key)]:[])],
    [status==='reserved'?button('✅ Quitar apartado','s|'+key+'|0'):button('⏳ Apartar','s|'+key+'|r'),status==='hidden'?button('👁 Mostrar en la web','s|'+key+'|0'):button('🙈 Ocultar','s|'+key+'|h')],
    [button('💬 Comentario','n|'+key),...(v.item?.note?[button('🗑 Borrar comentario','x|'+key)]:[])],[button('📷 Agregar fotos','f|'+key),...(own?[button('🗑 Quitar fotos','q|'+key)]:[])],[button('🔄 Actualizar','d|'+key)]];
  return {text:lines.join('\n'),...picture(image),reply_markup:{inline_keyboard:rows}};
}
function summary({variants,catalog,role}){
  const viewer=role==='viewer';
  const shown=variants.filter(v=>v.item?.status!=='hidden'),units=group=>group.reduce((n,v)=>n+v.quantity,0),count=test=>variants.filter(test).length;
  const brand=name=>{const group=shown.filter(v=>v.p.manufacturer===name);return `${group.length} opciones · ${units(group)} equipos`;};
  const below=variants.filter(v=>v.edit?.priceCents!=null&&v.edit.priceCents<v.automatic);
  const updated=new Intl.DateTimeFormat('es-SV',{timeZone:'America/El_Salvador',dateStyle:'short',timeStyle:'short'}).format(new Date(catalog.updatedAt));
  return {text:['<b>Resumen de la web</b>','',`📱 iPhone: ${brand('Apple')}`,`📱 Samsung: ${brand('Samsung')}`,`Total visible: ${shown.length} opciones · ${units(shown)} equipos`,'',
    `🆕 Llegaron en 7 días: ${count(lists['/nuevos'][1])}`,`⏳ Apartados: ${count(lists['/apartados'][1])}`,...(viewer?[]:[`🙈 Ocultos: ${count(lists['/ocultos'][1])}`,`✏️ Con precio a mano: ${count(lists['/precios'][1])}`]),
    ...(below.length&&!viewer?[`⚠️ Por debajo del precio automático: ${below.length}`]:[]),'',`Inventario actualizado: ${escape(updated)}${catalog.cached?' (el proveedor no respondió después)':''}`].join('\n'),
    reply_markup:{inline_keyboard:[[button('🆕 Nuevos','l|0|/nuevos'),button('⏳ Apartados','l|0|/apartados')],...(viewer?[]:[[button('🙈 Ocultos','l|0|/ocultos'),button('✏️ Precios a mano','l|0|/precios')]])]}};
}
// Buttons that stay under the chat. Telegram sends their text as a normal message.
const menu={'🆕 Nuevos':'/nuevos','🔍 Buscar':'/buscar','⏳ Apartados':'/apartados','📊 Resumen':'/resumen'};
const keyboard={keyboard:[['🆕 Nuevos','🔍 Buscar'],['⏳ Apartados','📊 Resumen']].map(row=>row.map(text=>({text}))),resize_keyboard:true,is_persistent:true,input_field_placeholder:'Ejemplo: iphone 13 128'};
const start=['<b>Bot de Lunivo</b>','','Escribe lo que buscas, por ejemplo:','• <i>iphone 13 128</i>','• <i>cuánto cuesta el s24 ultra</i>','','📤 En cada equipo, «Texto para el cliente» prepara un mensaje listo para enviar por WhatsApp.',''];
const editing=['Toca un equipo para cambiar su precio, sus fotos, apartarlo, ocultarlo o ponerle un comentario.','','📷 También puedes enviarme una foto con el nombre del equipo, por ejemplo <i>iphone 13 negro</i>.',''];
const looking=['/resumen · cómo está la web hoy','/nuevos · llegaron esta semana','/apartados · equipos apartados'];
const watching=['/web · revisar si la web funciona','/avisos · elegir qué avisos recibes'];
const managing=[...looking,'/ocultos · equipos que no se ven','/precios · con precio puesto a mano','/sinfoto · equipos que necesitan foto',...watching];
const help={
  viewer:[...start,...looking,'/sinfoto · equipos sin foto',...watching].join('\n'),
  manager:[...start,...editing,...managing].join('\n'),
  admin:[...start,...editing,...managing,'','🛠 <b>Cambiar la web</b>','/cambio y lo que quieres, por ejemplo: <i>/cambio pon el botón de WhatsApp más grande</i>. Verás una vista previa antes de publicar.','/cambios · cómo va el último cambio','','👥 <b>Accesos</b>','/invitar · dar acceso a alguien','/accesos · ver o quitar accesos'].join('\n')
};

const find=(data,key)=>{const v=data.variants.find(item=>item.key===key);if(!v)throw new UserError('Ese equipo ya no está en el inventario.');return v;};
async function saveEdit(env,data,v,changes){
  await api(env.INVENTORY,'/admin/customizations',env,'PUT',{key:v.key,productId:v.p.id,expectedRevision:data.catalog.customizations.revision,expectedEdit:v.edit,patch:{priceCents:v.edit?.priceCents??null,images:v.edit?.images||[],...changes}});
}
const savePrice=(env,data,v,priceCents)=>saveEdit(env,data,v,{priceCents});
async function saveListing(env,data,v,changes){
  const next={...(v.item||{}),...changes};for(const name of Object.keys(next))if(!next[name])delete next[name];
  await api(env.SHARE,'/admin-api/listing',env,'PUT',{key:v.key,productId:v.p.id,expectedRevision:data.listing.revision,expectedItem:v.item,item:Object.keys(next).length?next:null});
}

// A question carries its own reference, so the bot does not need to remember it.
const question=/#(precio|comentario|foto|ajuste)_([a-f0-9]{32})/;
const ask=(kind,v,text,placeholder)=>({text:`${text}\n\n<b>${escape(title(v))}</b>\n<code>#${kind}_${v.key}</code>`,reply_markup:{force_reply:true,input_field_placeholder:placeholder}});

// Only Telegram photos are accepted, not files: Telegram removes their location
// data, which would otherwise be published with the image.
async function download(env,sizes){
  const largest=[...sizes].sort((a,b)=>b.width*b.height-a.width*a.height)[0];
  if(Math.min(largest.width,largest.height)<300)throw new UserError('Esa foto es muy pequeña y se vería borrosa. Envía una más grande.');
  const info=await telegram(env,'getFile',{file_id:largest.file_id});
  const response=await fetch('https://api.telegram.org/file/bot'+env.TELEGRAM_BOT_TOKEN+'/'+info.file_path);
  if(!response.ok)throw new UserError('No pude descargar la foto. Envíala otra vez.');
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length>10*1024*1024||bytes[0]!==0xff||bytes[1]!==0xd8)throw new UserError('No pude leer esa foto. Prueba con otra.');
  return {bytes,width:largest.width,height:largest.height};
}
async function storePhoto(env,sizes){
  const {bytes,width,height}=await download(env,sizes);
  const name=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].slice(0,16).map(b=>b.toString(16).padStart(2,'0')).join('')+'.jpg';
  await env.ACCESS.put('photo:'+name,bytes);
  return {url:site+'/telegram/foto/'+name,width,height};
}
async function addPhoto(env,key,sizes){
  const photo=await storePhoto(env,sizes);
  for(let attempt=0;;attempt++){
    const data=await load(env),v=find(data,key),images=v.edit?.images||[],repeated=images.some(image=>image.url===photo.url);
    if(!repeated){
      if(images.length>=8)throw new UserError('Ese equipo ya tiene ocho fotos, que es el máximo.');
      try{await saveEdit(env,data,v,{images:[...images,{...photo,label:'Vista '+(images.length+1)}]});}
      catch(error){if(attempt<2&&/cambió mientras/.test(error.message))continue;throw error;}
    }
    const total=images.length+(repeated?0:1);
    let others=[];try{const names=await photoNames(env);others=withoutPhoto(data.variants,names).filter(o=>o.key!==key&&sameFinish(o)===sameFinish(v));}catch{}
    return {text:[`✅ Foto ${total} guardada en <b>${escape(title(v))}</b>.`,total===1?'Es la foto principal. En la web se ve en un minuto.':'',others.length?`Hay ${others.length===1?'otra opción':others.length+' opciones más'} de ${escape(v.p.model)} ${escape(v.p.color)} sin foto.`:''].filter(Boolean).join('\n'),
      reply_markup:{inline_keyboard:[...(others.length?[[button('📋 Usar en las iguales sin foto','c|'+key)]]:[]),[button('↩️ Quitar esta foto','u|'+key),button('Ver equipo','d|'+key)]]}};
  }
}
async function onPhoto(env,message,role){
  if(role==='viewer')throw new UserError(lookOnly);
  const request=/^\/cambio(?:@\w+)?\s+([\s\S]+)/i.exec((message.caption||'').trim());
  if(request&&role!=='admin')throw new UserError(adminOnly);
  if(request)return changes.start(env,message.chat.id,request[1],{photo:(await download(env,message.photo)).bytes});
  const album=message.media_group_id&&'album:'+message.media_group_id;
  const asked=message.reply_to_message?.from?.is_bot&&/#foto_([a-f0-9]{32})/.exec(message.reply_to_message.text||'')?.[1];
  // Every photo of an album goes to the same device, even if only one carries the reply.
  const key=asked||(album?await env.ACCESS.get(album):null);
  if(/^[a-f0-9]{32}$/.test(key||'')){
    if(asked&&album)await env.ACCESS.put(album,key,{expirationTtl:600});
    return addPhoto(env,key,message.photo);
  }
  if(album){
    if(key)return null;
    await env.ACCESS.put(album,'avisado',{expirationTtl:600});
    return {text:'Para enviar varias fotos juntas: busca el equipo, toca «📷 Agregar fotos» y responde a ese mensaje con todas.'};
  }
  const data=await load(env),caption=(message.caption||'').trim(),found=(caption?search(data.variants,caption):withoutPhoto(data.variants,await photoNames(env))).filter(v=>v.item?.status!=='hidden').slice(0,10);
  if(!found.length)return {text:caption?`No encontré «${escape(caption.slice(0,80))}». Envía la foto otra vez con el modelo y el color, por ejemplo: <i>iphone 13 negro</i>.`:'Todos los equipos visibles tienen foto. Si quieres cambiar una, envíala con el nombre del equipo, por ejemplo: <i>iphone 13 negro</i>.'};
  // The question answers the photo, so the button knows which photo it is about.
  return {text:'¿De qué equipo es esta foto? Se publicará en la web.',reply_parameters:{message_id:message.message_id},reply_markup:{inline_keyboard:[...found.map(v=>[button(`${title(v)}${v.p.battery?' · '+v.p.battery:''} · ${money(v.price)}`,'g|'+v.key)]),[button('Cancelar','z')]]}};
}

// One card above the text, or an album before it when there are several.
async function gallery(env,variants,limit=4){
  const cards=new Map();for(const v of variants)if(v.item?.status!=='hidden'&&cards.size<limit&&!cards.has(sameFinish(v)))cards.set(sameFinish(v),v);
  const shots=(await Promise.all([...cards.values()].map(async v=>({v,image:(await publicPage(env,v.p)).image})))).filter(s=>s.image);
  return shots.length>1?{album:shots.map(({v,image})=>({type:'photo',media:image,caption:title(v)+' · '+money(v.price)}))}:picture(shots[0]?.image);
}

// Tells once about each device that appears without a photo.
export async function alertMissing(env,now=Date.now()){
  const to=await people.recipients(env,'photo');if(!to.length)return 0;
  const {variants}=await load(env),missing=withoutPhoto(variants,await photoNames(env));
  const before=(await env.ACCESS.get('alerted','json'))||{},fresh=missing.filter(v=>!before[v.key]);
  if(!fresh.length)return 0;
  // The buttons to turn pages would show the whole list, so only the first ones are shown here.
  const reply_markup={inline_keyboard:[...fresh.slice(0,pageSize).map(v=>[button(title(v)+' · '+money(v.price),'d|'+v.key)]),[button('Ver todos los que faltan','l|0|/sinfoto')]]};
  const heading=`📷 <b>${fresh.length===1?'Hay un equipo nuevo sin foto':'Hay '+devices(fresh.length)+' sin foto'}</b>`;
  const delivered=await people.tell(env,to,role=>({text:heading+(role==='viewer'?'':'\nToca uno y luego «📷 Agregar fotos».'),reply_markup}));
  // Remember a device for a month, so one that leaves and returns does not alert again.
  if(delivered)await env.ACCESS.put('alerted',JSON.stringify(Object.fromEntries([...Object.entries(before).filter(([,at])=>now-at<30*864e5),...missing.map(v=>[v.key,now])])));
  return delivered?fresh.length:0;
}
// Initials used by the inventory service (workers/catalog/service.mjs).
const suppliers={T:'TecnoShop',S:'Split (Saúl)',J:'Javier'};
const supplier=v=>(v.p.sourceInitials||[]).map(i=>suppliers[i]||i).join(' y ');
// Tells once about the devices that entered the inventory. Uses the same date as
// «Agregados recientemente», so a change of price does not count as new.
export async function alertNew(env,now=Date.now()){
  const {variants}=await load(env),before=await env.ACCESS.get('arrived','json');
  const recent=variants.filter(v=>v.item?.status!=='hidden'&&now-v.added<3*864e5),fresh=recent.filter(v=>!before?.[v.key]);
  if(before&&!fresh.length)return 0;
  const remember=()=>env.ACCESS.put('arrived',JSON.stringify(Object.fromEntries([...Object.entries(before||{}).filter(([,at])=>now-at<14*864e5),...recent.map(v=>[v.key,before?.[v.key]||now])])));
  // The first time there is nothing to compare with, so what is already there is not news.
  if(!before){await remember();return 0;}
  const to=await people.recipients(env,'new');if(!to.length){await remember();return 0;}
  const units=fresh.reduce((n,v)=>n+v.quantity,0),shown=fresh.slice(0,20);
  const text=role=>[`🆕 <b>${units===1?'Llegó un equipo nuevo':'Llegaron '+devices(units)+' nuevos'}</b>`,'',...shown.map(v=>`• ${escape(title(v))} · <b>${money(v.price)}</b>${v.quantity>1?` (${v.quantity})`:''}${role!=='viewer'&&supplier(v)?`\n   🏪 Proveedor: <b>${escape(supplier(v))}</b>`:''}`),...(fresh.length>shown.length?[`… y ${fresh.length-shown.length} opciones más`]:[]),'','Ya se ven en la web.'].join('\n');
  const reply_markup={inline_keyboard:[...(fresh.length<=5?fresh.map(v=>[button('Ver '+title(v),'d|'+v.key)]):[]),[button('🆕 Ver los de esta semana','l|0|/nuevos')]]};
  // One device goes with its card above the text; several, with an album before it.
  const visual=await gallery(env,fresh);
  const delivered=await people.tell(env,to,role=>({text:text(role),reply_markup,...visual}));
  if(delivered)await remember();
  return delivered?fresh.length:0;
}

export const morning=(env,now)=>daily.morning(env,{now,keyboard,load:()=>load(env),missing:async({variants})=>withoutPhoto(variants,await photoNames(env)).length});

async function onText(env,message,role){
  // A menu button is never the answer to a question, even while replying to one.
  const typed=(message.text||'').trim(),text=Object.hasOwn(menu,typed)?menu[typed]:typed,asked=message.reply_to_message?.from?.is_bot&&question.exec(message.reply_to_message.text||'');
  if(asked&&!text.startsWith('/')&&(role==='viewer'||asked[1]==='ajuste'&&role!=='admin'))throw new UserError(role==='viewer'?lookOnly:adminOnly);
  if(asked?.[1]==='ajuste'&&!text.startsWith('/'))return changes.adjust(env,message.chat.id,asked[2],text);
  if(asked&&!text.startsWith('/')){
    if(asked[1]==='foto')throw new UserError('Ahí necesito una foto, no un texto. Toca «📷 Agregar fotos» y responde con la imagen.');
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
  if(!text||command==='/start'||command==='/ayuda'||command==='/help')return {text:help[role],reply_markup:keyboard};
  if(command==='/buscar')return {text:'🔍 <b>¿Qué equipo buscas?</b>\nEscríbeme el modelo y, si quieres, la capacidad o el color:\n• <i>iphone 13 128</i>\n• <i>s24 ultra morado</i>',reply_markup:keyboard};
  if(['/cambio','/cambios','/invitar','/accesos'].includes(command)&&role!=='admin')throw new UserError(adminOnly);
  if(command==='/resumen')return summary(await load(env,role));
  if(command==='/cambio')return changes.start(env,message.chat.id,text.slice(text.split(/\s/)[0].length));
  if(command==='/cambios')return changes.status(env);
  if(command==='/avisos')return people.alertMenu(env,{id:message.from.id,role});
  if(command==='/web')return health.report(env);
  if(command==='/invitar')return people.inviteMenu();
  if(command==='/accesos')return people.access(env);
  if(command.startsWith('/')&&!lists[command]&&command!=='/sinfoto')return {text:'No conozco esa orden.\n\n'+help[role]};
  if(text.length>80)throw new UserError('Escribe algo más corto, por ejemplo: iphone 13 128.');
  const query=lists[command]||command==='/sinfoto'?command:text.replace(/[|\n]/g,' '),data=await load(env,role),found=command.startsWith('/')?[]:search(data.variants,query);
  if(found.length===1)return detail(env,data,found[0].key);
  const result=await listFor(env,data,query,0);
  if(!command.startsWith('/')&&!result.reply_markup.inline_keyboard.length)return {text:`No encontré «${escape(text)}» en el inventario.\nPrueba con modelo y capacidad, por ejemplo: <i>iphone 13 128</i>.`};
  // Pictures only when they show what was asked for, not a few of a very wide search.
  const shown=command==='/nuevos'?latest(data):new Set(found.map(sameFinish)).size<=6?found:[];
  return shown.length?{...result,...await gallery(env,shown,command==='/nuevos'?4:6)}:result;
}
// Returns {reply} for a new message or {edit} to update the one with the button.
async function onButton(env,value,source,{id,role}){
  const [action,key,...rest]=value.split('|');
  if(role==='viewer'&&!['l','d','m','t','z'].includes(action))throw new UserError(lookOnly);
  if(role!=='admin'&&['W','X','J','U','i','k','K'].includes(action))throw new UserError(adminOnly);
  if(action==='t')return {edit:await people.alertMenu(env,{id,role},key)};
  if(action==='i')return {reply:await people.invite(env,key)};
  if(action==='k'||action==='K')return {edit:await people.remove(env,key,action==='K')};
  if('WXJU'.includes(action))return changes.onButton(env,action,key);
  if(action==='z')return {edit:{text:'Cancelado. No se cambió nada.'}};
  if(action==='l')return {edit:await listFor(env,await load(env,role),rest.join('|'),Number(key)||0)};
  if(!/^[a-f0-9]{32}$/.test(key||''))throw new UserError('Ese botón ya no es válido.');
  const data=await load(env,role),v=find(data,key),after=async notice=>({edit:await detail(env,await load(env),key,notice)});
  if(action==='d')return {edit:await detail(env,data,key)};
  if(action==='m')return {reply:await clientText(env,v)};
  if(action==='p')return {reply:ask('precio',v,`Responde a este mensaje con el nuevo precio de contado, en dólares. Ahora es ${money(v.price)}.`,'Ejemplo: 350')};
  if(action==='n')return {reply:ask('comentario',v,'Responde a este mensaje con el comentario. Lo verán los clientes en la web.','Ejemplo: Incluye caja original')};
  if(action==='f')return {reply:ask('foto',v,`Responde a este mensaje con la foto (o varias juntas, hasta ocho). Los clientes las verán en la web${v.edit?.images?.length?'.':' en lugar de las automáticas.'}`,'Adjunta la foto')};
  if(action==='g'){
    if(!source?.photo)throw new UserError('Ya no encuentro esa foto. Envíala otra vez.');
    return {edit:await addPhoto(env,key,source.photo)};
  }
  if(action==='u'){
    const images=v.edit?.images||[];if(images.length)await saveEdit(env,data,v,{images:images.slice(0,-1)});
    return after(images.length?'✅ Quité la última foto.':'Este equipo no tiene fotos puestas a mano.');
  }
  if(action==='q')return {edit:{text:`¿Quito las ${v.edit?.images?.length||0} fotos puestas a mano de <b>${escape(title(v))}</b>?\n\nVolverán las automáticas, si existen.`,reply_markup:{inline_keyboard:[[button('✅ Sí, quitar','Q|'+key),button('Cancelar','d|'+key)]]}}};
  if(action==='Q'){if(v.edit?.images?.length)await saveEdit(env,data,v,{images:[]});return after('✅ Fotos quitadas.');}
  if(action==='c'){
    const images=v.edit?.images;if(!images?.length)throw new UserError('Este equipo ya no tiene fotos puestas a mano.');
    const targets=withoutPhoto(data.variants,await photoNames(env)).filter(o=>o.key!==key&&sameFinish(o)===sameFinish(v));
    for(const target of targets)await saveEdit(env,data,target,{images});
    return after(targets.length?`✅ Fotos copiadas a ${targets.length===1?'otra opción':targets.length+' opciones más'} de ${escape(sameFinish(v).replace('|',' '))}.`:'Ya no hay equipos iguales sin foto.');
  }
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

// Tells each person once what is new and leaves the fixed menu, without asking for /start.
// Without `send` it only marks them as seen: whoever just joined gets the welcome instead.
// KV `news` {id:version}; raise the version to announce something else.
const newsVersion=1,news=['✨ <b>El bot tiene novedades</b>','','📱 Los equipos ahora se ven con su foto, también al buscar y en «Nuevos».','📤 Al abrir un equipo, «Texto para el cliente» prepara el mensaje y lo envía por WhatsApp.','☀️ Cada mañana recibes un resumen de lo que entró y lo que ya no está.','','👇 Estos botones quedan fijos aquí abajo. Si no los ves, toca el icono de cuatro cuadritos junto a donde escribes.'].join('\n');
async function showNews(env,id,send){
  const seen=(await env.ACCESS.get('news','json'))||{};if(seen[id]===newsVersion)return;
  if(send)await send({text:news,reply_markup:keyboard});
  await env.ACCESS.put('news',JSON.stringify({...seen,[id]:newsVersion}));
}
async function onUpdate(env,update){
  const callback=update.callback_query,message=callback?callback.message:update.message,from=(callback||message)?.from;
  if(!message||!from||from.is_bot||message.chat?.type!=='private')return;
  const chat_id=message.chat.id,send=async({album,...content})=>{
    if(album)await telegram(env,'sendMediaGroup',{chat_id,media:album,disable_notification:true}).catch(error=>console.error(error.message));
    return telegram(env,'sendMessage',{chat_id,parse_mode:'HTML',link_preview_options:{is_disabled:true},...content});
  };
  const role=await people.roleOf(env,from.id);
  // A guest can also open a new invitation, for example to go from looking to managing.
  if(!role||role!=='admin'&&!callback&&/^\/start\s/.test(message.text||'')){
    // Strangers get no answer about the shop, only that the bot is private.
    if(callback)return telegram(env,'answerCallbackQuery',{callback_query_id:callback.id});
    const joined=await people.pair(env,message);if(!joined)return send({text:role?help[role]:'Este bot es privado.'});
    await showNews(env,from.id).catch(error=>console.error(error.message));
    await people.setCommands(env,joined,chat_id).catch(error=>console.error(error.message));
    return send({text:(joined==='viewer'?'✅ Listo, ya puedes consultar los equipos de Lunivo y recibir avisos.':'✅ Listo, este chat ya puede administrar Lunivo.')+'\n\n'+help[joined],reply_markup:keyboard});
  }
  await showNews(env,from.id,send).catch(error=>console.error(error.message));
  try{
    if(!callback){
      if(message.document)throw new UserError('Envíala como foto, no como archivo. Así se quita la ubicación que guarda la cámara.');
      const content=message.photo?await onPhoto(env,message,role):await onText(env,message,role);
      return content?await send(content):undefined;
    }
    await telegram(env,'answerCallbackQuery',{callback_query_id:callback.id}).catch(()=>{});
    const {reply,edit}=await onButton(env,callback.data||'',message.reply_to_message,{id:from.id,role});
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
    await telegram(env,'setWebhook',{url:site+'/telegram/webhook',secret_token:await webhookSecret(env),allowed_updates:['message','callback_query'],max_connections:1});
    await people.refreshCommands(env);
    return page('Bot activado: @'+bot.username);
  }catch(error){return page(error instanceof UserError?error.message:'Telegram no aceptó la clave del bot. Revisa TELEGRAM_BOT_TOKEN.',502);}
}
async function photoFile(request,env,ctx,name){
  const cache=caches.default,hit=await cache.match(request);if(hit)return hit;
  const bytes=await env.ACCESS.get('photo:'+name,'arrayBuffer');
  if(!bytes)return page('No encontrado',404);
  const response=new Response(bytes,{headers:{'content-type':'image/jpeg','cache-control':'public, max-age=2592000','x-content-type-options':'nosniff'}});
  ctx.waitUntil(cache.put(request,response.clone()));
  return response;
}
const watchCron='*/5 * * * *'; // Same text as in wrangler.jsonc.
export default {
  async fetch(request,env,ctx){
    const path=new URL(request.url).pathname,photo=/^\/telegram\/foto\/([a-f0-9]{32}\.jpg)$/.exec(path)?.[1];
    if(photo&&request.method==='GET')return photoFile(request,env,ctx,photo);
    if(path==='/telegram/activar'&&request.method==='GET')return activate(env);
    if(path==='/telegram/cambio'&&request.method==='POST'){
      if(Number(request.headers.get('content-length')||0)>8192)return page('Demasiado grande',413);
      try{const result=await changes.report(env,await request.json());return page(result.text,result.status);}
      catch(error){console.error(error.message);return page('No se pudo avisar. Intenta otra vez.',502);}
    }
    if(path!=='/telegram/webhook'||request.method!=='POST')return page('No encontrado',404);
    if(!env.TELEGRAM_BOT_TOKEN||!env.CATALOG_ADMIN_TOKEN)return page('Sin activar',503);
    // Compare hashes so the time taken says nothing about the secret.
    if(await hex(request.headers.get('x-telegram-bot-api-secret-token')||'')!==await hex(await webhookSecret(env)))return page('No autorizado',401);
    // Always answer 200: Telegram repeats updates that fail and could repeat an edit.
    try{await onUpdate(env,await request.json());}catch(error){console.error(error.message);}
    return page('ok');
  },
  async scheduled(event,env){
    if(!env.TELEGRAM_BOT_TOKEN||!env.CATALOG_ADMIN_TOKEN)return;
    const jobs=event.cron===watchCron?[()=>health.watch(env)]:[()=>morning(env),()=>alertNew(env),()=>alertMissing(env)];
    for(const job of jobs)try{await job();}catch(error){console.error(error.message);}
  }
};

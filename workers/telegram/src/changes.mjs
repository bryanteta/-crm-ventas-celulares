// Changes to the look and texts of the web, asked from the chat. The bot saves the
// request and starts a Claude Code cloud session, which prepares a version of the site
// and reports back. Nothing is published until the person taps «Publicar», and
// publishing only chooses which saved version the site shows.
import {UserError,button,escape,hex,telegram} from './core.mjs';
const preview='https://lunivo-vista-previa.bra0307h.workers.dev',id=/^[a-f0-9]{32}$/,stale=3*3600e3;
const random=()=>[...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,'0')).join('');
const read=async(env,key)=>id.test(key||'')?env.WEB.get('change:'+key,'json'):null;
const save=(env,change)=>env.WEB.put('change:'+change.id,JSON.stringify(change));
// The site reads `active`, which Cloudflare may repeat for a minute. The bot keeps its
// own copy in `current`, so undoing right after publishing sees the real state.
const active=async env=>(await env.WEB.get('current'))||'none';
async function activate(env,release){await env.WEB.put('active',release);await env.WEB.put('current',release);}
const short=text=>escape(text.length>200?text.slice(0,197)+'…':text);
const open=change=>change&&(change.status==='working'&&Date.now()-change.at<stale);
export const enabled=env=>!!(env.CLAUDE_FIRE_URL&&env.CLAUDE_FIRE_TOKEN);

export async function start(env,chat,text,{parent=null,photo=null}={}){
  text=text.trim();
  if(!enabled(env))throw new UserError('Los cambios de la web todavía no están activados: falta guardar CLAUDE_FIRE_TOKEN en Cloudflare.');
  if(text.length<8||text.length>1500)throw new UserError('Cuéntame el cambio en una o varias frases (hasta 1500 letras). Por ejemplo:\n/cambio pon el botón de WhatsApp más grande en el celular');
  const last=await read(env,await env.WEB.get('last-change'));
  if(open(last))return {text:`Ya hay un cambio en proceso:\n«${short(last.text)}»\n\nEspera a que termine o cancélalo.`,reply_markup:{inline_keyboard:[[button('✖️ Cancelar ese cambio','X|'+last.id)]]}};
  const change={id:random(),key:random(),chat,text,at:Date.now(),status:'working',base:await active(env),from:parent?.release||null,earlier:parent?[...(parent.earlier||[]),parent.text].slice(-6):[]};
  if(photo){await env.WEB.put('input:'+change.id,photo,{expirationTtl:30*86400});change.photo=true;}
  await save(env,change);await env.WEB.put('last-change',change.id);
  try{
    const response=await fetch(env.CLAUDE_FIRE_URL,{method:'POST',headers:{authorization:'Bearer '+env.CLAUDE_FIRE_TOKEN,'anthropic-beta':'experimental-cc-routine-2026-04-01','anthropic-version':'2023-06-01','content-type':'application/json'},body:JSON.stringify({text:'Solicitud '+change.id})});
    if(!response.ok)throw new UserError(response.status===429?'Claude llegó a su límite de uso por ahora. Intenta más tarde.':response.status===401||response.status===403?'Claude no aceptó la clave del bot. Revisa CLAUDE_FIRE_TOKEN en Cloudflare.':'No pude iniciar el cambio ahora. Intenta de nuevo en unos minutos.');
  }catch(error){change.status='failed';await save(env,change);throw error instanceof UserError?error:new UserError('No pude conectar con Claude. Intenta de nuevo en unos minutos.');}
  return {text:`🛠 Empecé a preparar el cambio:\n«${short(text)}»\n\nTe enviaré aquí imágenes del antes y el después. La web no cambia hasta que toques «Publicar».`,reply_markup:{inline_keyboard:[[button('✖️ Cancelar','X|'+change.id)]]}};
}

// The id of a release is the hash of its list, so what was previewed cannot be swapped.
async function complete(env,release){
  if(!id.test(release||''))return false;
  const text=await env.WEB.get('release:'+release);
  if(!text||(await hex(text)).slice(0,32)!==release)return false;
  const files=Object.values(JSON.parse(text).files||{});
  return files.length>0&&files.every(file=>id.test(file.hash));
}
const ready=change=>({text:`👀 <b>Vista previa lista</b>\n«${short(change.text)}»\n\n${escape(change.summary)}\n\nLa web todavía no cambia. También puedes abrir la vista previa para probarla; no necesita ninguna cuenta.`,reply_markup:{inline_keyboard:[[{text:'👀 Abrir vista previa',url:preview+'/__ver/'+change.release}],[button('✅ Publicar','W|'+change.id)],[button('✏️ Pedir ajuste','J|'+change.id),button('🗑 Descartar','X|'+change.id)]]}});

// Pictures of the preview, sent as files so nothing has to be opened to see the change.
async function sendPhotos(env,change){
  try{
    const names=((await env.WEB.get('shots:'+change.release,'json'))||[]).filter(name=>id.test(name)).slice(0,4);
    const photos=(await Promise.all(names.map(name=>env.WEB.get('shot:'+name,'arrayBuffer')))).filter(Boolean);
    if(!photos.length)return;
    const form=new FormData();form.set('chat_id',String(change.chat));
    photos.forEach((bytes,n)=>form.set(photos.length>1?'p'+n:'photo',new Blob([bytes]),'cambio-'+(n+1)+'.jpg'));
    if(photos.length>1)form.set('media',JSON.stringify(photos.map((_,n)=>({type:'photo',media:'attach://p'+n}))));
    const response=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+(photos.length>1?'sendMediaGroup':'sendPhoto'),{method:'POST',body:form});
    if(!response.ok)throw Error('Telegram '+response.status);
  }catch(error){console.error('Imágenes del cambio: '+error.message);}
}
// Called by the cloud session with the key of its own request; it works only once.
export async function report(env,body){
  const change=await read(env,body?.id);
  if(!change||typeof body.key!=='string'||await hex(body.key)!==await hex(change.key))return {status:403,text:'No autorizado'};
  if(change.status!=='working')return {status:409,text:'Este cambio ya no está en proceso: '+change.status};
  const summary=String(body.summary||'').replace(/\s*\n\s*/g,'\n').trim().slice(0,900);if(!summary)return {status:400,text:'Falta el resumen'};
  const send=content=>telegram(env,'sendMessage',{chat_id:change.chat,parse_mode:'HTML',link_preview_options:{is_disabled:true},...content});
  if(body.status==='failed'){
    await send({text:`⚠️ <b>No preparé el cambio</b>\n«${short(change.text)}»\n\n${escape(summary)}\n\nLa web sigue igual.`});
    await save(env,{...change,status:'failed',summary});return {status:200,text:'Avisado'};
  }
  // Missing device photos are published by their own tool, so there is nothing to approve here.
  if(body.status==='done'){
    await send({text:`✅ <b>Pedido atendido</b>\n«${short(change.text)}»\n\n${escape(summary)}`});
    await save(env,{...change,status:'done',summary});return {status:200,text:'Avisado'};
  }
  if(body.status!=='ready'||!await complete(env,body.release))return {status:400,text:'La versión no está completa'};
  const next={...change,status:'ready',release:body.release,summary};
  await save(env,next);await sendPhotos(env,next);await send(ready(next));return {status:200,text:'Vista previa enviada'};
}

export async function onButton(env,action,key){
  const change=await read(env,key);if(!change)throw new UserError('Ese cambio ya no existe.');
  const done=text=>({edit:{text,reply_markup:{inline_keyboard:[]}}});
  if(action==='X'){
    if(change.status==='published')throw new UserError('Ese cambio ya está publicado. Usa «Deshacer» si quieres quitarlo.');
    if(['working','ready'].includes(change.status))await save(env,{...change,status:'cancelled'});
    return done(`🗑 Cambio descartado:\n«${short(change.text)}»\n\nLa web sigue igual.`);
  }
  if(action==='J'){
    if(!change.release)throw new UserError('Ese cambio no tiene vista previa.');
    return {reply:{text:`Responde a este mensaje con lo que quieres ajustar de la vista previa.\n\n«${short(change.text)}»\n<code>#ajuste_${change.id}</code>`,reply_markup:{force_reply:true,input_field_placeholder:'Ejemplo: un poco más suave'}}};
  }
  if(action==='W'){
    const current=await active(env);
    if(change.status==='published'&&current===change.release)return published(change);
    if(change.status!=='ready')throw new UserError('Ese cambio ya no está listo para publicar.');
    if(current!==change.base)throw new UserError('La web cambió después de preparar esta vista previa. Toca «Pedir ajuste» y escribe «actualízalo» para prepararla otra vez.');
    if(!await complete(env,change.release))throw new UserError('Esta versión no está completa. No se publicó nada.');
    await activate(env,change.release);
    const next={...change,status:'published',publishedAt:Date.now()};await save(env,next);return published(next);
  }
  if(action==='U'){
    if(await active(env)!==change.release)throw new UserError('Ese cambio ya no es el que está publicado.');
    await activate(env,change.base);await save(env,{...change,status:'undone'});
    return done(`↩️ Listo, la web vuelve a como estaba antes de:\n«${short(change.text)}»\n\nPuede tardar hasta dos minutos en verse.`);
  }
  throw new UserError('Ese botón ya no es válido.');
}
const published=change=>({edit:{text:`✅ <b>Publicado</b>\n«${short(change.text)}»\n\nSe verá en lunivosv.com en uno o dos minutos.`,reply_markup:{inline_keyboard:[[{text:'🌐 Abrir la web',url:'https://lunivosv.com/'}],[button('↩️ Deshacer','U|'+change.id)]]}}});

export async function status(env){
  const change=await read(env,await env.WEB.get('last-change'));
  if(!change)return {text:'Todavía no has pedido cambios. Prueba con:\n/cambio pon el botón de WhatsApp más grande en el celular'};
  if(change.status==='ready'){await sendPhotos(env,change);return ready(change);}
  if(change.status==='published'&&await active(env)===change.release)return published(change).edit;
  if(open(change))return {text:`🛠 En proceso desde hace ${Math.max(1,Math.round((Date.now()-change.at)/60000))} min:\n«${short(change.text)}»`,reply_markup:{inline_keyboard:[[button('✖️ Cancelar','X|'+change.id)]]}};
  return {text:`Último cambio: «${short(change.text)}»\nEstado: ${{working:'no terminó',failed:'no se pudo preparar',cancelled:'descartado',undone:'deshecho',done:'atendido',published:'publicado antes'}[change.status]||change.status}.`};
}
export async function adjust(env,chat,key,text){
  const parent=await read(env,key);if(!parent?.release)throw new UserError('Ese cambio ya no existe. Pídelo de nuevo con /cambio.');
  if(parent.status==='ready')await save(env,{...parent,status:'cancelled'});
  try{return await start(env,chat,text,{parent});}
  catch(error){if(parent.status==='ready')await save(env,parent);throw error;}
}

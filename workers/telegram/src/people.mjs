// Who may use the bot and which alerts each person gets. KV `lunivo-telegram`:
//   allowed        ids with full access (role "admin")
//   people         {id:{role,name,at}} for guests: "manager" edits devices, "viewer" only looks
//   prefs          {id:{new,photo,web,day}} alerts each person turned on or off
//   invite:<hash>  invitation that works once: "1" (admin) or {role}
import {UserError,button,escape,hex,telegram} from './core.mjs';
export const kinds={new:'🆕 Equipos nuevos',photo:'📷 Equipos sin foto',web:'🌐 Caída de la web',day:'☀️ Resumen de buenos días'};
const roles={manager:'consulta y administra equipos',viewer:'solo consulta'};
const read=async(env,key,empty)=>(await env.ACCESS.get(key,'json'))||empty;
export async function roleOf(env,id){
  if((await read(env,'allowed',[])).includes(id))return 'admin';
  const role=(await read(env,'people',{}))[id]?.role;return Object.hasOwn(roles,role||'')?role:null;
}
// A viewer cannot add photos, so that alert starts off for them.
const wants=(prefs,{id,role},kind)=>prefs[id]?.[kind]??!(role==='viewer'&&kind==='photo');
export async function recipients(env,kind){
  const [admins,people,prefs]=await Promise.all([read(env,'allowed',[]),read(env,'people',{}),read(env,'prefs',{})]);
  const everyone=[...admins.map(id=>({id,role:'admin'})),...Object.entries(people).filter(([id])=>!admins.includes(Number(id))).map(([id,p])=>({id:Number(id),role:p.role}))];
  return everyone.filter(person=>wants(prefs,person,kind));
}
// `content` receives the role, so each person only gets buttons they can use. Its optional
// `album` is sent first and quietly; if it fails, the message goes anyway. Returns how many got it.
export async function tell(env,people,content){
  let delivered=0;
  for(const {id,role} of people){
    const {album,...message}=content(role);
    if(album)await telegram(env,'sendMediaGroup',{chat_id:id,media:album,disable_notification:true}).catch(error=>console.error(error.message));
    try{await telegram(env,'sendMessage',{chat_id:id,parse_mode:'HTML',link_preview_options:{is_disabled:true},...message});delivered++;}catch(error){console.error(error.message);}
  }
  return delivered;
}
export async function alertMenu(env,person,change){
  const prefs=await read(env,'prefs',{});
  if(change&&Object.hasOwn(kinds,change)){prefs[person.id]={...prefs[person.id],[change]:!wants(prefs,person,change)};await env.ACCESS.put('prefs',JSON.stringify(prefs));}
  return {text:'<b>Tus avisos</b>\nToca uno para activarlo o silenciarlo.',reply_markup:{inline_keyboard:Object.entries(kinds).map(([kind,label])=>[button((wants(prefs,person,kind)?'🔔 ':'🔕 ')+label+(wants(prefs,person,kind)?': activado':': silenciado'),'t|'+kind)])}};
}

export const inviteMenu=()=>({text:'<b>Invitar a alguien al bot</b>\n¿Qué podrá hacer?\n\n👀 <b>Solo consultar:</b> busca equipos y precios, y recibe avisos. No puede cambiar nada.\n✏️ <b>Administrar equipos:</b> además cambia precios, fotos, comentarios y estados.\n\nNinguna de las dos puede pedir cambios de diseño ni invitar a otros. Después te daré un mensaje para reenviarle.',reply_markup:{inline_keyboard:[[button('👀 Solo consultar','i|viewer')],[button('✏️ Administrar equipos','i|manager')],[button('Cancelar','z')]]}});
export async function invite(env,role){
  if(!Object.hasOwn(roles,role))throw new UserError('Ese botón ya no es válido.');
  const code=[...crypto.getRandomValues(new Uint8Array(20))].map(b=>b.toString(16).padStart(2,'0')).join(''),{username}=await telegram(env,'getMe');
  await env.ACCESS.put('invite:'+await hex(code),JSON.stringify({role}),{expirationTtl:7*86400});
  return {text:`👋 Te invitaron al bot de Lunivo (${roles[role]}).\n\nAbre este enlace en tu celular y toca «Iniciar»:\nhttps://t.me/${username}?start=${code}\n\nFunciona una sola vez y vence en 7 días.`};
}
// The invitation is a long random code that works once and expires. Returns the new role.
export async function pair(env,message){
  const code=/^\/start\s+([A-Za-z0-9_-]{20,64})$/.exec((message.text||'').trim())?.[1];if(!code)return null;
  const name='invite:'+await hex(code),saved=await env.ACCESS.get(name);if(!saved)return null;
  await env.ACCESS.delete(name);
  const {id}=message.from,admins=await read(env,'allowed',[]);
  if(saved==='1'){if(!admins.includes(id))await env.ACCESS.put('allowed',JSON.stringify([...admins,id]));return 'admin';}
  const {role}=JSON.parse(saved);if(!Object.hasOwn(roles,role))return null;
  const person=[message.from.first_name,message.from.last_name].filter(Boolean).join(' ').slice(0,60)||'Sin nombre',people=await read(env,'people',{});
  await env.ACCESS.put('people',JSON.stringify({...people,[id]:{role,name:person,at:Date.now()}}));
  await tell(env,admins.map(admin=>({id:admin,role:'admin'})),()=>({text:`👤 <b>${escape(person)}</b> ya entró al bot (${roles[role]}).\nPara quitarle el acceso: /accesos`}));
  return role;
}
export async function access(env,notice=''){
  const people=Object.entries(await read(env,'people',{}));
  return {text:[notice,'<b>Personas invitadas</b>',...(people.length?people.map(([,p])=>`• ${escape(p.name)}: ${roles[p.role]}`):['Todavía no has invitado a nadie. Usa /invitar.'])].filter(Boolean).join('\n'),reply_markup:{inline_keyboard:people.map(([id,p])=>[button('🚫 Quitar a '+p.name,'k|'+id)])}};
}
export async function remove(env,id,sure){
  const people=await read(env,'people',{}),person=Object.hasOwn(people,id)?people[id]:null;if(!person)return access(env,'Esa persona ya no tenía acceso.\n');
  if(!sure)return {text:`¿Le quito el acceso a <b>${escape(person.name)}</b>?\nDejará de recibir avisos y no podrá usar el bot.`,reply_markup:{inline_keyboard:[[button('✅ Sí, quitar','K|'+id),button('Cancelar','z')]]}};
  delete people[id];await env.ACCESS.put('people',JSON.stringify(people));
  await telegram(env,'deleteMyCommands',{scope:{type:'chat',chat_id:Number(id)}}).catch(()=>{});
  return access(env,`✅ ${escape(person.name)} ya no tiene acceso.\n`);
}
const commands={
  viewer:[['resumen','Cómo está la web hoy'],['nuevos','Llegaron esta semana'],['apartados','Equipos apartados'],['sinfoto','Equipos sin foto'],['web','Revisar si la web funciona'],['avisos','Elegir mis avisos'],['ayuda','Qué puedo hacer']],
  manager:[['resumen','Cómo está la web hoy'],['nuevos','Llegaron esta semana'],['apartados','Equipos apartados'],['ocultos','Equipos que no se ven'],['precios','Con precio puesto a mano'],['sinfoto','Equipos que necesitan foto'],['web','Revisar si la web funciona'],['avisos','Elegir mis avisos'],['ayuda','Qué puedo hacer']],
};
commands.admin=[...commands.manager.slice(0,-1),['cambio','Pedir un cambio en la web'],['cambios','Cómo va el último cambio'],['invitar','Dar acceso a alguien'],['accesos','Ver o quitar accesos'],['ayuda','Qué puedo hacer']];
export const setCommands=(env,role,chat_id)=>telegram(env,'setMyCommands',{commands:commands[role].map(([command,description])=>({command,description})),...(chat_id?{scope:{type:'chat',chat_id}}:{})});
export async function refreshCommands(env){
  await telegram(env,'setMyCommands',{commands:[{command:'start',description:'Empezar'}]});
  const [admins,people]=await Promise.all([read(env,'allowed',[]),read(env,'people',{})]);
  for(const [id,role] of [...admins.map(id=>[id,'admin']),...Object.entries(people).map(([id,p])=>[Number(id),p.role])])await setCommands(env,role,id).catch(error=>console.error(error.message));
}

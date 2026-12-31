// What a customer sees of a device: its Lunivo card and a message ready to send.
// Nothing here may name the supplier, the automatic price or what is hidden.
import {UserError,escape,money,regular,title} from './core.mjs';
const site='https://lunivosv.com';
const unescape=text=>text.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
// Public link and picture, read from the page that WhatsApp also reads. Without a
// photo of its own a device has the general card, which would say nothing here.
export async function publicPage(env,p){
  try{
    const response=await env.SHARE.fetch(new Request(site+'/equipo/'+p.id+'/',{redirect:'manual'}));if(response.status!==200)return {};
    const html=await response.text(),find=pattern=>{const found=pattern.exec(html)?.[1];return found&&unescape(found);};
    const link=find(/<link rel="canonical" href="([^"]+)"/),image=find(/<meta property="og:image" content="([^"]+)"/);
    return {link:link?.startsWith(site+'/equipo/')?link:undefined,image:/^https:\/\//.test(image||'')&&!image.includes('/og/lunivo.jpg')?image:undefined};
  }catch{return {};}
}
// Telegram shows the picture of this address above the text, also in edited messages.
export const picture=url=>url?{link_preview_options:{url,prefer_large_media:true,show_above_text:true}}:{};

// Same words as the catalog page.
const battery=p=>p.manufacturer==='Samsung'?'en excelentes condiciones':p.battery||'en excelente estado';
// The installments come from the web, so a change there also changes the message.
async function plans(env){
  try{
    const response=await env.SHARE.fetch(new Request(site+'/payment-plans.json'));if(!response.ok)return [];
    return (await response.json()).banks.filter(b=>typeof b.name==='string'&&Array.isArray(b.installments)&&b.installments.every(n=>Number.isInteger(n)&&n>0));
  }catch{return [];}
}
const together=names=>names.length<2?names.join(''):names.slice(0,-1).join(', ')+' y '+names.at(-1);
function installments(banks,total){
  const terms=[...new Set(banks.flatMap(b=>b.installments))].sort((a,b)=>a-b),groups=new Map();
  for(const months of terms){
    const names=banks.filter(b=>b.installments.includes(months)).map(b=>b.name.replace(/^Banco /,'')),who=names.length===banks.length?'':together(names);
    if(!groups.has(who))groups.set(who,[]);groups.get(who).push(`${months} de ${money(Math.floor(total/months))}`);
  }
  return [...groups].map(([who,amounts])=>`▫️ ${amounts.join(' · ')}${who?` (${who})`:''}`);
}
export async function clientText(env,v){
  if(v.item?.status==='hidden')throw new UserError('Ese equipo está oculto en la web. Muéstralo primero para ofrecerlo.');
  if(v.item?.status==='reserved')throw new UserError('Ese equipo está apartado. Quita el apartado si quieres ofrecerlo.');
  const {p}=v,[{link,image},banks]=await Promise.all([publicPage(env,p),plans(env)]);
  if(!link)throw new UserError('No pude obtener el enlace de ese equipo. Intenta de nuevo en un momento.');
  const extras=[p.ram&&'RAM '+p.ram,p.cycles!=null&&p.cycles+' ciclos',p.sim&&p.sim!=='Por confirmar'&&p.sim,typeof p.box==='boolean'&&(p.box?'Con caja':'Sin caja'),...(p.observations||[]),v.item?.note].filter(Boolean);
  const terms=installments(banks,regular(v.price)),warranty={Nuevo:'1 año',Seminuevo:'3 meses'}[p.condition];
  const lines=[`📲 *${title(v)}*`,`⭐️ ${[p.condition,p.grade&&'Categoría '+p.grade].filter(Boolean).join(' · ')}`,`🔋 Batería ${battery(p)}`,...(extras.length?['📝 '+extras.join(' · ')]:[]),'',
    `💵 *De contado: ${money(v.price)}*`,...(terms.length?[`💳 En cuotas a tasa cero (precio regular ${money(regular(v.price))}):`,...terms]:[`💳 Precio regular: ${money(regular(v.price))}`]),'',
    ...(warranty?[`🛡 Garantía de ${warranty}`]:[]),'🎁 Incluye cargador (cubo y cable) y protector de pantalla','',`🔗 ${link}`];
  const plain=lines.join('\n'),send='https://api.whatsapp.com/send?text='+encodeURIComponent(plain);
  return {text:escape(plain).replace(/\*([^*\n]+)\*/g,'<b>$1</b>'),...picture(image),...(send.length<=2000?{reply_markup:{inline_keyboard:[[{text:'📲 Enviar por WhatsApp',url:send}]]}}:{})};
}

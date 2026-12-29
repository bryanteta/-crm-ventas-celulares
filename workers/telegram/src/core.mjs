// Helpers shared by the bot files.
export const encoder=new TextEncoder();
export const hex=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join('');
export const escape=value=>String(value??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
export class UserError extends Error{}
export async function telegram(env,method,body={}){
  const response=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  // Editing a message to the same text is not a failure.
  if(!data.ok&&!/message is not modified/.test(data.description||''))throw Error('Telegram '+method+': '+(data.description||response.status));
  return data.result;
}
export const button=(text,data)=>({text,callback_data:data});

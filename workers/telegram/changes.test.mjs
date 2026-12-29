// Changes asked from the chat, with Telegram and Claude simulated.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import bot from './src/index.mjs';
const owner=111,chat={id:9,type:'private'};
const sha=async text=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))).toString('hex');
const kv=()=>{const rows=new Map();return {rows,get:async(key,type)=>{const value=rows.get(key)??null;return value!==null&&type==='json'?JSON.parse(value):value;},put:async(key,value)=>{rows.set(key,value);},delete:async key=>{rows.delete(key);}};};
async function setup(){
  const state={fire:200,fired:[],sent:[]},env={TELEGRAM_BOT_TOKEN:'1:fixture',CATALOG_ADMIN_TOKEN:'x'.repeat(40),CLAUDE_FIRE_URL:'https://api.anthropic.com/v1/claude_code/routines/trig_x/fire',CLAUDE_FIRE_TOKEN:'fixture',ACCESS:kv(),WEB:kv()};
  await env.ACCESS.put('allowed',JSON.stringify([owner]));
  globalThis.fetch=async(url,options)=>{
    if(String(url).includes('api.anthropic.com')){state.fired.push({headers:options.headers,...JSON.parse(options.body)});return Response.json({claude_code_session_url:'https://claude.ai/code/session_1'},{status:state.fire});}
    if(String(url).includes('/file/bot'))return new Response(new Uint8Array([0xff,0xd8,0xff,1]));
    if(options.body instanceof FormData){state.sent.push({method:String(url).split('/').pop(),form:options.body});return Response.json({ok:true},{status:state.photos||200});}
    state.sent.push({method:String(url).split('/').pop(),...JSON.parse(options.body)});return Response.json({ok:true,result:{file_path:'a.jpg'}});
  };
  const post=async update=>{state.sent.length=0;await bot.fetch(new Request('https://lunivosv.com/telegram/webhook',{method:'POST',headers:{'x-telegram-bot-api-secret-token':await sha('lunivo-webhook:'+env.TELEGRAM_BOT_TOKEN)},body:JSON.stringify(update)}),env);return state.sent.filter(m=>!['answerCallbackQuery','getFile'].includes(m.method)).at(-1);};
  const say=(text,extra={},id=owner)=>post({message:{message_id:1,chat,from:{id},text,...extra}});
  const tap=(data,id=owner)=>post({callback_query:{id:'q',from:{id},data,message:{message_id:5,chat}}});
  const last=()=>JSON.parse(env.WEB.rows.get('change:'+env.WEB.rows.get('last-change')));
  const report=async(fields,change=last())=>{state.sent.length=0;const r=await bot.fetch(new Request('https://lunivosv.com/telegram/cambio',{method:'POST',body:JSON.stringify({id:change.id,key:change.key,...fields})}),env);return r.status;};
  const release=async text=>{const body=JSON.stringify({files:{'hero.css':{hash:(await sha(text)).slice(0,32),size:text.length}}}),id=(await sha(body)).slice(0,32);await env.WEB.put('release:'+id,body);return id;};
  return {env,state,say,tap,last,report,release};
}
const press=(message,label)=>{const found=message.reply_markup.inline_keyboard.flat().find(b=>b.text.includes(label));assert(found,'Falta '+label+' en: '+message.text);return found.callback_data||found.url;};
const ask='/cambio pon el botón de WhatsApp más grande';

test('a request starts one session that only receives its number',async()=>{
  const s=await setup();const m=await s.say(ask);assert.match(m.text,/Empecé a preparar/);assert.doesNotMatch(JSON.stringify(m),/claude\.ai/,'la persona no tiene cuenta de Claude');
  assert.equal(s.state.fired[0].text,'Solicitud '+s.last().id);assert.equal(s.state.fired[0].headers.authorization,'Bearer fixture');assert.equal(s.last().text,'pon el botón de WhatsApp más grande');
  assert.match((await s.say('/cambio otra cosa distinta')).text,/Ya hay un cambio en proceso/);assert.equal(s.state.fired.length,1);
  assert.match((await s.say('/cambios')).text,/En proceso/);
});
test('strangers cannot ask, publish or report',async()=>{
  const s=await setup();assert.equal((await s.say(ask,{},222)).text,'Este bot es privado.');assert.equal(s.state.fired.length,0);
  await s.say(ask);const change=s.last(),release=await s.release('a');
  assert.equal(await s.report({status:'ready',release,summary:'x'},{...change,key:'0'.repeat(32)}),403);
  assert.equal(await s.report({status:'ready',release,summary:'x'},{id:'0'.repeat(32),key:change.key}),403);
  await s.report({status:'ready',release,summary:'Listo'});assert.equal(await s.tap('W|'+change.id,222),undefined);assert.equal(s.env.WEB.rows.get('active'),undefined);
});
test('preview, publish and undo',async()=>{
  const s=await setup();await s.say(ask);const release=await s.release('a');
  assert.equal(await s.report({status:'ready',release,summary:'Botón más <grande>'}),200);
  const m=s.state.sent.at(-1);assert.match(m.text,/Botón más &lt;grande&gt;/);assert.match(press(m,'vista previa'),new RegExp('/__ver/'+release+'$'));assert.equal(s.env.WEB.rows.get('active'),undefined);
  assert.equal(await s.report({status:'ready',release,summary:'otra vez'}),409);
  const done=await s.tap(press(m,'Publicar'));assert.match(done.text,/Publicado/);assert.equal(s.env.WEB.rows.get('active'),release);
  assert.match((await s.tap(press(m,'Publicar'))).text,/Publicado/);
  assert.match((await s.tap(press(done,'Deshacer'))).text,/como estaba/);assert.equal(s.env.WEB.rows.get('active'),'none');
  assert.match((await s.tap('W|'+s.last().id)).text,/ya no está listo/);
});
test('an incomplete or altered version is never offered or published',async()=>{
  const s=await setup();await s.say(ask);const release=await s.release('a');
  assert.equal(await s.report({status:'ready',release:'0'.repeat(32),summary:'x'}),400);
  await s.report({status:'ready',release,summary:'x'});const publish=press(s.state.sent.at(-1),'Publicar');
  await s.env.WEB.put('release:'+release,'{"files":{"catalog.js":{"hash":"'+'1'.repeat(32)+'"}}}');
  assert.match((await s.tap(publish)).text,/No se publicó nada/);assert.equal(s.env.WEB.rows.get('active'),undefined);
});
test('an adjustment continues from the preview, and an old preview cannot overwrite a newer web',async()=>{
  const s=await setup();await s.say(ask);const first=await s.release('a');await s.report({status:'ready',release:first,summary:'x'});const old=s.last();
  const question=await s.tap(press(s.state.sent.at(-1),'ajuste'));await s.say('un poco más suave',{reply_to_message:{from:{is_bot:true},text:question.text}});
  const next=s.last();assert.equal(next.from,first);assert.deepEqual(next.earlier,['pon el botón de WhatsApp más grande']);
  assert.match((await s.tap('W|'+old.id)).text,/ya no está listo/);
  await s.report({status:'ready',release:await s.release('b'),summary:'x'});const publish=press(s.state.sent.at(-1),'Publicar');
  await s.env.WEB.put('current',first);assert.match((await s.tap(publish)).text,/cambió después/);
});
test('cancelled, failed and rejected requests leave the web alone and allow another one',async()=>{
  const s=await setup();let m=await s.say(ask);await s.tap(press(m,'Cancelar'));assert.equal(await s.report({status:'ready',release:await s.release('a'),summary:'x'}),409);
  await s.say(ask);assert.equal(await s.report({status:'failed',summary:'Necesita otra herramienta'}),200);assert.match(s.state.sent.at(-1).text,/La web sigue igual/);
  s.state.fire=429;assert.match((await s.say(ask)).text,/límite de uso/);s.state.fire=401;assert.match((await s.say(ask)).text,/CLAUDE_FIRE_TOKEN/);
  s.state.fire=200;assert.match((await s.say(ask)).text,/Empecé/);assert.equal(s.env.WEB.rows.get('active'),undefined);
  delete s.env.CLAUDE_FIRE_TOKEN;assert.match((await s.say(ask)).text,/todavía no están activados/);
});
test('a reference photo travels with the request',async()=>{
  const s=await setup();await s.say(undefined,{photo:[{file_id:'f',width:900,height:900}],caption:ask});
  assert.equal(s.last().photo,true);assert.equal(s.env.WEB.rows.get('input:'+s.last().id).length,4);
});
test('the pictures arrive before the buttons, and a failure sending them does not lose the preview',async()=>{
  for(const [count,status,method] of [[2,200,'sendMediaGroup'],[1,200,'sendPhoto'],[2,500,'sendMediaGroup'],[0,200,null]]){
    const s=await setup();s.state.photos=status;await s.say(ask);const release=await s.release('a'),names=['1','2'].slice(0,count).map(n=>n.repeat(32));
    for(const name of names)await s.env.WEB.put('shot:'+name,new Uint8Array([0xff,0xd8,0xff]).buffer);await s.env.WEB.put('shots:'+release,JSON.stringify(names));
    assert.equal(await s.report({status:'ready',release,summary:'x'}),200);const methods=s.state.sent.map(m=>m.method);
    assert.deepEqual(methods,[...(method?[method]:[]),'sendMessage']);if(method){const form=s.state.sent[0].form;assert.equal(form.get('chat_id'),'9');assert.equal((form.get(count>1?'p1':'photo')).size,3);}
    press(s.state.sent.at(-1),'Publicar');await s.say('/cambios');assert.equal(s.state.sent[0].method,method||'sendMessage');
  }
});
test('a request for device photos ends with its result and never changes the version of the web',async()=>{
  const s=await setup();await s.say('/cambio pon fotos a los teléfonos que no tienen');assert.equal(await s.report({status:'done',summary:'Puse 3 fotos'}),200);
  assert.match(s.state.sent.at(-1).text,/atendido[\s\S]*Puse 3 fotos/);assert.equal(s.env.WEB.rows.get('active'),undefined);assert.match((await s.say('/cambios')).text,/atendido/);
  assert.match((await s.tap('W|'+s.last().id)).text,/ya no está listo/);assert.match((await s.say(ask)).text,/Empecé/);
});

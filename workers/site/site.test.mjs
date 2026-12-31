// The static site Worker and the preview Worker with simulated files and KV.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import preview from '../preview/src/index.mjs';
const src=new URL('src/',import.meta.url),overlay=await import(new URL('overlay.mjs',src));
const code=fs.readFileSync(new URL('index.js',src),'utf8').replace('"./overlay.mjs"',JSON.stringify(new URL('overlay.mjs',src).href)).replace(/^import (\w+) from "\.\/(ny-[a-z.]+)";$/gm,(_,name,file)=>`const ${name}=${JSON.stringify('uploaded '+file)};`);
const site=(await import('data:text/javascript,'+encodeURIComponent(code))).default;
const id='a'.repeat(32),hash='b'.repeat(32),origin='https://lunivosv.com';
function setup(rows={}){
  overlay.forget();const reads=[];
  const env={ASSETS:{fetch:async r=>new Response('asset '+new URL(r.url).pathname)},WEB:{get:async(key,o)=>{reads.push(key);if(rows.fail)throw Error('KV');const v=rows[key]??null;return v===null?null:o?.type==='json'?JSON.parse(v):o?.type==='arrayBuffer'?new TextEncoder().encode(v).buffer:v;}}};
  const get=async(path,headers={})=>{const r=await site.fetch(new Request(origin+path,{headers}),env);return [r.status,await r.text(),r.headers];};
  return {env,get,reads};
}
const saved={['release:'+id]:JSON.stringify({files:{'hero.css':{hash},'index.html':{hash},'web/banner.webp':{hash}}}),['file:'+hash]:'saved'};
test('without a published version every file is the uploaded one',async()=>{
  for(const rows of [{},{active:'none'},{active:id},{fail:true},{active:id,['release:'+id]:saved['release:'+id]}]){
    const s=setup(rows);assert.equal((await s.get('/'))[1],'uploaded ny-index.txt');assert.equal((await s.get('/theme.js'))[1],'uploaded ny-theme.txt');
    for(const path of ['/hero.css','/catalog.js','/styles.css','/web/x.css'])assert.equal((await s.get(path))[1],'asset '+path);
  }
});
test('a published version replaces only its files',async()=>{
  const s=setup({...saved,active:id});assert.equal((await s.get('/?utm=1'))[1],'saved');
  const [,text,headers]=await s.get('/hero.css?v=2');assert.equal(text,'saved');assert.equal(headers.get('content-type'),'text/css; charset=utf-8');
  assert.equal((await s.get('/hero.css',{'if-none-match':headers.get('etag')}))[0],304);
  assert.equal((await s.get('/web/banner.webp'))[2].get('content-type'),'image/webp');assert.equal((await s.get('/theme.css'))[1],'asset /theme.css');
  const count=s.reads.length;await s.get('/hero.css');assert.equal(s.reads.length,count,'no vuelve a leer lo que ya tiene');
});
test('private and data files can never be replaced',()=>{
  for(const path of ['/admin.js','/admin.html','/inventory.json','/customization-core.js','/web/../admin.js','/web/a/b.css','/web/x.html','/equipo/x','/telegram/activar'])assert.equal(overlay.fileName(path),null,path);
});
test('the preview shows the chosen version without publishing it',async()=>{
  const s=setup(saved),SITE={fetch:r=>site.fetch(r,s.env)},env={SITE,SHARE:SITE},open=(path,cookie,method='GET')=>preview.fetch(new Request('https://p.example'+path,{method,headers:cookie?{cookie}:{}}),env);
  const first=await open('/__ver/'+id);assert.equal(first.status,302);const cookie=first.headers.get('set-cookie').split(';')[0];
  const page=await open('/',cookie);assert.equal(await page.text(),'saved');assert.equal(page.headers.get('cache-control'),'no-store');assert.match(page.headers.get('x-robots-tag'),/noindex/);
  assert.equal((await s.get('/'))[1],'uploaded ny-index.txt');assert.equal((await open('/')).status,404);assert.equal((await open('/admin',cookie)).status,404);assert.equal((await open('/',cookie,'POST')).status,405);
  // catalog.js reads these with credentials:'omit'; without them hidden devices would show up.
  for(const path of ['/inventory.json','/customizations.json','/listing.json'])assert.equal(await(await open(path)).text(),'asset '+path);
  assert.equal(await(await open('/__base/none/index.html')).text(),'uploaded ny-index.txt');assert.equal(await(await open(`/__base/${id}/hero.css`)).text(),'saved');
});

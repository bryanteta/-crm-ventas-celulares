// Lets lunivosv.com serve a saved version ("release") of its pages without a new
// deploy. KV `lunivo-web` holds:
//   active          id of the published release, or "none" for the files in this Worker
//   release:<id>    {files:{"hero.css":{hash,size}}}; the id is the SHA-256 of that list
//   file:<hash>     contents of one file
// Anything missing or failing falls back to the files uploaded with this Worker.
export const releaseHeader='x-lunivo-release';
export const siteFiles=['index.html','styles.css','hero.css','theme.css','new-year.css','seo.css','catalog.js','gallery.js','theme.js'];
const types={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',webp:'image/webp',png:'image/png',jpg:'image/jpeg',svg:'image/svg+xml',woff2:'font/woff2'};
const extra=/^web\/[a-z0-9][a-z0-9-]{0,80}\.(css|js|webp|png|jpg|svg|woff2)$/;
export const allowed=name=>siteFiles.includes(name)||extra.test(name);
export function fileName(pathname){const name=pathname==='/'?'index.html':pathname.slice(1);return pathname!=='/index.html'&&allowed(name)?name:null;}
const id=/^[a-f0-9]{32}$/,releases=new Map(),files=new Map();
let active=null;
async function activeRelease(env){
  if(active&&Date.now()-active.at<15000)return active.value;
  const value=await env.WEB.get('active',{cacheTtl:60});active={at:Date.now(),value};return value;
}
async function remember(map,key,load,limit){
  if(map.has(key))return map.get(key);
  const value=await load();if(value){if(map.size>=limit)map.delete(map.keys().next().value);map.set(key,value);}
  return value;
}
export async function savedFile(request,env,name){
  try{
    const wanted=request.headers.get(releaseHeader)||await activeRelease(env);
    if(!id.test(wanted||''))return null;
    const release=await remember(releases,wanted,()=>env.WEB.get('release:'+wanted,{type:'json',cacheTtl:86400}),10);
    const hash=release?.files&&Object.hasOwn(release.files,name)?release.files[name].hash:null;if(!hash)return null;
    const etag='"'+hash+'"',headers={'content-type':types[name.split('.').pop()],'cache-control':'public, max-age=0, must-revalidate','x-content-type-options':'nosniff',etag};
    if((request.headers.get('if-none-match')||'').includes(etag))return new Response(null,{status:304,headers});
    const bytes=await remember(files,hash,()=>env.WEB.get('file:'+hash,{type:'arrayBuffer',cacheTtl:86400}),40);
    return bytes?new Response(request.method==='HEAD'?null:bytes,{headers}):null;
  }catch(error){console.error('Versión guardada: '+error.message);return null;}
}
export function forget(){active=null;releases.clear();files.clear();}

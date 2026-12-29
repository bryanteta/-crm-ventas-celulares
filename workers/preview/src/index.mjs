// Shows lunivosv.com with a saved version of its files. The request follows the same
// path as the real site (lunivo-share, then the static site) and only adds the header
// that chooses the version, so what is seen here is what would be published.
const site='https://lunivosv.com',header='x-lunivo-release';
const text=(body,status)=>new Response(body,{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
export default {async fetch(request,env){
  const url=new URL(request.url);
  if(!['GET','HEAD'].includes(request.method))return text('Solo lectura',405);
  if(url.pathname==='/robots.txt')return text('User-agent: *\nDisallow: /\n',200);
  const open=/^\/__ver\/([a-f0-9]{32})\/?$/.exec(url.pathname);
  if(open)return new Response(null,{status:302,headers:{location:'/','set-cookie':`lunivo_version=${open[1]}; Path=/; Max-Age=604800; Secure; HttpOnly; SameSite=Lax`,'cache-control':'no-store'}});
  // Unmodified files of a version, used by scripts/web-change.py as the starting point.
  const raw=/^\/__base\/([a-f0-9]{32}|none)\/([a-z0-9/.-]{1,120})$/.exec(url.pathname);
  if(raw){
    const file=await env.SITE.fetch(new Request(site+'/'+(raw[2]==='index.html'?'':raw[2]),{headers:{[header]:raw[1]}}));
    return new Response(file.body,{status:file.status,headers:{'content-type':'application/octet-stream','cache-control':'no-store','x-content-type-options':'nosniff'}});
  }
  if(/^\/(admin|telegram)/.test(url.pathname))return text('La administración no está en la vista previa.',404);
  const version=/(?:^|;\s*)lunivo_version=([a-f0-9]{32})(?:;|$)/.exec(request.headers.get('cookie')||'')?.[1];
  // The catalog asks for its data without cookies; that data is the same in every version.
  if(!version&&!/^\/[a-z-]+\.json$/.test(url.pathname))return text('Abre la vista previa con el botón que te envió el bot.',404);
  const headers=new Headers(version?{[header]:version}:{});for(const name of ['accept','accept-language','user-agent']){const value=request.headers.get(name);if(value)headers.set(name,value);}
  const response=await env.SHARE.fetch(new Request(site+url.pathname+url.search,{method:request.method,headers,redirect:'manual'})),result=new Headers(response.headers);
  for(const name of ['set-cookie','etag','last-modified'])result.delete(name);
  result.set('cache-control','no-store');result.set('x-robots-tag','noindex, nofollow');
  const to=result.get('location');if(to)result.set('location',to.replace(/^https:\/\/(www\.)?lunivosv\.com/,url.origin));
  return new Response(response.body,{status:response.status,headers:result});
}};

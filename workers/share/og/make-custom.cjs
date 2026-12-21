// Renders a 1200x630 preview card for each device whose photos were chosen in the
// admin (the share page names it c-<first 16 hex of sha256(first photo URL)>).
// Reads the live inventory and price edits from lunivosv.com and writes og/out/c-*.jpg.
// Then upload each file to KV as og:<name> and add the names to og:index.
const {chromium}=require('playwright');const fs=require('fs'),path=require('path'),crypto=require('crypto');
const custom=require('../src/customization-core.cjs');
const site='https://lunivosv.com',headers={'user-agent':'Mozilla/5.0 (Lunivo preview cards)'};
const getJson=async u=>(await fetch(u,{headers})).json();
(async()=>{
 const [inventory,edits]=await Promise.all([getJson(site+'/inventory.json'),getJson(site+'/customizations.json')]);
 const jobs=new Map();
 for(const p of inventory.products){const o=edits.overrides[await custom.key(p)];if(!o?.images?.length)continue;
  const url=o.images[0].url,name='c-'+crypto.createHash('sha256').update(url).digest('hex').slice(0,16);
  jobs.set(name,{name,url,model:p.model,color:p.color,manufacturer:/^iPhone/i.test(p.model)?'iPhone':p.model.split(' ')[0]});}
 const out=path.join(__dirname,'out');fs.mkdirSync(out,{recursive:true});
 const b=await chromium.launch();const page=await b.newPage({viewport:{width:1200,height:630},deviceScaleFactor:1});
 const logo='data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'../../../catalogo/assets/logo.png')).toString('base64');
 await page.setContent(fs.readFileSync(path.join(__dirname,'card.html'),'utf8').replace("img.src='../lunivo-web/'+a.path","img.src=a.path"));
 await page.evaluate(src=>{document.querySelector('.brand img').src=src;},logo);
 for(const j of jobs.values()){
  const bytes=Buffer.from(await (await fetch(j.url,{headers})).arrayBuffer());
  const src='data:image/jpeg;base64,'+bytes.toString('base64');
  // Frame the phone by the pixels that are not near-white.
  const framing=await page.evaluate(async src=>{const i=new Image();i.src=src;await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const g=c.getContext('2d');g.drawImage(i,0,0);const d=g.getImageData(0,0,c.width,c.height).data;let x0=c.width,y0=c.height,x1=0,y1=0;
   for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const o=(y*c.width+x)*4;if(d[o]<240||d[o+1]<240||d[o+2]<240){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}}
   return x1>=x0?{x:x0,y:y0,width:x1-x0+1,height:y1-y0+1}:null;},src);
  await page.evaluate(a=>window.draw(a),{...j,path:src,framing});
  // Off-white photo backgrounds become white, so no grey box shows on the card.
  await page.evaluate(()=>{const c=document.getElementById('c'),g=c.getContext('2d'),im=g.getImageData(0,0,c.width,c.height),d=im.data;for(let o=0;o<d.length;o+=4){if(d[o+3]===0)continue;const m=Math.min(d[o],d[o+1],d[o+2]);if(m>=244){d[o]=d[o+1]=d[o+2]=255;}else if(m>=232){const t=(m-232)/12;for(let k=0;k<3;k++)d[o+k]=Math.round(d[o+k]+(255-d[o+k])*t);}}g.putImageData(im,0,0);});
  await page.screenshot({path:path.join(out,j.name+'.jpg'),type:'jpeg',quality:86});console.log(j.name,j.model,j.color);
 }
 await b.close();
})();

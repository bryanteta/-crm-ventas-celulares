// Renders one 1200x630 preview image per catalog photo into og/out.
const {chromium}=require('playwright');const fs=require('fs'),path=require('path');
const only=process.argv[2];const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../lunivo-web/product-images.json'),'utf8')).products;
(async()=>{const b=await chromium.launch({args:['--allow-file-access-from-files']});const p=await b.newPage({viewport:{width:1200,height:630},deviceScaleFactor:1});
await p.goto('file://'+path.join(__dirname,'card.html'));let n=0;
for(const [key,a]of Object.entries(data)){if(!/^assets\/products\/[a-z0-9-]+\.(png|jpg|webp)$/.test(a.path))continue;const name=path.basename(a.path).replace(/\.[a-z]+$/,'');if(only&&!name.includes(only))continue;
 const manufacturer=/^iPhone/i.test(a.model)?'iPhone':a.model.split(' ')[0];
 await p.evaluate(x=>window.draw(x),{model:a.model,color:a.color,path:a.path,framing:a.framing,manufacturer});
 await p.screenshot({path:path.join(__dirname,'out',name+'.jpg'),type:'jpeg',quality:86});n++;}
console.log('imágenes',n);await b.close();})();

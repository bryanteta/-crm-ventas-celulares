// Opens a preview like a phone and like a computer, in light and dark mode, and compares
// it with lunivosv.com. Usage: node scripts/check-web-preview.cjs PREVIEW_URL OUTPUT_FOLDER
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path');
const [url,out]=process.argv.slice(2);if(!url||!out){console.error('Uso: check-web-preview.cjs URL CARPETA');process.exit(2);}
fs.mkdirSync(out,{recursive:true});
async function visit(browser,address,name,viewport,shots){
  const context=await browser.newContext({viewport,isMobile:viewport.width<600,hasTouch:viewport.width<600,colorScheme:'light',reducedMotion:'reduce'}),page=await context.newPage(),bad=[];
  page.on('pageerror',e=>bad.push('error: '+e.message));
  page.on('response',r=>{if(r.status()>=400&&/workers\.dev|lunivosv\.com/.test(r.url()))bad.push(r.status()+' '+r.url());});
  await page.goto(address,{waitUntil:'domcontentloaded'});await page.locator('#products .card').first().waitFor({timeout:40000});await page.waitForTimeout(1200);
  const result={count:await page.locator('#count').innerText(),bad};
  if(shots)for(const mode of ['claro','oscuro']){
    if(mode==='oscuro'){await page.evaluate(()=>scrollTo(0,0));await page.locator('#theme-toggle').click();await page.waitForTimeout(400);}
    const wide=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);if(wide>1)bad.push(`${mode}: la página se sale ${wide}px a lo ancho`);
    await page.screenshot({path:path.join(out,`${name}-${mode}-inicio.png`)});
    await page.locator('#products .card').first().scrollIntoViewIfNeeded();await page.waitForTimeout(700);
    await page.screenshot({path:path.join(out,`${name}-${mode}-equipos.png`)});
  }
  if(shots){
    await page.locator('#products .view').first().click();await page.waitForTimeout(900);
    const link=await page.locator('#consult').getAttribute('href');if(!/^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(link||''))bad.push('el botón de WhatsApp no abre WhatsApp');
    await page.screenshot({path:path.join(out,name+'-detalle.png')});
  }
  await context.close();return result;
}
(async()=>{
  const browser=await chromium.launch(process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY,bypass:'localhost'}}:{});
  const [live,phone,desktop]=await Promise.all([visit(browser,'https://lunivosv.com/','real',{width:390,height:844},false),visit(browser,url,'celular',{width:390,height:844},true),visit(browser,url,'computadora',{width:1280,height:900},true)]);
  await browser.close();
  const bad=[...new Set([...phone.bad,...desktop.bad])].filter(x=>!live.bad.includes(x));
  if(phone.count!==live.count||desktop.count!==live.count)bad.push(`equipos distintos: real «${live.count}», celular «${phone.count}», computadora «${desktop.count}»`);
  console.log('Equipos:',phone.count);console.log(bad.length?'✗ '+bad.join('\n✗ '):'✓ Funciona igual que la web real');console.log('Capturas en',out);process.exit(bad.length?1:0);
})().catch(error=>{console.error('✗ '+error.message);process.exit(1);});

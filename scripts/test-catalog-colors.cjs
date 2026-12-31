'use strict';
const {chromium}=require('playwright'),a=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const chooseBank=async(page,id)=>{if(!await page.locator('#bank-dropdown').evaluate(e=>e.open))await page.locator('#bank-current').click();await page.locator('#bank-choices [data-bank-id="'+id+'"]').click();};
const fixtures=require('./catalog-test-fixtures.cjs'),base=process.env.CATALOG_TEST_URL||'http://127.0.0.1:8000/catalogo/',source=fixtures.frozenInventory();
  const model={...source.products.find(p=>p.model==='iPhone 13'),manufacturer:'Apple',model:'iPhone 13',capacity:'128 GB',color:'Negro',condition:'Seminuevo',grade:'A',battery:'100%',priceCents:43000,quantity:2,cycles:null,sim:'Por confirmar',box:null,ram:'',observations:[],sourceInitials:['T']};
  let id=0;const item=extra=>({...model,...extra,id:(++id).toString(16).padStart(20,'0')});
  const black=item({}),red=item({color:'Rojo',quantity:3}),blue=item({color:'Azul',quantity:1}),other=item({color:'Blanco',quantity:1,sourceInitials:['S']});
  const products=[black,red,blue,other,...[{capacity:'256 GB'},{battery:'99%'},{grade:'B'},{priceCents:44000},{box:true},{observations:['Aviso de pantalla']},{cycles:20}].map(v=>item({...v,color:'Rojo',quantity:1})),item({quantity:1})];
  const p=await b.newPage({viewport:{width:1280,height:900}}),errors=[];p.on('pageerror',e=>errors.push(e.message));
  await fixtures.withFrozenInventory(p,{...source,products});
  await p.goto(base);await p.locator('.card').first().waitFor();
  a.equal(await p.locator('.card').count(),10,'only equivalent color variants share a card; duplicate color alternatives remain separate');
  a.equal(await p.locator('#products .color-swatch').count(),12,'every source variant remains reachable');
  a.match(await p.locator('#count').textContent(),/15 equipos/);
  const otherCard=p.locator('#products .card').filter({has:p.locator(`[data-variant-id="${other.id}"]`)});a.equal(await otherCard.locator('.color-swatch').count(),1,'another supplier gets its own card');a.equal(await otherCard.locator('.image-caption').textContent(),'Imagen de referencia · Blanco · S');
  const card=()=>p.locator('#products .card').filter({has:p.locator(`[data-variant-id="${blue.id}"]`)});
  a.equal(await card().locator('.image-caption').textContent(),'Imagen de referencia · Negro · T');
  a.equal(await card().locator('.color-swatch').count(),3);await card().getByRole('button',{name:'Rojo',exact:true}).click();
  a.equal(await card().getAttribute('data-product-id'),red.id);a.match(await card().locator('.summary').textContent(),/Rojo/);a.match(await card().locator('img').getAttribute('src'),/red|rojo/);a.equal(await card().locator('.availability').textContent(),'3 disponibles');
  a.equal(await card().locator('.image-caption').textContent(),'Imagen de referencia · Rojo · T');
  await card().getByRole('button',{name:'Azul',exact:true}).focus();await p.keyboard.press('Space');a.equal(await card().getAttribute('data-product-id'),blue.id);a.equal(await card().getByRole('button',{name:'Azul',exact:true}).getAttribute('aria-pressed'),'true');
  a.equal(await card().locator('.image-caption').textContent(),'Imagen de referencia · Azul · T');
  await card().locator('.view').click();a.equal(await p.locator('#variant').inputValue(),blue.id);a.match(new URL(await p.locator('#consult').getAttribute('href')).searchParams.get('text'),/Color Azul/);
  a.equal(await p.locator('#consult-label').textContent(),'Consultar este equipo');a.equal(await p.locator('#detail-note').textContent(),'Confirmaremos el estado y la disponibilidad contigo antes de la compra.');
  a.match(new URL(await p.locator('#consult').getAttribute('href')).searchParams.get('text'),/📲 iPhone 13 - 128 GB · T\n/);
  await p.getByLabel('Tasa cero',{exact:false}).check();await chooseBank(p,'cuscatlan');await p.locator('[name=installment-term][value="36"]').check();
  await p.locator('#detail-colors').getByRole('button',{name:'Rojo',exact:true}).click();a.equal(await p.locator('#variant').inputValue(),red.id);a.equal(await p.locator('#payment-bank').inputValue(),'cuscatlan');a.equal(await p.locator('[name=installment-term][value="36"]').isChecked(),true);const message=new URL(await p.locator('#consult').getAttribute('href')).searchParams.get('text');a.equal(await p.locator('#consult-label').textContent(),'Consultar este equipo');a.equal(await p.locator('#detail-note').textContent(),'Confirmaremos el estado y la disponibilidad contigo antes de la compra.');a.match(message,/📲 iPhone 13 - 128 GB · T\n/);a.match(message,/Color Rojo/);a.match(message,/36 cuotas/);a.equal(await card().getAttribute('data-product-id'),red.id);
  await p.locator('#close').click();await p.locator('#search').fill('Azul');a.equal(await p.locator('.card').count(),1);a.equal(await p.locator('#products .color-swatch').count(),1);a.match(await p.locator('.summary').textContent(),/Azul/);a.match(await p.locator('#count').textContent(),/1 equipo/);await p.locator('#search').fill('');
  for(const theme of ['light','dark'])for(const width of [320,412,1280]){
   await p.evaluate(t=>document.documentElement.dataset.theme=t,theme);await p.setViewportSize({width,height:915});a(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await p.locator('#inventario').scrollIntoViewIfNeeded();if(width===412)await p.screenshot({path:require('../tests/artifacts.cjs').path('lunivo-colores-'+theme+'.png')});
  }
  a.deepEqual(errors,[]);console.log('PASS color grouping: all variants and stock preserved, differing specifications separate, exact photo/color availability, keyboard selection, detail/payment/WhatsApp consistency, color search, light/dark and three widths.');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

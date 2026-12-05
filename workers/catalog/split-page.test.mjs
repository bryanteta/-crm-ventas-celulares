import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitPage,collectSources} from './service.mjs';

const row=(model,sub,price)=>`<div class="it" data-q="x"><div><b>${model}</b><div class="s">${sub}</div></div><div class="p">$${price}</div></div>`;
const resellerPage=(rows,{stamp='2026-12-05 11:50',javier=[]}={})=>
  `<!doctype html><title>SPLIT · Precios para revendedores</title><p>Inventario disponible en tiempo real · Actualizado ${stamp}</p>`+
  `<h2>Inventario SPLIT <span>${rows.length}</span></h2>${rows.join('')}`+
  `<h2>Inventario Javier (iPhone) <span>${javier.length}</span></h2>${javier.join('')}`;

test('Split reseller page becomes the same answer its API gave',()=>{
  const page=resellerPage([
    row('IPHONE 13','BLANCO · 128GB · Batería 100% · Seminuevo','420.00'),
    row('IPHONE 13 PRO 128GB','128GB · Seminuevo','410.00'),
    row('IPHONE 13','BLANCO · 128GB · Batería 100% · Seminuevo','420.00'),
  ],{javier:[row('iPhone 13 normal','Blanco 256/100% CAJA msj Bateria','400.00'),row('iPhone 18 pro','Celeste 256gb NUEVO SELLADO','1500.00')]});
  const data=splitPage(page,Date.parse('2026-12-05T18:00:00Z'));
  assert.equal(data.actualizado,'2026-12-05T17:50:00.000Z','page time is El Salvador time');
  assert.equal(data.total,5);
  assert.equal(data.moneda,'USD');
  assert.deepEqual(data.items.map(i=>[i.origen,i.modelo,i.color,i.detalle,i.precio]),[
    ['SPLIT','IPHONE 13','BLANCO','128GB · Batería 100% · Seminuevo','420.00'],
    ['SPLIT','IPHONE 13 PRO 128GB','','128GB · Seminuevo','410.00'],
    ['SPLIT','IPHONE 13','BLANCO','128GB · Batería 100% · Seminuevo','420.00'],
    ['JAVIER','iPhone 13 normal','Blanco','Blanco 256/100% CAJA msj Bateria','400.00'],
    ['JAVIER','iPhone 18 pro','Celeste','Celeste 256gb NUEVO SELLADO','1500.00'],
  ]);
  assert.equal(new Set(data.items.map(i=>i.id)).size,5,'repeated devices stay separate units');
  assert.equal(splitPage(resellerPage([row('A &amp; B','NEGRO · 64GB','1.00')]),0).items[0].modelo,'A & B');
  assert.equal(splitPage(resellerPage([],{stamp:'2099-01-01 00:00'}),Date.parse('2026-12-05T18:00:00Z')).actualizado,'2026-12-05T18:00:00.000Z','a future time is not trusted');
});

test('an incomplete or changed Split page is refused',()=>{
  const one=resellerPage([row('IPHONE 13','NEGRO · 128GB','1.00')]);
  assert.throws(()=>splitPage('<html>Acceso denegado</html>'));
  assert.throws(()=>splitPage(one.replace('<span>1</span>','<span>2</span>')),/incompleta/);
  assert.throws(()=>splitPage(one.replace('Inventario SPLIT','Inventario Otro')),/desconocida/);
  assert.throws(()=>splitPage(one.replace('<div class="p">','<div class="price">')));
});

test('with the reseller key Split is read from its page; the key never reaches another host',async()=>{
  const calls=[];
  const stamp=new Date(Date.now()-6*3600e3).toISOString().slice(0,16).replace('T',' ');
  const page=resellerPage([row('IPHONE 13','NEGRO · 128GB · Batería 100% · Seminuevo','400.00')],{stamp});
  const fetcher=async url=>{
    calls.push(String(url));
    if(String(url).startsWith('https://split-crm.splitelsalvador.workers.dev/revendedores?k='))return new Response(page,{headers:{'content-type':'text/html'}});
    return new Response('down',{status:503});
  };
  const result=await collectSources('',{fetcher,splitPageKey:'clave de prueba&x'});
  assert.deepEqual(result.fresh,['split']);
  assert.deepEqual(result.failed,['samuel']);
  assert.equal(result.output.products.length,1);
  assert.deepEqual(result.output.products[0].sourceInitials,['S']);
  assert(calls.some(u=>u.endsWith('?k=clave%20de%20prueba%26x')));
  assert.equal(calls.filter(u=>u.includes('clave')).length,1);
  assert(!calls.some(u=>u.includes('/api/v1/')));
  const redirect=async url=>String(url).includes('revendedores')?new Response(null,{status:302,headers:{location:'https://evil.example/'}}):new Response('down',{status:503});
  await assert.rejects(collectSources('',{fetcher:redirect,splitPageKey:'k'}));
});

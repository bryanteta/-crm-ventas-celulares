(()=>{
'use strict';
const $=s=>document.querySelector(s),core=window.LunivoSalesCore;
const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;};
const currencyFormat=new Intl.NumberFormat('es-SV',{style:'currency',currency:'USD'}),money=n=>currencyFormat.format(n/100);
const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/(\d)\s+(gb|tb)\b/g,'$1$2').replace(/\s+/g,' ').trim();
const details=o=>[o.model,o.capacity,o.color,o.category,o.battery,o.notes].filter(Boolean).join(' · ');
const modelOrder=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
let api=null,family='',rowCount=0;const versionMenu=window.LunivoDeviceNavigation.create('provider-version-menu','[data-provider-family]');
const cardSnapshots=new WeakMap(),shortcutSignatures=new WeakMap();
const modelKey=core.devices.modelKey,displayModel=core.devices.model;
const web=()=>window.LunivoWebPrices,webPrice=o=>web()?web().price(o):core.suggestedPrice(o.price);
function specs(o){const seen=new Set();return[core.devices.capacity(o),core.devices.color(o),o.category,o.battery?'Batería '+o.battery:'',o.notes].filter(Boolean).flatMap(value=>value.split(' · ')).filter(value=>{const key=normalize(value).replace(/\s/g,'');if(!key||seen.has(key))return false;seen.add(key);return true;}).join(' · ');}
function rows(data){
 return [...data.offers.filter(o=>!core.devices.isWearable(o)).map(o=>({...o,provider:core.providerForOffer(o),supplier:core.supplierName(o)})),
 ...data.inventory.filter(item=>!core.devices.isWearable(item)&&core.providerForOwner(item.ownerId)&&!data.providerFeeds?.[core.providerForOwner(item.ownerId)]).map(item=>({id:'provider-stock:'+item.id,stockId:item.id,ownerId:item.ownerId,provider:core.providerForOwner(item.ownerId),supplier:core.providerForOwner(item.ownerId)==='split'?'Split':'Samuel',model:item.model,price:item.cost,quantity:item.quantity,source:'stock',stock:item}))];
}
function link(choice,active){
 const a=el('a',undefined,'provider-card');a.href=choice.url;a.dataset.inventoryProvider=choice.id;
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),use=document.createElementNS('http://www.w3.org/2000/svg','use');svg.setAttribute('aria-hidden','true');use.setAttribute('href','#'+choice.icon);svg.append(use);
 const copy=el('span');copy.append(el('strong',choice.name));if(Number.isInteger(choice.count)){copy.append(el('span',String(choice.count),'provider-tab-count'));a.setAttribute('aria-label',choice.name+', '+choice.count+' equipos');}else copy.append(el('small',choice.sub||''));a.append(svg,copy,el('span','→','provider-arrow'));if(active)a.setAttribute('aria-current','page');
 a.addEventListener('click',()=>{$('#offer-variant').value='';});return a;
}
function shortcuts(data,available=rows(data)){
 const params=new URLSearchParams(location.hash.split('?')[1]||''),current=location.hash.startsWith('#ventas/proveedores')?core.providerFilter(params.get('provider')):'';
 for(const id of['inventory-owner-shortcuts','provider-directory']){
  const target=$('#'+id);target.classList.add('provider-cards');target.classList.toggle('provider-cards-compact',id==='provider-directory');target.classList.toggle('provider-access',id!=='provider-directory');
  const choices=id==='provider-directory'?[{id:'',name:'Todos',icon:'icon-compare',url:'#ventas/proveedores'},{id:'samuel',name:'Samuel',icon:'icon-phone',url:'#ventas/proveedores?provider=samuel'},{id:'split',name:'Split',icon:'icon-inventory',url:'#ventas/proveedores?provider=split'}].map(choice=>({...choice,count:available.filter(o=>!choice.id||o.provider===choice.id).reduce((n,o)=>n+o.quantity,0)})):[{id:'all',name:'Proveedores',icon:'icon-inventory',url:'#ventas/proveedores',sub:'Equipos disponibles de Samuel y Split'}];
  const signature=JSON.stringify([window.LunivoStore.account(),choices]);if(shortcutSignatures.get(target)!==signature||target.children.length!==choices.length){target.replaceChildren(...choices.map(choice=>link(choice,false)));shortcutSignatures.set(target,signature);}for(const a of target.querySelectorAll('[data-inventory-provider]')){if(id==='provider-directory'&&a.dataset.inventoryProvider===current)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
 }
}
function button(text,handler){const b=el('button',text,'secondary');b.type='button';b.addEventListener('click',handler);return b;}
function render(data,jumpModel,keyboard=false){
 const params=new URLSearchParams(location.hash.split('?')[1]||''),onPage=location.hash.startsWith('#ventas/proveedores');
 const provider=onPage?core.providerFilter(params.get('provider')):'';
 const owner=provider==='split'&&core.SPLIT_OWNERS.includes(params.get('owner'))?params.get('owner'):'';
 $('#sales-providers').classList.add('unified-providers');
 $('#provider-catalog-title').textContent='Inventarios';
 $('#provider-catalog-description').textContent='Consulta los equipos disponibles y sus precios.';
 $('#provider-all-link').hidden=true;
 const ownFilters=$('#provider-owner-filters');ownFilters.hidden=provider!=='split';
 if(provider==='split'){
  const choices=[{id:'',name:'Combinado'},...core.OWNERS.filter(o=>core.SPLIT_OWNERS.includes(o.id))],signature=JSON.stringify([window.LunivoStore.account(),choices]);
  if(shortcutSignatures.get(ownFilters)!==signature||ownFilters.children.length!==choices.length){ownFilters.replaceChildren();for(const choice of choices){const b=button(choice.id?choice.name:'Todo Split',()=>{const query=new URLSearchParams({provider:'split'});if(choice.id)query.set('owner',choice.id);location.hash='#ventas/proveedores?'+query;});b.dataset.providerOwner=choice.id;ownFilters.append(b);}shortcutSignatures.set(ownFilters,signature);}
  for(const b of ownFilters.children)b.setAttribute('aria-pressed',String(b.dataset.providerOwner===owner));
 }
 const all=rows(data);rowCount=all.length;const model=$('#provider-model'),variant=$('#offer-variant');
 const base=all.filter(o=>(!provider||o.provider===provider)&&(!owner||o.ownerId===owner));
 if(!$('#provider-more-filters').hidden&&$('#provider-more-filters').open){
  const oldModel=model.value,models=new Map();for(const row of all){const key=modelKey(row);if(key&&!models.has(key))models.set(key,displayModel(row));}
  window.LunivoList.options(model,'Todos los modelos',[...models].sort((a,b)=>a[1].localeCompare(b[1],'es',{numeric:true})));model.value=oldModel;if(model.selectedIndex<0)model.value='';
  const oldVariant=variant.value,variants=new Map();for(const row of base)variants.set(core.variant(row),details(row));window.LunivoList.options(variant,'Todas las variantes',[...variants]);variant.value=oldVariant;if(variant.selectedIndex<0)variant.value='';
 }
 const query=normalize($('#offer-search').value).split(' ').filter(Boolean);
 for(const b of document.querySelectorAll('[data-provider-family]'))b.setAttribute('aria-pressed',String(b.dataset.providerFamily===family));
 const filtered=base.filter(o=>(!family||core.phoneFamily(o)===family)&&(!model.value||modelKey(o)===model.value)&&(!variant.value||core.variant(o)===variant.value)&&(!$('#provider-available').checked||o.quantity>0&&!window.LunivoFeeds?.blocked(o))&&query.every(term=>normalize(details(o)+' '+o.supplier+' '+core.ownerName(o.ownerId)).includes(term)));
 filtered.sort((a,b)=>(core.devices.compare(a,b)||modelOrder.compare(details(a),details(b)))||a.supplier.localeCompare(b.supplier,'es')||a.id.localeCompare(b.id));
 const units=filtered.reduce((n,o)=>n+(window.LunivoFeeds?.blocked(o)?0:o.quantity),0);$('#provider-results').textContent=units+' equipo'+(units===1?' disponible':'s disponibles')+(owner?' · '+core.ownerName(owner):provider==='samuel'?' · Samuel':provider==='split'?' · Split':'');
 const list=$('#offers-list'),openId=list.querySelector('[open]')?.dataset.offerId,oldCards=new Map([...list.querySelectorAll('.suite-offer')].map(node=>[node.dataset.offerId,node])),cardScope=window.LunivoStore.account()||'local',fragment=document.createDocumentFragment();list.replaceChildren();
 if(!filtered.length)list.append(el('p',all.length?'No hay equipos con esta búsqueda. Prueba otro modelo o quita los filtros en Más opciones.':'Actualiza el inventario para consultar los equipos de tus proveedores.','empty'));
 const listKey=[location.hash,$('#offer-search').value,model.value,variant.value,family,$('#provider-available').checked].join('|');
 if(jumpModel){const index=filtered.findIndex(o=>modelKey(o)===jumpModel);if(index<0&&($('#offer-search').value||model.value||variant.value)){$('#offer-search').value='';model.value='';variant.value='';return render(data,jumpModel,keyboard);}if(index>=0)window.LunivoList.reveal(list,listKey,index);}
 const count=window.LunivoList.limit(list,listKey);
 let previousModel='';for(const o of filtered.slice(0,count)){
  const group=displayModel(o);if(group!==previousModel){const heading=el('h3',group,'inventory-model-heading');heading.dataset.deviceModel=modelKey(o);fragment.append(heading);previousModel=group;}
  const signature=JSON.stringify(o)+'|'+(web()?web().signature(o):''),cached=oldCards.get(o.id),snapshot=cached&&cardSnapshots.get(cached);if(snapshot?.scope===cardScope&&snapshot.signature===signature){fragment.append(cached);continue;}
  const row=el('details',undefined,'suite-offer compact-device-card');row.dataset.offerId=o.id;row.dataset.provider=o.provider;if(o.stockId)row.dataset.providerStockId=o.stockId;row.open=o.id===openId;
  const parts=o.model.split(' · '),isStock=Boolean(o.stockId),splitOwner=o.provider==='split'&&['saul','javier'].includes(o.ownerId),summary=window.LunivoInventory.cardSummary({model:displayModel(o),description:isStock?[core.inventoryBrand(o.stock),...parts.slice(1)].join(' · '):specs(o),ownerName:isStock||splitOwner?core.ownerName(o.ownerId):o.supplier,ownerLabel:isStock||splitOwner?o.supplier+' · Dueño':'Proveedor',quantity:o.quantity,amount:webPrice(o),priceLabel:web()?.info(o).custom?'Venta web':'Venta',purchasePrice:o.price});
  const ownerText=splitOwner?'Split · '+core.ownerName(o.ownerId):o.supplier;summary.querySelector('.device-card-owner').textContent=ownerText;summary.querySelector('.device-card-owner').setAttribute('aria-label','Proveedor: '+o.supplier+(o.ownerId?' · Dueño: '+core.ownerName(o.ownerId):''));summary.querySelector('.device-card-units').remove();const paused=Boolean(window.LunivoFeeds?.blocked(o));if(paused){row.dataset.splitPaused='true';summary.querySelector('.device-card-status').classList.replace('is-available','is-empty');}summary.querySelector('.device-card-status').textContent=paused?'No disponible · Split en pausa':o.quantity>0?o.quantity+' disponible'+(o.quantity===1?'':'s'):'Agotado';
  const body=el('div',undefined,'device-card-body');body.append(el('p',details(o),'device-card-full-model'),el('p','Precio: '+money(o.price)+' · Venta'+(web()?.info(o).custom?' web':'')+': '+money(webPrice(o))),el('p',isStock?o.supplier+' · Dueño: '+core.ownerName(o.ownerId)+' · '+o.quantity+' disponible(s)':o.quantity+' disponible(s) · Lista '+o.date+' · '+(o.source==='feed'?'Inventario del proveedor':o.source==='pdf'?'PDF anterior · Referencia':'Cotización manual')));
  const actions=el('div',undefined,'actions'),prepare=button('Preparar con mi precio',()=>api.prepare(o));prepare.className='';prepare.disabled=o.quantity===0||paused;actions.append(prepare);if(paused)actions.append(el('p',window.LunivoFeeds.SPLIT_SALE_BLOCKED,'hint split-paused-hint'));const more=el('details',undefined,'action-options'),moreSummary=el('summary','Más opciones'),moreBody=el('div',undefined,'action-options-body');more.append(moreSummary,moreBody);const sell=button('Usar en venta',()=>isStock?api.sellStock(o.stock):api.sellOffer(o));sell.disabled=o.quantity===0||paused;moreBody.append(sell);
  if(isStock){const manage=el('a','Administrar inventario de '+core.ownerName(o.ownerId),'text-link');manage.href='#ventas/inventario?provider='+o.provider+'&owner='+o.ownerId;moreBody.append(manage);}
  else moreBody.append(button('Añadir alternativa',()=>api.alternative(o)));
  actions.append(more);body.append(actions);
  const webEditor=!isStock&&web()?.editor(o);if(webEditor){const panel=el('details',undefined,'web-price-details'),info=web().info(o);panel.open=web().opened(o);panel.addEventListener('toggle',()=>web().toggle(o,panel.open));panel.append(el('summary','Precio web · '+money(info.price)+(info.custom?' · Personalizado':'')),webEditor);body.append(panel);}row.append(summary,body);window.LunivoInventory.accordion(row,list);cardSnapshots.set(row,{scope:cardScope,signature});fragment.append(row);
 }
 list.append(fragment);window.LunivoList.more(list,filtered.length,()=>render(api.read()));
 $('#catalog-load').hidden=Boolean(data.providerFeeds?.samuel);$('#catalog-source').hidden=Boolean(data.providerFeeds?.samuel||data.providerFeeds?.split);
 $('#catalog-source').textContent='Samuel: API de TecnoShop · Split: Saúl y Javier. Precios y disponibilidad del proveedor en la última consulta. Confirma las existencias antes de vender.';
 versionMenu.update(family,base.filter(o=>!$('#provider-available').checked||o.quantity>0&&!window.LunivoFeeds?.blocked(o)),provider+'|'+owner,(key,keys)=>{if(!versionMenu.scroll(list,key,keys))render(api.read(),key,keys);});
 if(jumpModel!==undefined)versionMenu.scroll(list,jumpModel,keyboard);
 shortcuts(data,all);
}
for(const id of['offer-search','offer-variant','provider-model','provider-available'])$('#'+id).addEventListener(id==='offer-search'?'input':'change',()=>{try{if(id==='offer-search'&&rowCount>60){window.LunivoList.schedule('provider-search',()=>{$('#offer-variant').value='';render(api.read());});return;}if(['provider-model','offer-variant'].includes(id)&&$('#'+id).value)family='';if(['offer-search','provider-model'].includes(id))$('#offer-variant').value='';render(api.read());}catch(e){api.notice(api.errorText(e),'error');}});
for(const b of document.querySelectorAll('[data-provider-family]'))b.addEventListener('click',()=>{family=b.dataset.providerFamily;$('#provider-model').value='';$('#offer-variant').value='';render(api.read());});
$('#provider-clear-filters').addEventListener('click',()=>{family='';$('#offer-search').value='';$('#provider-model').value='';$('#offer-variant').value='';$('#provider-available').checked=false;render(api.read());});
$('#provider-more-filters').addEventListener('toggle',()=>{if(!$('#provider-more-filters').hidden&&$('#provider-more-filters').open)render(api.read());});
// Web prices edited here or on the website re-render the cards that show them.
window.addEventListener('lunivo-web-prices',()=>{if(api&&location.hash.split('?')[0]==='#ventas/proveedores'){try{render(api.read());}catch{/* The suite reports damaged data. */}}});
window.LunivoProviders={tools(){$('#provider-more-filters').hidden=false;$('#provider-more-filters').open=true;render(api.read());},rows,modelKey,displayModel,specs,connect(value){api=value;},render,shortcuts,reset(){versionMenu.reset();$('#provider-more-filters').hidden=true;family='';$('#offer-search').value='';$('#provider-model').replaceChildren(new Option('Todos los modelos',''));$('#offer-variant').replaceChildren(new Option('Todas las variantes',''));$('#provider-available').checked=false;$('#provider-more-filters').open=false;$('#offers-list').replaceChildren();$('#provider-owner-filters').replaceChildren();$('#provider-results').textContent='';}};
})();

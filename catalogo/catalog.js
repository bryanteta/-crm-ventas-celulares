'use strict';
// Compatibility for older phones and plain http (lunivo-compat): iOS before 16
// lacks AbortSignal.timeout, iOS before 15.4 lacks Object.hasOwn, and crypto.subtle
// exists only on https. Without them the inventory never loads.
(()=>{
  if(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout!=='function')AbortSignal.timeout=ms=>{const c=new AbortController();setTimeout(()=>{try{c.abort(new DOMException('Tiempo agotado','TimeoutError'));}catch{c.abort();}},ms);return c.signal;};
  if(typeof Object.hasOwn!=='function')Object.hasOwn=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const c=globalThis.crypto;if(!c||c.subtle&&typeof c.subtle.digest==='function')return;
  const K=new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
  const sha256=bytes=>{const n=bytes.length,total=((n+9+63)>>6)<<6,m=new Uint8Array(total);m.set(bytes);m[n]=0x80;const v=new DataView(m.buffer);v.setUint32(total-8,Math.floor(n/0x20000000));v.setUint32(total-4,n*8>>>0);
    const H=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]),W=new Uint32Array(64),r=(x,s)=>x>>>s|x<<32-s;
    for(let o=0;o<total;o+=64){for(let i=0;i<16;i++)W[i]=v.getUint32(o+i*4);for(let i=16;i<64;i++){const a=W[i-15],b=W[i-2];W[i]=(r(a,7)^r(a,18)^a>>>3)+W[i-7]+(r(b,17)^r(b,19)^b>>>10)+W[i-16];}
      let [a,b,cc,d,e,f,g,h]=H;for(let i=0;i<64;i++){const t1=h+(r(e,6)^r(e,11)^r(e,25))+(e&f^~e&g)+K[i]+W[i]>>>0,t2=(r(a,2)^r(a,13)^r(a,22))+(a&b^a&cc^b&cc)>>>0;h=g;g=f;f=e;e=d+t1>>>0;d=cc;cc=b;b=a;a=t1+t2>>>0;}
      H[0]+=a;H[1]+=b;H[2]+=cc;H[3]+=d;H[4]+=e;H[5]+=f;H[6]+=g;H[7]+=h;}
    const out=new DataView(new ArrayBuffer(32));H.forEach((x,i)=>out.setUint32(i*4,x));return out.buffer;};
  const subtle={digest:async(algorithm,data)=>{const name=typeof algorithm==='string'?algorithm:algorithm&&algorithm.name;if(String(name).toUpperCase()!=='SHA-256')throw new Error('Algoritmo no disponible');return sha256(data instanceof ArrayBuffer?new Uint8Array(data):new Uint8Array(data.buffer,data.byteOffset,data.byteLength));}};
  try{Object.defineProperty(c,'subtle',{value:subtle,configurable:true});}catch{}
})();
(() => {
  const $ = selector => document.querySelector(selector);
  const money = value => new Intl.NumberFormat('es-SV',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(value/100);
  const nodes={products:$('#products'),count:$('#count'),search:$('#search'),dialog:$('#details'),variant:$('#variant')};
  // Keep the desktop gallery below the heading even when a long model name wraps.
  const detailHeading=nodes.dialog.querySelector('.dialog-heading');
  const sizeDetailHeading=()=>{const height=detailHeading.getBoundingClientRect().height;if(height>0&&nodes.dialog.style.getPropertyValue('--detail-heading-height')!==height+'px')nodes.dialog.style.setProperty('--detail-heading-height',height+'px');};
  if('ResizeObserver' in window)new ResizeObserver(sizeDetailHeading).observe(detailHeading);
  else window.addEventListener('resize',sizeDetailHeading);
  let catalog=null, groups=[], brand='all', activeGroup=null, loading=false;
  let selectedVersion='all',versionSignature='';
  let images={};
  const selectedColors=new Map();
  let inventoryEndpoint='',lastInventoryCheck=0;
  const inventorySourceReady=fetch('inventory-source.json',{cache:'no-cache',signal:AbortSignal.timeout(3000)}).then(async response=>{
    if(!response.ok)return;const config=await response.json();if(config.version!==1||!config.endpoint)return;
    const url=new URL(config.endpoint);
    if(url.protocol==='https:'&&url.hostname.endsWith('.workers.dev')&&!url.username&&!url.password&&url.pathname==='/inventory.json'&&!url.search&&!url.hash)inventoryEndpoint=url.href;
  }).catch(()=>{});
  async function readInventory(){
    await inventorySourceReady;
    let freshest=null;const arrivals=new Map();
    for(const url of [...(inventoryEndpoint?[inventoryEndpoint]:[]),'inventory.json']){
      try{const response=await fetch(url,{cache:'no-cache',credentials:'omit',signal:AbortSignal.timeout(inventoryEndpoint===url?5000:25000)});if(response.ok){const data=valid(await response.json());for(const p of data.products)if(p.addedAt)arrivals.set(p.id,p.addedAt);if(!freshest||Date.parse(data.updatedAt)>Date.parse(freshest.updatedAt))freshest=data;}}catch{/* Fall back to the published public snapshot. */}
    }
    if(freshest){for(const p of freshest.products)if(!p.addedAt&&arrivals.has(p.id))p.addedAt=arrivals.get(p.id);return freshest;}throw Error('Inventario no disponible');
  }

  const customizationCore=window.LunivoCatalogCustomizations;
  let customizationSnapshot={state:customizationCore?.empty(),liveSeen:false};
  async function customizeInventory(inventory){
    if(!customizationCore)return inventory;
    const urls=['customizations.json',...(inventoryEndpoint?[new URL('/customizations.json',inventoryEndpoint).href]:[])];
    const snapshots=await Promise.all(urls.map(async url=>{try{const r=await fetch(url,{cache:'default',credentials:'omit',signal:AbortSignal.timeout(5000)});return r.ok?customizationCore.state(await r.json()):null;}catch{return null;}}));
    customizationSnapshot=customizationCore.chooseSnapshot(customizationSnapshot,snapshots[0],snapshots[1]);
    const lastCustomizations=customizationSnapshot.state;
    const keys=await Promise.all(inventory.products.map(p=>customizationCore.key(p)));
    return {...inventory,products:inventory.products.map((p,i)=>customizationCore.apply(p,lastCustomizations.overrides[keys[i]]))};
  }

  // Apply 10% and round once to the nearest whole dollar (half rounds up).
  const regularPrice=cents=>Number((BigInt(cents)*11n+500n)/1000n)*100;
  let banks=[];
  const plansReady=fetch('payment-plans.json',{cache:'no-cache',signal:AbortSignal.timeout(15000)}).then(async response=>{
    if(!response.ok)throw Error('Planes no disponibles');
    const data=await response.json();
    if(!Array.isArray(data.banks)||data.banks.length!==5)throw Error('Bancos inválidos');
    const ids=new Set();
    for(const bank of data.banks){
      if(!bank||!['agricola','bac','promerica','davivienda','cuscatlan'].includes(bank.id)||ids.has(bank.id)||typeof bank.name!=='string'||!bank.name.length||bank.name.length>60||!Array.isArray(bank.installments)||bank.installments.some(n=>!Number.isInteger(n)||n<1||n>60)||new Set(bank.installments).size!==bank.installments.length)throw Error('Cuotas inválidas');
      ids.add(bank.id);
    }
    banks=data.banks;
  }).catch(()=>{});
  let lastImagesCheck=0,lastImagesAttempt=0;
  let pendingImageKeys=new Set();
  function loadImages(){lastImagesAttempt=Date.now();return fetch('product-images.json',{cache:'no-cache',signal:AbortSignal.timeout(15000)}).then(async r=>{
    if(!r.ok)return;
    const data=await r.json();
    if(data.version!==2)return;
    lastImagesCheck=Date.now();pendingImageKeys=new Set(Object.keys(data.unavailable||{}));
    for(const [key,item]of Object.entries(data.products||{})){
      if(key===item.model+'|'+item.color&&typeof item.color==='string'&&/^assets\/products\/[a-z0-9-]+\.(?:png|jpg|webp)$/.test(item.path))images[key]=item;
    }
  }).catch(()=>{});}
  const imagesReady=loadImages();
  // Photos saved in the admin have no crop data. These official Samsung files (900×900)
  // leave the phone at a third of the height, so the empty margins are cropped here.
  const customFraming={549145858:[355,289,187,325],549145860:[355,289,187,325],549145861:[359,289,187,325],549145846:[359,289,187,325],549145859:[349,298,203,303],549145862:[349,298,203,303]};
  function customFrame(art){
    const id=/^https:\/\/images\.samsung\.com\/.*-(\d{9})\?\$900_900_PNG\$$/.exec(art.url)?.[1],f=id&&art.width===900&&art.height===900&&customFraming[id];
    return f?{framing:{x:f[0],y:f[1],width:f[2],height:f[3]}}:{};
  }
  function pictureFor(device){
    if(device.customImages?.length){const gallery=device.customImages.map(a=>({...a,...customFrame(a),path:a.url,custom:true,model:device.model,color:device.color}));return {...gallery[0],gallery};}
    const exact=images[device.model+'|'+device.color];
    if(exact)return exact;
    const reference=images[device.model+'|Color por confirmar'];
    if(reference?.modelReference)return {...reference,colorIllustrative:true};
    if(device.color!=='Color por confirmar')return undefined;
    // Illustrate the exact model without assigning a color to the supplier's unit.
    return images[device.model+'|Negro']||Object.values(images).find(art=>art.model===device.model);
  }
  const collator=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
  // Lettered iPhones belong to their generation, before the numbered 11 family.
  function compareModels(a,b){
    const generation=model=>{const m=model.match(/^iPhone (\d+|XR|XS|X|SE)\b/i);return m?({X:10,XS:10.1,XR:10.2,SE:9}[m[1].toUpperCase()]??Number(m[1])):null;};
    const left=generation(a),right=generation(b);
    return left!==null&&right!==null?(left-right||collator.compare(a,b)):collator.compare(a,b);
  }
  const batteryText=p=>p.manufacturer==='Samsung'?'en excelentes condiciones':(p.battery||'en excelente estado');
  const option=(value,label)=>{const item=document.createElement('option');item.value=value;item.textContent=label;return item;};
  function valid(data) {
    if(data?.schemaVersion!==1||data.brand!=='Lunivo'||data.currency!=='USD'||!Number.isFinite(Date.parse(data.updatedAt))||!Array.isArray(data.products)||data.products.length>20000)throw Error('Formato inválido');
    const ids=new Set();
    for(const p of data.products){
      if(!p||typeof p.id!=='string'||!/^[a-f0-9]{20}$/.test(p.id)||ids.has(p.id)||!['Apple','Samsung'].includes(p.manufacturer)||typeof p.model!=='string'||!p.model.length||p.model.length>80||!Number.isSafeInteger(p.priceCents)||p.priceCents<=0||!Number.isSafeInteger(regularPrice(p.priceCents))||p.available!==true)throw Error('Equipo inválido');
      for(const key of ['capacity','color','condition','grade','battery'])if(typeof p[key]!=='string'||p[key].length>100)throw Error('Detalle inválido');
      if(p.quantity!==undefined&&(!Number.isSafeInteger(p.quantity)||p.quantity<1))throw Error('Existencias inválidas');
      if(p.addedAt!==undefined&&(!Number.isFinite(Date.parse(p.addedAt))||Date.parse(p.addedAt)>Date.parse(data.updatedAt)))throw Error('Fecha de incorporación inválida');
      if(p.sourceInitials!==undefined&&(!Array.isArray(p.sourceInitials)||!p.sourceInitials.length||p.sourceInitials.length>3||p.sourceInitials.some(v=>!['T','S','J'].includes(v))||new Set(p.sourceInitials).size!==p.sourceInitials.length))throw Error('Origen inválido');
      if(p.cycles!==undefined&&p.cycles!==null&&(!Number.isSafeInteger(p.cycles)||p.cycles<0))throw Error('Ciclos inválidos');
      if(p.sim!==undefined&&!['SIM física','SIM física y eSIM','eSIM','Por confirmar'].includes(p.sim))throw Error('SIM inválida');
      if(p.box!==undefined&&p.box!==null&&typeof p.box!=='boolean')throw Error('Caja inválida');
      if(!Array.isArray(p.observations)||p.observations.some(v=>!['Aviso de batería','Aviso de pantalla','Aviso de cámara','Aviso de TrueDepth','Aviso de Face ID','Desgaste visible','Burbujas en pantalla','Puntos negros en pantalla','Pantalla reemplazada','Cable incluido'].includes(v)))throw Error('Observaciones inválidas');
      if(p.condition==='Estado por confirmar')p.condition='Seminuevo';
      if(p.ram!==undefined&&p.ram!==''&&!/^(?:[1-9]|[1-9][0-9]) GB$/.test(p.ram))throw Error('RAM inválida');
      ids.add(p.id);
    }
    return data;
  }
  function framePhoto(image,picture){
    const original={x:0,y:0,width:picture.width,height:picture.height};
    const frame=picture.framing||original;
    if(![frame.x,frame.y,frame.width,frame.height,picture.width,picture.height].every(Number.isFinite)||frame.width<=0||frame.height<=0||frame.x<0||frame.y<0||frame.x+frame.width>picture.width||frame.y+frame.height>picture.height)return;
    image.parentElement.style.aspectRatio=frame.width+'/'+frame.height;
    image.parentElement.style.setProperty('--photo-ratio',String(frame.width/frame.height));
    image.style.width=(picture.width/frame.width*100)+'%';image.style.height=(picture.height/frame.height*100)+'%';
    image.style.left=(-frame.x/frame.width*100)+'%';image.style.top=(-frame.y/frame.height*100)+'%';
  }
  function paintHero(data){
    const stage=$('.hero-collection');
    if(!stage)return;
    const featured={Apple:{model:'iPhone 18 Pro Max',color:'Borgoña',label:'Burgundy'},Samsung:{model:'Samsung S26 Ultra',color:'Celeste',label:'Celeste'}};
    function updateCount(){const count=stage.querySelectorAll('figure:not([hidden])').length;stage.dataset.count=String(count);$('#hero-signature').hidden=count>0;}
    for(const manufacturer of ['Samsung','Apple']){
      const figure=stage.querySelector('[data-hero-brand="'+manufacturer+'"]');
      const feature=featured[manufacturer],key=feature.model+'|'+feature.color,picture=images[key];
      const available=data.products.some(p=>p.manufacturer===manufacturer&&p.available);
      const selected=data.products.find(p=>p.manufacturer===manufacturer&&p.available&&p.model===feature.model&&p.color===feature.color);
      delete figure.dataset.productId;
      figure.hidden=!available||!picture;
      if(figure.hidden)continue;
      const image=figure.querySelector('img');
      framePhoto(image,picture);image.src=picture.path+'?v='+picture.sha256.slice(0,12);image.alt=feature.model+', '+feature.color+' · imagen oficial de referencia';
      figure.dataset.featuredModel=feature.model;figure.dataset.featuredColor=feature.color;
      figure.dataset.reference=String(!selected);
      if(selected)figure.dataset.productId=selected.id;
      figure.querySelector('strong').textContent=feature.model.replace(/^Samsung /,'');
      figure.querySelector('small').textContent=feature.label;
      image.onerror=()=>{figure.hidden=true;updateCount();};
    }
    updateCount();
  }
  const colorPalette={Blanco:'#f3f3ed',Negro:'#282b30',Morado:'#8e80ae',Lila:'#c4b6dc',Verde:'#799582','Verde menta':'#a8d5ba',Dorado:'#dbc59d',Azul:'#5075a3',Rojo:'#b73e49',Celeste:'#b9dce9',Amarillo:'#f1db8e',Rosado:'#e7bfd0',Gris:'#8d9093',Plata:'#cdd0d4',Anaranjado:'#de8546',Borgoña:'#79444f',Glaciar:'#d5e8ed','Titanio natural':'#b6afa4','Titanio desierto':'#cbb39e'};
  function colorButtons(variants,selected,onSelect){
    const fragment=document.createDocumentFragment();
    for(const v of variants){
      const button=document.createElement('button');button.type='button';button.className='color-swatch';button.dataset.variantId=v.id;
      button.setAttribute('aria-label',v.color);button.title=v.color;button.setAttribute('aria-pressed',String(v.id===selected));
      const dot=document.createElement('span');dot.className='color-dot';dot.setAttribute('aria-hidden','true');
      const colors=v.color.split(' / ').map(c=>colorPalette[c]||'#a3a8b3');dot.style.background=colors.length===1?colors[0]:'linear-gradient(135deg,'+colors.join(',')+')';
      button.append(dot);button.addEventListener('click',()=>onSelect(v,button));fragment.append(button);
    }
    return fragment;
  }
  function groupProducts(products){
    const grouped=new Map();
    for(const p of products){
      // Keep all variants and stock intact; only color may differ within a card.
      // Suppliers never share a card: their initial is shown on it, and their stock would stay hidden behind a color dot.
      const key=JSON.stringify([p.manufacturer,p.model,p.capacity,p.condition,p.grade,p.battery,p.cycles??null,p.sim,p.box??null,p.ram||'',[...(p.sourceInitials||[])].sort(),[...p.observations].sort(),p.priceCents]);
      if(!grouped.has(key))grouped.set(key,[]);
      const buckets=grouped.get(key);
      // Distinct source descriptions can produce separate rows in the same color.
      // Preserve those alternatives rather than presenting identical color buttons.
      let group=buckets.find(g=>!g.variants.some(v=>v.color===p.color));
      if(!group){group={key:key+':'+buckets.length,model:p.model,manufacturer:p.manufacturer,variants:[]};buckets.push(group);}
      group.variants.push(p);
    }
    return [...grouped.values()].flat();
  }
  function deviceSeries(group){
    const iphone=group.model.match(/^iPhone (\d+)\b/i);
    if(group.manufacturer==='Apple'&&iphone)return {key:'apple-'+iphone[1],title:'iPhone '+iphone[1],manufacturer:'Apple'};
    const galaxy=group.model.match(/^Samsung S(\d+)\b/i);
    if(group.manufacturer==='Samsung'&&galaxy)return {key:'samsung-s'+galaxy[1],title:'Galaxy S'+galaxy[1],manufacturer:'Samsung'};
    const foldable=group.model.match(/^Samsung Z (Flip|Fold)\b/i);
    if(group.manufacturer==='Samsung'&&foldable)return {key:'samsung-z-'+foldable[1].toLowerCase(),title:'Galaxy Z '+foldable[1],manufacturer:'Samsung'};
    return {key:group.manufacturer+'-'+group.model,title:group.model,manufacturer:group.manufacturer};
  }
  function versionName(model){return model.replace(/^Samsung /,'Galaxy ');}
  function versionLabel(model,family){const name=versionName(model);return family.title.startsWith('Galaxy Z ')?name.replace(/^Galaxy /,''):(name.slice(family.title.length).trim()||'Estándar');}
  function renderVersions(){
    const bar=$('#version-bar'),nav=$('#version-list');bar.hidden=brand==='all';if(bar.hidden)return;
    const models=[...new Set(groups.filter(g=>g.manufacturer===brand).map(g=>g.model))].sort(compareModels);
    const removed=selectedVersion!=='all'&&!models.includes(selectedVersion);if(removed)selectedVersion='all';
    const label=brand==='Apple'?'iPhone':'Samsung',signature=JSON.stringify([brand,models]);
    bar.setAttribute('aria-label','Versiones de '+label);
    if(signature!==versionSignature){
      const previousScroll=nav.dataset.brand===brand&&!removed?nav.scrollLeft:0;versionSignature=signature;const focused=nav.contains(document.activeElement)?document.activeElement.dataset.version:null,fragment=document.createDocumentFragment();
      function button(text,model){const b=document.createElement('button');b.type='button';b.className='version-option';b.textContent=text;b.dataset.version=model;return b;}
      const all=button('Todos','all');all.setAttribute('aria-label','Todos los '+label);fragment.append(all);
      for(const model of models)fragment.append(button(versionName(model),model));
      nav.replaceChildren(fragment);nav.dataset.brand=brand;nav.scrollLeft=previousScroll;
      if(focused){const next=[...nav.children].find(b=>b.dataset.version===focused)||all;next.focus({preventScroll:true});}
    }
    for(const b of nav.children)b.setAttribute('aria-pressed',String(b.dataset.version===selectedVersion));
  }
  $('#version-list').addEventListener('click',event=>{
    const b=event.target.closest('button[data-version]');if(!b||!catalog)return;
    selectedVersion=b.dataset.version;
    function destination(){return selectedVersion==='all'?nodes.products:[...nodes.products.querySelectorAll('.model-version')].find(n=>n.dataset.versionModel===selectedVersion)||[...nodes.products.querySelectorAll('.card')].find(n=>n.dataset.versionModel===selectedVersion);}
    let target=destination();
    // Clear the search only when it hides the destination.
    if(!target){nodes.search.value='';render();target=destination();}
    else renderVersions();
    const nav=$('#version-list');nav.scrollTo({left:b.offsetLeft-(nav.clientWidth-b.offsetWidth)/2,behavior:'instant'});
    if(target){
      if(event.detail===0){target.tabIndex=-1;target.focus({preventScroll:true});}
      target.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
    }
  });
  $('#version-list').addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    const buttons=[...event.currentTarget.children],i=buttons.indexOf(document.activeElement);if(i<0)return;
    event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:Math.max(0,Math.min(buttons.length-1,i+(event.key==='ArrowRight'?1:-1)));
    buttons[next].focus();
  });
  function seriesSection(series,stale){
    const section=document.createElement('section');section.className='catalog-series';section.setAttribute('aria-label','Serie '+series.title);
    const heading=document.createElement('div');heading.className='series-heading';
    const title=document.createElement('h3');title.textContent=series.title;
    heading.append(title);
    const grid=document.createElement('div');grid.className='products series-products';
    const versions=new Map();
    for(const group of series.groups){if(!versions.has(group.model))versions.set(group.model,[]);versions.get(group.model).push(group);}
    for(const [model,options]of versions){
      const version=document.createElement('section');version.className='model-version';version.dataset.versionModel=model;version.setAttribute('aria-label','Versión '+model);
      const name=document.createElement('h4');name.textContent=versionLabel(model,series);
      const cards=document.createElement('div');cards.className='products version-products';for(const group of options)cards.append(createCard(group,stale));
      version.append(name,cards);grid.append(version);
    }
    section.append(heading,grid);return section;
  }
  function render(){
    renderVersions();
    const query=nodes.search.value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const matches=groups.map(g=>({...g,variants:g.variants.filter(v=>`${v.model} ${v.manufacturer} ${v.capacity} ${v.color} ${deviceSeries(g).title}`.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(query))})).filter(g=>(brand==='all'||g.manufacturer===brand)&&g.variants.length);
    matches.sort((a,b)=>compareModels(a.model,b.model));
    const fragment=document.createDocumentFragment();
    const stale=Date.now()-Date.parse(catalog.updatedAt)>2*60*60*1000;
    const recent=$('#recent-arrivals'),rail=$('#recent-products');
    const recentGroups=matches.map(g=>({...g,variants:g.variants.filter(v=>Date.parse(v.addedAt)>Date.now()-7*86400000)})).filter(g=>g.variants.length).sort((a,b)=>Math.max(...b.variants.map(v=>Date.parse(v.addedAt)))-Math.max(...a.variants.map(v=>Date.parse(v.addedAt)))).slice(0,6);
    recent.hidden=brand!=='all'||Boolean(query)||!recentGroups.length;
    rail.replaceChildren(...(recent.hidden?[]:recentGroups.map(g=>createCard(g,stale))));
    refreshRecentMotion();
    {
      const series=new Map();
      for(const group of matches){
        const family=deviceSeries(group);
        if(!series.has(family.key))series.set(family.key,{...family,groups:[]});
        series.get(family.key).groups.push(group);
      }
      const ordered=[...series.values()].sort((a,b)=>(a.manufacturer==='Apple'?0:1)-(b.manufacturer==='Apple'?0:1)||compareModels(a.title,b.title));
      for(const family of ordered)fragment.append(seriesSection(family,stale));
    }
    nodes.products.replaceChildren(fragment);
    const units=matches.flatMap(g=>g.variants).reduce((n,v)=>n+(v.quantity||0),0);
    nodes.count.textContent=`${matches.length} ${matches.length===1?'opción':'opciones'}${units?' · '+units+' equipo'+(units===1?'':'s'):''}`;
    $('#empty').hidden=matches.length!==0;
  }
  const motionRail=$('#recent-products'),motionSection=$('#recent-arrivals');
  const mobileMotion=matchMedia('(max-width:700px)'),reducedMotion=matchMedia('(prefers-reduced-motion:reduce)');
  let recentPausedUntil=0,recentVisible=false,recentFrame=0,recentResumeTimer=0,recentKeyboardFocus=false;
  const recentPointers=new Set();
  function cancelRecentMotion(){cancelAnimationFrame(recentFrame);recentFrame=0;}
  function canMoveRecent(){return Date.now()>=recentPausedUntil&&!recentPointers.size&&!recentKeyboardFocus&&recentVisible&&mobileMotion.matches&&!reducedMotion.matches&&!motionSection.hidden&&!nodes.dialog.open&&document.visibilityState==='visible';}
  function refreshRecentMotion(){
    cancelRecentMotion();if(!canMoveRecent())return;
    const origin=motionRail.scrollLeft,remaining=motionRail.scrollWidth-motionRail.clientWidth-origin;
    const direction=remaining<42&&origin>remaining?-1:1,travel=Math.min(42,direction===1?remaining:origin);
    if(travel<2)return;
    // Keep the same card widths. Only move the native scroll position; never
    // intercept touch gestures or force the row back after the visitor touches it.
    motionRail.classList.add('motion-surface');let started=null;
    function step(time){
      if(!canMoveRecent()){cancelRecentMotion();return;}
      if(started===null)started=time;
      const elapsed=time-started-(recentPausedUntil?0:600),phase=elapsed<0?0:elapsed%5200;
      const offset=phase<3200?travel*(1-Math.cos(2*Math.PI*phase/3200))/2:0;
      motionRail.scrollLeft=origin+direction*offset;
      recentFrame=requestAnimationFrame(step);
    }
    recentFrame=requestAnimationFrame(step);
  }
  function pauseRecentMotion(){
    cancelRecentMotion();clearTimeout(recentResumeTimer);recentPausedUntil=Date.now()+2200;
    if(!recentPointers.size&&!recentKeyboardFocus)recentResumeTimer=setTimeout(refreshRecentMotion,2200);
  }
  motionRail.addEventListener('pointerdown',event=>{recentPointers.add(event.pointerId);pauseRecentMotion();},{passive:true});
  function releaseRecentPointer(event){if(recentPointers.delete(event.pointerId))pauseRecentMotion();}
  window.addEventListener('pointerup',releaseRecentPointer,{passive:true});window.addEventListener('pointercancel',releaseRecentPointer,{passive:true});
  if(!('PointerEvent' in window)){
    motionRail.addEventListener('touchstart',()=>{recentPointers.add('touch');pauseRecentMotion();},{passive:true});
    window.addEventListener('touchend',event=>{if(!event.touches.length&&recentPointers.delete('touch'))pauseRecentMotion();},{passive:true});
    window.addEventListener('touchcancel',()=>{recentPointers.delete('touch');pauseRecentMotion();},{passive:true});
  }
  for(const event of ['wheel','keydown'])motionRail.addEventListener(event,pauseRecentMotion,{passive:true});
  motionRail.addEventListener('scroll',()=>{if(Date.now()<recentPausedUntil||recentPointers.size)pauseRecentMotion();},{passive:true});
  motionRail.addEventListener('focusin',event=>{recentKeyboardFocus=event.target.matches(':focus-visible');pauseRecentMotion();});
  motionRail.addEventListener('focusout',event=>{if(!motionRail.contains(event.relatedTarget)){recentKeyboardFocus=false;pauseRecentMotion();}});
  if('IntersectionObserver' in window)new IntersectionObserver(([entry])=>{recentVisible=entry.isIntersecting;refreshRecentMotion();},{threshold:.15}).observe(motionRail);
  mobileMotion.addEventListener('change',refreshRecentMotion);reducedMotion.addEventListener('change',refreshRecentMotion);
  window.addEventListener('resize',refreshRecentMotion,{passive:true});
  document.addEventListener('visibilitychange',refreshRecentMotion);
  nodes.dialog.addEventListener('close',refreshRecentMotion);
  const viewerStorageKey='lunivo-viewer-activity-v1';
  let viewerState;
  try{const saved=JSON.parse(localStorage.getItem(viewerStorageKey));if(Number.isInteger(saved?.count)&&saved.count>=1&&saved.count<=6&&Number.isFinite(saved.nextAt))viewerState=saved;}catch{}
  if(!viewerState)viewerState={count:1+Math.floor(Math.random()*6),nextAt:Date.now()+25000};
  function paintViewers(){const n=viewerState.count;$('#viewer-count').textContent=n+' '+(n===1?'persona viendo':'personas viendo')+' ahora';$('#viewer-bubble-count').textContent=n+' viendo ahora';try{localStorage.setItem(viewerStorageKey,JSON.stringify(viewerState));}catch{}}
  paintViewers();
  setInterval(()=>{if(document.visibilityState==='hidden'||Date.now()<viewerState.nextAt)return;viewerState={count:1+Math.floor(Math.random()*6),nextAt:Date.now()+25000};paintViewers();},1000);
  window.addEventListener('storage',event=>{if(event.key!==viewerStorageKey)return;try{const state=JSON.parse(event.newValue);if(Number.isInteger(state?.count)&&state.count>=1&&state.count<=6&&Number.isFinite(state.nextAt)){viewerState=state;const n=state.count;$('#viewer-count').textContent=n+' '+(n===1?'persona viendo':'personas viendo')+' ahora';$('#viewer-bubble-count').textContent=n+' viendo ahora';}}catch{}});
  const viewerBubble=$('#viewer-bubble'),viewerActivity=$('.viewer-activity');
  if('IntersectionObserver' in window)new IntersectionObserver(([entry])=>{viewerBubble.hidden=entry.isIntersecting||entry.boundingClientRect.bottom>=0;}).observe(viewerActivity);
  else window.addEventListener('scroll',()=>{viewerBubble.hidden=viewerActivity.getBoundingClientRect().bottom>=0;},{passive:true});
  let shareStatusTimer,handledDeviceLink='';
  let previewPages={},lastPreviewCheck=0;
  function loadPreviewPages(){lastPreviewCheck=Date.now();return fetch('share-pages.json',{cache:'no-cache',signal:AbortSignal.timeout(3000)}).then(async r=>{if(r.ok){const data=await r.json();if(data.version===1&&data.products)previewPages=data.products;}}).catch(()=>{});}
  const previewPagesReady=loadPreviewPages();
  const deviceSignatures=new Map();
  function shareStatus(text){const status=$('#share-status');clearTimeout(shareStatusTimer);status.textContent=text;status.hidden=false;shareStatusTimer=setTimeout(()=>{status.hidden=true;},6000);}
  // Exclude stock and price so a shared link survives routine inventory updates.
  async function deviceSignature(p){
    const specs=customizationCore.specification(p);
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(specs));
    return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,24);
  }
  // Link that opens this exact device; shared by the share button and the WhatsApp message.
  function deviceLink(device){
    const url=new URL(location.href);url.search='';url.hash='';url.searchParams.set('equipo',device.id);
    if(deviceSignatures.has(device.id))url.searchParams.set('version',deviceSignatures.get(device.id));
    const preview=previewPages[device.id];
    if(preview&&preview.path==='/equipo/'+device.id+'/'){url.pathname=preview.path;url.searchParams.delete('equipo');}
    return url;
  }
  async function shareDevice(device){
    const url=deviceLink(device);
    if(navigator.share){try{await navigator.share({title:device.model+' · '+device.capacity+' · '+device.color,url:url.href});return;}catch(error){if(error.name==='AbortError')return;}}
    try{await navigator.clipboard.writeText(url.href);shareStatus('Enlace copiado. Ya puedes compartirlo.');}
    catch{window.prompt('Copia el enlace de este dispositivo:',url.href);}
  }
  async function openSharedDevice(){
    const params=new URL(location.href).searchParams,id=params.get('equipo');
    if(!id||!catalog||handledDeviceLink===location.search)return;
    handledDeviceLink=location.search;
    if(!/^[a-f0-9]{20}$/.test(id))return;
    let device=catalog.products.find(p=>p.id===id);
    const signature=params.get('version');
    if(!device&&/^[a-f0-9]{24}$/.test(signature||'')){
      const matches=catalog.products.filter(p=>deviceSignatures.get(p.id)===signature);
      if(matches.length===1)device=matches[0];
    }
    // A shared link opens once; refreshing this tab should return to browsing.
    const catalogUrl=new URL(location.href);catalogUrl.searchParams.delete('equipo');catalogUrl.searchParams.delete('version');
    history.replaceState(history.state,'',catalogUrl.pathname+catalogUrl.search+catalogUrl.hash);
    if(!device){shareStatus('Este dispositivo ya no está disponible. Explora los equipos del catálogo.');return;}
    const group=groups.find(g=>g.variants.some(p=>p.id===device.id));
    if(group){selectedColors.set(group.key,device.id);render();const card=nodes.products.querySelector('[data-product-id="'+device.id+'"]');card?.scrollIntoView({block:'center',behavior:'instant'});if(nodes.dialog.open)nodes.dialog.close();openDetails(group,device.id);}
  }
  window.addEventListener('popstate',()=>{handledDeviceLink='';void openSharedDevice().catch(()=>shareStatus('No se pudo abrir el dispositivo. Intenta nuevamente.'));});
  function createCard(group,stale){
      const card=$('#card').content.firstElementChild.cloneNode(true);
      card.classList.toggle('samsung',group.manufacturer==='Samsung');card.dataset.versionModel=group.model;
      const device=group.variants.find(v=>v.id===selectedColors.get(group.key))||group.variants[0];
      card.querySelector('.manufacturer').textContent=[group.manufacturer==='Apple'?'iPhone':'Samsung','Lunivo'].join(' · ');
      card.querySelector('.product-name').textContent=group.model;
      card.querySelector('.summary').textContent=[device.capacity,device.color].join(' · ');
      const details=[device.condition,device.ram?'RAM '+device.ram:'',device.grade?'Categoría '+device.grade:'','Batería '+batteryText(device),device.cycles!==null&&device.cycles!==undefined?device.cycles+' ciclos':'',device.sim!=='Por confirmar'?device.sim:'',typeof device.box==='boolean'?(device.box?'Con caja':'Sin caja'):'',...device.observations].filter(Boolean);
      card.querySelector('.variant-specs').textContent=details.join(' · ');
      const image=card.querySelector('.product-image'),picture=pictureFor(device);
      const origins=device.sourceInitials||[],photoCaption=card.querySelector('.image-caption'),originCaption=[device.color,...origins].join(' · ');
      if(picture){framePhoto(image,picture);image.referrerPolicy=picture.custom?'no-referrer':'strict-origin-when-cross-origin';image.src=picture.path;image.alt=picture.custom?device.model+', '+device.color+' · imagen de referencia':picture.colorIllustrative?device.model+' · imagen del modelo, color ilustrativo':device.model+', '+device.color+' · imagen oficial de referencia';image.hidden=false;photoCaption.textContent=picture.colorIllustrative?['Imagen del modelo · Color ilustrativo',...origins].join(' · '):'Imagen de referencia · '+originCaption;card.querySelector('.image-placeholder').hidden=true;image.addEventListener('error',()=>{image.hidden=true;image.closest('.photo-frame').hidden=true;card.querySelector('.image-placeholder').hidden=false;photoCaption.textContent=originCaption;photoCaption.hidden=!origins.length;},{once:true});}
      else{photoCaption.textContent=originCaption;photoCaption.hidden=!origins.length;card.querySelector('.image-placeholder').textContent='Foto de este color pendiente';}
      card.dataset.productId=device.id;
      const prices=group.variants.map(v=>v.priceCents);
      card.querySelector('.from').textContent='Precio promocional';
      card.querySelector('.regular-price s').textContent=money(regularPrice(Math.min(...prices)));
      card.querySelector('.price').textContent=money(Math.min(...prices));
      const units=Number.isSafeInteger(device.quantity)?device.quantity:null;
      card.querySelector('.availability').textContent=stale?'Consultar stock':units===null?'● Disponible':`${units} disponible${units===1?'':'s'}`;
      card.querySelector('.view').setAttribute('aria-label',`Ver ${group.model}, ${device.capacity}, ${device.color}, ${money(device.priceCents)}`);
      card.querySelector('.product-photo').setAttribute('aria-label',`Ver detalles de ${group.model}, ${device.capacity}, ${device.color}`);
      for(const button of card.querySelectorAll('.view,.product-photo,.product-name')){
        button.setAttribute('aria-haspopup','dialog');
        button.addEventListener('click',()=>openDetails(group,card.dataset.productId));
      }
      const share=card.querySelector('.share-device');share.setAttribute('aria-label',`Compartir ${group.model}, ${device.capacity}, ${device.color}`);
      share.addEventListener('click',()=>{void shareDevice(device).catch(()=>shareStatus('No se pudo compartir el enlace. Intenta nuevamente.'));});
      const colors=card.querySelector('.color-options');
      colors.setAttribute('aria-label','Colores de '+group.model);
      colors.append(colorButtons(group.variants,device.id,(v)=>{
        selectedColors.set(group.key,v.id);
        const replacement=createCard(group,stale);card.replaceWith(replacement);
        replacement.querySelector('[data-variant-id="'+v.id+'"]').focus({preventScroll:true});
      }));
      return card;
  }
  function showVariant(){
    const p=activeGroup?.variants.find(v=>v.id===nodes.variant.value);
    if(!p)return;
    const specs=[['Capacidad',p.capacity],['Color',p.color],['Estado',p.condition],['Batería',batteryText(p).replace(/^e/,'E')]];
    if(p.grade)specs.push(['Categoría',p.grade]);
    if(Number.isSafeInteger(p.quantity))specs.push(['Disponibles',String(p.quantity)]);
    if(p.cycles!==null&&p.cycles!==undefined)specs.push(['Ciclos de batería',String(p.cycles)]);
    if(p.sim&&p.sim!=='Por confirmar')specs.push(['Tipo de SIM',p.sim]);
    if(p.ram)specs.push(['Memoria RAM',p.ram]);
    if(typeof p.box==='boolean')specs.push(['Caja',p.box?'Incluida':'Sin caja']);
    if(p.observations.length)specs.push(['A tener en cuenta',p.observations.join(' · ')]);
    const fragment=document.createDocumentFragment();
    for(const [name,value]of specs){const row=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;row.append(dt,dd);fragment.append(row);}
    $('#specs').replaceChildren(fragment);
    window.LunivoProductGallery?.show(p,pictureFor(p));
    for(const button of $('#detail-colors').querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.variantId===p.id));
    updatePayment();
  }
  function renderBanks(){
    $('#bank-picker').hidden=!banks.length;$('#bank-dropdown').open=false;delete $('#bank-current-content').dataset.bankId;
    $('#bank-choices').replaceChildren(...banks.map(bank=>{
      const button=document.createElement('button');button.type='button';button.className='bank-choice';button.dataset.bankId=bank.id;
      button.setAttribute('aria-pressed','false');
      const frame=document.createElement('span');frame.className='bank-logo';
      const art=bank.logo,f=art?.framing;
      if(art&&/^assets\/banks\/[a-z]+\.(?:png|webp)$/.test(art.path)&&f&&[art.width,art.height,f.x,f.y,f.width,f.height].every(Number.isFinite)&&art.width>0&&art.height>0&&f.x>=0&&f.y>=0&&f.width>0&&f.height>0&&f.x+f.width<=art.width&&f.y+f.height<=art.height){
        const crop=document.createElement('span');crop.className='bank-logo-crop';const logo=document.createElement('img');logo.src=art.path;logo.alt='';logo.width=art.width;logo.height=art.height;crop.append(logo);frame.append(crop);framePhoto(logo,art);
        logo.addEventListener('error',()=>{frame.hidden=true;},{once:true});
      }else frame.hidden=true;
      const name=document.createElement('span');name.className='bank-name';name.textContent=bank.name;button.setAttribute('aria-label',bank.name);
      button.append(frame,name);button.addEventListener('click',()=>{
        $('#payment-bank').value=bank.id;$('#payment-bank').dispatchEvent(new Event('change',{bubbles:true}));$('#bank-dropdown').open=false;$('#bank-current').focus({preventScroll:true});
      });return button;
    }));
  }
  function showSelectedBank(bank){
    const current=$('#bank-current-content'),id=bank?.id||'';if(current.dataset.bankId===id)return;current.dataset.bankId=id;
    if(!bank){current.textContent='Selecciona tu banco';return;}
    const art=$('#bank-choices [data-bank-id="'+id+'"] .bank-logo')?.cloneNode(true),name=document.createElement('span');name.className='bank-current-name';name.textContent=bank.name;current.replaceChildren();
    if(art){const img=art.querySelector('img');if(img)img.addEventListener('error',()=>art.hidden=true,{once:true});current.append(art);}current.append(name);
  }
  function updatePayment(){
    const p=activeGroup?.variants.find(v=>v.id===nodes.variant.value);if(!p)return;
    const financed=$('[name=payment]:checked').value==='installments',regular=regularPrice(p.priceCents);
    const bank=banks.find(b=>b.id===$('#payment-bank').value),months=Number($('[name=installment-term]:checked')?.value||0);
    for(const button of $('#bank-choices').querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.bankId===bank?.id));
    showSelectedBank(bank);
    renderInstallments(regular,bank,months);
    $('#financing').hidden=!financed;if(!financed)$('#bank-dropdown').open=false;
    $('#detail-regular').hidden=financed;$('#detail-regular s').textContent=money(regular);
    $('#detail-price-label').textContent=financed?'Precio regular':'Precio promocional';
    $('#detail-payment-note').textContent=financed?'Total a pagar a tasa cero':'Precio exclusivo por pago de contado';
    $('#detail-price').textContent=money(financed?regular:p.priceCents);
    $('#detail-price').classList.toggle('is-regular',financed);
    let summary='Selecciona un banco para ver sus cuotas.';
    const paymentLines=[financed?'💰 A tasa cero, precio regular: '+money(regular):'💰 Al contado, precio promocional: '+money(p.priceCents)];
    if(financed){
      if(!banks.length)summary='No se pudieron cargar las cuotas. Consúltalas con Lunivo por WhatsApp.';
      else if(bank){
        summary=bank.installments.length?'Selecciona el número de cuotas.':'Cuotas de este banco por confirmar con Lunivo.';
        if(bank.installments.includes(months)){
          summary='';
          paymentLines.push('🏦 '+bank.name+' · '+months+' cuotas - '+money(Math.floor(regular/months)));
        }else paymentLines.push('🏦 '+bank.name+' · Quiero consultar las cuotas disponibles.');
      }else paymentLines.push('🏦 Quiero conocer los bancos y cuotas disponibles.');
    }
    $('#installment-summary').textContent=summary;
    $('#installment-summary').hidden=!summary;
    const color=p.color.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const colorIcon=/verde/.test(color)?'🟢':/negro|grafito/.test(color)?'⚫️':/blanco|plata/.test(color)?'⚪️':/azul|celeste/.test(color)?'🔵':/morado|lila|violeta/.test(color)?'🟣':/rojo/.test(color)?'🔴':/anaranjado|naranja/.test(color)?'🟠':/amarillo|dorado/.test(color)?'🟡':'🔘';
    const initials=p.sourceInitials||[];
    $('#detail-note').textContent='Confirmaremos el estado y la disponibilidad contigo antes de la compra.';
    $('#consult-label').textContent='Consultar este equipo';
    const deviceLines=[
      ['📲 '+p.model+' - '+p.capacity,...initials].join(' · '),
      '⭐️ Estado: '+p.condition+(p.grade?', categoría '+p.grade:''),
      '🔋 Batería '+batteryText(p),
      colorIcon+' Color '+p.color
    ];
    if(p.ram)deviceLines.push('🧠 RAM: '+p.ram);
    if(p.cycles!==null&&p.cycles!==undefined)deviceLines.push('🔄 Ciclos: '+p.cycles);
    if(p.sim&&p.sim!=='Por confirmar')deviceLines.push('📶 '+p.sim);
    if(typeof p.box==='boolean')deviceLines.push('📦 '+(p.box?'Con caja':'Sin caja'));
    if(p.observations.length)deviceLines.push('📝 Observaciones: '+p.observations.join(', '));
    // The link lets Lunivo find the exact device the customer asked about.
    const text=['Hola 👋 Lunivo, me interesa el siguiente dispositivo:',deviceLines.join('\n'),paymentLines.join('\n'),'¿Cómo realizo la compra?','🔗 Ver equipo: '+deviceLink(p).href].join('\n\n');
    // The direct endpoint preserves Unicode when the short-link redirect does not.
    $('#consult').href='https://api.whatsapp.com/send?phone=50376241930&text='+encodeURIComponent(text);
  }
  function openDetails(group,selectedId){
    activeGroup=group;
    $('[name=payment][value=cash]').checked=true;
    $('#payment-bank').replaceChildren(option('','Selecciona tu banco'),...banks.map(b=>option(b.id,b.name)));
    renderBanks();
    resetInstallments();
    $('#detail-title').textContent=group.model;
    const sorted=[...group.variants].sort((a,b)=>a.priceCents-b.priceCents||collator.compare(a.capacity,b.capacity));
    nodes.variant.replaceChildren(...sorted.map(v=>option(v.id,[v.capacity,v.color,v.condition,v.grade?`Categoría ${v.grade}`:'',v.manufacturer==='Samsung'?'Batería '+batteryText(v):v.battery?`Bat. ${v.battery}`:'',v.cycles!==null&&v.cycles!==undefined?`${v.cycles} ciclos`:'',v.sim!=='Por confirmar'?v.sim:'',typeof v.box==='boolean'?(v.box?'Con caja':'Sin caja'):'',...v.observations,money(v.priceCents),v.quantity?`${v.quantity} disponibles`:''].filter(Boolean).join(' · '))));
    nodes.variant.value=sorted.some(v=>v.id===selectedId)?selectedId:sorted[0].id;
    nodes.variant.hidden=true;
    document.querySelector('label[for=variant]').hidden=true;
    $('#detail-colors').replaceChildren(colorButtons(sorted,nodes.variant.value,(v)=>{nodes.variant.value=v.id;selectedColors.set(group.key,v.id);showVariant();const card=nodes.products.querySelector('[data-variant-id="'+v.id+'"]')?.closest('.card');if(card)card.replaceWith(createCard(group,Date.now()-Date.parse(catalog.updatedAt)>2*60*60*1000));}));
    showVariant();
    nodes.dialog.showModal();
    sizeDetailHeading();
    nodes.dialog.scrollTop=0;
  }
  async function load(background=false){
    if(loading||background&&nodes.dialog.open)return;loading=true;
    const previous=catalog;lastInventoryCheck=Date.now();
    nodes.products.setAttribute('aria-busy','true');$('#error').hidden=true;$('#empty').hidden=true;$('#notice').hidden=true;
    if(!background){nodes.count.textContent='Cargando modelos…';$('#updated').textContent='Consultando catálogo…';}
    try{
      const incoming=await readInventory();
      catalog=await customizeInventory(previous&&Date.parse(previous.updatedAt)>Date.parse(incoming.updatedAt)?previous:incoming);
      groups=groupProducts(catalog.products);
      const newPhotos=catalog.products.some(p=>{const key=p.model+'|'+p.color;return !images[key]&&!pendingImageKeys.has(key);});
      const refreshPhotos=Date.now()-lastImagesAttempt>=60*1000&&(newPhotos||Date.now()-lastImagesCheck>=5*60*1000);
      await Promise.all([refreshPhotos?loadImages():imagesReady,plansReady]);
      // Prepare links before a tap so iOS keeps the user gesture for native sharing.
      await (Date.now()-lastPreviewCheck>=5*60*1000?loadPreviewPages():previewPagesReady);
      deviceSignatures.clear();
      await Promise.all(catalog.products.map(async p=>{deviceSignatures.set(p.id,await deviceSignature(p));}));
      paintHero(catalog);
      $('#updated').textContent='Inventario actualizado: '+new Intl.DateTimeFormat('es-SV',{dateStyle:'medium',timeStyle:'short',timeZone:'America/El_Salvador'}).format(new Date(catalog.updatedAt))+' · El Salvador';
      render();
      await openSharedDevice();
    }catch{
      if(background&&previous){catalog=previous;render();$('#notice').textContent='No pudimos comprobar la última actualización. Se conserva la lista anterior; confirma disponibilidad por WhatsApp.';$('#notice').hidden=false;return;}
      catalog=null;groups=[];nodes.products.replaceChildren();$('#recent-arrivals').hidden=true;$('#recent-products').replaceChildren();nodes.count.textContent='Inventario no disponible';$('#updated').textContent='No se pudo consultar la lista';$('#error').hidden=false;
    }finally{loading=false;nodes.products.setAttribute('aria-busy','false');}
  }
  $('#filters').addEventListener('submit',event=>event.preventDefault());
  nodes.search.addEventListener('input',()=>{if(catalog)render();});
  document.querySelectorAll('[data-brand]').forEach(button=>button.addEventListener('click',()=>{brand=button.dataset.brand;selectedVersion='all';document.querySelectorAll('[data-brand]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));if(catalog){render();$('#version-list').scrollLeft=0;}}));
  $('#reset').addEventListener('click',()=>{brand='all';selectedVersion='all';nodes.search.value='';document.querySelectorAll('[data-brand]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.brand==='all')));if(catalog)render();nodes.search.focus();});
  function resetInstallments(){
    $('#installment-grid').replaceChildren();delete $('#installment-grid').dataset.plan;$('#installment-options').hidden=true;
  }
  function renderInstallments(total,bank,selected){
    const terms=bank?[...bank.installments].sort((a,b)=>a-b):[],grid=$('#installment-grid');
    $('#installment-options').hidden=!terms.length;
    // Keep the radio being used in place, so keyboard focus survives a selection.
    const signature=JSON.stringify([total,bank?.id,terms]);
    if(grid.dataset.plan===signature)return;
    grid.dataset.plan=signature;
    const fragment=document.createDocumentFragment();
    for(const months of terms){
      const each=Math.floor(total/months);
      const label=document.createElement('label'),input=document.createElement('input'),copy=document.createElement('span'),name=document.createElement('span'),amount=document.createElement('strong');
      input.type='radio';input.name='installment-term';input.value=String(months);input.checked=selected===months;
      name.textContent=months+' cuotas';amount.textContent=money(each);
      copy.append(name,amount);label.append(input,copy);fragment.append(label);
    }
    grid.replaceChildren(fragment);
  }
  document.querySelectorAll('[name=payment]').forEach(input=>input.addEventListener('change',updatePayment));
  function positionBankMenu(){
    const dropdown=$('#bank-dropdown');if(!dropdown.open||!nodes.dialog.open)return;
    const trigger=$('#bank-current').getBoundingClientRect(),dialog=nodes.dialog.getBoundingClientRect(),viewport=window.visualViewport;
    const top=Math.max(dialog.top+12,(viewport?.offsetTop||0)+8),bottom=Math.min(dialog.bottom-12,(viewport?.offsetTop||0)+(viewport?.height||innerHeight)-8);
    if(trigger.bottom<top||trigger.top>bottom){dropdown.open=false;return;}
    const menu=$('#bank-choices'),above=Math.max(0,trigger.top-top-6),below=Math.max(0,bottom-trigger.bottom-6),needed=Math.min(260,menu.scrollHeight+2);
    const opensAbove=below<needed&&above>below,space=opensAbove?above:below;
    if(space<58){dropdown.open=false;return;}
    dropdown.dataset.placement=opensAbove?'above':'below';menu.style.setProperty('--bank-menu-max-height',Math.floor(Math.min(260,space))+'px');
  }
  let bankPositionFrame=null;
  function scheduleBankPosition(){if(!$('#bank-dropdown').open||bankPositionFrame!==null)return;bankPositionFrame=requestAnimationFrame(()=>{bankPositionFrame=null;positionBankMenu();});}
  // iOS gets the real system select; Android and desktop keep the logo menu.
  const iosBankPicker=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  if(iosBankPicker){
    $('#bank-dropdown').hidden=true;
    const select=$('#payment-bank');select.hidden=false;select.removeAttribute('aria-hidden');select.removeAttribute('tabindex');
    $('#bank-picker').classList.add('ios-bank-picker');
  }
  $('#bank-current').addEventListener('click',event=>{event.preventDefault();const dropdown=$('#bank-dropdown');dropdown.open=!dropdown.open;if(dropdown.open)positionBankMenu();});
  $('#bank-dropdown').addEventListener('toggle',()=>{if($('#bank-dropdown').open)positionBankMenu();});
  nodes.dialog.addEventListener('scroll',scheduleBankPosition,{passive:true});window.addEventListener('resize',scheduleBankPosition,{passive:true});
  window.visualViewport?.addEventListener('resize',scheduleBankPosition,{passive:true});window.visualViewport?.addEventListener('scroll',scheduleBankPosition,{passive:true});
  document.addEventListener('click',event=>{const dropdown=$('#bank-dropdown');if(dropdown.open&&!dropdown.contains(event.target))dropdown.open=false;});
  $('#bank-dropdown').addEventListener('keydown',event=>{if(event.key==='Escape'&&event.currentTarget.open){event.preventDefault();event.stopPropagation();event.currentTarget.open=false;$('#bank-current').focus({preventScroll:true});}});
  $('#bank-dropdown').addEventListener('focusout',event=>{if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))event.currentTarget.open=false;});
  $('#payment-bank').addEventListener('change',()=>{resetInstallments();updatePayment();});
  $('#installment-grid').addEventListener('change',updatePayment);
  nodes.variant.addEventListener('change',showVariant);
  $('#close').addEventListener('click',()=>nodes.dialog.close());
  nodes.dialog.addEventListener('click',event=>{if(event.target!==nodes.dialog)return;const r=nodes.dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)nodes.dialog.close();});
  $('#retry').addEventListener('click',()=>load());
  setInterval(()=>{if(document.visibilityState==='visible'&&Date.now()-lastInventoryCheck>=(inventoryEndpoint?60:300)*1000)load(true);},60*1000);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')load(true);});
  const backToTop=$('#back-to-top');
  function updateBackToTop(){backToTop.hidden=window.scrollY<500;}
  window.addEventListener('scroll',updateBackToTop,{passive:true});
  window.addEventListener('pageshow',updateBackToTop);
  backToTop.addEventListener('click',()=>{
    const heading=document.querySelector('h1');
    if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
    window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
  });
  updateBackToTop();
  load();
})();

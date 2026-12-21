(function(root,factory){const node=typeof module==='object'&&module.exports,core=factory(node?require('./sales-core.js'):root.LunivoSalesCore,node?require('./catalog-colors.js'):root.LunivoCatalogColors);if(typeof module==='object'&&module.exports)module.exports=core;else root.LunivoCatalogIdentity=core;})(typeof window==='object'?window:globalThis,(sales,dictionary)=>{
'use strict';
// Shared by the public catalog (Worker and GitHub build) and the Android app so
// both compute the same published product, ID and customization key per row.
const {suggestedPrice}=sales;
const title = s => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
// Devices outside the phone catalog: skipped silently instead of failing.
const NOT_LISTED=/^(?:apple\s+)?(?:ipad|airpods|macbook|imac|mac\s+mini|apple\s+(?:watch|tv|pencil)|pencil)\b|^(?:samsung\s+)?(?:galaxy\s+)?(?:tab|buds|watch|book|ring)\b|^samsung\s+watch\b|^(?:google\s+)?pixel\b|^(?:xiaomi|redmi|poco|motorola|moto|huawei|honor|oppo|vivo|realme|oneplus|infinix|tecno|zte)\b/i;
const notListed=raw=>NOT_LISTED.test(String(raw).replace(/\s+/g,' ').trim());
function unknownModel(){const error=Error('Modelo no reconocido: revisa la fuente antes de publicar.');error.code='unknown-model';return error;}
function modelName(raw) {
  const s = String(raw).replace(/\s+/g, ' ').trim().replace(/^samsung\s+galaxy\s+/i,'Samsung ').replace(/^galaxy\s+/i,'Samsung ').replace(/^apple\s+(?=iphone\b)/i,'');
  // Apple sells it as "iPhone Air"; providers also write "iPhone 17 Air".
  // Both publish under the existing name so images and adjustments still match.
  if (/^iphone\s*air(?=\s|$)/i.test(s)) return {manufacturer:'Apple', model:'iPhone 17 Air'};
  let m = s.match(/^iphone\s*(?:(\d{1,2})(e)?|(SE|XR|XS|X))(?:\s+(pro\s*max|pro|plus|mini|air|max))?(?=\s|$)/i);
  if (m && (!m[4] || !/^max$/i.test(m[4]) || /^xs$/i.test(m[3]||''))) {
    const base = m[1] ? m[1]+(m[2] ? 'e' : '') : m[3].toUpperCase();
    return {manufacturer:'Apple', model:`iPhone ${base}${m[4] ? ' '+title(m[4].replace(/pro\s*max/i,'Pro Max')) : ''}`};
  }
  m = s.match(/^samsung\s+(?:(z)\s*(fold|flip)\s*(\d{1,2})|((?:s|a|m|note)\s*\d{1,3})(?:\s*(ultra|fe|plus|edge|\+))?)(?=\s|$)/i);
  if (m) {
    const edition = !m[5] ? '' : /^fe$/i.test(m[5]) ? ' FE' : m[5]==='+' ? ' Plus' : ' '+title(m[5]);
    return {manufacturer:'Samsung', model:'Samsung '+(m[1] ? `Z ${title(m[2])} ${m[3]}` : m[4].replace(/\s/g,'').toUpperCase().replace('NOTE','Note ')+edition)};
  }
  throw unknownModel();
}
// Colors come from catalog-colors.js, the dictionary shared with the app.
const plain=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const WORDS=new Map(),IGNORE=new Set(dictionary.ignore);
for(const [name,words] of Object.entries(dictionary.colors))for(const w of words)WORDS.set(w,name);
const PHRASES=dictionary.phrases.map(([name,list])=>[name,list.map(f=>new RegExp('(?:^|[^a-z])'+f.split(' ').join('\\s*')+'(?![a-z])'))]);
// Damerau-Levenshtein distance, stopping early past `limit`.
function distance(a,b,limit){
  if(Math.abs(a.length-b.length)>limit)return limit+1;
  const d=[...Array(a.length+1)].map((_,i)=>[i,...Array(b.length).fill(0)]);
  for(let j=1;j<=b.length;j++)d[0][j]=j;
  for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++){
    d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
    if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d[i][j]=Math.min(d[i][j],d[i-2][j-2]+1);
  }
  return d[a.length][b.length];
}
// One typo for words of 4 to 7 letters, two from 8 letters. Shorter words and
// words close to two different colors are never guessed.
function guess(word){
  if(word.length<4||IGNORE.has(word))return null;
  const limit=word.length>=8?2:1;let best=null,colors=new Set(),score=limit+1;
  for(const [known,name] of WORDS){if(known.length<4)continue;const n=distance(word,known,limit);if(n<score){score=n;colors=new Set([name]);best=known;}else if(n===score)colors.add(name);}
  return score<=limit&&colors.size===1?{word:best,color:[...colors][0]}:null;
}
// Read a color text. `fuzzy` corrects typos; it is used only on the color column,
// never on free notes. Returns the published name and the corrected words.
function readColor(raw,fuzzy=false){
  const clean=plain(raw),corrected=[];
  for(const [name,list] of PHRASES)if(list.some(r=>r.test(clean)))return {color:name,corrected};
  const words=clean.match(/[a-z]+/g)||[],found=[];
  for(const w of words){const name=WORDS.get(w);if(name&&!found.includes(name))found.push(name);}
  // Typos are only guessed when no word was recognized, so a correct color is
  // never joined by a guess from a nearby word.
  if(!found.length&&fuzzy)for(const w of words){const g=guess(w);if(g){if(!found.includes(g.color))found.push(g.color);corrected.push({from:w,to:g.word});}}
  return {color:found.join(' / ')||'Color por confirmar',corrected};
}
const colorName=raw=>readColor(raw).color;
// Colors that only exist on some models of a brand (titanium on iPhone 15/16 Pro).
function fitsModel(color,device){
  return color.split(' / ').every(c=>{const only=dictionary.onlyOn[c];return !only||only.manufacturer!==device.manufacturer||only.models.includes(device.model);});
}
// The color a row publishes, plus a notice when it was not read word for word.
// An unknown color never stops the catalog: that unit is published as
// "Color por confirmar" and reported so its spelling can be added to the dictionary.
function deviceColor(r,device){
  const declared=String(r.color||'').trim(),read=declared?readColor(declared,true):readColor(r.notes||'');
  const reported=declared.slice(0,40);
  if(!fitsModel(read.color,device))return {color:'Color por confirmar',notice:{kind:'model',reported,color:read.color}};
  if(declared&&read.color==='Color por confirmar')return {color:read.color,notice:{kind:'unknown',reported}};
  if(read.corrected.length)return {color:read.color,notice:{kind:'corrected',reported,color:read.color}};
  return {color:read.color,notice:null};
}
function conditionName(category, notes, model) {
  function classify(value) {
    if(/\bopen[ -]*box\b/i.test(value))return 'Open Box';
    if(/\b(?:seminuevo|semi[ -]nuevo|usado|como nuevo)\b/i.test(value))return 'Seminuevo';
    if(/\b(?:nuevo|sellado)\b/i.test(value))return 'Nuevo';
    return null;
  }
  return classify(category)||classify(notes)||classify(model)||'Seminuevo';
}
// Describe one validated provider row as the public catalog publishes it.
// Returns null for rows the phone catalog never lists (watches, tablets,
// accessories, other brands). Throws for rows the catalog refuses to publish;
// an unrecognized phone model throws with code 'unknown-model' so the build
// can skip that row with a visible warning instead of freezing the catalog.
function describe(provider, r) {
  if(notListed(r.model))return null;
  if (r.price<=0) throw Error('No se publican equipos sin un precio válido.');
  const device=modelName(r.model);
  const storage=(r.capacity+' '+r.model+' '+r.notes).match(/\b(\d{2,4})\s*GB|\b([1-8])\s*TB/i);
  const shorthand=r.notes.match(/\b(64|128|256|512|1024)\s*\/\s*(?:100|[1-9]?\d)\s*%/);
  const capacity=storage ? `${storage[1]||storage[2]} ${storage[1]?'GB':'TB'}` : shorthand ? `${shorthand[1]} GB` : 'Capacidad por confirmar';
  const description=`${r.category} ${r.model} ${r.notes}`;
  const condition=conditionName(r.category,r.notes,r.model);
  const grade=/^(A\+?|B\+?)$/.test(r.category) ? r.category : '';
  const percent=(r.battery+' '+r.notes).match(/\b(100|[1-9]?\d)\s*%/);
  const battery=percent ? `${Number(percent[1])}%` : '';
  const observations=[];
  const message=/\b(msj|mensaje|aviso)\b/i.test(r.notes);
  if(message&&/\bbater[ií]a\b/i.test(r.notes))observations.push('Aviso de batería');
  if(message&&/\bpantalla\b/i.test(r.notes))observations.push('Aviso de pantalla');
  if(message&&/\bc[aá]mara\b/i.test(r.notes))observations.push('Aviso de cámara');
  if(message&&/\btruedepth\b/i.test(r.notes))observations.push('Aviso de TrueDepth');
  if(message&&/\bface\s*id\b/i.test(r.notes))observations.push('Aviso de Face ID');
  if(/\bdesgaste\b/i.test(r.notes))observations.push('Desgaste visible');
  const cyclesMatch=(r.model+' '+r.notes).match(/\b(\d{1,5})\s*(?:ciclos\b|c\b)/i);
  const cycles=cyclesMatch?Number(cyclesMatch[1]):null;
  const physical=/\b(?:sim|chip)\s*f[ií]sic[oa]\b/i.test(description);
  const esim=/\be[ -]?sim\b/i.test(description);
  const sim=physical?(esim?'SIM física y eSIM':'SIM física'):esim?'eSIM':'Por confirmar';
  const ramMatch=description.match(/\b(\d{1,2})\s*(?:GB\s*)?RAM\b/i);
  const ram=ramMatch?Number(ramMatch[1])+' GB':'';
  const box=/\bsin\s+caja\b/i.test(description)?false:/\bcaja\b/i.test(description)?true:null;
  if(/\bburbuj(?:a|as|ita|itas)\b.{0,25}\bpantalla\b/i.test(r.notes))observations.push('Burbujas en pantalla');
  if(/\bpuntos?\s+negros?\b/i.test(r.notes)&&/\bpantalla\b/i.test(r.notes))observations.push('Puntos negros en pantalla');
  if(/\bpantalla\s+(?:reemplazad[ao]|cambiad[ao])\b/i.test(r.notes))observations.push('Pantalla reemplazada');
  if(/\bincluye\b.{0,30}\bcable\b/i.test(r.notes))observations.push('Cable incluido');
  const {color,notice:colorNotice}=deviceColor(r,device);
  const specs={...device,capacity,color,condition,grade,battery,observations,cycles,sim,box,ram};
  const priceCents=suggestedPrice(r.price);
  // Match the app's complete available units: never replace a different price.
  // Different source descriptions may carry details we cannot safely publish.
  // Keep those units separate rather than assuming unknown conditions match.
  const descriptionIdentity=r.notes.normalize('NFC').trim().toLocaleLowerCase('es').replace(/\s+/g,' ');
  const key=JSON.stringify({...specs,priceCents,descriptionIdentity});
  const sourceInitial=provider==='samuel'?'T':r.ownerId==='javier'?'J':'S';
  return {specs,priceCents,mergeKey:key,sourceInitial,colorNotice};
}
// Group rows exactly like the public catalog: units with the same merge key
// share one product and the providers that offer it. Unpublishable rows are
// reported separately so callers can decide whether to fail or skip them.
function group(entries) {
  const products=new Map(),rows=new Map(),skipped=[];
  for(const {provider,row} of entries){
    let item;try{item=describe(provider,row);}catch(error){skipped.push({provider,row,error});continue;}
    if(!item)continue;
    let product=products.get(item.mergeKey);
    if(!product){product={mergeKey:item.mergeKey,specs:item.specs,priceCents:item.priceCents,quantity:0,sourceInitials:[]};products.set(item.mergeKey,product);}
    product.quantity+=row.quantity;
    if(!product.sourceInitials.includes(item.sourceInitial)){product.sourceInitials.push(item.sourceInitial);product.sourceInitials.sort((a,b)=>'TSJ'.indexOf(a)-'TSJ'.indexOf(b));}
    if(row.id!==undefined)rows.set(row.id,product);
  }
  return {products,rows,skipped};
}
return {modelName,colorName,readColor,conditionName,describe,group,notListed};
});

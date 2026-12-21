#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path');
const catalog=require('./catalog-core.cjs');
const {buildCatalog}=catalog;
const providerName=p=>p==='samuel'?'TecnoShop':'Split';
const colorTitle={corrected:'Color corregido',unknown:'Color no reconocido',model:'Color dudoso'};
// One line per color notice for the GitHub Actions run summary.
function colorMessage(n){
  const said=`${providerName(n.provider)} escribió "${n.reported.replace(/[\r\n%]/g,' ')}"`;
  if(n.kind==='corrected')return `${n.model} se publica como «${n.color}»: ${said}. Si se repite, agrégalo a catalog-colors.js.`;
  if(n.kind==='model')return `${n.model} se publica como «Color por confirmar»: ${said} y ese modelo no se fabricó en ${n.color.toLowerCase()}.`;
  return `${n.model} se publica como «Color por confirmar»: ${said}. Agrega esa palabra a catalog-colors.js.`;
}
if (require.main===module) {
  const [input,output]=process.argv.slice(2);
  if (!input || !output) throw Error('Uso: node scripts/build-public-catalog.cjs CAPTURA_PRIVADA SALIDA_PUBLICA');
  const previous=fs.existsSync(output)?JSON.parse(fs.readFileSync(output,'utf8')):null;
  const skipped=[],notices=[];
  const catalog=buildCatalog(JSON.parse(fs.readFileSync(input,'utf8')),Date.now(),previous,skipped,notices);
  // GitHub Actions shows these as annotations on the run summary.
  for(const {provider,model} of skipped)console.log(`::warning title=Modelo no reconocido::Se omitió "${model.replace(/[\r\n%]/g,' ')}" (${provider === 'samuel' ? 'TecnoShop' : 'Split'}). Agrega el modelo en catalog-identity.js para publicarlo.`);
  for(const n of notices)console.log('::warning title='+colorTitle[n.kind]+'::'+colorMessage(n));
  fs.mkdirSync(path.dirname(output),{recursive:true});
  const temporary=output+'.tmp';
  fs.writeFileSync(temporary,JSON.stringify(catalog,null,2)+'\n');
  fs.renameSync(temporary,output);
  console.log(`Catálogo público guardado: ${catalog.products.length} variantes.`);
}
module.exports={...catalog,colorMessage};

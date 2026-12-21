(function(root,factory){const data=factory();if(typeof module==='object'&&module.exports)module.exports=data;else root.LunivoCatalogColors=data;})(typeof window==='object'?window:globalThis,()=>{
'use strict';
// Diccionario de colores del catálogo. Lo usan la web (GitHub y Cloudflare) y la
// app Android, así que todos traducen igual lo que escriben los proveedores.
//
// Cómo agregar una forma nueva de escribir un color:
// - Escríbela en minúsculas y sin acentos («borgona», no «Borgoña»).
// - Una sola palabra va en `colors`, bajo el nombre que publica la web.
// - Dos o más palabras que juntas significan un color van en `phrases`.
// Los errores de una letra («celete», «negor») se corrigen solos cuando el texto no
// trae ningún color escrito bien, y quedan en el aviso de la actualización: no hace
// falta escribirlos aquí, salvo que se repitan.
return {
  // Nombre que publica la web → palabras con las que lo escriben los proveedores.
  colors: {
    'Blanco': ['blanco', 'blanca', 'white', 'starlight', 'estelar'],
    'Negro': ['negro', 'negra', 'black', 'grafito', 'graphite', 'midnight', 'medianoche', 'jetblack'],
    'Gris': ['gris', 'gray', 'grey'],
    'Plata': ['plata', 'silver', 'plateado', 'plateada'],
    'Morado': ['morado', 'morada', 'purple', 'violeta', 'violet', 'purpura'],
    'Lila': ['lila', 'lilac', 'lavanda', 'lavender'],
    'Glaciar': ['glaciar', 'glacier', 'glacial'],
    'Verde': ['verde', 'green'],
    'Verde menta': ['menta', 'mint'],
    'Dorado': ['dorado', 'dorada', 'gold'],
    'Azul': ['azul', 'blue', 'ultramar', 'ultramarine'],
    'Celeste': ['celeste', 'teal', 'silverblue'],
    'Rojo': ['rojo', 'roja', 'red'],
    'Rosado': ['rosado', 'rosada', 'rosa', 'pink'],
    'Amarillo': ['amarillo', 'amarilla', 'yellow'],
    'Anaranjado': ['anaranjado', 'anaranjada', 'naranja', 'orange', 'coral'],
    'Borgoña': ['borgona', 'burgundy'],
    'Titanio natural': ['natural', 'titanio'],
    'Titanio desierto': ['desert']
  },
  // Frases que deciden el color solas. Se revisan en este orden y gana la primera
  // que aparece, aunque el texto traiga más palabras («Titanio negro» es Negro, no
  // «Titanio natural / Negro»). Las palabras pueden venir pegadas («titanionegro»).
  phrases: [
    ['Gris', ['titanio gris', 'titanio gray', 'titanio grey', 'titanium gris', 'titanium gray', 'titanium grey', 'gris titanio', 'gray titanio', 'grey titanio', 'gris titanium', 'gray titanium', 'grey titanium']],
    ['Negro', ['titanio negro', 'titanio black', 'titanium negro', 'titanium black', 'negro titanio', 'black titanio', 'negro titanium', 'black titanium']],
    ['Titanio natural', ['titanio natural', 'natural titanium', 'titanium natural']],
    ['Titanio desierto', ['titanio desierto', 'titanio desert', 'titanium desierto', 'titanium desert', 'desert titanium']],
    ['Blanco', ['titanio blanco', 'blanco titanio', 'titanium white', 'white titanium']],
    ['Azul', ['titanio azul', 'azul titanio', 'titanium blue', 'blue titanium', 'azul pacifico', 'pacific blue']],
    ['Verde', ['midnight green', 'verde medianoche', 'verde noche', 'verde alpino', 'alpine green']],
    ['Verde menta', ['verde menta', 'menta verde', 'mint green']]
  ],
  // Colores que solo existen en algunos modelos de una marca. Si un proveedor los
  // pone en otro modelo de esa marca, la web publica «Color por confirmar».
  onlyOn: {
    'Titanio natural': {manufacturer: 'Apple', models: ['iPhone 15 Pro', 'iPhone 15 Pro Max', 'iPhone 16 Pro', 'iPhone 16 Pro Max']},
    'Titanio desierto': {manufacturer: 'Apple', models: ['iPhone 16 Pro', 'iPhone 16 Pro Max']}
  },
  // Palabras que acompañan al color y nunca se corrigen hacia uno.
  ignore: ['color', 'colores', 'tono', 'claro', 'clara', 'oscuro', 'oscura', 'mate', 'brillante', 'metalico', 'metalica', 'edicion', 'edition', 'especial', 'space', 'espacial', 'deep', 'cosmic', 'cosmico', 'light', 'dark', 'phantom', 'icy', 'sky']
};
});

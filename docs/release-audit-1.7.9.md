# Lunivo 1.7.9 · precios de compra y venta en inventario

> **Documento histórico.** Describe la entrega 1.7.9 tal como se validó en su momento y no refleja el estado actual del proyecto. La versión vigente es la de `package.json`; el índice de documentos está en [docs/README.md](README.md).

> **Nota de alcance (lint).** Las menciones a «lint» de este documento se refieren a Android Lint (`./gradlew :app:lintRelease`) ejecutado en la máquina de compilación. En esa fecha el repositorio no tenía linter de JavaScript ni integración continua que lo comprobara, así que el JavaScript no estaba cubierto por esa afirmación. ESLint para JavaScript se añadió después (`npm run lint`, comprobado en `.github/workflows/ci.yml`).

Código 44. Las tarjetas del inventario global, Samuel, Split y Mis equipos muestran ambos importes: Precio de venta como valor principal y Precio de compra debajo. Sus detalles también identifican los dos precios. No se muestran las palabras costo, venta sugerida ni la explicación del aumento de $80.

El precio de venta conserva el cálculo existente con $80 por unidad. Las cotizaciones actualizadas se usan para los equipos preparados; consultar no modifica costos, precios personalizados, existencias ni ventas. El catálogo público conserva únicamente sus precios de venta.

Validación: 74 pruebas Node aprobadas. Pruebas de interfaz aprobadas para importes de compra y venta, navegación por proveedor/dueño, coincidencia con Vender, actualización de cotización y datos persistidos intactos. Tarjetas de hasta 100 px en claro/oscuro y hasta seis anchos. Revisión de captura en Chromium. Compilación pública Android y lintRelease aprobados; mismo certificado de firma y ausencia del bootstrap privado comprobados. Sin prueba física en Samsung.

Distribución: main y actualización v1.7.9 mediante lunivo-updates.

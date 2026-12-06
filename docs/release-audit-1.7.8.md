# Lunivo 1.7.8 · inventario con precio simplificado

> **Documento histórico.** Describe la entrega 1.7.8 tal como se validó en su momento y no refleja el estado actual del proyecto. La versión vigente es la de `package.json`; el índice de documentos está en [docs/README.md](README.md).

> **Nota de alcance (lint).** Las menciones a «lint» de este documento se refieren a Android Lint (`./gradlew :app:lintRelease`) ejecutado en la máquina de compilación. En esa fecha el repositorio no tenía linter de JavaScript ni integración continua que lo comprobara, así que el JavaScript no estaba cubierto por esa afirmación. ESLint para JavaScript se añadió después (`npm run lint`, comprobado en `.github/workflows/ci.yml`).

Código 43. El inventario global, Samuel, Split y Mis equipos muestran «Precio» y el importe de venta. Se quitaron los textos de costo del proveedor, venta sugerida y aumento de $80 de las tarjetas, sus detalles y los encabezados. El diálogo para organizar equipos también muestra el precio de venta en su resumen.

El cálculo del precio conserva el aumento predeterminado existente; no se modifican costos internos, precios personalizados guardados, cantidades, ventas ni reglas de Firebase. Se mantiene la elección de precios personalizados en el flujo de venta.

Validación: 74 pruebas Node aprobadas; pruebas de precios visibles y coincidencia con Vender, cotización actualizada, datos intactos, tarjetas compactas, navegación/teclado, agotados y aumento predeterminado. Diseño probado en claro/oscuro y hasta seis anchos. Compilación Android pública y lintRelease aprobados. APK verificado con la misma firma y sin el bootstrap privado de proveedores. Revisión visual en Chromium; no se realizó prueba física en Samsung.

Distribución: main y actualización v1.7.8 mediante la rama lunivo-updates, conservando las versiones anteriores.

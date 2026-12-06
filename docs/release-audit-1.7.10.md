# Lunivo 1.7.10 · etiquetas breves en inventario

> **Documento histórico.** Describe la entrega 1.7.10 tal como se validó en su momento y no refleja el estado actual del proyecto. La versión vigente es la de `package.json`; el índice de documentos está en [docs/README.md](README.md).

> **Nota de alcance (lint).** Las menciones a «lint» de este documento se refieren a Android Lint (`./gradlew :app:lintRelease`) ejecutado en la máquina de compilación. En esa fecha el repositorio no tenía linter de JavaScript ni integración continua que lo comprobara, así que el JavaScript no estaba cubierto por esa afirmación. ESLint para JavaScript se añadió después (`npm run lint`, comprobado en `.github/workflows/ci.yml`).

Código 45. Se cambian únicamente las etiquetas de inventario: «Precio de venta» pasa a «Venta» y «Precio de compra» pasa a «Precio», tanto en las tarjetas como en sus detalles. Los importes, cálculos y datos guardados se conservan.

Validación: pruebas existentes de interfaz para precios de inventario, coincidencia con venta, filtros, preservación de datos y tarjetas compactas. Compilación pública Android y lintRelease. Verificación de firma conservada, manifiesto y hash del APK publicado; sin bootstrap privado de proveedores.

Distribución: main y actualización v1.7.10 mediante lunivo-updates.

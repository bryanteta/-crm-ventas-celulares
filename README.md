# Lunivo Suite

App para gestionar seguimientos, inventarios, ventas y garantías. Versión **1.7.34**; Android 8.0 o superior. La misma interfaz web de la raíz se empaqueta en el APK (ver [android/README.md](android/README.md)) y se puede abrir en un navegador para desarrollo y pruebas.

La versión se define solo en [`package.json`](package.json). `npm run version:sync` la copia a Android, a la interfaz y a estos README; `npm test` falla si alguno no coincide. La documentación está indexada en [docs/README.md](docs/README.md).

## Funciones

- **Ajustes:** Cuenta, Inventarios, Avisos y Aplicación. Los botones «?» explican las opciones sin ejecutarlas. En Aplicación puedes elegir Claro, Oscuro o seguir el teléfono; la selección y el logo se adaptan a ambos espacios. El cambio entre Follows y Ventas muestra el espacio activo y recupera la última pantalla de cada módulo, con los formularios sin guardar.
- **Follows:** clientes, agenda, usuarios que registran cada seguimiento, avisos nativos y sincronización opcional con Firebase.
- **Inventario:** una sola entrada para Samuel y Split (Saúl y Javier). Elige proveedor, busca un equipo y consulta precio por unidad, quién lo tiene y cuántos hay disponibles. Los filtros rápidos Todos, iPhone y Samsung funcionan en Global y por proveedor o dueño; modelo exacto y orden quedan en Más opciones. Las tarjetas abren detalles y permiten preparar la venta.
- **Mis equipos:** acceso visible en Inicio de Ventas e Inventario para consultar o agregar equipos. La categoría Lunivo corresponde al inventario propio y no entra en la comparación de proveedores. Se conservan los registros manuales anteriores de Samuel, Saúl y Javier. Mantiene alta, reposición, organización, descuento al vender y devolución al anular, sin reasignar registros existentes.
- **Inventarios conectados:** Samuel se lee desde su hoja pública de Google. En la app, la actualización de Split está en pausa desde que Split retiró su API de revendedores: se conserva la última lista guardada con un aviso visible (ver Consultar stock, más abajo). El APK privado incluye una copia verificada para mostrar equipos desde la primera apertura. Actualizar consulta las fuentes; conserva la última lista válida si no hay conexión o falla el guardado. Para actualizar Split, la clave se guarda una vez por cuenta/teléfono en Ajustes, cifrada mediante Android Keystore. Nunca se incluye en Git ni en el APK.
- **Tarjetas compactas:** modelo, detalles y dueño visibles; costo/precio y disponibilidad a la derecha. Toca el equipo para vender, agregar unidades u organizar. Los filtros de marca/orden se despliegan cuando los necesitas.
- **Ventas:** desde Ver venta → Editar venta puedes corregir cliente, fecha, cantidad, precio, accesorios, pago, gastos y notas. El autor original y correlativo se conservan, y queda registrado quién editó. La diferencia de unidades de Mis equipos se aplica en la misma transacción. Modelo y costo del equipo propio se conservan; para cambiar de equipo se anula y se registra otra venta. Selección de equipo propio, oferta de proveedor o entrada manual; descuento de existencias junto con el guardado. Las ventas nuevas no descuentan comisiones. Los importes históricos se conservan.
- **Accesorios:** cargador completo, protector con tipo, case, caja genérica y varios accesorios adicionales, cada uno con su precio. Precio cero significa entrega sin costo. El comprobante incluye el detalle.
- **Garantías:** desplegables editables para marca, capacidad, color, batería, estado físico y banco; también aceptan texto propio. El estado comercial conserva valores históricos. Impresión y exportación exigen una pulsación local en la garantía visible: al salir, editar, cambiar de cuenta o poner la app en segundo plano se descarta la impresión todavía en preparación. La sincronización recibe registros y nunca ejecuta impresiones. Los estados de una exportación no se muestran en otra garantía. Campos pendientes resaltados, mensajes junto a cada dato y salto al primer campo; abre la sección de pago si falta banco o meses. IMEI/serial manual y opcional, fecha tomada de la venta (también si se emite más tarde), tres meses calendario desde esa fecha y correlativo por mes/año. Exportación directa de PDF A4 vectorial y opción separada de impresión. Comprobantes claros para imprimir, incluso con la app en modo oscuro.

Con sesión iniciada en Android, **ventas confirmadas, garantías y Mis equipos se comparten por cuenta**. La confirmación exige conexión y un perfil activo; guarda al vendedor, descuenta existencias y asigna un correlativo común en una transacción. Los borradores, cotizaciones y cachés de proveedores siguen locales. El modo sin cuenta conserva el funcionamiento local. Follows y los perfiles mantienen su sincronización existente. Los dueños del inventario son categorías de organización; no representan cuentas ni permisos individuales. Los inventarios externos se consultan mediante HTTPS y se conservan en el teléfono; no requieren lecturas de Firebase. No se importan PDFs nuevos automáticamente.

**Precios de la web:** las tarjetas de proveedores muestran el mismo precio que la web pública y permiten cambiarlo desde la app con la clave de administración del catálogo guardada en Ajustes. La venta se sugiere con ese precio. Ver [administración del catálogo](docs/catalog-administration.md#precios-de-la-web-desde-la-app-android).

## Desarrollo web

Requiere Node.js 20 o superior (CI usa Node 24), Python 3 y Chromium/Chrome. Para el emulador de Firestore y el motor Java hace falta además JDK 17 o 21.

```sh
npm ci
python3 -m http.server 8000
```

Abre `http://127.0.0.1:8000`. El almacenamiento del navegador es independiente del APK. Ventas guarda sus datos en IndexedDB (ver [docs/suite-storage.md](docs/suite-storage.md)).

### Comandos de verificación

| Comando | Qué hace |
| --- | --- |
| `npm run lint` | ESLint sobre el núcleo (`eslint.config.mjs`). |
| `npm run format:check` | Comprueba el formato Prettier (`.prettierrc.json`) del núcleo; `npm run format` lo aplica. |
| `npm test` | Pruebas unitarias con cobertura c8. Falla si `sales-core.js`, `receipt-core.js`, `data-store.js` o `suite-store.js` bajan del 80 % de líneas (`.c8rc.json`). El informe queda en `coverage/`. |
| `npm run test:rules` | Arranca el emulador de Firestore, ejecuta `tests/firestore-rules.test.cjs` y lo detiene. Con un emulador ya activo usa `npm run test:rules:running`. |
| `npm run test:ui-all` | Ejecuta todas las suites de interfaz e integración de `tests/` en orden y muestra un resumen. Sirve la app en `127.0.0.1:8000` si el puerto está libre. Acepta nombres: `npm run test:ui-all -- cloud-ui payment-flow-ui`. |
| `npm run test:ui-all:emulator` | Igual, pero dentro del emulador de Firestore, para incluir las suites de nube. |
| `npm run test:ui` | Conjunto corto de interfaz (`scripts/test-ui.cjs`). |

La integración continua ([.github/workflows/ci.yml](.github/workflows/ci.yml)) ejecuta en cada push y pull request `npm ci`, `npm run lint`, `npm run format:check`, `npm test`, `npm run test:rules` y `npm run test:ui-all` (dentro del emulador y con `LUNIVO_UI_STRICT=1`), y publica la cobertura como artefacto `coverage`.

Las pruebas de interfaz usan `CHROMIUM_PATH` si está definido; `test:ui-all` lo toma de Playwright cuando su Chromium está instalado (`npx playwright install chromium`). Sin él, cada suite usa `/usr/bin/chromium`. Las capturas y PDFs de prueba se escriben en `test-results/`; `LUNIVO_ARTIFACT_DIR` permite elegir otro directorio.

### Qué necesita cada suite

| Requisito | Suites | Sin el requisito |
| --- | --- | --- |
| Solo Node | Pruebas unitarias de `npm test` (`tests/*.test.cjs`, salvo reglas) | — |
| Chromium | El resto de suites de `test:ui-all` | Fallan |
| Emulador de Firestore (`127.0.0.1:8787`, proyecto `demo-lunivo`) | `tests/firestore-rules.test.cjs` (`test:rules`), `cloud-ui`, `firebase-compat`, `mixed-payment-cloud`, `shared-business-ui` | `test:ui-all` las omite y lo indica; con `LUNIVO_UI_STRICT=1` (CI) fallan |
| JDK 17/21 + JAR de org.json | `mixed-payment-cloud`, `shared-business-ui` (`npm run test:business`) | Igual que el emulador. `LUNIVO_JSON_JAR` elige el JAR; por defecto se usa el JAR del emulador descargado en `~/.cache/firebase/emulators` |
| Android | Pruebas Robolectric e instrumentadas de [android/README.md](android/README.md); `upgrade-ui` necesita los assets de APK anteriores en `/workspace/android-tools/upgrade-fixtures` | `upgrade-ui` se omite; las pruebas Android no forman parte de `npm` |
| Datos privados | `feeds-live-snapshot` necesita `android/provider-bootstrap.json` (ver Inventarios de proveedores) | Se omite |
| Conexión a internet | `npm ci`, `npx playwright install` y la primera descarga del emulador; `scripts/fetch-provider-snapshot.py` consulta los proveedores reales | Las suites de `tests/` simulan las respuestas de red y no consultan servicios reales |

Todas las suites de nube usan y vacían el mismo emulador: ejecútalas de forma secuencial y nunca contra el proyecto de producción. Las pruebas de los Workers de Cloudflare están en `workers/*` y tienen su propio `npm test`.

## Android

Consulta [android/README.md](android/README.md) para compilar, configurar Firebase, conservar la firma de actualización y ejecutar las pruebas nativas. El APK se genera en `android/app/build/outputs/apk/release/app-release.apk`.

La configuración de Firebase y las claves de firma no se incluyen en Git. Instala las actualizaciones sobre el APK existente, sin desinstalar ni borrar sus datos.

La revisión de la entrega vigente es [docs/release-audit-1.7.34.md](docs/release-audit-1.7.34.md); las anteriores están en el [índice de documentación](docs/README.md).

## Inventarios de proveedores

El conector de Samuel verifica el formato real de la hoja, interpreta CSV y agrupa filas idénticas conservando sus cantidades y precios. La app leía Split con `GET /api/v1/inventario` y `X-API-Key`; Split retiró esa API y la actualización de Split está en pausa en la app (ver la tabla siguiente). Solo se leen equipos disponibles. `SPLIT` se presenta como Saúl y `JAVIER` como Javier. No se escriben ventas ni reservas en sistemas de los proveedores.

Las descargas se validan completas antes de sustituir el inventario de ese proveedor en una escritura local. Una lista vacía válida retira los equipos que ya no están disponibles; un error HTTP, contenido inesperado, conteos incompletos o falta de espacio conserva la lista anterior. Se muestran fecha de consulta, unidades y estado. Los detalles de fuentes y conexión se consultan en Ajustes. La actualización automática al consultar se limita a una vez cada diez minutos por proveedor; los filtros no descargan. El botón Actualizar permite solicitar otra consulta.

El constructor puede generar una copia inicial privada con `python3 scripts/fetch-provider-snapshot.py`, usando `SPLIT_INVENTORY_TOKEN` configurado de forma segura en el entorno. Genera `android/provider-bootstrap.json`, ignorado por Git. Gradle lo empaqueta como datos de inventario; no contiene la clave ni datos de autenticación. Una compilación sin esa copia puede cargar los datos al actualizar y conserva cualquier descarga previa.

Pruebas del conector: `npm test`, `node tests/feeds-ui.cjs` y las pruebas nativas Android. Las dos instrumentadas `InventoryInstrumentedTest` verifican Keystore real y la carga de ambas listas mediante el puente en un WebView Android. Requieren generar la copia inicial e instalar el APK de prueba.

### Consultar stock: qué funciona en la web y qué en Android

| Dónde | Samuel | Split (Saúl y Javier) |
| --- | --- | --- |
| Web pública (lunivosv.com) | Operativo. El Worker `lunivo-inventory` lee su hoja y publica `inventory.json`. | Operativo. El mismo Worker lee la página `/revendedores` de Split con el secreto `SPLIT_RESELLER_KEY`. Si un proveedor falla, la web conserva sus productos y muestra «Consultar stock» en lugar de unidades. |
| App Android | Operativo. Actualizar y la consulta automática (cada 10 min) leen su hoja. | En pausa. La app muestra la última lista guardada y el aviso «Actualización de Split en pausa». Ver [android/README.md](android/README.md#inventario-y-ventas). |

## Activar ventas compartidas

### Publicar las reglas de Firestore

El archivo vigente es [firestore.rules](firestore.rules), en la rama `main`. Compilar, publicar un APK o hacer push a GitHub **no** despliega reglas: es una acción administrativa aparte. Publica siempre el archivo completo, nunca fragmentos de entregas anteriores.

1. Comprueba el archivo con `npm run test:rules` (emulador local, sin tocar producción).
2. Abre Firebase Console → proyecto de Lunivo → **Firestore Database → Reglas**.
3. Copia el contenido completo de `firestore.rules` (botón Raw de GitHub, sin números de línea) y reemplaza todo el editor.
4. Pulsa **Publicar**.
5. Después actualiza los teléfonos desde Ajustes → Aplicación → Actualizaciones, sin desinstalar.

Las reglas limitan el acceso a la cuenta autenticada, validan Follows y perfiles, y cubren las colecciones de ventas compartidas `suiteSales`, `suiteInventory`, `suiteCounters` y `suiteOperations` dentro de `users/{uid}`, incluidas la edición de ventas, la eliminación recuperable del historial, los pagos divididos y los plazos de garantía. Un teléfono con una versión nueva de la app y reglas antiguas recibe rechazos al guardar esas operaciones.

### Conectar teléfonos a una cuenta

Pausa el registro de ventas mientras actualizas y conectas todos los teléfonos antiguos. Actualiza todos los teléfonos sin desinstalar. Abre la misma cuenta en cada uno con conexión y espera a que termine «Preparando Ventas compartidas» antes de registrar nuevas ventas. Se incorporan las ventas confirmadas y equipos previamente guardados para esa cuenta; la zona sin cuenta no se importa automáticamente. Los registros con el mismo ID no se sobrescriben. Se conservan autores, importes y correlativos históricos; si dos instalaciones antiguas ya usaron un mismo número, esos comprobantes no se renumeran. La sincronización reserva el máximo correlativo importado, por lo que deben conectarse todos los teléfonos antiguos antes de emitir comprobantes nuevos.

Una solicitud pendiente conserva su identificador y usuario hasta recibir confirmación; al reconectar o reintentar no duplica venta ni existencias. Anular devuelve unidades una sola vez. Las ediciones de garantía y organización de equipos rechazan cambios basados en una versión anterior. La firma de usuario es el nombre del perfil seleccionado; los perfiles comparten la cuenta y no tienen contraseñas ni permisos independientes. La app no reserva ni descuenta existencias de proveedores externos.

Firebase lee las ventas e inventario de la cuenta al abrir sus listeners y después recibe cambios; no son consultas periódicas. Las operaciones usan transacciones cortas y un registro de idempotencia. El consumo crece con el historial y los dispositivos conectados; no se presenta como ilimitado.

Corregir una venta conserva el correlativo, su mes de emisión y el vendedor original, incluso al cambiar la fecha a otro mes o año; el nombre del archivo conserva el año del correlativo emitido. Eliminar del historial y recuperar desde Ver eliminadas no anula, no devuelve stock ni cambia importes; esa visibilidad se comparte entre dispositivos. Los borradores siguen locales.

Actualizaciones: Ajustes → Aplicación → Actualizaciones. Consulta diaria de GitHub Releases; descarga e instalación con confirmación del usuario. Ver [publicación y firma](docs/github-updates.md). Para distribución pública compilar con `-PpublicRelease`, que excluye la copia privada de proveedores.

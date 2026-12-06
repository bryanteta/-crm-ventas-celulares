# Split en la app Android: estado y plan de migración

## Estado (1.7.34, diciembre de 2026)

**La app Android no está validada para Split.** Split retiró la API de revendedores (`/api/v1/inventario` con `X-API-Key`) que lee `InventoryHttp`. Ahora publica una página HTML (`/revendedores?k=…`) con otra clave. Mientras el lector nativo no se migre:

- La app no consulta Split, ni de forma automática ni con «Actualizar» (`feeds-ui.js`, `splitPaused`).
- La última lista guardada de Split se sigue mostrando como referencia. Sus equipos aparecen como **«No disponible · Split en pausa»**.
- Esos equipos no se pueden preparar ni usar en una venta. Lo impiden cuatro puntos del código:
  - los botones de la tarjeta;
  - la opción deshabilitada en «Nueva venta»;
  - la validación al confirmar o guardar la venta;
  - la validación de los equipos preparados.

  Para vender un equipo de Split, primero se confirma en la web de Split y después se registra como venta **Manual**.
- Samuel sigue actualizándose y vendiéndose igual.
- La web pública (`workers/catalog`) sí lee la página nueva con `splitPage`.

Pruebas que cubren el estado actual:

| Prueba | Qué comprueba |
| --- | --- |
| `tests/split-paused-ui.cjs` | Sin consultas a Split; la lista guardada se conserva; aviso visible; un equipo Split no se puede preparar ni vender con la lista guardada; un equipo de Samuel sí se vende |
| `tests/feeds-ui.cjs` | El flujo nativo de Split, con `window.LunivoSplitFeedEnabled=true` |
| Job `instrumented` de `release-gate.yml` | Pruebas instrumentadas en emulador; no cubren Split en vivo |

## Plan de migración

1. **Lector nativo.**
   - `InventoryHttp` admite como tercer destino fijo `https://split-crm.splitelsalvador.workers.dev/revendedores`.
   - Solo ese destino puede responder HTML. Los otros dos siguen rechazándolo.
   - Se mantienen las reglas actuales: HTTPS, sin redirecciones, límite de 4 MB y tiempos de espera.
2. **Parser.**
   - Se porta `splitPage` de `workers/catalog/service.mjs` a Java, o a `feeds-core.js` si el HTML se entrega al WebView sin la clave.
   - Debe producir las mismas filas que `core.split` (orígenes `SPLIT` → Saúl, `JAVIER` → Javier).
   - Si el formato no se reconoce, falla con el mensaje «La página de Split cambió de formato. Se conserva la lista anterior.».
3. **Clave.**
   - La clave nueva (`k=`) se guarda en Keystore con AES-GCM y AAD por cuenta, igual que la actual.
   - La clave anterior se borra al guardar la nueva.
   - La clave nunca llega al WebView, a BuildConfig ni al repositorio.
4. **Copia privada.** `scripts/fetch-provider-snapshot.py` lee `/revendedores` con la clave del entorno `SPLIT_RESELLER_KEY`, en lugar de `SPLIT_INVENTORY_TOKEN`.
5. **Quitar la pausa.**
   - Se elimina `splitPaused` de `feeds-ui.js`, junto con el bloqueo de venta que depende de él (`LunivoFeeds.blocked`).
   - `split-paused-ui` pasa a comprobar la actualización real con el lector nuevo, con un mock del puente que responde HTML.

## Criterios de aceptación

- [ ] Prueba unitaria Java (Robolectric) del parser:
  - con HTML real anonimizado de `/revendedores`, devuelve las mismas filas que `splitPage` del Worker para el mismo HTML;
  - con un HTML de otro formato, falla con el mensaje anterior.
- [ ] `InventoryHttp` rechaza HTML de Samuel y de la API antigua, y redirecciones hacia `/revendedores`. Lo cubren pruebas unitarias.
- [ ] La clave de Split no aparece en:
  - los mensajes al WebView;
  - los registros del sistema (`logcat`);
  - BuildConfig;
  - `git grep` del árbol publicado.

  Lo verifican `InventoryInstrumentedTest` y `npm run check:files`.
- [ ] `tests/feeds-ui.cjs` y `tests/split-paused-ui.cjs` (renombrada a `split-refresh-ui`) pasan en CI. Con la lista recién actualizada, un equipo Split vendido en la página deja de ofrecerse.
- [ ] El job `instrumented` de `release-gate.yml` pasa en emulador, incluida una prueba nueva que actualiza Split contra un servidor local con el HTML de prueba.
- [ ] En un teléfono real con la clave de revendedor, «Actualizar» trae la lista de Split, y la venta de un equipo Split queda registrada con su `offerId`. Se adjunta captura en el PR.
- [ ] `android/README.md` y este documento describen el lector nuevo, y la sección «Estado» se actualiza.

Seguimiento: issue «Migrar el lector de Split de la app Android a /revendedores» en el repositorio.

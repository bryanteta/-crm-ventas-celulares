# Gate de release

Workflow: `.github/workflows/release-gate.yml`.

**Cuándo se ejecuta:**
- a mano (`workflow_dispatch`);
- al crear una etiqueta `v*`;
- en cada PR que toque `android/**` o las herramientas de actualización.

Un APK nuevo no se publica en `lunivo-updates` si este gate no está en verde para el commit que se compila.

## Qué ejecuta

| Job | Comando | APKs / entorno | Qué demuestra |
| --- | --- | --- | --- |
| `upgrade` | `node scripts/extract-upgrade-apks.cjs <versiones>` y después `npm run test:ui-all -- upgrade-apk-ui` | Todos los APK de `lunivo-updates` (`v1.7.0` … último publicado). Cada APK se comprueba contra el `sha256` de su `lunivo-update.json` | En cada versión publicada se confirma una venta. Con los assets de este commit, en el mismo origen, la venta sigue visible y con los mismos datos, sin errores de script |
| `instrumented` | `./gradlew :app:connectedAndroidTest` | Emulador Android 14 (API 34, `google_apis`, x86_64, perfil `pixel_6`) | Las pruebas de `android/app/src/androidTest` en un dispositivo: Keystore, PDF, migración de almacenamiento, auditoría de release y flujo final |

El CI normal (`ci.yml`, Linux y Windows) también ejecuta `upgrade-apk-ui`, pero solo con `1.7.0` y `1.7.33`. Los descarga con `node scripts/extract-upgrade-apks.cjs --download`, desde la misma URL que usa `AppUpdater`.

Para ejecutarlo en local:

```bash
git fetch origin lunivo-updates:refs/remotes/origin/lunivo-updates
node scripts/extract-upgrade-apks.cjs 1.7.0 1.7.33
npm run test:ui-all -- upgrade-apk-ui
```

## Lo que todavía no se ejecuta, y por qué

| Prueba | Motivo | Seguimiento |
| --- | --- | --- |
| `tests/upgrade-ui.cjs` | Necesita los assets de los APK 1.1.1 y 1.2.1. No están publicados en `lunivo-updates` ni en el historial del repositorio. `upgrade-apk-ui` cubre la actualización desde todos los APK publicados | issue #13 |
| `tests/feeds-live-snapshot.cjs` | Necesita la copia privada `android/provider-bootstrap.json`, y `scripts/fetch-provider-snapshot.py` todavía lee la API de Split retirada | issue #12, `docs/split-android-migration.md` |
| `InventoryInstrumentedTest#packagedWebviewBridgeLoadsBothActualSupplierSnapshots` | Necesita la misma copia privada dentro del APK. Se excluye en el job `instrumented` | issue #12 |
| `FinalAppTest#a_upgradePreservesEveryFixtureField` y `#d_saveNoticeExpiresAndDataPersistsOnReopening` | Leen registros que deja en el teléfono un APK anterior. Instalarlo exige la firma del propietario, que no está en CI. Se excluyen del job `instrumented`; el job `upgrade` cubre la conservación de datos | issue #14 |

Antes de las pruebas, el job `instrumented` concede al emulador los permisos que ya tiene un teléfono en uso: notificaciones (`POST_NOTIFICATIONS`) y alarmas exactas (`SCHEDULE_EXACT_ALARM`).

Cuando el script lea `/revendedores` con el secreto `SPLIT_RESELLER_KEY`, se añadirá al gate un job `private-snapshot`. Ejecutará `python3 scripts/fetch-provider-snapshot.py`, después `npm run test:ui-all -- feeds-live-snapshot`, y quitará la exclusión de la prueba instrumentada.

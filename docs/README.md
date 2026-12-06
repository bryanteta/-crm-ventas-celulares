# Documentación de Lunivo

La versión vigente del proyecto es la de [`package.json`](../package.json) (`1.7.34`). `npm run version:sync` la copia a Android, a la interfaz y a los README, y `npm test` falla si alguno no coincide.

## Guías vigentes

| Documento | Tema |
| --- | --- |
| [suite-storage.md](suite-storage.md) | Almacenamiento local de Ventas en IndexedDB |
| [device-navigation.md](device-navigation.md) | Navegación de dispositivos en la app |
| [mixed-payments.md](mixed-payments.md) | Abono y saldo a tasa cero |
| [firestore-warranty-duration.md](firestore-warranty-duration.md) | Plazos de garantía editables en Firebase |
| [github-updates.md](github-updates.md) | Publicación de actualizaciones mediante GitHub Releases |
| [split-android-migration.md](split-android-migration.md) | Split en la app Android: pausa, bloqueo de venta y plan de migración con criterios de aceptación |
| [release-gate.md](release-gate.md) | Gate de release: actualización desde APKs publicados, pruebas instrumentadas y suites con datos privados |
| [catalog-administration.md](catalog-administration.md) | Administración de precios e imágenes de la web |
| [public-catalog.md](public-catalog.md) | Catálogo público |
| [custom-domain.md](custom-domain.md) | Dominio lunivosv.com |
| [google-search-console.md](google-search-console.md) | Indexación en Google |

Las instrucciones para publicar reglas de Firestore y la lista de suites de prueba están en el [README principal](../README.md).

## Entregas recientes

| Documento | Entrega |
| --- | --- |
| [release-audit-1.7.34.md](release-audit-1.7.34.md) | 1.7.34 · Migración y recuperación de ventas (vigente) |
| [candidate-1.7.34-checklist.md](candidate-1.7.34-checklist.md) | Lista de prueba física del candidato 1.7.34-rc.1 |
| [release-audit-1.7.34-rc.1.md](release-audit-1.7.34-rc.1.md) | Candidato 1.7.34-rc.1 |
| [release-audit-1.7.33.md](release-audit-1.7.33.md) | 1.7.33 · Precios compartidos entre app y web |
| [release-audit-1.7.32.md](release-audit-1.7.32.md) | 1.7.32 · Garantía centrada al ajustar a una página |

## Documentos históricos

Describen entregas anteriores a 1.7.30 tal como se validaron en su momento. No reflejan el estado actual: comandos, reglas, proveedores y conteos de pruebas pueden haber cambiado. Cada uno lleva un aviso al inicio.

- Revisiones de entrega: [1.7.17](release-audit-1.7.17.md), [1.7.16](release-audit-1.7.16.md), [1.7.15](release-audit-1.7.15.md), [1.7.14](release-audit-1.7.14.md), [1.7.13](release-audit-1.7.13.md), [1.7.12](release-audit-1.7.12.md), [1.7.11](release-audit-1.7.11.md), [1.7.10](release-audit-1.7.10.md), [1.7.9](release-audit-1.7.9.md), [1.7.8](release-audit-1.7.8.md), [1.7.7](release-audit-1.7.7.md), [1.7.6](release-audit-1.7.6.md), [1.7.5](release-audit-1.7.5.md), [1.7.4](release-audit-1.7.4.md), [1.7.3](release-audit-1.7.3.md), [1.7.2](release-audit-1.7.2.md), [1.7.1](release-audit-1.7.1.md), [1.7.0](release-audit-1.7.0.md), [1.6.5](release-audit-1.6.5.md), [1.6.4](release-audit-1.6.4.md), [1.6.3](release-audit-1.6.3.md), [1.6.2](release-audit-1.6.2.md), [1.6.1](release-audit-1.6.1.md), [1.6.0](release-audit-1.6.0.md), [1.5.9](release-audit-1.5.9.md).
- Validaciones de las vistas previas 1.5: [1.5.8](validation-1.5.8.md), [1.5.7](validation-1.5.7.md), [1.5.6](validation-1.5.6.md), [1.5.5](validation-1.5.5.md), [1.5.4](validation-1.5.4.md), [1.5.3](validation-1.5.3.md), [1.5.2](validation-1.5.2.md), [1.5.1](validation-1.5.1.md), [1.5.0](validation-1.5.0.md).

## Cómo redactar una nueva auditoría

- Indica solo comprobaciones que se ejecutaron, con el comando y su resultado. Si algo no se ejecutó (prueba física, emulador, Android), dilo.
- **Lint:** no escribas «lint sin errores» salvo que `npm run lint` exista y haya pasado en la integración continua (`.github/workflows/ci.yml`) para ese commit. Para Android, nombra la herramienta (`./gradlew :app:lintRelease`) y no la presentes como lint de JavaScript.
- Cita la versión de `package.json` y enlaza el commit o la ejecución de CI.
- Los documentos de entregas anteriores llevan una nota de alcance cuando mencionan lint: se refieren a Android Lint, no a JavaScript.

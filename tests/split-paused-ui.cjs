// Split retiró la API que lee el lector nativo de Android. Mientras no se migre,
// la app no debe pedir Split al puente nativo (ni automática ni manualmente),
// debe conservar la última lista guardada y debe decirlo de forma visible.
// Samuel sigue actualizándose como siempre.
const { chromium } = require('playwright');
const a = require('node:assert/strict');
const core = require('../feeds-core.js');

const split = {
  actualizado: '2026-11-04T12:00:00Z',
  moneda: 'USD',
  total: 2,
  items: [
    {
      id: 's1',
      origen: 'SPLIT',
      modelo: 'IPHONE 13 NORMAL 128GB',
      detalle: '128GB · Seminuevo',
      color: 'Rojo',
      precio: 345,
    },
    { id: 'j1', origen: 'JAVIER', modelo: 'iPhone 13 · 128GB', detalle: '128GB', color: 'Azul', precio: 360 },
  ],
};
// Same Samuel API fixture as tests/feeds-ui.cjs.
const samuel = {
  c: JSON.stringify({
    columnas: ['Modelo', 'Color', 'Capacidad', 'Batería', 'Categoría', 'Precio Venta', 'Observaciones'],
    filas: [
      ['iPhone 13', 'Negro', '128GB', '100%', 'A+', '$350.00', ''],
      ['iPhone 13', 'Negro', '128GB', '100%', 'A+', '$350.00', ''],
    ],
    proximos: [['iPhone 15', 'Azul', '256GB', '100%', 'A', '$500.00', '']],
    ahora: Date.now(),
    leido: Date.now(),
  }),
};
const PAUSED = /Actualización de Split en pausa: Split cambió su sistema de revendedores/;

(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--no-sandbox'],
  });
  try {
    const p = await b.newPage({ viewport: { width: 412, height: 915 } }),
      errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await require('./profile-fixture.cjs').installProfile(p);
    await p.addInitScript(
      ({ samuel, split }) => {
        // A phone that already saved its Split key: before the pause it refreshed Split on its own.
        window.feedMock = { requests: [], configured: true };
        window.LunivoInventoryAndroid = {
          postMessage(raw) {
            const r = JSON.parse(raw);
            feedMock.requests.push({ type: r.type, provider: r.provider });
            const result = { id: r.id, scope: r.scope, ok: true };
            if (r.type === 'state') result.configured = feedMock.configured;
            if (r.type === 'refresh') result.body = JSON.stringify(r.provider === 'samuel' ? samuel : split);
            setTimeout(() => this.onmessage({ data: JSON.stringify(result) }), 0);
          },
        };
      },
      { samuel, split }
    );
    const snapshot = {
      version: 1,
      checkedAt: '2026-11-04T12:00:00Z',
      providers: { samuel: core.samuelApi(samuel.c), split: core.split(split) },
    };
    await p.route('**/assets/provider-bootstrap.json', (r) => r.fulfill({ json: snapshot }));
    await p.goto('http://127.0.0.1:8000/#ventas/proveedores');
    if (await p.locator('#launch-intro').isVisible()) await p.locator('#launch-skip').click();
    await p.locator('#launch-intro').waitFor({ state: 'hidden' });

    const read = () => p.evaluate(() => JSON.parse(LunivoSuiteStore.peek('lunivo-suite-preview-v1:local')));
    const splitRefreshes = () =>
      p.evaluate(
        () => feedMock.requests.filter((r) => r.type === 'refresh' && r.provider === 'split').length
      );
    const samuelRefreshes = () =>
      p.evaluate(
        () => feedMock.requests.filter((r) => r.type === 'refresh' && r.provider === 'samuel').length
      );

    // The included copy (older than ten minutes) loads, and the automatic refresh skips Split.
    await p.waitForFunction(() => {
      const d = JSON.parse(LunivoSuiteStore.peek('lunivo-suite-preview-v1:local') || 'null');
      return d?.providerFeeds?.split && d?.providerFeeds?.samuel;
    });
    await p.waitForFunction(() =>
      feedMock.requests.some((r) => r.type === 'refresh' && r.provider === 'samuel')
    );
    await p.waitForFunction(() => !document.querySelector('#provider-refresh').disabled);
    a.equal(await splitRefreshes(), 0, 'automatic refresh must not ask Split');
    const kept = (await read()).offers.filter((o) => o.feedProvider === 'split');
    a.equal(kept.length, 2, 'the saved Split list stays available');
    a.match(await p.locator('#feed-status').textContent(), PAUSED);

    // Manual refresh: Samuel updates, Split is not requested and the screen says why.
    const samuelBefore = await samuelRefreshes();
    await p.locator('#provider-refresh').click();
    await p.waitForFunction(
      (n) => feedMock.requests.filter((r) => r.type === 'refresh' && r.provider === 'samuel').length > n,
      samuelBefore
    );
    await p.waitForFunction(() => !document.querySelector('#provider-refresh').disabled);
    a.equal(await splitRefreshes(), 0, 'manual refresh must not ask Split');
    await p.locator('#inventory-sync-status').waitFor();
    a.match(
      await p.locator('#inventory-sync-status').textContent(),
      /No se actualizó Split\. Se conserva la lista\./
    );
    a.equal(await p.locator('#inventory-sync-status').isVisible(), true);
    a.match(await p.locator('#feed-status').textContent(), PAUSED);
    a.deepEqual(
      (await read()).offers.filter((o) => o.feedProvider === 'split'),
      kept
    );
    a.equal(await p.locator('#offers-list .suite-offer').count(), 3, 'Split and Samuel devices stay listed');

    // Settings explains the pause where the Split key is managed, without offering "Conectar Split".
    await p.locator('#suite-settings').click();
    await p.locator('#feed-settings').waitFor();
    await p.locator('#feed-key-status').waitFor();
    a.match(await p.locator('#feed-key-status').textContent(), PAUSED);
    a.equal(await p.locator('#feed-key-status').isVisible(), true);
    a.equal(await p.locator('#feed-status a[href="#ajustes"]').count(), 0);
    a.equal(await splitRefreshes(), 0);
    await p.screenshot({
      path: require('./artifacts.cjs').path('lunivo-split-pausado-ajustes.png'),
      fullPage: true,
    });
    a.deepEqual(errors, []);
    console.log(
      'PASS Split en pausa: sin consultas automáticas ni manuales, lista guardada intacta, aviso visible; Samuel sigue actualizándose'
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

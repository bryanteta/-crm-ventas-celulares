// Update from a published APK to the current web assets, in the same origin, the
// way the WebView keeps its storage when Android installs a new APK over the old one.
// The old assets come from the APKs of the lunivo-updates branch, extracted by
// scripts/extract-upgrade-apks.cjs (checked against the sha256 of lunivo-update.json).
// A sale is confirmed in the old version; after the update the current app must
// show it, keep its data and let it be opened, with no script errors.
//
//   git fetch origin lunivo-updates && node scripts/extract-upgrade-apks.cjs
//   npm run test:ui-all -- upgrade-apk-ui
const { chromium } = require('playwright');
const a = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(
  process.env.LUNIVO_UPGRADE_APK_DIR || path.join(os.tmpdir(), 'lunivo-upgrade-apks')
);
const versions = fs.existsSync(root)
  ? fs.readdirSync(root).filter((v) => fs.existsSync(path.join(root, v, 'index.html')))
  : [];
if (!versions.length) {
  console.error(`No hay assets de APK en ${root}. Ejecuta scripts/extract-upgrade-apks.cjs.`);
  process.exit(1);
}
const preview = 'lunivo-suite-preview-v1:local';

(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--no-sandbox'],
  });
  try {
    for (const version of versions) {
      const dir = path.join(root, version);
      const context = await b.newContext({
        viewport: { width: 412, height: 915 },
        timezoneId: 'America/El_Salvador',
      });
      const p = await context.newPage(),
        errors = [];
      p.on('pageerror', (e) => errors.push(`${version}: ${e.message}`));
      await require('./profile-fixture.cjs').installProfile(p);
      // Old assets answer from the APK; anything the APK does not ship is a 404, as in the WebView.
      await context.route('http://127.0.0.1:8000/**', async (route) => {
        const uri = new URL(route.request().url());
        const file = path.resolve(
          dir,
          uri.pathname === '/' ? 'index.html' : decodeURIComponent(uri.pathname.slice(1))
        );
        if (file.startsWith(dir + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile())
          await route.fulfill({ path: file });
        else await route.fulfill({ status: 404, body: '' });
      });
      const skipIntro = async () => {
        if (await p.locator('#launch-intro').isVisible()) await p.locator('#launch-skip').click();
        await p.locator('#launch-intro').waitFor({ state: 'hidden' });
      };

      await p.goto('http://127.0.0.1:8000/#ventas/nueva');
      await skipIntro();
      await p.locator('#sale-form').waitFor();
      const client = `Cliente ${version} ñ`;
      if (await p.locator('#sale-origin').count()) await p.locator('#sale-origin').selectOption('manual');
      for (const [k, v] of Object.entries({ client, model: `Galaxy A55 ${version}`, price: '250' }))
        await p.locator(`#sale-form [name=${k}]`).fill(v);
      await p.locator('#sale-confirm').click();
      await p.locator('#sale-detail').waitFor();
      const before = await p.evaluate(
        (key) =>
          JSON.parse(
            (window.LunivoSuiteStore ? LunivoSuiteStore.peek(key) : localStorage.getItem(key)) || 'null'
          ),
        preview
      );
      const sale = before.sales.find((s) => s.client === client);
      a.ok(sale, `${version}: the old version saved the sale`);

      // Update: the same origin now serves the current assets.
      await context.unrouteAll({ behavior: 'wait' });
      await p.evaluate(() => (location.hash = '#ventas'));
      await p.reload();
      await skipIntro();
      await p
        .waitForFunction(
          () => window.LunivoSuiteStore && document.documentElement.dataset.suiteStorage === 'ready',
          null,
          {
            timeout: 15000,
          }
        )
        .catch(async (e) => {
          throw Error(
            `${version}: storage ${await p.evaluate(() => document.documentElement.dataset.suiteStorage)} · errores ${JSON.stringify(errors)} · ${e.message}`
          );
        });
      const after = await p.evaluate((key) => JSON.parse(LunivoSuiteStore.peek(key) || 'null'), preview);
      const kept = after.sales.find((s) => s.id === sale.id);
      a.ok(kept, `${version}: the sale survives the update`);
      for (const key of ['id', 'client', 'model', 'price', 'status', 'date', 'createdBy', 'createdAt'])
        a.deepEqual(kept[key], sale[key], `${version}: ${key} kept`);
      a.equal(after.sales.length, before.sales.length, `${version}: no sale lost or duplicated`);

      await p.evaluate(() => (location.hash = '#ventas/historial'));
      const row = p.getByText(client).locator('visible=true').first();
      await row.waitFor();
      await p.screenshot({
        path: require('./artifacts.cjs').path(`lunivo-actualizacion-${version}.png`),
        fullPage: true,
      });
      a.deepEqual(errors, []);
      console.log(
        `PASS actualización ${version} → actual: venta confirmada en ${version} visible y con los mismos datos`
      );
      await context.close();
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

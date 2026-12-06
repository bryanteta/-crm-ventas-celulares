// package.json is the only source of the version; everything that shows or
// packages it must match. Fix a failure with `npm run version:sync`.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read, version } = require('../scripts/sync-version.cjs');

test('package.json version is a release number', () => {
  assert.match(version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/);
});

for (const target of read()) {
  test(`${target.file} shows the package.json version`, () => {
    assert.equal(target.found, version, `Ejecuta npm run version:sync (${target.file})`);
  });
}

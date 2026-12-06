// The Android business engine (BusinessEngine.java) validates shared sales with
// its own copies of business values. business-config.js is the source; this test
// fails when the Java copy drifts, so both change together.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const config = require('../business-config.js');

const JAVA = path.join(__dirname, '..', 'android/app/src/main/java/com/crmcelulares/app/BusinessEngine.java');
const source = fs.readFileSync(JAVA, 'utf8');
const { LIMITS } = config;

function only(pattern, label) {
  const found = [...source.matchAll(pattern)];
  assert.equal(found.length, 1, `BusinessEngine.java debe tener exactamente una ${label}`);
  return Number(found[0][1]);
}

test('Java commission equals SALE_COMMISSION_CENTS', () => {
  const commission = only(/long commission=[^;]*\?(\d+):0;/g, 'comisión');
  assert.equal(commission, config.SALE_COMMISSION_CENTS);
});

test('Java sale quantity range equals LIMITS.saleQuantity', () => {
  const found = source.match(/integer\(r,"quantity",(\d+),(\d+)\)/);
  assert(found, 'falta la validación de cantidad en BusinessEngine.java');
  assert.deepEqual([Number(found[1]), Number(found[2])], [LIMITS.saleQuantity.min, LIMITS.saleQuantity.max]);
});

test('Java sale text lengths equal LIMITS.saleTextLength', () => {
  for (const [field, max] of Object.entries(LIMITS.saleTextLength)) {
    const found = source.match(new RegExp(`text\\(r,"${field}",(\\d+),`));
    assert(found, `falta la validación de ${field} en BusinessEngine.java`);
    assert.equal(Number(found[1]), max, field);
  }
});

test('Java accessory count equals LIMITS.accessoriesPerSale', () => {
  const found = source.match(/require\(items\.length\(\)<=(\d+),"Revisa los accesorios\."\)/);
  assert(found, 'falta el límite de accesorios en BusinessEngine.java');
  assert.equal(Number(found[1]), LIMITS.accessoriesPerSale);
});

test('the suggested-price markup exists only in JavaScript', () => {
  // Java never suggests prices; if it starts to, it must read the same value.
  assert.doesNotMatch(source, new RegExp(`\\b${config.DEFAULT_MARKUP_CENTS}\\b`));
});

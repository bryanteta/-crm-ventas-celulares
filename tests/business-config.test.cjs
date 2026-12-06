// The business values live in business-config.js. These tests pin them, so a
// change there is a visible, reviewed decision, and check that sales-core.js and
// receipt-core.js really enforce them at the boundary.
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../business-config.js');
const sales = require('../sales-core.js');
const receipt = require('../receipt-core.js');

const { LIMITS } = config;

test('business values are the agreed amounts and limits', () => {
  assert.equal(config.DEFAULT_MARKUP_CENTS, 8000);
  assert.equal(config.SALE_COMMISSION_CENTS, 1500);
  assert.deepEqual(JSON.parse(JSON.stringify(LIMITS)), {
    saleQuantity: { min: 1, max: 1000 },
    accessoriesPerSale: 30,
    accessoryNameLength: 150,
    advanceBankLength: 80,
    saleTextLength: { client: 100, model: 2000, notes: 1000, supplier: 100 },
    phoneLength: { min: 7, max: 30 },
    zeroRateMonths: { min: 1, max: 60 },
    warrantyMonths: { min: 1, max: 36, default: 3 },
    receiptNumberLength: 50,
    serialLength: 100,
    giftsPerReceipt: 10,
    giftNameLength: 150,
    receiptFileClientLength: 60,
    receiptFileModelLength: 80,
  });
});

test('the configuration cannot be changed at run time', () => {
  for (const value of [config, LIMITS, LIMITS.saleQuantity, LIMITS.saleTextLength, LIMITS.warrantyMonths])
    assert(Object.isFrozen(value));
  assert.throws(() => {
    'use strict';
    LIMITS.saleQuantity.max = 5;
  }, TypeError);
});

test('sales-core uses the markup and commission from the configuration', () => {
  assert.equal(sales.DEFAULT_MARKUP, config.DEFAULT_MARKUP_CENTS);
  assert.equal(sales.suggestedPrice(10000), 10000 + config.DEFAULT_MARKUP_CENTS);
  const base = { price: 20000, cost: 10000, expenses: 0, quantity: 1 };
  assert.equal(sales.totals(base).commission, config.SALE_COMMISSION_CENTS);
  assert.equal(sales.totals({ ...base, commissionEnabled: false }).commission, 0);
  assert.equal(sales.totals({ ...base, status: 'Borrador' }).commission, 0);
});

test('sale quantity accepts the limits and rejects one past them', () => {
  const base = { price: 1, cost: 1, expenses: 0 };
  assert.doesNotThrow(() => sales.totals({ ...base, quantity: LIMITS.saleQuantity.min }));
  assert.doesNotThrow(() => sales.totals({ ...base, quantity: LIMITS.saleQuantity.max }));
  for (const quantity of [LIMITS.saleQuantity.min - 1, LIMITS.saleQuantity.max + 1])
    assert.throws(() => sales.totals({ ...base, quantity }), {
      message: 'La cantidad debe estar entre 1 y 1,000.',
    });
});

test('accessory count and name length follow the configuration', () => {
  const item = (i, name = 'Funda') => ({ id: 'a' + i, name, catalogId: '', price: 100 });
  const many = (n) => Array.from({ length: n }, (_, i) => item(i));
  assert.equal(sales.accessoryTotal(many(LIMITS.accessoriesPerSale)), 100 * LIMITS.accessoriesPerSale);
  assert.throws(() => sales.accessoryTotal(many(LIMITS.accessoriesPerSale + 1)));
  assert.doesNotThrow(() => sales.accessoryTotal([item(0, 'x'.repeat(LIMITS.accessoryNameLength))]));
  assert.throws(() => sales.accessoryTotal([item(0, 'x'.repeat(LIMITS.accessoryNameLength + 1))]));
});

test('advance bank name length follows the configuration', () => {
  const parts = (advanceBank) =>
    sales.paymentParts(
      { paymentMethod: 'Tasa cero', paymentAdvance: 1000, advanceMethod: 'Transferencia', advanceBank },
      5000
    );
  assert.deepEqual(parts('b'.repeat(LIMITS.advanceBankLength)), { advance: 1000, balance: 4000 });
  assert.throws(() => parts('b'.repeat(LIMITS.advanceBankLength + 1)), /banco de la transferencia/);
});

test('the phone pattern allows the configured length only', () => {
  const { min, max } = LIMITS.phoneLength;
  assert(sales.PHONE_PATTERN.test('7'.repeat(min)));
  assert(sales.PHONE_PATTERN.test('7'.repeat(max)));
  assert(!sales.PHONE_PATTERN.test('7'.repeat(min - 1)));
  assert(!sales.PHONE_PATTERN.test('7'.repeat(max + 1)));
  assert(sales.PHONE_PATTERN.test('+503 (7624) 19-30'));
  assert(!sales.PHONE_PATTERN.test('7624 1930 ext'));
});

// Same shape as the confirmed sale used by tests/receipt-core.test.cjs.
function confirmedSale() {
  const amounts = sales.totals({ price: 74000, cost: 60000, expenses: 0, quantity: 1 });
  return {
    id: 's1',
    date: '2026-10-24',
    client: 'Cliente de ejemplo',
    model: 'iPhone 14 Pro Max',
    quantity: 1,
    price: 74000,
    cost: 60000,
    expenses: 0,
    accessories: 0,
    accessoryCost: 0,
    status: 'Confirmada',
    ...amounts,
    receipt: {
      version: 1,
      number: '1001',
      deliveryDate: '2026-10-24',
      brand: 'Apple',
      capacity: '128 GB',
      color: 'Morado',
      condition: 'Seminuevo',
      battery: '90%',
      physical: 'Sin daños visibles',
      serials: [],
      paymentMethod: 'Tasa cero',
      bank: 'Promerica',
      months: 12,
      phone: '',
      warrantyMonths: 3,
      terms: receipt.TERMS,
      gifts: [],
      channel: 'Tienda',
    },
  };
}

test('receipt warranty months use the configured default and range', () => {
  const months = LIMITS.warrantyMonths;
  assert.equal(receipt.duration(), months.default);
  assert.equal(receipt.expires('2026-10-24'), receipt.expires('2026-10-24', months.default));
  assert.equal(receipt.duration(months.min), months.min);
  assert.equal(receipt.duration(months.max), months.max);
  for (const value of [months.min - 1, months.max + 1])
    assert.throws(() => receipt.duration(value), {
      message: 'Indica un plazo de garantía entre 1 y 36 meses.',
    });
});

test('receipt validation enforces the configured limits with the same messages', () => {
  const sale = confirmedSale();
  const check = (patch) => receipt.validate({ ...sale.receipt, ...patch }, sale);
  assert.equal(check({}), true);
  assert.equal(check({ months: LIMITS.zeroRateMonths.max }), true);
  assert.throws(() => check({ months: LIMITS.zeroRateMonths.max + 1 }), {
    message: 'Indica los meses de tasa cero, entre 1 y 60.',
  });
  assert.equal(check({ phone: '7'.repeat(LIMITS.phoneLength.max) }), true);
  assert.throws(() => check({ phone: '7'.repeat(LIMITS.phoneLength.max + 1) }), {
    message: 'Revisa el número de contacto: usa entre 7 y 30 caracteres de teléfono.',
  });
  assert.equal(check({ number: 'N'.repeat(LIMITS.receiptNumberLength) }), true);
  assert.throws(
    () => check({ number: 'N'.repeat(LIMITS.receiptNumberLength + 1) }),
    /número del comprobante/
  );
  assert.equal(check({ serials: ['S'.repeat(LIMITS.serialLength)] }), true);
  assert.throws(() => check({ serials: ['S'.repeat(LIMITS.serialLength + 1)] }), /IMEI\/serial/);
  const gift = (name = 'Vidrio') => ({ name, reference: 0 });
  assert.equal(check({ gifts: Array.from({ length: LIMITS.giftsPerReceipt }, () => gift()) }), true);
  assert.throws(
    () => check({ gifts: Array.from({ length: LIMITS.giftsPerReceipt + 1 }, () => gift()) }),
    /cortesías/
  );
  assert.equal(check({ gifts: [gift('g'.repeat(LIMITS.giftNameLength))] }), true);
  assert.throws(() => check({ gifts: [gift('g'.repeat(LIMITS.giftNameLength + 1))] }), /cortesías/);
});

test('receipt file names keep the configured client and model lengths', () => {
  const name = receipt.fileName({ client: 'c'.repeat(200), model: 'm'.repeat(200) });
  assert.equal(
    name,
    'Lunivo - ' +
      'c'.repeat(LIMITS.receiptFileClientLength) +
      ' - ' +
      'm'.repeat(LIMITS.receiptFileModelLength)
  );
});

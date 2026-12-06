// Business values shared by sales-core.js and receipt-core.js. Amounts are in
// cents. Changing a value here changes what the app accepts, charges or prints,
// so treat every edit as a business change and update tests/business-config.test.cjs.
//
// The Android Java engine (android/app/src/main/java/com/crmcelulares/app/BusinessEngine.java)
// keeps its own copies of the commission and of the sale limits;
// tests/business-engine-config.test.cjs fails when they differ from this file.
(function (root, factory) {
  const config = factory();
  if (typeof module === 'object' && module.exports) module.exports = config;
  else root.LunivoBusinessConfig = config;
})(typeof window === 'object' ? window : globalThis, () => {
  'use strict';
  function freeze(value) {
    if (value && typeof value === 'object') {
      for (const key of Object.keys(value)) freeze(value[key]);
      Object.freeze(value);
    }
    return value;
  }
  return freeze({
    // Suggested sale price = purchase cost + this markup ($80.00).
    DEFAULT_MARKUP_CENTS: 8000,
    // Seller commission on each confirmed sale when commissions are on ($15.00).
    SALE_COMMISSION_CENTS: 1500,
    LIMITS: {
      // Units in one sale.
      saleQuantity: { min: 1, max: 1000 },
      // Accessories attached to one sale and length of each name.
      accessoriesPerSale: 30,
      accessoryNameLength: 150,
      // Bank name of the transfer used for an advance payment.
      advanceBankLength: 80,
      // Maximum length of the editable text fields of a sale.
      saleTextLength: { client: 100, model: 2000, notes: 1000, supplier: 100 },
      // Characters allowed in a contact phone number.
      phoneLength: { min: 7, max: 30 },
      // Months of a zero-rate (tasa cero) card plan.
      zeroRateMonths: { min: 1, max: 60 },
      // Warranty months printed on the receipt and the default when none is set.
      warrantyMonths: { min: 1, max: 36, default: 3 },
      // Receipt number and IMEI/serial lengths.
      receiptNumberLength: 50,
      serialLength: 100,
      // Courtesy gifts on one receipt and length of each name.
      giftsPerReceipt: 10,
      giftNameLength: 150,
      // Characters of client and model kept in the receipt file name.
      receiptFileClientLength: 60,
      receiptFileModelLength: 80,
    },
  });
});

(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const core = factory(
    node ? require('./sales-core') : root.LunivoSalesCore,
    node ? require('./business-config.js') : root.LunivoBusinessConfig
  );
  if (typeof module === 'object' && module.exports) module.exports = core;
  else root.LunivoReceipt = core;
})(typeof window === 'object' ? window : globalThis, (sales, config) => {
  'use strict';
  const LIMITS = config.LIMITS;
  const TERMS = [
    'LUNIVO otorga 3 meses calendario de garantía sobre el dispositivo, contados desde la fecha de venta. Aplica únicamente por desperfectos de fábrica o fallas de funcionamiento no atribuibles al uso, manejo o intervención del cliente o de terceros.',
    'No cubre golpes, caídas, humedad o inmersión, reparación por terceros, alteraciones de software fuera de parámetros de fábrica, bloqueo por cuentas personales, desgaste normal por uso, daños causados por accesorios externos ni daños físicos posteriores a la entrega.',
    'Para hacer válida la garantía, el cliente debe presentar este comprobante y el dispositivo debe corresponder al equipo entregado. Si se registró un IMEI/Serial, deberá coincidir con el indicado en este comprobante. LUNIVO no acepta devoluciones después de entregado; las solicitudes se atenderán conforme a estas condiciones.',
  ];
  const COMPANY = {
    name: 'LUNIVO',
    phone: '+503 7624 1930',
    facebook: '@lunivo',
    instagram: '@lunivosv',
    tiktok: '@lunivosv',
  };
  const esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  function date(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error('Revisa la fecha de entrega.');
    const d = new Date(value + 'T12:00:00Z');
    if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== value)
      throw Error('Fecha de entrega inválida.');
    return d;
  }
  function duration(value = LIMITS.warrantyMonths.default) {
    const { min, max } = LIMITS.warrantyMonths;
    if (!Number.isInteger(value) || value < min || value > max)
      invalid('warrantyMonths', `Indica un plazo de garantía entre ${min} y ${max} meses.`);
    return value;
  }
  function warrantyLabel(months) {
    return duration(months) + ' ' + (months === 1 ? 'MES' : 'MESES') + ' CALENDARIO';
  }
  function termsFor(r) {
    const months = duration(r.warrantyMonths);
    return r.terms.map((t) =>
      t.replace(
        /^(LUNIVO otorga )\d+ mes(?:es)? calendario de garantía/i,
        (_, prefix) => prefix + months + ' ' + (months === 1 ? 'mes' : 'meses') + ' calendario de garantía'
      )
    );
  }
  function expires(value, months = 3) {
    const d = date(value),
      month = d.getUTCMonth() + duration(months),
      y = d.getUTCFullYear() + Math.floor(month / 12),
      m = month % 12,
      last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(d.getUTCDate(), last)).padStart(2, '0')}`;
  }
  const dateText = (v) => {
    date(v);
    return v.slice(8, 10) + '/' + v.slice(5, 7) + '/' + v.slice(0, 4);
  };
  const money = (n) => new Intl.NumberFormat('es-SV', { style: 'currency', currency: 'USD' }).format(n / 100);
  function serials(v) {
    return String(v || '')
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const BANKS = [
    { name: 'Banco Agrícola', aliases: ['Agrícola', 'Banco Agricola'], months: [3, 6, 9, 12] },
    { name: 'Banco BAC Credomatic', aliases: ['BAC', 'BAC Credomatic'], months: [3, 6, 9, 12] },
    { name: 'Banco Promerica', aliases: ['Promerica'], months: [3, 6, 9, 12, 18, 24] },
    { name: 'Banco Davivienda', aliases: ['Davivienda'], months: [3, 6, 9, 12, 18, 24] },
    {
      name: 'Banco Cuscatlán',
      aliases: ['Cuscatlán', 'Cuscatlan', 'Banco Cuscatlan'],
      months: [3, 6, 9, 12, 18, 24, 36],
    },
  ];
  function bankInfo(value) {
    return BANKS.find((b) =>
      [b.name, ...b.aliases].some(
        (n) =>
          n
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase() ===
          String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
      )
    );
  }
  function fileName(sale) {
    const clean = (v, max, fallback) =>
      String(v || '')
        .normalize('NFC')
        .replace(/[^\p{L}\p{N}\p{M} ()-]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
        .trim() || fallback;
    return (
      'Lunivo - ' +
      clean(sale.client, LIMITS.receiptFileClientLength, 'Cliente') +
      ' - ' +
      clean(sale.model, LIMITS.receiptFileModelLength, 'Dispositivo')
    );
  }
  function number(sale) {
    return sale.saleNumber || sale.receipt?.number || '';
  }
  function allocate(data, sale) {
    if (sale.saleNumber) return;
    const month = sale.date.slice(0, 7);
    date(sale.date);
    if (data.receiptCounters === undefined) data.receiptCounters = {};
    if (
      !data.receiptCounters ||
      typeof data.receiptCounters !== 'object' ||
      Array.isArray(data.receiptCounters)
    )
      throw Error('No se pudo leer el correlativo del mes.');
    const assigned = data.sales
      .filter((s) => s.date.slice(0, 7) === month && Number.isInteger(s.saleSequence))
      .map((s) => s.saleSequence);
    const last = Math.max(0, data.receiptCounters[month] || 0, ...assigned);
    if (!Number.isSafeInteger(last) || last < 0 || last >= Number.MAX_SAFE_INTEGER)
      throw Error('Correlativo inválido.');
    sale.saleSequence = last + 1;
    sale.saleMonth = month;
    sale.saleNumber = month.slice(5, 7) + String(sale.saleSequence).padStart(2, '0');
    data.receiptCounters[month] = sale.saleSequence;
  }
  function invalid(field, message, fields) {
    throw Object.assign(new Error(message), { field, fields: fields || [field] });
  }
  function validate(r, sale) {
    try {
      sales.paymentParts(r, sale.revenue);
    } catch (e) {
      invalid('paymentAdvance', e.message);
    }
    if (!r || r.version !== 1 || !r.number || r.number.length > LIMITS.receiptNumberLength)
      throw Error('Revisa el número del comprobante.');
    try {
      date(r.deliveryDate);
    } catch (e) {
      invalid('deliveryDate', e.message);
    }
    const labels = {
      brand: 'Marca',
      capacity: 'Capacidad',
      color: 'Color',
      condition: 'Estado comercial',
      battery: 'Batería',
      physical: 'Estado físico',
    };
    const missing = Object.keys(labels).filter((key) => typeof r[key] !== 'string' || !r[key].trim());
    if (missing.length)
      invalid(missing[0], 'Falta completar: ' + missing.map((key) => labels[key]).join(', ') + '.', missing);
    if (
      !Array.isArray(r.serials) ||
      r.serials.length > sale.quantity ||
      r.serials.some((s) => typeof s !== 'string' || !s.trim() || s.length > LIMITS.serialLength)
    )
      invalid('serials', 'Registra como máximo un IMEI/serial por unidad; también puedes dejarlo vacío.');
    if (new Set(r.serials.map((s) => s.replace(/\s/g, '').toUpperCase())).size !== r.serials.length)
      invalid('serials', 'No repitas el mismo IMEI/serial.');
    if (!['Efectivo', 'Transferencia', 'Tasa cero', 'Tarjeta', 'Otro'].includes(r.paymentMethod))
      invalid('paymentMethod', 'Selecciona el método de pago.');
    if (r.paymentMethod === 'Tasa cero' && !r.bank) invalid('bank', 'Falta el banco para la tasa cero.');
    const months = LIMITS.zeroRateMonths,
      phone = LIMITS.phoneLength;
    if (
      r.paymentMethod === 'Tasa cero' &&
      (!Number.isInteger(r.months) || r.months < months.min || r.months > months.max)
    )
      invalid('months', `Indica los meses de tasa cero, entre ${months.min} y ${months.max}.`);
    if (r.phone && !sales.PHONE_PATTERN.test(r.phone))
      invalid(
        'phone',
        `Revisa el número de contacto: usa entre ${phone.min} y ${phone.max} caracteres de teléfono.`
      );
    duration(r.warrantyMonths);
    if (!Array.isArray(r.terms) || r.terms.length !== 3)
      throw Error('No se pudieron leer las condiciones de garantía.');
    if (
      !Array.isArray(r.gifts) ||
      r.gifts.length > LIMITS.giftsPerReceipt ||
      r.gifts.some(
        (g) =>
          !g ||
          typeof g.name !== 'string' ||
          !g.name.trim() ||
          g.name.length > LIMITS.giftNameLength ||
          !Number.isSafeInteger(g.reference) ||
          g.reference < 0
      )
    )
      throw Error('Revisa las cortesías y sus valores de referencia.');
    return true;
  }
  function paymentLines(r, sale) {
    const parts = sales.paymentParts(r, sale.revenue);
    return parts.advance > 0
      ? [
          {
            method: r.advanceMethod,
            amount: money(parts.advance),
            bank: r.advanceMethod === 'Transferencia' ? r.advanceBank || 'No registrado' : '—',
            terms: '—',
          },
          { method: 'Tasa cero', amount: money(parts.balance), bank: r.bank, terms: r.months + ' cuotas' },
        ]
      : [];
  }
  function payment(r, sale) {
    const parts = sale ? sales.paymentParts(r, sale.revenue) : null;
    if (parts?.advance > 0)
      return (
        money(parts.advance) +
        (r.advanceMethod === 'Efectivo'
          ? ' en efectivo'
          : ' por transferencia' + (r.advanceBank ? ' · ' + r.advanceBank : '')) +
        '\n' +
        money(parts.balance) +
        ' a tasa cero\n' +
        [r.bank, r.months + ' cuotas'].filter(Boolean).join(' · ')
      );
    return (
      r.paymentMethod +
      (r.bank ? ' · ' + r.bank : '') +
      (r.paymentMethod === 'Tasa cero' ? ' · ' + r.months + ' meses' : '')
    );
  }
  function accessoryRows(sale) {
    if (Array.isArray(sale.accessoryItems))
      return sale.accessoryItems.map((item) => ({
        concept: item.name,
        quantity: '1',
        amount: money(item.price),
        application:
          item.catalogId === 'shipping' ? 'Envío' : item.price === 0 ? 'Cortesía LUNIVO' : 'Accesorio',
        ...(item.price === 0 && item.catalogId !== 'shipping'
          ? {
              reference: money(
                sale.receipt.gifts.find((g) => accessoryKey(g) === accessoryKey(item))?.reference || 0
              ),
            }
          : {}),
      }));
    return sale.accessories
      ? [
          {
            concept: 'Accesorios cobrados (registro anterior)',
            quantity: '1',
            amount: money(sale.accessories),
            application: 'Accesorios',
          },
        ]
      : [];
  }
  function accessoryKey(item) {
    const aliases = {
      charger: 'Cargador completo',
      protector: 'Protector de pantalla',
      case: 'Case',
      box: 'Caja genérica',
    };
    return String(aliases[item.catalogId] || item.name || '')
      .split(' · ')[0]
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  }
  function giftsFor(sale) {
    const keys = new Set((sale.accessoryItems || []).map(accessoryKey));
    return sale.receipt.gifts.filter((g) => !keys.has(accessoryKey(g)));
  }
  // Only extract device facts; supplier notes, costs and identifiers stay private.
  function deviceDefaults(item = {}) {
    const clean = (v) => (typeof v === 'string' ? v.trim() : ''),
      known = (v) =>
        /^(?:(?:color|batería|bateria|capacidad)\s+)?(?:por confirmar|no definido|no disponible|n\/a|desconocido|pendiente|-)$/i.test(
          clean(v)
        )
          ? ''
          : clean(v);
    const model = clean(item.model),
      notes = clean(item.notes),
      description = model + ' · ' + notes;
    const one = (text, pattern) => {
      const values = [
        ...new Map(
          [...text.matchAll(pattern)].map((m) => [m[0].toLowerCase().replace(/\s/g, ''), m[0].trim()])
        ).values(),
      ];
      return values.length === 1 ? values[0] : '';
    };
    let brand = known(item.brand);
    if (/^iphone|apple$/i.test(brand)) brand = 'Apple';
    if (!brand) {
      for (const [pattern, value] of [
        [/\b(?:iphone|ipad|apple)\b/i, 'Apple'],
        [/\b(?:samsung|galaxy)\b|^S\d{2}\b|^Z\s*(?:Flip|Fold)/i, 'Samsung'],
        [/\b(?:xiaomi|redmi|poco)\b/i, 'Xiaomi'],
        [/\bhonor\b/i, 'Honor'],
        [/\bhuawei\b/i, 'Huawei'],
        [/\bmotorola\b/i, 'Motorola'],
        [/\b(?:google|pixel)\b/i, 'Google'],
        [/\boneplus\b/i, 'OnePlus'],
      ])
        if (pattern.test(model)) {
          brand = value;
          break;
        }
    }
    const capacity =
      known(item.capacity) ||
      one(description, /\b\d+\s*(?:GB|TB)\b/gi).replace(
        /\s*(GB|TB)$/i,
        (_, unit) => ' ' + unit.toUpperCase()
      );
    const color =
      known(item.color) ||
      one(
        description,
        /\b(?:titanio\s+(?:natural|negro|blanco|azul|desierto)|negro|blanco|azul|verde|rojo|rosa(?:do)?|morado|lila|gris|plateado|plata|dorado|celeste|amarillo|anaranjado|borgoña|burgundy)\b/gi
      );
    const category = known(item.condition) || known(item.category);
    function condition(value) {
      if (/\b(?:no|sin)\s+(?:es\s+)?nuevo\b/i.test(value)) return '';
      for (const [pattern, label] of [
        [/\breacondicionad[oa]\b|\brefurbished\b/i, 'Reacondicionado'],
        [/\bopen[ -]*box\b/i, 'Nuevo (Open Box)'],
        [/\bsemi[ -]?nuev[oa]\b|\bcomo nuevo\b/i, 'Seminuevo'],
        [/\busad[oa]\b/i, 'Usado'],
        [/\b(?:nuevo|sellado)\b/i, 'Nuevo'],
      ])
        if (pattern.test(value)) return label;
      return '';
    }
    const state =
      condition(category) ||
      condition(notes) ||
      condition(model) ||
      (/^(?:categor[ií]a\s*)?[ABC][+-]?$/i.test(category) ? 'Seminuevo' : '');
    const battery =
      known(item.battery) ||
      one(description, /\b(?:100|[1-9]?\d)\s*%/g) ||
      (brand === 'Samsung' ? 'En excelentes condiciones' : '');
    const physical =
      known(item.physical) ||
      one(
        description,
        /\bsin daños visibles\b|\bmarcas leves de uso\b|\brayones en (?:pantalla|marco)\b|\bgolpes en marco\b/gi
      );
    return { brand, capacity, color, condition: state, battery, physical };
  }
  function completeDevice(receipt = {}, source = {}) {
    const result = { ...receipt },
      defaults = deviceDefaults(source);
    for (const [key, value] of Object.entries(defaults))
      if (!String(result[key] ?? '').trim()) result[key] = value;
    return result;
  }
  function receiptForSale(sale) {
    return { ...sale.receipt, deliveryDate: sale.date };
  }
  function documentData(sale) {
    if (sale.status === 'Borrador') throw Error('Confirma la venta antes de emitir un comprobante.');
    const r = receiptForSale(sale);
    validate(r, sale);
    return {
      version: 1,
      warrantyMonths: r.warrantyMonths,
      cancelled: sale.status === 'Anulada',
      client: sale.client,
      phone: r.phone || '',
      model: sale.model,
      deliveryDate: dateText(r.deliveryDate),
      expires: dateText(expires(r.deliveryDate, r.warrantyMonths)),
      payment: payment(r, sale),
      paymentLines: paymentLines(r, sale),
      paymentSummary: r.paymentAdvance > 0 ? 'Pago dividido' : payment(r, sale),
      device: [
        ['Marca / modelo', r.brand + ' · ' + sale.model],
        ['Capacidad', r.capacity],
        ['Color', r.color],
        ['Estado comercial', r.condition],
        ['Batería', r.battery],
        ['Estado físico', r.physical],
        ['IMEI / Serial', r.serials.length ? r.serials.join('\n') : 'No registrado (opcional)'],
        ['Fecha de venta', dateText(r.deliveryDate)],
      ],
      items: [
        {
          concept: sale.model,
          quantity: String(sale.quantity),
          amount: money(sale.price * sale.quantity),
          application: 'Precio dispositivo',
        },
        ...accessoryRows(sale),
        ...giftsFor(sale).map((g) => ({
          concept: g.name,
          quantity: '1',
          amount: money(0),
          application: 'Cortesía LUNIVO',
          reference: money(g.reference),
        })),
      ],
      total: money(sale.revenue),
      terms: termsFor(r),
      customerNotes:
        r.customerNotes || 'Comprobante correspondiente a la compra y entrega del dispositivo detallado.',
      channel: r.channel || 'Tienda',
      company: { ...(r.company || COMPANY) },
    };
  }
  function html(sale) {
    if (sale.status === 'Borrador') throw Error('Confirma la venta antes de emitir un comprobante.');
    const r = receiptForSale(sale);
    validate(r, sale);
    const company = r.company || COMPANY;
    const logo =
      typeof location === 'object'
        ? new URL('assets/lunivo-mark.png', location.href).href
        : 'https://appassets.androidplatform.net/assets/www/assets/lunivo-mark.png';
    const rows = accessoryRows(sale),
      paid = rows.filter((i) => i.application !== 'Cortesía LUNIVO'),
      free = rows
        .filter((i) => i.application === 'Cortesía LUNIVO')
        .concat(
          giftsFor(sale).map((g) => ({ concept: g.name, quantity: '1', reference: money(g.reference) }))
        );
    const accessoryHtml = paid
      .map(
        (item) =>
          `<tr><td>${esc(item.concept)}</td><td>${esc(item.quantity)}</td><td>${esc(item.amount)}</td><td>${item.application === 'Envío' ? 'Envío' : 'Accesorio cobrado'}</td></tr>`
      )
      .join('');
    const splitPayments = paymentLines(r, sale),
      paymentsHtml = splitPayments.length
        ? `<h2>DETALLE DEL PAGO</h2><table class="payment-table"><thead><tr><th>Forma de pago</th><th>Monto</th><th>Banco</th><th>Cuotas</th></tr></thead><tbody>${splitPayments.map((line) => `<tr><td>${esc(line.method)}</td><td>${esc(line.amount)}</td><td>${esc(line.bank)}</td><td>${esc(line.terms)}</td></tr>`).join('')}</tbody></table>`
        : '';
    const courtesyHtml = free.length
      ? `<h2 class="courtesy-heading">ACCESORIOS DE CORTESÍA · SIN COSTO</h2><table class="courtesy-table"><thead><tr><th>Accesorio</th><th>Cant.</th><th>Valor referencial</th><th>Entrega</th></tr></thead><tbody>${free.map((g) => `<tr><td>${esc(g.concept)}</td><td>${esc(g.quantity)}</td><td>${esc(g.reference || money(0))}</td><td>Cortesía</td></tr>`).join('')}</tbody></table><p class="footnote">Los valores son referenciales: se entregan gratis y no se suman al total pagado. No son canjeables por efectivo ni tienen devolución independiente.</p>`
      : '';
    const field = (title, value) =>
      `<div class="field"><small>${esc(title)}</small><strong>${esc(value)}</strong></div>`;
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(fileName(sale))}</title><style>
@page{size:A4;margin:10mm}*{box-sizing:border-box}body{margin:0;font:10.5px/1.4 Arial,sans-serif;color:#20334d;background:white}.sheet{max-width:760px;margin:auto}header{display:flex;align-items:center;justify-content:space-between;gap:20px;border-bottom:3px solid #275b9e;padding-bottom:10px;margin-bottom:10px}.brand-logo{width:68px;height:74px;object-fit:contain}.brand-name{font-size:23px;font-weight:750;letter-spacing:4px;color:#172f57}.heading{text-align:right}h1{font-size:19px;line-height:1.2;margin:0 0 7px;color:#162c4b}.heading p{margin:3px 0;font-size:10px;color:#597190}.intro{font-size:10px;color:#607087;margin:8px 0 10px}.summary,.device{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:#e3e8f0;border:1px solid #e3e8f0}.summary{grid-template-columns:1fr 1.4fr 1.2fr}.field{background:#f5f7fa;padding:7px 10px;min-width:0;overflow-wrap:anywhere}.field small{display:block;font-size:8px;text-transform:uppercase;letter-spacing:.4px;color:#6d7c8e;margin-bottom:4px}.field strong{display:block;font-size:11px;white-space:pre-line}h2{font-size:12px;margin:13px 0 7px;color:#233c5e}h2 span{color:#3978bd;margin-right:6px}table{table-layout:fixed;width:100%;border-collapse:collapse;font-size:10.5px}th{background:#1a304e;color:white;text-align:left;padding:8px}td{overflow-wrap:anywhere;padding:6px 8px;border-bottom:1px solid #e7ecf2}th:nth-child(3),td:nth-child(3){text-align:right;white-space:nowrap}tr{break-inside:avoid}th:first-child{width:37%}th:nth-child(2){width:11%}th:nth-child(3){width:18%}tr.total td:last-child{white-space:pre-line;text-align:left}tr.total td:nth-child(2){white-space:nowrap}tr.total td{background:#eaf1fb;font-weight:bold;font-size:12px}.footnote{font-size:9px;color:#6f7d8e;margin:7px 0}.payment-table th:first-child{width:24%}.payment-table th:nth-child(2){width:18%}.payment-table th:nth-child(3){width:40%}.payment-table th:nth-child(4){width:18%}.payment-table th:nth-child(3),.payment-table td:nth-child(3){text-align:left;white-space:normal}.payment-table td:nth-child(2){text-align:right;white-space:nowrap}.terms p{margin:7px 0}.terms p:not(.expiry),.footnote,.observations{text-align:justify;text-align-last:start}.expiry{font-weight:bold;color:#214f88}.observations{padding:10px;background:#f6f8fb;white-space:pre-line;overflow-wrap:anywhere}.control{display:flex;gap:20px;justify-content:space-between;margin-top:10px;font-size:10px}footer{break-inside:avoid;border-top:1px solid #dfe6ef;padding-top:10px;margin-top:16px;text-align:center;font-size:9px;color:#62768f}.cancelled{background:#fff0ee;color:#a13e35;padding:10px;margin:0 0 12px;text-align:center;font-weight:bold;font-size:15px}.device,.summary,header,h2{break-inside:avoid}h2{break-after:avoid}@media screen{body{padding:16px}}@media screen and (max-width:520px){.summary{grid-template-columns:1fr}.heading h1{font-size:15px}.brand-name{font-size:18px}.brand-logo{width:55px;height:65px}.device .field strong{font-size:11px}td,th{padding:7px 5px;font-size:10px}th:first-child{width:31%}th:nth-child(2){width:15%}th:nth-child(3){width:25%}tr.total td{font-size:10px}}
@media print{
 html,body{width:auto;margin:0;padding:0;background:#fff;color:#172c46;font:8.2pt/1.28 Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;text-rendering:optimizeLegibility}
 .sheet{width:100%;max-width:none}header{gap:16px;padding-bottom:7px;margin-bottom:9px}.brand-logo{width:54px;height:58px;image-rendering:auto}.brand-name{font-size:18pt;font-weight:700}.heading h1{font-size:15pt}.heading p{font-size:8.5pt;color:#43556b}
 .intro{font-size:8.2pt;line-height:1.35;color:#43556b;margin:6px 0 9px}.field{padding:5px 9px}.field small{font-size:7.5pt;line-height:1.3;color:#43556b;margin-bottom:3px}.field strong{font-size:8.8pt;line-height:1.25;font-weight:700}
 h2{font-size:10pt;line-height:1.2;margin:10px 0 6px}table{font-size:8.2pt}th{font-size:8.5pt;padding:6px 7px}td{padding:4px 6px}tr.total td{font-size:10pt}.footnote{font-size:7.5pt;line-height:1.35;color:#43556b;margin:6px 0}
 .terms{font-size:8pt;line-height:1.28}.terms p{margin:4px 0}.observations{padding:6px 9px;font-size:9pt}.control{font-size:8pt;margin-top:8px}footer{font-size:8pt;line-height:1.35;color:#43556b;margin-top:10px;padding-top:7px}.cancelled{font-size:12pt}
}

</style></head><body><article class="sheet">${sale.status === 'Anulada' ? '<div class="cancelled">COMPROBANTE ANULADO</div>' : ''}<header><div><img class="brand-logo" src="${esc(logo)}" alt="Logo LUNIVO"><div class="brand-name">LUNIVO</div></div><div class="heading"><h1>COMPROBANTE DE COMPRA<br>Y GARANTÍA</h1><p>Teléfonos de gama alta</p></div></header><p class="intro">Documento emitido por LUNIVO como comprobante de compra, entrega y respaldo de garantía. No requiere firma del cliente; registra la información comercial y técnica del equipo entregado.</p><div class="summary">${field('Fecha de venta', dateText(r.deliveryDate))}${field('Cliente', sale.client + (r.phone ? '\n' + r.phone : ''))}${field('Método de pago', r.paymentAdvance > 0 ? 'Pago dividido' : payment(r, sale))}</div><h2><span>01</span>DATOS DEL DISPOSITIVO ENTREGADO</h2><div class="device">${field('Marca / modelo', r.brand + ' · ' + sale.model)}${field('Capacidad', r.capacity)}${field('Color', r.color)}${field('Estado comercial', r.condition)}${field('Batería', r.battery)}${field('Estado físico', r.physical)}${field('IMEI / Serial', r.serials.length ? r.serials.join('\n') : 'No registrado (opcional)')}${field('Fecha de venta', dateText(r.deliveryDate))}</div><h2><span>02</span>RESUMEN DE COMPRA · IMPORTES COBRADOS</h2><table><thead><tr><th>Concepto</th><th>Cant.</th><th>Valor</th><th>Aplicación</th></tr></thead><tbody><tr><td>${esc(sale.model)}</td><td>${sale.quantity}</td><td>${money(sale.price * sale.quantity)}</td><td>Precio dispositivo</td></tr>${accessoryHtml}<tr class="total"><td colspan="2">TOTAL PAGADO POR EL CLIENTE</td><td>${money(sale.revenue)}</td><td>${esc(r.paymentAdvance > 0 ? 'Pago dividido' : payment(r, sale))}</td></tr></tbody></table>${paymentsHtml}${courtesyHtml}<h2><span>03</span>CONDICIONES DE GARANTÍA LUNIVO</h2><div class="terms"><p class="expiry"><strong>${warrantyLabel(r.warrantyMonths)} DE GARANTÍA</strong> desde ${dateText(r.deliveryDate)}. Válida hasta ${dateText(expires(r.deliveryDate, r.warrantyMonths))}.</p>${termsFor(
      r
    )
      .map((t) => `<p>${esc(t)}</p>`)
      .join(
        ''
      )}</div><h2><span>04</span>CONTROL Y VALIDEZ DEL COMPROBANTE</h2><div class="observations">${esc(r.customerNotes || 'Comprobante correspondiente a la compra y entrega del dispositivo detallado.')}</div><div class="control"><span>Canal: ${esc(r.channel || 'Tienda')}</span></div><footer>${esc(company.name)} · WhatsApp ${esc(company.phone)}<br>Facebook ${esc(company.facebook)} · Instagram ${esc(company.instagram)} · TikTok ${esc(company.tiktok)}</footer></article></body></html>`;
  }
  return {
    accessoryKey,
    deviceDefaults,
    completeDevice,
    receiptForSale,
    duration,
    warrantyLabel,
    termsFor,
    BANKS,
    bankInfo,
    fileName,
    TERMS,
    COMPANY,
    esc,
    date,
    expires,
    dateText,
    serials,
    number,
    allocate,
    validate,
    payment,
    documentData,
    html,
  };
});

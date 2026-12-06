(() => {
  'use strict';
  const $ = (s) => document.querySelector(s),
    core = window.LunivoSalesCore,
    store = window.LunivoStore,
    nav = $('nav'),
    followsLinks = [...nav.children],
    primary = $('#primary-action'),
    form = $('#sale-form'),
    offerForm = $('#offer-form');
  const currencyFormat = new Intl.NumberFormat('es-SV', { style: 'currency', currency: 'USD' }),
    money = (n) => currencyFormat.format(n / 100),
    today = () =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/El_Salvador',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
  let autoPrice = false,
    savedPrice = null;
  let lastRenderedRoute = null;
  let salesMode = false,
    navMode = false,
    scope = store.account(),
    formId = null,
    action = null,
    saving = false,
    actionSaving = false,
    historyPeriod = '',
    source = 'manual',
    currentSaleId = null,
    catalogLoading = false,
    lastFollows = '#dashboard',
    lastSales = '#ventas';
  const key = () => `lunivo-suite-preview-v1:${store.account() ? 'account:' + store.account() : 'local'}`,
    suiteStore = window.LunivoSuiteStore,
    canSave = () => !window.LunivoSyncCanSave || window.LunivoSyncCanSave(),
    ready = () => {
      if (!canSave()) return false;
      const k = key();
      if (suiteStore.state(k) === 'idle') suiteStore.open(k);
      return suiteStore.state(k) !== 'loading' && suiteStore.state(k) !== 'idle';
    };
  const errorText = (e) =>
    ['QuotaExceededError', 'SecurityError'].includes(e.name)
      ? 'No se pudieron guardar los datos. Libera espacio o permite el almacenamiento y vuelve a intentar.'
      : e.message;
  const notice = (text, tone = 'success') => window.LunivoApp.notice(text, tone);
  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  let validatedKey = null,
    validatedVersion = null;
  // Data lives in IndexedDB (suite-store.js) with an in-memory copy; each read returns an independent clone.
  function read() {
    if (!ready()) return { sales: [], offers: [], inventory: [] };
    const storageKey = key(),
      stored = suiteStore.get(storageKey),
      version = suiteStore.version(storageKey),
      data = structuredClone(stored);
    if (validatedKey === storageKey && validatedVersion === version) {
      if (data.inventory === undefined) data.inventory = [];
      return data;
    }
    if (data.inventory === undefined) data.inventory = [];
    if (!Array.isArray(data.inventory)) throw Error('No se pudo leer el inventario.');
    for (const item of data.inventory)
      if (
        !item ||
        typeof item.id !== 'string' ||
        typeof item.model !== 'string' ||
        !Number.isSafeInteger(item.quantity) ||
        item.quantity < 0 ||
        !Number.isSafeInteger(item.cost) ||
        item.cost < 0 ||
        !Number.isSafeInteger(item.quantity * item.cost) ||
        (item.ownerId !== undefined &&
          item.ownerId !== '' &&
          !core.OWNERS.some((o) => o.id === item.ownerId)) ||
        (item.brand !== undefined && (typeof item.brand !== 'string' || item.brand.length > 60))
      )
        throw Error('Hay un producto que requiere revisión. No borres los datos.');
    if (!Array.isArray(data.sales) || !Array.isArray(data.offers))
      throw Error('No se pudo leer el almacenamiento de Ventas. No borres los datos de la app.');
    for (const r of data.sales) core.validateSale(r);
    for (const o of data.offers)
      if (
        !o ||
        typeof o.id !== 'string' ||
        typeof o.model !== 'string' ||
        typeof o.supplier !== 'string' ||
        !Number.isSafeInteger(o.price) ||
        o.price < 0 ||
        !Number.isInteger(o.quantity) ||
        o.quantity < 0
      )
        throw Error('Hay una oferta que requiere revisión. No borres los datos.');
    validatedKey = storageKey;
    validatedVersion = version;
    return data;
  }
  // Memory is updated at once and the IndexedDB transaction starts in the same task, so a reload right after keeps it.
  // If the transaction later fails, suite-store restores the last saved copy and 'lunivo-suite-storage' reports it.
  function commit(change) {
    if (!ready()) throw Error('Espera a que se abra tu cuenta antes de guardar.');
    const next = change(read());
    const saved = suiteStore.set(key(), next);
    saved.catch(() => {});
    return saved;
  }
  async function commitBusiness(kind, values, targetId, local) {
    if (window.LunivoSuiteCloud.enabled()) return window.LunivoSuiteCloud.mutate(kind, values, targetId);
    await commit(local);
    return null;
  }
  function validDate(value) {
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value
    );
  }
  function resetSale() {
    autoPrice = false;
    savedPrice = null;
    $('#sale-price-saved').hidden = true;
    form.reset();
    $('#sale-form-tools').open = false;
    form.elements.date.value = today();
    form.elements.quantity.value = '1';
    form.elements.expenses.value = '0.00';
    form.elements.cost.value = '0.00';
    form.elements.cost.readOnly = false;
    form.elements.model.readOnly = false;
    $('#sale-stock').value = '';
    formId = null;
    window.LunivoWarranty.reset();
    window.LunivoAccessories.reset();
    setSource('manual');
    $('#sale-loss-check').checked = false;
    calculate();
  }
  function details(o) {
    return [o.model, o.capacity, o.color, o.category, o.battery, o.notes].filter(Boolean).join(' · ');
  }
  const navDefs = [
    ['#ventas', 'Inicio', 'icon-home'],
    ['#ventas/proveedores', 'Inventario', 'icon-inventory'],
    ['#ventas/nueva', 'Vender', 'icon-plus'],
    ['#ventas/historial', 'Ventas', 'icon-receipt'],
  ];
  const saleLinks = navDefs.map(([href, text, icon]) => {
    const a = document.createElement('a');
    a.href = href;
    a.innerHTML = '<svg class="nav-icon" aria-hidden="true"><use href="#' + icon + '"/></svg>';
    a.append(el('span', text));
    return a;
  });
  function setNavigation(mode) {
    nav.classList.toggle('sales-navigation', mode);
    if (mode !== navMode) {
      nav.replaceChildren(...(mode ? saleLinks : followsLinks));
      navMode = mode;
    }
    for (const a of nav.children) {
      const route = (location.hash || '#dashboard').split('?')[0];
      const active =
        a.hash ===
        (route === '#ventas/detalle' || route === '#ventas/garantia'
          ? '#ventas/historial'
          : route === '#ventas/inventario'
            ? '#ventas/proveedores'
            : route);
      a.classList.toggle('active', active);
      if (active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  }
  const lookupKeys = new WeakMap();
  function options(select, placeholder, rows) {
    const signature = JSON.stringify(rows);
    if (lookupKeys.get(select) === signature) return;
    const value = select.value,
      fragment = document.createDocumentFragment();
    fragment.append(new Option(placeholder, ''));
    for (const [id, label, disabled] of rows) {
      const option = new Option(label, id);
      option.disabled = Boolean(disabled);
      fragment.append(option);
    }
    select.replaceChildren(fragment);
    select.value = value;
    lookupKeys.set(select, signature);
  }
  const catalogOrder = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
  function compareCatalogOffers(a, b) {
    return (
      core.devices.compare(a, b) ||
      catalogOrder.compare(a.capacity || '', b.capacity || '') ||
      catalogOrder.compare(a.color || '', b.color || '') ||
      catalogOrder.compare(core.supplierName(a), core.supplierName(b)) ||
      a.price - b.price ||
      a.id.localeCompare(b.id)
    );
  }
  function fillLookups(data) {
    options(
      $('#sale-stock'),
      'Selecciona uno de Mis equipos',
      data.inventory
        .filter((i) => !core.devices.isWearable(i))
        .sort(core.devices.compare)
        .map((i) => [
          i.id,
          i.model +
            ' · ' +
            (i.prepared
              ? 'Mi precio ' + money(i.salePrice)
              : core.ownerName(i.ownerId) + ' · ' + i.quantity + ' disponibles'),
          !i.prepared && i.quantity === 0,
        ])
    );
    options(
      $('#sale-follow'),
      'Venta independiente',
      window.LunivoApp.records().map((r) => [r.id, r.client + ' · ' + r.model])
    );
    options(
      $('#sale-offer'),
      'Selecciona un equipo del catálogo',
      data.offers
        .filter((o) => !core.devices.isWearable(o))
        .sort(compareCatalogOffers)
        .map((o) => [
          o.id,
          details(o) +
            ' · ' +
            core.supplierName(o) +
            (o.ownerId ? ' · ' + core.ownerName(o.ownerId) : '') +
            ' · ' +
            money(o.price) +
            (window.LunivoFeeds.blocked(o)
              ? ' · No disponible (Split en pausa)'
              : o.quantity === 0
                ? ' · Agotado'
                : ''),
          o.quantity === 0 || window.LunivoFeeds.blocked(o),
        ])
    );
  }
  // A web price saved for this catalog device replaces cost + markup as the suggestion.
  function suggestPrice(cost, stored = null, webPrice = null) {
    const suggested = Number.isSafeInteger(webPrice) ? webPrice : core.suggestedPrice(cost);
    form.elements.price.value = (suggested / 100).toFixed(2);
    autoPrice = true;
    savedPrice = Number.isSafeInteger(stored) ? stored : null;
    $('#sale-price-saved').hidden = savedPrice === null || savedPrice === suggested;
    $('#sale-price-saved').textContent =
      savedPrice === null ? 'Usar precio guardado' : 'Usar precio guardado: ' + money(savedPrice);
  }
  $('#sale-price-saved').addEventListener('click', () => {
    if (savedPrice === null) return;
    form.elements.price.value = (savedPrice / 100).toFixed(2);
    autoPrice = false;
    calculate();
  });
  function calculate() {
    const target = $('#sale-calculation');
    target.replaceChildren();
    try {
      const t = core.totals({
        quantity: Number(form.elements.quantity.value),
        price: core.money(form.elements.price.value || '0'),
        cost: core.money(form.elements.cost.value || '0'),
        expenses: core.money(form.elements.expenses.value || '0'),
        commissionEnabled: false,
        accessories: core.money(form.elements.accessories.value || '0'),
        accessoryCost: core.money(form.elements.accessoryCost.value || '0'),
      });
      window.LunivoWarranty.advanceSummary('sale', t.revenue);
      for (const [label, value] of [
        ['Total de la venta', t.revenue],
        ['Equipos', Number(form.elements.quantity.value)],
      ]) {
        const cell = el('div', undefined, value < 0 ? 'loss' : '');
        cell.append(el('span', label), el('strong', label === 'Equipos' ? String(value) : money(value)));
        target.append(cell);
      }
      $('#sale-loss').hidden = t.profit >= 0 || !form.elements.price.value;
      $('#sale-financial-detail').textContent =
        'Costo: ' + money(t.purchase) + ' · Utilidad después de costos y gastos: ' + money(t.profit);
    } catch {
      target.append(el('p', 'Revisa cantidades e importes para calcular la venta.'));
      $('#sale-loss').hidden = true;
    }
    const existing = formId ? read().sales.find((r) => r.id === formId) : null;
    const seller = existing?.sellerName || window.LunivoProfileUI.current()?.name;
    $('#sale-profile-setup').hidden = Boolean(window.LunivoProfileUI.current());
    $('#sale-seller').textContent = seller
      ? 'Registrado por: ' + seller
      : 'Selecciona quién usa este teléfono en Ajustes para registrar ventas.';
  }
  function metric(target, label, value, sub) {
    const card = el('div', undefined, 'suite-metric');
    card.append(el('span', label), el('strong', value), el('small', sub));
    target.append(card);
  }
  function button(text, handler, cls = 'secondary') {
    const b = el('button', text, cls);
    b.type = 'button';
    b.addEventListener('click', handler);
    return b;
  }
  function setSource(value, clear = false) {
    source = value;
    $('#sale-origin').value = value;
    $('#sale-origin option[value=manual]').textContent = 'Escribir el equipo';
    $('#sale-stock-label').hidden = value !== 'stock';
    $('#sale-offer-label').hidden = value !== 'offer';
    $('#sale-source-hint').textContent =
      value === 'stock'
        ? 'Al confirmar se descuentan unidades de tu registro Mis equipos.'
        : value === 'offer'
          ? 'Usa una cotización como referencia. No descuenta inventario propio.'
          : 'Completa o revisa el modelo y tu precio de venta.';
    if (clear) {
      autoPrice = false;
      savedPrice = null;
      $('#sale-price-saved').hidden = true;
      form.elements.price.value = '';
      $('#sale-stock').value = '';
      $('#sale-offer').value = '';
      form.elements.model.value = '';
      form.elements.cost.value = '0.00';
      form.elements.supplier.value = '';
      window.LunivoWarranty.prefill({});
    }
    form.elements.model.readOnly = value !== 'manual';
    form.elements.cost.readOnly = value === 'stock';
  }
  $('#sale-origin').addEventListener('change', (event) => {
    const value = event.target.value;
    setSource(value, source !== value);
    calculate();
  });
  function loadDraft(r) {
    autoPrice = false;
    savedPrice = null;
    $('#sale-price-saved').hidden = true;
    fillLookups(read());
    formId = r.id;
    for (const name of ['client', 'model', 'supplier', 'quantity', 'date', 'notes'])
      form.elements[name].value = r[name] ?? '';
    for (const name of ['price', 'cost', 'expenses', 'accessories', 'accessoryCost'])
      form.elements[name].value = ((r[name] || 0) / 100).toFixed(2);
    setSource(r.stockId ? 'stock' : r.offerId ? 'offer' : 'manual');
    $('#sale-follow').value = r.followupId || '';
    $('#sale-offer').value = r.offerId || '';
    $('#sale-stock').value = r.stockId || '';
    window.LunivoAccessories.load(r);
    window.LunivoWarranty.loadEntry(r.receipt || { deliveryDate: r.date }, r.accessoryItems || []);
    location.hash = '#ventas/nueva';
    calculate();
  }
  function openDetail(id) {
    currentSaleId = id;
    location.hash = '#ventas/detalle?id=' + encodeURIComponent(id);
    render();
  }
  function receiptReady(r) {
    try {
      window.LunivoReceipt.validate(window.LunivoReceipt.receiptForSale(r), r);
      return true;
    } catch {
      return false;
    }
  }
  function saleRow(r, context = 'history') {
    const row = el('article', undefined, 'suite-sale sale-card');
    row.dataset.saleId = r.id;
    const head = el('div', undefined, 'sale-card-head'),
      name = el('div');
    name.append(el('h4', r.client), el('p', r.model));
    head.append(name, el('span', r.status, 'sale-status status-' + r.status.toLowerCase()));
    row.append(head);
    row.append(
      el(
        'p',
        (r.saleNumber ? '#' + r.saleNumber + ' · ' : '') + r.date + ' · ' + r.sellerName,
        'sale-card-meta'
      )
    );
    const foot = el('div', undefined, 'sale-card-foot');
    foot.append(el('strong', money(r.revenue)));
    foot.append(
      r.status === 'Borrador' && !r.hidden
        ? button('Continuar borrador', () => loadDraft(r), 'secondary')
        : button('Ver venta', () => openDetail(r.id), 'secondary')
    );
    row.append(foot);
    return row;
  }
  function renderDetail(data, id) {
    const target = $('#sale-detail-content');
    target.replaceChildren();
    const r = data.sales.find((s) => s.id === id);
    if (!r) {
      target.append(
        el('p', 'No se encontró esta venta en la cuenta actual. Elige una del historial.', 'empty')
      );
      return;
    }
    currentSaleId = id;
    const heading = el('div', undefined, 'sale-detail-heading');
    heading.append(
      el('span', r.status, 'sale-status status-' + r.status.toLowerCase()),
      el('p', r.saleNumber ? 'Venta #' + r.saleNumber : 'Venta anterior'),
      el('h3', r.client),
      el('p', r.model)
    );
    target.append(heading);
    const metrics = el('div', undefined, 'suite-metrics sale-detail-metrics');
    metric(metrics, 'Total del cliente', money(r.revenue), r.quantity + ' equipo(s)');
    metric(
      metrics,
      'Equipo de',
      r.stockOwnerName || (r.offerId ? 'Proveedor' : 'Venta manual'),
      r.stockId ? 'Inventario registrado' : 'Sin descuento de inventario'
    );
    target.append(metrics);
    if (r.receipt?.paymentAdvance > 0) target.append(el('p', LunivoReceipt.payment(r.receipt, r), 'hint'));
    if (core.shippingTotal(r))
      target.append(el('p', 'Envío cobrado: ' + money(core.shippingTotal(r)), 'hint'));
    target.append(el('p', r.date + ' · Registrada por ' + r.sellerName, 'hint'));
    if (r.saleEditedByName) target.append(el('p', 'Venta editada por ' + r.saleEditedByName, 'hint'));
    if (r.status === 'Confirmada' && !r.hidden)
      target.append(button('Editar venta', () => window.LunivoSaleEdit.open(r.id), 'secondary'));
    const actions = el('div', undefined, 'sale-next-step');
    if (r.status === 'Borrador')
      actions.append(
        el('h4', 'Termina de registrar esta venta'),
        button('Continuar borrador', () => loadDraft(r), '')
      );
    else if (r.status === 'Confirmada' || receiptReady(r)) {
      actions.append(
        el('h4', receiptReady(r) ? 'Comprobante disponible' : 'Siguiente paso: garantía'),
        el(
          'p',
          receiptReady(r)
            ? 'Consulta el comprobante o guárdalo como PDF.'
            : 'Completa el equipo y la entrega para generar el comprobante del cliente.'
        ),
        button(
          receiptReady(r) ? 'Ver comprobante' : 'Preparar garantía',
          () => window.LunivoWarranty.open(r.id),
          ''
        )
      );
    }
    const next = el('a', 'Nueva venta', 'text-link');
    next.href = '#ventas/nueva';
    actions.append(next);
    target.append(actions);
    const internal = el('details', undefined, 'sale-internal');
    internal.id = 'sale-options';
    internal.append(
      el('summary', 'Detalles y opciones'),
      el('p', 'Costo total: ' + money(r.purchase ?? r.cost * r.quantity)),
      el('p', 'Gastos: ' + money(r.expenses)),
      el(
        'p',
        (r.status === 'Anulada' ? 'Utilidad original de la venta: ' : 'Utilidad registrada: ') +
          money(r.profit)
      )
    );
    if (r.supplier) internal.append(el('p', 'Proveedor: ' + core.supplierName({ supplier: r.supplier })));
    if (r.notes) internal.append(el('p', r.notes));
    const admin = el('div', undefined, 'sale-admin-actions');
    if (r.status === 'Confirmada' && !r.paidAt)
      admin.append(button('Anular venta', () => openAction('cancel', r.id), 'secondary danger'));
    admin.append(
      button(
        r.hidden ? 'Restaurar en historial' : 'Eliminar del historial',
        () => openAction(r.hidden ? 'restore' : 'hide', r.id),
        'secondary'
      )
    );
    internal.append(admin);
    target.append(internal);
    if (r.hidden)
      target.append(
        el('p', 'Esta venta está eliminada del historial. Sus importes y existencias se conservan.', 'hint')
      );
    if (r.status === 'Anulada') target.append(el('p', 'Motivo de anulación: ' + r.cancelReason, 'hint'));
  }
  function openAction(type, id) {
    if (!['restock', 'cancel', 'hide', 'restore'].includes(type)) return;
    action = { type, id, scope: store.account(), revision: window.LunivoSuiteCloud?.revision('sales', id) };
    $('#sale-action-title').textContent = type === 'restock' ? 'Agregar unidades' : 'Anular venta';
    $('#sale-action-copy').textContent =
      type === 'restock'
        ? 'Se conserva el costo unitario del lote. Si cambió el costo, agrega otro lote.'
        : 'La venta quedará anulada y se conservará su historial.';
    if (type === 'hide' || type === 'restore') {
      $('#sale-action-title').textContent = type === 'hide' ? 'Eliminar del historial' : 'Restaurar venta';
      $('#sale-action-copy').textContent =
        type === 'hide'
          ? 'La venta dejará de mostrarse en el historial normal de todos tus teléfonos. Sus importes y el inventario se conservan. Puedes recuperarla en Ver eliminadas.'
          : 'La venta volverá al historial sin cambiar importes ni existencias.';
    }
    $('#sale-reason-label').hidden = type !== 'cancel';
    $('#stock-increment-label').hidden = type !== 'restock';
    $('#stock-increment').value = '';
    $('#sale-reason').value = '';
    $('#sale-action-error').textContent = '';
    $('#sale-action').showModal();
  }
  $('#sale-action-confirm').addEventListener('click', async () => {
    if (actionSaving) return;
    actionSaving = true;
    try {
      if (!action || action.scope !== store.account())
        throw Error('La cuenta cambió. Abre otra vez el registro.');
      const actor = window.LunivoProfileUI.current();
      if (!actor) throw Error('Selecciona tu usuario en Ajustes.');
      const requested = { ...action };
      const local = (data) => {
        if (['hide', 'restore'].includes(requested.type)) {
          const r = data.sales.find((s) => s.id === requested.id);
          if (!r) throw Error('La venta ya no está disponible.');
          Object.assign(r, {
            hidden: requested.type === 'hide',
            visibilityChangedById: actor.id,
            visibilityChangedByName: actor.name,
            visibilityChangedAt: new Date().toISOString(),
          });
          return data;
        }
        if (requested.type === 'restock') {
          const item = data.inventory.find((i) => i.id === requested.id),
            count = Number($('#stock-increment').value);
          if (
            !item ||
            !Number.isInteger(count) ||
            count < 1 ||
            count > 100000 ||
            !Number.isSafeInteger((item.quantity + count) * item.cost)
          )
            throw Error('Introduce una cantidad válida de unidades.');
          item.quantity += count;
          return data;
        }
        const sale = data.sales.find((r) => r.id === requested.id);
        if (!sale || sale.status !== 'Confirmada' || sale.paidAt)
          throw Error('El registro cambió o requiere un ajuste histórico.');
        const reason = $('#sale-reason').value.trim();
        if (!reason) throw Error('Escribe el motivo de la anulación.');
        core.applyStock(data, sale, true);
        sale.status = 'Anulada';
        sale.cancelReason = reason;
        sale.cancelledAt = new Date().toISOString();
        sale.cancelledBy = actor.name;
        sale.cancelledById = actor.id;
        return data;
      };
      if (
        ['hide', 'restore'].includes(requested.type) &&
        read().sales.find((s) => s.id === requested.id)?.status === 'Borrador'
      )
        await commit(local);
      else
        await commitBusiness(
          requested.type === 'restock'
            ? 'restock'
            : ['hide', 'restore'].includes(requested.type)
              ? 'setSaleVisibility'
              : 'cancelSale',
          ['hide', 'restore'].includes(requested.type)
            ? { hidden: requested.type === 'hide', expectedRevision: requested.revision }
            : requested.type === 'restock'
              ? { quantity: Number($('#stock-increment').value) }
              : { reason: $('#sale-reason').value.trim(), expectedRevision: requested.revision },
          requested.id,
          local
        );
      if (requested.scope !== store.account()) return;
      const completed = requested;
      action = null;
      $('#sale-action').close();
      render();
      notice(
        completed.type === 'restock'
          ? 'Unidades agregadas al inventario.'
          : completed.type === 'hide'
            ? 'Venta eliminada del historial.'
            : completed.type === 'restore'
              ? 'Venta restaurada en el historial.'
              : 'Venta anulada; inventario e historial actualizados.'
      );
    } catch (e) {
      $('#sale-action-error').textContent = errorText(e);
    } finally {
      actionSaving = false;
    }
  });
  $('#sale-action-close').addEventListener('click', () => $('#sale-action').close());
  async function saveSale(status) {
    if (saving) return;
    const invalid = form.querySelector(':invalid');
    if (invalid) openField(invalid);
    if (!form.reportValidity()) return;
    try {
      const seller = window.LunivoProfileUI.current();
      if (!seller) throw Error('Selecciona tu usuario en Ajustes antes de registrar la venta.');
      const startedAccount = store.account();
      const accessoryItems = window.LunivoAccessories.read();
      const values = Object.fromEntries(new FormData(form));
      values.accessories = (core.accessoryTotal(accessoryItems) / 100).toFixed(2);
      if (!values.client.trim() || !values.model.trim() || !validDate(values.date))
        throw Error('Completa cliente, producto y fecha válidos.');
      const t = core.totals({
        quantity: Number(values.quantity),
        price: core.money(values.price),
        cost: core.money(values.cost),
        accessories: core.money(values.accessories),
        accessoryCost: core.money(values.accessoryCost),
        expenses: core.money(values.expenses),
        commissionEnabled: false,
        status,
      });
      if (status === 'Confirmada' && t.profit < 0 && !$('#sale-loss-check').checked)
        throw Error('Revisa la pérdida y marca la confirmación antes de guardar.');
      const id = formId || crypto.randomUUID();
      const data = read(),
        existing = data.sales.find((r) => r.id === id);
      if (existing && existing.status !== 'Borrador')
        throw Error('Esta venta ya fue registrada. Usa Nueva venta para otra operación.');
      const stockId = $('#sale-stock').value,
        item = data.inventory.find((i) => i.id === stockId);
      if (source === 'stock' && !stockId) throw Error('Selecciona uno de Mis equipos.');
      if (source === 'offer' && !$('#sale-offer').value)
        throw Error('Selecciona una oferta del proveedor o cambia a Manual.');
      if (stockId && (!item || item.model !== values.model || item.cost !== core.money(values.cost)))
        throw Error('El inventario cambió. Selecciona de nuevo el producto.');
      const offer = data.offers.find((o) => o.id === $('#sale-offer').value);
      if (source === 'offer' && window.LunivoFeeds.blocked(offer))
        throw Object.assign(Error(window.LunivoFeeds.SPLIT_SALE_BLOCKED), { fieldId: 'sale-offer' });
      if (source === 'offer' && offer?.quantity === 0)
        throw Object.assign(Error('Esta oferta está agotada. Elige otra del proveedor o cambia a Manual.'), {
          fieldId: 'sale-offer',
        });
      const sale = {
        id,
        commissionEnabled: false,
        accessoryItems,
        stockOwnerId: item?.ownerId || '',
        stockOwnerName: item ? core.ownerName(item.ownerId) : '',
        client: values.client.trim(),
        model: values.model.trim(),
        supplier: values.supplier.trim(),
        date: values.date,
        quantity: Number(values.quantity),
        price: core.money(values.price),
        cost: core.money(values.cost),
        accessories: core.money(values.accessories),
        accessoryCost: core.money(values.accessoryCost),
        expenses: core.money(values.expenses),
        notes: values.notes.trim(),
        status,
        stockId,
        stockDeducted: false,
        ...t,
        sellerId: existing?.sellerId || seller.id,
        sellerName: existing?.sellerName || seller.name,
        createdAt: existing?.createdAt || new Date().toISOString(),
        followupId: $('#sale-follow').value,
        offerId: offer?.id || '',
        offerDate: offer?.date || '',
        paidAt: null,
      };
      saving = true;
      sale.receipt = window.LunivoWarranty.entry(sale);
      const local = (next) => {
        const current = next.sales.find((r) => r.id === id);
        if (current && current.status !== 'Borrador') throw Error('La venta ya está confirmada.');
        if (stockId) {
          const latest = next.inventory.find((i) => i.id === stockId);
          if (!latest || latest.model !== sale.model || latest.cost !== sale.cost)
            throw Error('El inventario cambió. Selecciona de nuevo el equipo.');
          sale.stockOwnerId = latest.ownerId || '';
          sale.stockOwnerName = core.ownerName(latest.ownerId);
        }
        if (status === 'Confirmada') {
          core.applyStock(next, sale);
          window.LunivoReceipt.allocate(next, sale);
          sale.receipt.number = sale.saleNumber;
        }
        next.sales = current ? next.sales.map((r) => (r.id === id ? sale : r)) : [sale, ...next.sales];
        return next;
      };
      if (status === 'Confirmada' && window.LunivoSuiteCloud.enabled()) {
        formId = id;
        await commitBusiness('confirmSale', { sale }, id, local);
      } else await commit(local);
      if (startedAccount !== store.account()) return;
      formId = id;
      if (status === 'Confirmada') openDetail(id);
      else {
        location.hash = '#ventas/historial';
        render();
      }
      notice(
        status === 'Confirmada'
          ? 'Venta registrada. Puedes preparar su garantía.'
          : 'Borrador guardado en este teléfono.'
      );
    } catch (e) {
      notice(errorText(e), 'error');
      if (e.fieldId) {
        const input = document.getElementById(e.fieldId);
        if (input) {
          openField(input);
          input.focus({ preventScroll: true });
          input.scrollIntoView({ block: 'center', behavior: 'instant' });
        }
      }
    } finally {
      saving = false;
    }
  }
  function openField(input) {
    for (let parent = input.parentElement; parent; parent = parent.parentElement)
      if (parent.tagName === 'DETAILS') parent.open = true;
  }
  form.addEventListener('invalid', (event) => openField(event.target), true);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    saveSale('Confirmada');
  });
  $('#sale-draft').addEventListener('click', () => saveSale('Borrador'));
  $('#sale-reset').addEventListener('click', resetSale);
  form.addEventListener('input', (event) => {
    if (event.target === form.elements.price) autoPrice = false;
    if (event.target === form.elements.cost && (autoPrice || !form.elements.price.value)) {
      try {
        suggestPrice(core.money(form.elements.cost.value), savedPrice);
      } catch {}
    }
  });
  form.addEventListener('input', () =>
    window.LunivoList.schedule('sale-calculation', () => {
      try {
        calculate();
      } catch (e) {
        notice(errorText(e), 'error');
      }
    })
  );
  $('#sale-follow').addEventListener('change', (e) => {
    const record = window.LunivoApp.records().find((r) => r.id === e.target.value);
    if (record) {
      form.elements.client.value = record.client;
      $('#sale-client-phone').value = record.phone || '';
      if (source === 'manual') form.elements.model.value = record.model;
    }
  });
  $('#sale-stock').addEventListener('change', () => {
    try {
      const item = read().inventory.find((i) => i.id === $('#sale-stock').value);
      if (item) {
        if (item.prepared) {
          window.LunivoPrepared.sell(item, true);
          return;
        }
        setSource('stock');
        form.elements.model.value = item.model;
        form.elements.cost.value = (item.cost / 100).toFixed(2);
        suggestPrice(item.cost, item.salePrice);
        form.elements.supplier.value =
          core.providerForOwner(item.ownerId) === 'split'
            ? 'Split'
            : core.providerForOwner(item.ownerId) === 'samuel'
              ? 'Samuel'
              : '';
        window.LunivoWarranty.prefill(item);
        $('#sale-offer').value = '';
      }
      calculate();
    } catch (e) {
      notice(errorText(e), 'error');
    }
  });
  $('#sale-offer').addEventListener('change', (e) => {
    try {
      const offer = read().offers.find((o) => o.id === e.target.value);
      if (offer) {
        setSource('offer');
        $('#sale-stock').value = '';
        form.elements.model.value = details(offer);
        form.elements.supplier.value = core.supplierName(offer);
        form.elements.cost.value = (offer.price / 100).toFixed(2);
        suggestPrice(offer.price, null, window.LunivoWebPrices?.price(offer));
        window.LunivoWarranty.prefill(offer);
        calculate();
      }
    } catch (err) {
      notice(errorText(err), 'error');
    }
  });
  $('#sales-show-hidden').addEventListener('change', render);
  $('#sale-state').addEventListener('change', render);
  $('#sales-search').addEventListener('input', () =>
    read().sales.length > 60 ? window.LunivoList.schedule('sale-search', render) : render()
  );
  const periodLabel = el('label', 'Mes');
  periodLabel.className = 'sales-period-label';
  const periodInput = el('input');
  periodInput.type = 'month';
  periodInput.id = 'sales-period';
  periodLabel.append(periodInput);
  const clearPeriod = button(
    'Todos los meses',
    () => {
      historyPeriod = '';
      render();
    },
    'secondary'
  );
  periodLabel.append(clearPeriod);
  $('#sales-module').insertBefore(periodLabel, $('#sales-summary'));
  periodInput.addEventListener('change', () => {
    historyPeriod = periodInput.value;
    render();
  });
  function renderOffers(data) {
    window.LunivoWebPrices?.render();
    window.LunivoProviders.render(data);
    window.LunivoFeeds.render(data);
  }
  $('#catalog-load').addEventListener('click', async () => {
    const btn = $('#catalog-load'),
      owner = store.account();
    if (catalogLoading) return;
    catalogLoading = true;
    btn.disabled = true;
    try {
      const response = await fetch('assets/tecnoshopsv-2026-11-02.json');
      if (!response.ok) throw Error('No se pudo abrir la lista de referencia.');
      const catalog = await response.json();
      if (owner !== store.account()) throw Error('La cuenta cambió. Vuelve a cargar la lista.');
      if (catalog.productos.length !== 37 || catalog.productos.reduce((a, p) => a + p.cantidad, 0) !== 143)
        throw Error('La lista no pasó la validación.');
      const imported = catalog.productos.map((p, i) => ({
        id: 'tecno-reference-' + i,
        supplier: p.proveedor,
        model: p.modelo,
        capacity: p.capacidad,
        color: p.color,
        category: p.categoria,
        battery: p.bateria,
        notes: p.notas,
        quantity: p.cantidad,
        price: p.precio_centavos,
        date: p.fecha_lista,
        source: 'pdf',
      }));
      commit((data) => ({
        ...data,
        offers: [...data.offers.filter((o) => !o.id.startsWith('tecno-reference-')), ...imported],
      }));
      $('#provider-sources').open = false;
      render();
      notice('Lista de referencia cargada: 37 variantes, sin duplicados.');
    } catch (e) {
      notice(errorText(e), 'error');
    } finally {
      catalogLoading = false;
      btn.disabled = false;
      if (owner !== store.account()) render();
    }
  });
  offerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    try {
      if (!offerForm.reportValidity()) return;
      const values = Object.fromEntries(new FormData(offerForm)),
        quantity = Number(values.quantity);
      if (
        !values.model.trim() ||
        !values.supplier.trim() ||
        !validDate(values.date) ||
        !Number.isInteger(quantity) ||
        quantity < 0 ||
        quantity > 100000
      )
        throw Error('Revisa proveedor, modelo, fecha y cantidad.');
      const offer = { id: crypto.randomUUID(), quantity, price: core.money(values.price), source: 'manual' };
      for (const k of ['supplier', 'date', 'model', 'capacity', 'color', 'category', 'battery', 'notes'])
        offer[k] = values[k].trim();
      commit((data) => ({ ...data, offers: [...data.offers, offer] }));
      offerForm.reset();
      offerForm.elements.date.value = today();
      if (
        core.providerFilter(new URLSearchParams(location.hash.split('?')[1] || '').get('provider')) &&
        core.providerFilter(new URLSearchParams(location.hash.split('?')[1] || '').get('provider')) !==
          core.providerForOffer(offer)
      ) {
        $('#offer-search').value = '';
        location.hash = '#ventas/proveedores';
      }
      $('#offer-variant').value = core.variant(offer);
      render();
      notice('Oferta guardada en este teléfono.');
    } catch (err) {
      notice(errorText(err), 'error');
    }
  });
  $('#module-open').addEventListener('click', () => {
    $('#module-open').setAttribute('aria-expanded', 'true');
    $('#module-dialog').showModal();
  });
  $('#module-close').addEventListener('click', () => $('#module-dialog').close());
  $('#module-dialog').addEventListener('close', () =>
    $('#module-open').setAttribute('aria-expanded', 'false')
  );
  document.querySelectorAll('[data-module]').forEach((b) =>
    b.addEventListener('click', () => {
      const next = b.dataset.module === 'sales';
      $('#module-dialog').close();
      if (next === salesMode) return;
      salesMode = next;
      location.hash = salesMode ? lastSales : lastFollows;
      render();
      window.dispatchEvent(
        new CustomEvent('lunivo-module-change', { detail: { module: salesMode ? 'sales' : 'follows' } })
      );
    })
  );
  primary.addEventListener('click', () => {
    if (primary.hash === '#ventas/nueva' && formId) {
      try {
        if (read().sales.find((r) => r.id === formId)?.status !== 'Borrador') resetSale();
      } catch (e) {
        notice(errorText(e), 'error');
      }
    }
  });
  function render() {
    document.documentElement.dataset.suiteStorage = canSave() ? suiteStore.state(key()) : 'waiting';
    try {
      if (scope !== store.account() || !ready()) {
        scope = store.account();
        lastRenderedRoute = null;
        $('#sales-show-hidden').checked = false;
        currentSaleId = null;
        window.LunivoProviders.reset();
        for (const id of [
          'sales-list',
          'sales-recent',
          'offers-list',
          'sales-metrics',
          'sale-detail-content',
        ])
          $('#' + id).replaceChildren();
        window.LunivoWarranty.clear();
        window.LunivoInventory.reset();
        resetSale();
        $('#stock-form').reset();
        offerForm.reset();
        offerForm.elements.date.value = today();
        $('#offer-search').value = '';
        $('#sales-search').value = '';
        $('#sale-action').close();
      }
      const rawHash = location.hash || '#dashboard',
        hash = rawHash.split('?')[0],
        params = new URLSearchParams(rawHash.split('?')[1] || '');
      const samuelView =
        hash === '#ventas/proveedores' && core.providerFilter(params.get('provider')) === 'samuel';
      if (
        hash === '#ventas/proveedores' &&
        lastRenderedRoute?.split('?')[0] === hash &&
        lastRenderedRoute !== rawHash
      ) {
        lastRenderedRoute = rawHash;
        lastSales = rawHash;
        const provider = core.providerFilter(params.get('provider'));
        $('#view-title').textContent =
          provider === 'samuel'
            ? 'Inventario de Samuel'
            : provider === 'split'
              ? 'Inventario de Split'
              : 'Inventario';
        $('#view-description').textContent =
          provider === 'split'
            ? 'Equipos disponibles de Saúl y Javier.'
            : 'Consulta los equipos disponibles.';
        renderOffers(read());
        return;
      }
      if (hash === '#ventas/comisiones') {
        location.hash = '#ventas/inventario';
        return;
      }
      if (hash.startsWith('#ventas')) {
        salesMode = true;
        lastSales = rawHash;
      } else if (hash !== '#ajustes') {
        salesMode = false;
        lastFollows = rawHash;
      }
      setNavigation(salesMode);
      $('#module-label').textContent = salesMode ? 'Ventas' : 'Follows';
      $('#module-description').textContent = salesMode ? 'Inventario y ventas' : 'Clientes y agenda';
      $('#workspace-icon').setAttribute('href', salesMode ? '#icon-inventory' : '#icon-users');
      document.documentElement.dataset.workspace = salesMode ? 'sales' : 'follows';
      for (const choice of document.querySelectorAll('[data-module]')) {
        const selected = (choice.dataset.module === 'sales') === salesMode;
        choice.setAttribute('aria-pressed', String(selected));
        choice.querySelector('.module-choice-status').textContent = selected ? 'En uso' : '';
        choice.querySelector('.module-choice-action').firstChild.textContent = selected
          ? 'Continuar aquí '
          : 'Abrir ' + (choice.dataset.module === 'sales' ? 'Ventas ' : 'Follows ');
      }
      $('#suite-settings').hidden = !salesMode;
      window.LunivoSuiteCloud?.paint();
      window.LunivoSaleEdit?.refresh();
      const showSales = salesMode && hash !== '#ajustes';
      $('#sales-module').hidden = !showSales;
      const inventoryView = showSales && ['#ventas/proveedores', '#ventas/inventario'].includes(hash);
      $('#inventory-switcher').hidden = !inventoryView;
      for (const a of $('#inventory-switcher').querySelectorAll('a')) {
        if (a.hash === hash) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
      primary.href = salesMode ? '#ventas/nueva' : '#registro';
      primary.setAttribute('aria-label', salesMode ? 'Nueva venta' : 'Nuevo seguimiento');
      primary.title = salesMode ? 'Nueva venta' : 'Nuevo seguimiento';
      primary.querySelector('span').textContent = salesMode ? 'Nueva venta' : 'Nuevo seguimiento';
      if (!showSales) {
        lastRenderedRoute = null;
        return;
      }
      for (const selector of ['#registro', '.cards', '#overview', '#ajustes', '#listado', '#agenda'])
        $(selector).hidden = true;
      const views = [
        ['sales-summary', '#ventas'],
        ['sales-entry', '#ventas/nueva'],
        ['sales-history', '#ventas/historial'],
        ['sales-providers', '#ventas/proveedores'],
        ['sales-inventory', '#ventas/inventario'],
        ['sale-detail', '#ventas/detalle'],
        ['warranty-page', '#ventas/garantia'],
      ];
      const view = views.some(([, route]) => route === hash) ? hash : '#ventas';
      if (lastRenderedRoute !== rawHash) {
        window.scrollTo({ top: 0, behavior: 'instant' });
        lastRenderedRoute = rawHash;
      }
      for (const [id, route] of views) $('#' + id).hidden = view !== route;
      const titles = {
        '#ventas/garantia': ['Garantía y comprobante', 'Datos de entrega y documento para el cliente.'],
        '#ventas/detalle': ['Resumen de venta', 'Revisa el registro y continúa con la garantía.'],
        '#ventas': ['Ventas', 'Tu actividad y próximos pasos.'],
        '#ventas/nueva': ['Nueva venta', 'Equipo, cliente y cobro. La garantía se prepara al finalizar.'],
        '#ventas/historial': ['Tus ventas', 'Busca un registro para consultar su resumen o garantía.'],
        '#ventas/proveedores': ['Inventario', 'Consulta los equipos disponibles.'],
        '#ventas/inventario': ['Mis equipos', 'Tus precios listos y tus equipos propios.'],
      };
      $('#view-title').textContent = titles[view][0];
      $('#view-description').textContent = titles[view][1];
      if (
        view === '#ventas/inventario' &&
        (params.get('provider') === 'split' || core.SPLIT_OWNERS.includes(params.get('owner')))
      ) {
        $('#view-title').textContent = 'Mis equipos · Split';
        $('#view-description').textContent = 'Registro manual de Saúl y Javier.';
      }
      if (view === '#ventas/inventario' && core.providerFilter(params.get('provider')) === 'samuel') {
        $('#view-title').textContent = 'Mis equipos · Samuel';
        $('#view-description').textContent = 'Equipos que has registrado manualmente de Samuel.';
      }
      if (samuelView) {
        $('#view-title').textContent = 'Inventario de Samuel';
        $('#view-description').textContent = 'Consulta los equipos disponibles.';
      }
      if (view === '#ventas/proveedores' && params.get('provider') === 'split') {
        $('#view-title').textContent = 'Inventario de Split';
        $('#view-description').textContent = 'Equipos disponibles de Saúl y Javier.';
      }
      $('.sales-local').hidden = view === '#ventas/proveedores' || window.LunivoSuiteCloud.enabled();
      primary.hidden = [
        '#ventas',
        '#ventas/nueva',
        '#ventas/garantia',
        '#ventas/detalle',
        '#ventas/inventario',
        '#ventas/proveedores',
      ].includes(view);
      periodLabel.hidden = view !== '#ventas/historial';
      periodInput.value = historyPeriod;
      clearPeriod.hidden = false;
      const data = read();
      if (
        view === '#ventas/nueva' &&
        formId &&
        data.sales.find((r) => r.id === formId)?.status !== 'Borrador'
      )
        resetSale();
      if (view === '#ventas') {
        const metrics = $('#sales-metrics');
        metrics.replaceChildren();
        if (data.providerFeeds?.samuel || data.providerFeeds?.split) {
          metric(
            metrics,
            'Samuel',
            String(
              data.offers
                .filter((o) => o.feedProvider === 'samuel' && !core.devices.isWearable(o))
                .reduce((n, o) => n + o.quantity, 0)
            ),
            'Equipos del proveedor'
          );
          metric(
            metrics,
            'Split',
            String(
              data.offers
                .filter((o) => o.feedProvider === 'split' && !core.devices.isWearable(o))
                .reduce((n, o) => n + o.quantity, 0)
            ),
            'Saúl y Javier'
          );
        } else {
          metric(
            metrics,
            'Mis equipos',
            String(
              data.inventory.filter((i) => !core.devices.isWearable(i)).reduce((n, i) => n + i.quantity, 0)
            ),
            'Registro manual'
          );
          metric(
            metrics,
            'Modelos registrados',
            String(data.inventory.filter((i) => !core.devices.isWearable(i) && i.quantity > 0).length),
            'Registro manual'
          );
        }
        window.LunivoProviders.shortcuts(data);
      }
      if (view === '#ventas' || view === '#ventas/historial') {
        const search = $('#sales-search').value.trim().toLocaleLowerCase('es');
        const history = data.sales.filter(
          (r) =>
            Boolean(r.hidden) === $('#sales-show-hidden').checked &&
            (!historyPeriod || r.date.startsWith(historyPeriod)) &&
            ($('#sale-state').value === 'Todos' || r.status === $('#sale-state').value) &&
            (!search ||
              [r.client, r.model, r.saleNumber, r.sellerName]
                .join(' ')
                .toLocaleLowerCase('es')
                .includes(search))
        );
        $('#sales-history-count').textContent =
          history.length + ' registro(s)' + (historyPeriod ? ' · ' + historyPeriod : ' · Todos los meses');
        for (const [target, list] of [
          [$('#sales-recent'), data.sales.filter((r) => !r.hidden).slice(0, 4)],
          [$('#sales-list'), history],
        ]) {
          if (
            (target.id === 'sales-list' && view !== '#ventas/historial') ||
            (target.id === 'sales-recent' && view !== '#ventas')
          )
            continue;
          target.replaceChildren();
          if (!list.length)
            target.append(
              el(
                'p',
                target.id === 'sales-list'
                  ? 'No hay ventas con estos filtros.'
                  : 'Tu primera venta aparecerá aquí.',
                'empty'
              )
            );
          const count = window.LunivoList.limit(
            target,
            [historyPeriod, $('#sale-state').value, search, $('#sales-show-hidden').checked].join('|')
          );
          for (const r of list.slice(0, count)) target.append(saleRow(r));
          window.LunivoList.more(target, list.length, render);
        }
      }
      if (view === '#ventas/nueva') {
        fillLookups(data);
        calculate();
      }
      if (view === '#ventas/proveedores') renderOffers(data);
      if (view === '#ventas/inventario')
        window.LunivoInventory.render(data, params.get('owner'), params.get('provider'));
      if (view === '#ventas/inventario' && params.get('agregar') === '1') {
        params.delete('agregar');
        window.history.replaceState(
          null,
          '',
          '#ventas/inventario' + (params.size ? '?' + params.toString() : '')
        );
        lastSales = location.hash;
        window.LunivoInventory.openAdd();
      }
      const id = new URLSearchParams(rawHash.split('?')[1] || '').get('id') || currentSaleId;
      if (view === '#ventas/detalle') renderDetail(data, id);
      if (view === '#ventas/garantia') window.LunivoWarranty.ensure(id);
    } catch (e) {
      for (const target of [
        '#sales-list',
        '#sales-recent',
        '#offers-list',
        '#sales-metrics',
        '#inventory-list',
        '#inventory-totals',
        '#sale-detail-content',
      ])
        $(target).replaceChildren(el('p', errorText(e), 'empty'));
      notice(errorText(e), 'error');
    }
  }

  $('#suite-settings').addEventListener('click', () => {
    location.hash = '#ajustes';
  });
  window.addEventListener('hashchange', render);
  window.addEventListener('lunivo-cloud', render);
  window.addEventListener('storage', render);
  // Loaded, migrated, changed in another tab, or a save failed and the last saved copy was restored.
  window.addEventListener('lunivo-suite-storage', (event) => {
    const d = event.detail;
    if (d.key !== key()) return;
    render();
    if (d.reverted) notice(errorText(d.error), 'error');
  });
  window.LunivoSuite = { render };
  function sellStock(item) {
    if (item.prepared) {
      window.LunivoPrepared.sell(item);
      return;
    }
    if (formId && read().sales.find((r) => r.id === formId)?.status !== 'Borrador') resetSale();
    fillLookups(read());
    $('#sale-stock').value = item.id;
    $('#sale-stock').dispatchEvent(new Event('change'));
    location.hash = '#ventas/nueva';
  }
  window.LunivoFeeds.connect({ read, commit, render, ready, errorText });
  window.LunivoWebPrices?.connect({ read, ready });
  window.LunivoSaleEdit.connect({ read, business: commitBusiness, ready, render, notice });
  window.LunivoPrepared.connect({
    read,
    business: commitBusiness,
    render,
    notice,
    sell(item, cost, preserve = false) {
      if (preserve) {
        setSource('manual', true);
        $('#sale-stock').value = '';
        $('#sale-offer').value = '';
      } else resetSale();
      form.elements.model.value = item.model;
      form.elements.cost.value = (cost / 100).toFixed(2);
      suggestPrice(cost, item.salePrice);
      form.elements.supplier.value = item.preset.supplier;
      $('#sale-origin option[value=manual]').textContent = 'Equipo preparado';
      $('#sale-source-hint').textContent =
        item.preset.supplier + ' · Precio sugerido con $80 de aumento; puedes cambiarlo.';
      window.LunivoWarranty.prefill({ ...item.preset, brand: item.brand, model: item.model });
      location.hash = '#ventas/nueva';
      calculate();
    },
  });
  window.LunivoInventory.connect({
    read,
    commit,
    business: commitBusiness,
    notice,
    errorText,
    render,
    restock: (id) => openAction('restock', id),
    sell: sellStock,
  });
  window.LunivoProviders.connect({
    read,
    notice,
    errorText,
    sellStock,
    prepare: (o) => window.LunivoPrepared.open(o),
    sellOffer(o) {
      if (window.LunivoFeeds.blocked(o)) {
        notice(window.LunivoFeeds.SPLIT_SALE_BLOCKED, 'error');
        return;
      }
      if (formId && read().sales.find((r) => r.id === formId)?.status !== 'Borrador') resetSale();
      fillLookups(read());
      $('#sale-offer').value = o.id;
      $('#sale-offer').dispatchEvent(new Event('change'));
      location.hash = '#ventas/nueva';
    },
    alternative(o) {
      window.LunivoProviders.tools();
      for (const name of ['model', 'capacity', 'color', 'category', 'battery', 'notes'])
        offerForm.elements[name].value = o[name] || '';
      offerForm.elements.supplier.value = '';
      offerForm.elements.price.value = '';
      offerForm.elements.quantity.value = '';
      offerForm.elements.date.value = today();
      $('#offer-variant').value = core.variant(o);
      $('#provider-more-filters').open = true;
      $('#manual-offer').open = true;
      offerForm.elements.supplier.focus();
    },
  });
  window.LunivoWarranty.connect({ read, commit, business: commitBusiness, detail: openDetail });
  window.LunivoSuiteCloud.connect({
    read,
    ready,
    render,
    write(data, uid) {
      if (uid !== store.account() || !ready()) throw Error('La cuenta cambió.');
      const saved = suiteStore.set(key(), data);
      saved.catch(() => {});
      return saved;
    },
  });
  window.addEventListener('lunivo-suite-committed', (event) => {
    render();
    if (event.detail.recovered) {
      if (event.detail.kind === 'confirmSale' && location.hash.split('?')[0] === '#ventas/nueva')
        openDetail(event.detail.targetId);
      notice('Solicitud recuperada. Revisa el registro compartido.');
    }
  });
  try {
    resetSale();
    offerForm.elements.date.value = today();
  } catch (e) {
    notice(errorText(e), 'error');
  }
  render();
})();

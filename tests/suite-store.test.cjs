// Unit tests for suite-store.js (sales storage in IndexedDB) running in Node with
// fake-indexeddb. The browser suites (tests/storage-*.cjs) cover the same module
// in Chromium; these run in `npm test` and feed its coverage threshold.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { IDBFactory, IDBKeyRange } = require('fake-indexeddb');

const modulePath = path.join(__dirname, '..', 'suite-store.js');
const JOURNAL = 'lunivo-suite-journal-v1:';
const MARKER = 'lunivo-suite-indexed-v1:';

class MemoryStorage {
  constructor(entries = {}) {
    this.map = new Map(Object.entries(entries));
    this.failWrites = false;
  }
  get length() {
    return this.map.size;
  }
  key(n) {
    return [...this.map.keys()][n] ?? null;
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failWrites) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

// Channels created by each loaded copy of the module, so tests can deliver messages.
const channels = [];
class FakeChannel {
  constructor(name) {
    this.name = name;
    this.sent = [];
    channels.push(this);
  }
  postMessage(message) {
    this.sent.push(message);
  }
}

// Loads a fresh copy of the module (new in-memory state) against the given
// IndexedDB and localStorage, like reopening the app.
function load({ idb = new IDBFactory(), storage = new MemoryStorage(), withIndexedDB = true } = {}) {
  const win = new EventTarget();
  const doc = new EventTarget();
  const events = [];
  win.addEventListener('lunivo-suite-storage', (e) => events.push(e.detail));
  if (withIndexedDB) win.indexedDB = idb;
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.localStorage = storage;
  globalThis.indexedDB = withIndexedDB ? idb : undefined;
  globalThis.IDBKeyRange = IDBKeyRange;
  globalThis.BroadcastChannel = FakeChannel;
  delete require.cache[modulePath];
  require(modulePath);
  return { store: win.LunivoSuiteStore, idb, storage, events, doc, channel: channels[channels.length - 1] };
}

const sale = (id, extra = {}) => ({ id, client: 'Cliente ' + id, status: 'Confirmada', ...extra });

function readState(idb, key) {
  return new Promise((resolve, reject) => {
    const open = idb.open('lunivo-suite', 1);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(['state', 'sales', 'backups'], 'readonly');
      const out = {};
      tx.objectStore('state').get(key).onsuccess = (e) => (out.state = e.target.result);
      tx.objectStore('sales').getAll().onsuccess = (e) => (out.sales = e.target.result);
      tx.objectStore('backups').getAll().onsuccess = (e) => (out.backups = e.target.result);
      tx.oncomplete = () => {
        db.close();
        resolve(out);
      };
      tx.onerror = () => reject(tx.error);
    };
    open.onerror = () => reject(open.error);
  });
}

test('a new account opens empty and saves to IndexedDB', async () => {
  const { store, storage, idb, events } = load();
  assert.equal(store.state('a'), 'idle');
  assert.equal(store.get('a'), null, 'nothing before opening');
  await store.open('a');
  assert.equal(store.state('a'), 'ready');
  assert.deepEqual(store.get('a'), { sales: [], offers: [] });
  assert.equal(store.peek('a'), null, 'never saved');
  assert.ok(events.some((d) => d.loaded));

  await store.set('a', { sales: [sale('s1'), sale('s2')], offers: [{ id: 'o1' }], receiptCounters: { '2026-12': 2 } });
  assert.equal(storage.getItem(JOURNAL + 'a'), null, 'journal removed once saved');
  assert.equal(storage.getItem(MARKER + 'a'), '1');
  const saved = await readState(idb, 'a');
  assert.equal(saved.sales.length, 2);
  assert.deepEqual(saved.state.order, ['s1', 's2']);

  const reopened = load({ idb, storage });
  await reopened.store.open('a');
  assert.deepEqual(JSON.parse(reopened.store.peek('a')), {
    sales: [sale('s1'), sale('s2')],
    offers: [{ id: 'o1' }],
    receiptCounters: { '2026-12': 2 },
  });
});

test('commits write only changed rows and remove deleted sales', async () => {
  const { store, idb, storage } = load();
  await store.open('k');
  await store.set('k', { sales: [sale('s1'), sale('s2'), sale('s3')], offers: [] });
  const data = structuredClone(store.get('k'));
  data.sales[1].client = 'Editado';
  data.sales.splice(2, 1);
  const pending = store.set('k', data);
  assert.notEqual(storage.getItem(JOURNAL + 'k'), null, 'journal kept while the commit is in flight');
  const waiting = store.saved('k');
  await pending;
  await waiting;
  const saved = await readState(idb, 'k');
  assert.deepEqual(saved.sales.map((s) => JSON.parse(s).id).sort(), ['s1', 's2']);
  assert.equal(JSON.parse(saved.sales.find((s) => JSON.parse(s).id === 's2')).client, 'Editado');
  await store.saved('k');
});

test('sales without a usable id still get their own row and keep their order', async () => {
  const { store, idb, storage } = load();
  await store.open('n');
  const sales = [sale('x'), { client: 'sin id' }, sale('x'), { id: '\u0000raro' }];
  await store.set('n', { sales, offers: [] });
  const reopened = load({ idb, storage });
  await reopened.store.open('n');
  assert.deepEqual(reopened.store.get('n').sales, sales);
});

test('the old localStorage copy is imported once, verified and removed', async () => {
  const legacy = { sales: [sale('old')], offers: [], receiptCounters: { '2026-11': 7 } };
  const storage = new MemoryStorage({ acc: JSON.stringify(legacy) });
  const { store, idb } = load({ storage });
  await store.open('acc');
  assert.deepEqual(store.get('acc'), legacy);
  assert.equal(storage.getItem('acc'), null, 'legacy blob removed');
  assert.equal(storage.getItem(MARKER + 'acc'), '1');
  assert.equal((await readState(idb, 'acc')).sales.length, 1);
});

test('a legacy copy written after migration is merged, keeping the highest counters', async () => {
  const storage = new MemoryStorage();
  const { store, idb } = load({ storage });
  await store.open('m');
  await store.set('m', {
    sales: [sale('a', { createdAt: '2026-12-01T00:00:00Z' }), sale('b')],
    offers: [],
    inventory: [{ id: 'i1', qty: 1 }],
    receiptCounters: { '2026-12': 5 },
  });
  // An older version writes its own copy without "b" and with a newer edit of "a".
  storage.setItem(
    'm',
    JSON.stringify({
      sales: [sale('a', { createdAt: '2026-12-01T00:00:00Z', saleEditedAt: '2026-12-02T00:00:00Z', client: 'Nuevo' }), sale('c')],
      offers: [],
      inventory: [{ id: 'i2', qty: 3 }],
      receiptCounters: { '2026-12': 3, '2026-11': 9 },
    })
  );
  const merged = store.get('m');
  assert.deepEqual(merged.sales.map((s) => s.id).sort(), ['a', 'b', 'c']);
  assert.equal(merged.sales.find((s) => s.id === 'a').client, 'Nuevo');
  assert.deepEqual(merged.receiptCounters, { '2026-12': 5, '2026-11': 9 });
  assert.deepEqual(merged.inventory.map((r) => r.id).sort(), ['i1', 'i2']);
  assert.equal(store.get('m'), merged, 'same legacy copy is adopted only once');
  await store.saved('m');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(storage.getItem('m'), null, 'legacy copy removed after it is saved');
  const saved = await readState(idb, 'm');
  assert.ok(saved.backups.some((b) => b.reason === 'legacy-import'), 'previous copy backed up');
});

test('legacy merge keeps cloud versions and queues migration of new records', async () => {
  const storage = new MemoryStorage();
  const { store } = load({ storage });
  await store.open('c');
  await store.set('c', {
    sales: [sale('synced', { createdAt: '2026-12-01T00:00:00Z' }), sale('draft', { status: 'Borrador' })],
    offers: [],
    receiptCounters: { '2026-12': 2 },
    cloud: { versions: { sales: { synced: 3 } }, imported: true },
  });
  storage.setItem(
    'c',
    JSON.stringify({
      sales: [sale('synced', { client: 'local', saleEditedAt: '2027-01-01T00:00:00Z' }), sale('nueva'), sale('draft2', { status: 'Borrador' })],
      offers: [],
      receiptCounters: { '2026-12': 4 },
      cloud: { pending: { id: 'p1' } },
    })
  );
  const merged = store.get('c');
  assert.equal(merged.sales.find((s) => s.id === 'synced').client, 'Cliente synced', 'cloud version wins');
  assert.equal(merged.cloud.imported, false);
  assert.deepEqual(merged.cloud.pending, { id: 'p1' });
  assert.ok(merged.cloud.migration.sales.includes('nueva'));
  assert.ok(!merged.cloud.migration.sales.includes('draft2'), 'drafts are not migrated');
  assert.deepEqual(merged.cloud.migration.counters, ['2026-12']);
  await store.saved('c');
});

test('two different pending cloud requests are refused instead of merged', async () => {
  const storage = new MemoryStorage();
  const { store } = load({ storage });
  await store.open('p');
  await store.set('p', { sales: [], offers: [], cloud: { pending: { id: 'uno' } } });
  storage.setItem('p', JSON.stringify({ sales: [], offers: [], cloud: { pending: { id: 'dos' } } }));
  assert.throws(() => store.get('p'), /dos solicitudes de nube/);
});

test('an interrupted commit is replayed from its journal on the next start', async () => {
  const storage = new MemoryStorage();
  const { store, idb } = load({ storage });
  await store.open('j');
  await store.set('j', { sales: [sale('s1')], offers: [] });
  const { state } = await readState(idb, 'j');
  storage.setItem(
    JOURNAL + 'j',
    JSON.stringify({
      jid: 'interrumpido',
      parents: [state.jid],
      full: false,
      rest: JSON.stringify({ sales: 0, offers: [] }),
      order: ['s1', 's2'],
      puts: { s2: sale('s2') },
      deletes: [],
    })
  );
  const reopened = load({ idb, storage });
  await reopened.store.open('j');
  assert.deepEqual(reopened.store.get('j').sales.map((s) => s.id), ['s1', 's2']);
  assert.equal(storage.getItem(JOURNAL + 'j'), null);
});

test('a journal already applied is just removed', async () => {
  const storage = new MemoryStorage();
  const { store, idb } = load({ storage });
  await store.open('d');
  await store.set('d', { sales: [sale('s1')], offers: [] });
  const { state } = await readState(idb, 'd');
  storage.setItem(JOURNAL + 'd', JSON.stringify({ jid: state.jid, parents: [], full: false, rest: '{}', order: [], puts: {}, deletes: [] }));
  const reopened = load({ idb, storage });
  await reopened.store.open('d');
  assert.deepEqual(reopened.store.get('d').sales, [sale('s1')]);
  assert.equal(storage.getItem(JOURNAL + 'd'), null);
});

test('a stale journal from another writer is backed up and never replaces newer data', async () => {
  const storage = new MemoryStorage();
  const { store, idb } = load({ storage });
  await store.open('s');
  await store.set('s', { sales: [sale('nuevo')], offers: [] });
  storage.setItem(
    JOURNAL + 's',
    JSON.stringify({ jid: 'viejo', parents: ['otro'], full: true, rest: JSON.stringify({ sales: 0, offers: [] }), order: [], puts: {}, deletes: [] })
  );
  const reopened = load({ idb, storage });
  await reopened.store.open('s');
  assert.deepEqual(reopened.store.get('s').sales, [sale('nuevo')]);
  const { backups } = await readState(idb, 's');
  assert.ok(backups.some((b) => b.reason === 'stale-journal'));
  assert.equal(storage.getItem(JOURNAL + 's'), null);
});

test('unreadable or orphan journals stop the load instead of overwriting sales', async () => {
  const broken = load({ storage: new MemoryStorage({ [JOURNAL + 'x']: '{no es json' }) });
  await broken.store.open('x');
  assert.equal(broken.store.state('x'), 'error');
  assert.match(broken.store.error('x').message, /diario de recuperación/);
  assert.throws(() => broken.store.get('x'), /diario de recuperación/);

  const orphan = load({
    storage: new MemoryStorage({ [JOURNAL + 'y']: JSON.stringify({ jid: 'j', parents: [], full: false, rest: '{}', order: [], puts: {}, deletes: [] }) }),
  });
  await orphan.store.open('y');
  assert.match(orphan.store.error('y').message, /Falta la copia base/);
});

test('a marker without its database is reported, not treated as an empty account', async () => {
  const { store } = load({ storage: new MemoryStorage({ [MARKER + 'z']: '1' }) });
  await store.open('z');
  assert.equal(store.state('z'), 'error');
  assert.match(store.error('z').message, /Falta la base local/);
});

test('without IndexedDB the previous localStorage behaviour is kept', async () => {
  const storage = new MemoryStorage({ l: JSON.stringify({ sales: [sale('s1')], offers: [] }) });
  const { store } = load({ storage, withIndexedDB: false });
  await store.open('l');
  assert.deepEqual(store.get('l').sales, [sale('s1')]);
  await store.set('l', { sales: [], offers: [] });
  assert.equal(storage.getItem('l'), '{"sales":[],"offers":[]}');
  assert.equal((await store.usage()).backend, 'localStorage');

  const migrated = load({ storage: new MemoryStorage({ [MARKER + 'q']: '1' }), withIndexedDB: false });
  await migrated.store.open('q');
  assert.match(migrated.store.error('q').message, /No se pudo abrir la base/);
});

test('invalid data and saving before opening are refused', async () => {
  const { store } = load();
  assert.throws(() => store.set('w', { sales: [] }), /Espera a que se abran/);
  await store.open('w');
  assert.throws(() => store.set('w', { offers: [] }), /No se pudo leer el almacenamiento/);
  assert.throws(() => store.set('w', null), /No se pudo leer el almacenamiento/);
});

test('write() replaces data like another session and notifies listeners', async () => {
  const { store, events, doc, channel } = load();
  const seen = [];
  const stop = store.onChange((key, detail) => seen.push([key, detail]));
  const savedEvents = [];
  doc.addEventListener('lunivo-suite-saved', (e) => savedEvents.push(e.detail.key));
  await store.write('r', JSON.stringify({ sales: [sale('s1')], offers: [] }));
  assert.deepEqual(store.get('r').sales, [sale('s1')]);
  assert.ok(seen.some(([key, detail]) => key === 'r' && detail.external));
  assert.ok(events.some((d) => d.key === 'r' && d.external));
  assert.deepEqual(savedEvents, ['r']);
  assert.deepEqual(channel.sent, [{ key: 'r' }]);
  stop();
  const before = seen.length;
  await store.write('r', { sales: [], offers: [] });
  assert.equal(seen.length, before, 'listener removed');
  assert.equal(store.version('r') > 1, true);
  await store.saved('never-opened');
});

test('a change saved by another tab is reloaded from IndexedDB', async () => {
  const idb = new IDBFactory();
  const storage = new MemoryStorage();
  const first = load({ idb, storage });
  await first.store.open('t');
  await first.store.set('t', { sales: [sale('s1')], offers: [] });
  const second = load({ idb, storage });
  await second.store.open('t');
  await second.store.set('t', { sales: [sale('s1'), sale('s2')], offers: [] });
  await first.channel.onmessage({ data: { key: 't' } });
  assert.deepEqual(first.store.get('t').sales.map((s) => s.id), ['s1', 's2']);
  await first.channel.onmessage({ data: { key: 'desconocida' } });
});

test('usage() reports local and database use and warns near the limit', async () => {
  const storage = new MemoryStorage({ grande: 'x'.repeat(3600000) });
  const { store } = load({ storage });
  await store.open('u');
  await store.set('u', { sales: [sale('s1'), sale('s2')], offers: [] });
  const report = await store.usage();
  assert.equal(report.sales, 2);
  assert.equal(report.localLimit, 5000000);
  assert.ok(report.local >= 3600000);
  assert.equal(report.warning, true);
  assert.equal(report.backend, 'indexedDB');
  assert.equal(store.WARN, 0.7);
});

test('a failed journal write still saves the commit', async () => {
  const storage = new MemoryStorage();
  const { store, idb } = load({ storage });
  await store.open('f');
  storage.failWrites = true;
  await store.set('f', { sales: [sale('s1')], offers: [] });
  storage.failWrites = false;
  assert.equal((await readState(idb, 'f')).sales.length, 1);
});

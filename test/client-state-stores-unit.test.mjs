import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogSettingsStore } from '../client-src/model/serial-log-settings-store.js';
import { SerialLogHistoryStore } from '../client-src/model/serial-log-history-store.js';
import { PortListModel } from '../client-src/model/port-list-model.js';

const SETTINGS_KEY = 'dsh.serial-log.settings.v1';

function createStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      map.set(key, String(value));
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map),
  };
}

test('SerialLogSettingsStore: loads defaults without storage', () => {
  const store = new SerialLogSettingsStore(createStorage());

  store.load();

  assert.equal(store.get().maxLines, 100000);
  assert.equal(store.get().defaultBaudRate, 115200);
  assert.deepEqual(store.getErrors(), []);
});

test('SerialLogSettingsStore: invalid stored values fall back and report field errors', () => {
  const store = new SerialLogSettingsStore(
    createStorage({ [SETTINGS_KEY]: JSON.stringify({ maxLines: -5 }) }),
  );

  store.load();

  assert.equal(store.get().maxLines, 100000);
  assert.ok(
    store.getErrors().some((error) => error.field === 'maxLines'),
    `expected a maxLines field error, got ${JSON.stringify(store.getErrors())}`,
  );
});

test('SerialLogHistoryStore: newest first, deduped by key, capped at the history limit', () => {
  const storage = createStorage();
  const store = new SerialLogHistoryStore(storage);

  for (let index = 0; index < 35; index++) {
    store.remember({ key: `k${index}`, path: `COM${index}`, baudRate: 115200 });
  }
  store.remember({ key: 'k34', path: 'COM99', baudRate: 9600 });

  assert.equal(store.list().length, 30);
  assert.equal(store.list()[0].key, 'k34');
  assert.equal(store.list()[0].path, 'COM99');
});

test('SerialLogHistoryStore: clear drops entries and persists the empty list', () => {
  const storage = createStorage();
  const store = new SerialLogHistoryStore(storage);
  store.remember({ key: 'k1', path: 'COM7', baudRate: 115200 });

  store.clear();

  assert.deepEqual(store.list(), []);
  assert.equal(storage.getItem('dsh.serial-log.session-history.v1'), '[]');
});

test('PortListModel: refresh publishes ports and select keeps the chosen stable id', async () => {
  const model = new PortListModel(async () => ({
    ok: true,
    value: { ports: [{ path: 'COM7', kind: 'native', stableId: 's7' }] },
  }));

  await model.refresh();

  assert.equal(model.getSnapshot().status, 'ready');
  assert.equal(model.getSnapshot().ports.length, 1);
  assert.equal(model.getSnapshot().ports[0].path, 'COM7');

  model.select('s7');
  assert.equal(model.getSnapshot().selectedStableId, 's7');

  model.dispose();
});

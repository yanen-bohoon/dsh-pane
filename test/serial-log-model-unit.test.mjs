import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogModel } from '../client-src/model/serial-log-model.js';
import { SerialLogSettingsStore } from '../client-src/model/serial-log-settings-store.js';
import { SerialLogHistoryStore } from '../client-src/model/serial-log-history-store.js';

function createStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function createModel(overrides = {}) {
  const portModel = {
    getSnapshot: () => ({
      status: 'ready',
      ports: [],
      error: null,
      selectedStableId: null,
      lastUpdated: null,
    }),
    subscribe: () => () => {},
  };
  return new SerialLogModel({
    portModel,
    openSession: async () => ({ ok: true }),
    closeSession: async () => ({ ok: true }),
    openWebSocket: () => ({ close() {} }),
    settingsStore: new SerialLogSettingsStore(createStorage()),
    historyStore: new SerialLogHistoryStore(createStorage()),
    now: () => 1000,
    ...overrides,
  });
}

test('SerialLogModel: requires a port model and session callbacks', () => {
  assert.throws(() => new SerialLogModel(), /port model/);
  assert.throws(
    () => new SerialLogModel({
      portModel: { getSnapshot() {}, subscribe() {} },
    }),
    /session and stream callbacks/,
  );
});

test('SerialLogModel: starts from a ready snapshot with settings applied', () => {
  const model = createModel();

  const snapshot = model.getSnapshot();
  assert.equal(snapshot.sendMode, 'composer');
  assert.equal(snapshot.layout, 'single');
  assert.deepEqual(snapshot.sessions, []);
  assert.deepEqual(snapshot.tabs, []);
  assert.equal(snapshot.settings.maxLines, 100000);

  model.dispose();
});

test('SerialLogModel: exposes recentHistory alongside archived history', () => {
  const model = createModel();

  const snapshot = model.getSnapshot();
  assert.ok(Array.isArray(snapshot.recentHistory));
  assert.ok(Array.isArray(snapshot.archivedHistory));

  model.dispose();
});

test('SerialLogModel: updateSshProfile forwards the patch and merges the result', async () => {
  const calls = [];
  const model = createModel({
    sshProfileUpdate: async (request) => {
      calls.push(request);
      return {
        ok: true,
        value: {
          profile: { id: 'p1', alias: 'mac', host: 'h2', user: 'u', port: 22, keyStatus: 'managed' },
        },
      };
    },
  });

  const result = await model.updateSshProfile('p1', { host: 'h2' });

  assert.equal(result.ok, true);
  assert.deepEqual(calls[0], { projectKey: null, profileId: 'p1', patch: { host: 'h2' } });
  model.dispose();
});

test('SerialLogModel: subscribe emits the current snapshot once and unsubscribes', () => {
  const model = createModel();
  const seen = [];
  const unsubscribe = model.subscribe(() => seen.push(model.getSnapshot()));

  assert.equal(typeof unsubscribe, 'function');
  assert.equal(seen.length, 1, 'subscribe must emit the current snapshot once');
  assert.equal(seen[0], model.getSnapshot());

  unsubscribe();
  model.dispose();
});

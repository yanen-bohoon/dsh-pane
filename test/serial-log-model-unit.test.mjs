import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogModel } from '../client-src/model/serial-log-model.js';
import { SerialLogSettingsStore } from '../client-src/model/serial-log-settings-store.js';
import { SerialLogHistoryStore } from '../client-src/model/serial-log-history-store.js';
import { SerialLogDeviceStore } from '../client-src/model/serial-log-device-store.js';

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
    refresh: () => {},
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

const LINE = Object.freeze({ text: 'boot', hostTime: null, source: null, kind: null });

function seedHistory(items) {
  const store = new SerialLogHistoryStore(createStorage());
  for (const item of items) store.remember(item);
  return store;
}

test('SerialLogModel: the history browser hides rows that could never render', () => {
  const historyStore = seedHistory([
    { key: 'serial:with-lines', transport: 'serial', path: 'COM7', archivedAt: 1, lines: [LINE] },
    { key: 'serial:empty', transport: 'serial', path: 'COM8', archivedAt: 1, lines: [] },
    { key: 'ssh:no-record', transport: 'ssh', terminal: true, host: 'h', user: 'u', port: 22, archivedAt: 1, lastSessionId: '', lines: [] },
    { key: 'ssh:has-record', transport: 'ssh', terminal: true, host: 'h', user: 'u', port: 22, archivedAt: 1, lastSessionId: 's-9', lines: [] },
  ]);
  const model = createModel({ historyStore, projectKey: 'io-workbench-default' });

  const keys = model.getSnapshot().historyBrowser.entries.map((entry) => entry.key).sort();
  assert.deepEqual(keys, ['serial:with-lines', 'ssh:has-record']);

  model.dispose();
});

test('SerialLogModel: session/list carries the resolved project key', async () => {
  const calls = [];
  const model = createModel({
    projectKey: 'C:/work/a',
    listSessions: async (request) => {
      calls.push(request);
      return { ok: true, value: { sessions: [] } };
    },
  });

  await model.refreshSessions();
  assert.deepEqual(calls[0], { projectKey: 'C:/work/a', scopeLevel: 'project' });

  model.dispose();
});

test('SerialLogModel: switching project drops sessions the Host no longer reports', async () => {
  let sessions = [{
    id: 's1', transport: 'serial', path: 'COM18', state: 'connected', baudRate: 115200, projectKey: 'C:/work/a',
  }];
  const model = createModel({
    projectKey: 'C:/work/a',
    listSessions: async () => ({ ok: true, value: { sessions } }),
  });

  await model.refreshSessions();
  assert.deepEqual(model.getSnapshot().sessions.map((session) => session.id), ['s1']);

  // The Host now answers for another workspace, so the old record is gone.
  sessions = [];
  model.setProjectKey('C:/work/b');
  await new Promise((resolve) => { setTimeout(resolve, 0); });

  assert.deepEqual(model.getSnapshot().sessions, []);
  assert.deepEqual(model.getSnapshot().tabs, []);

  model.dispose();
});

test('SerialLogModel: a session the panel opens is adopted though the Host echoes no project key', async () => {
  const model = createModel({
    projectKey: 'C:/work/a',
    openSession: async () => ({
      ok: true,
      value: { session: { id: 's1', transport: 'serial', path: 'COM18', baudRate: 115200 } },
    }),
  });

  await model.openPort({ path: 'COM18', baudRate: 115200 });

  assert.deepEqual(model.getSnapshot().sessions.map((session) => session.id), ['s1']);

  model.dispose();
});

test('SerialLogModel: a session from another project is never adopted', () => {
  const model = createModel({ projectKey: 'C:/work/a' });

  assert.equal(model.attachSession({ id: 'x', transport: 'serial', path: 'COM9', projectKey: 'C:/work/b' }), false);
  assert.equal(model.attachSession({ id: 'y', transport: 'serial', path: 'COM8' }), false);
  assert.deepEqual(model.getSnapshot().sessions, []);

  model.dispose();
});

test('SerialLogModel: a session the Host reports keeps its card and device under that project', async () => {
  const model = createModel({
    listSessions: async () => ({
      ok: true,
      value: {
        projectKey: 'C:/work/a',
        sessions: [{
          id: 'ssh-1',
          transport: 'ssh',
          host: 'h',
          user: 'u',
          port: 22,
          terminal: true,
          state: 'connected',
          projectKey: 'C:/work/a',
        }],
      },
    }),
  });

  await model.refreshSessions();
  const snapshot = model.getSnapshot();

  assert.deepEqual(snapshot.sessions.map((session) => session.id), ['ssh-1']);
  assert.deepEqual(
    snapshot.reusableDevices.map((entry) => `${entry.user}@${entry.host}:${entry.port}`),
    ['u@h:22'],
    'the device list keeps the device behind the card',
  );
  assert.ok(snapshot.recentHistory.some((entry) => entry.lastSessionId === 'ssh-1'));

  model.dispose();
});

test('SerialLogModel: switching sessions re-lists and restores the original project', async () => {
  const projects = { 'session-a': 'C:/work/a', 'session-b': 'C:/work/b' };
  const sessions = [{
    id: 'ssh-a',
    transport: 'ssh',
    host: 'h',
    user: 'u',
    port: 22,
    terminal: true,
    state: 'connected',
    projectKey: 'C:/work/a',
  }];
  const model = createModel({
    dshSessionId: 'session-a',
    listSessions: async (request) => {
      const projectKey = projects[request.dshSessionId] ?? 'io-workbench-default';
      return {
        ok: true,
        value: {
          projectKey,
          sessions: sessions.filter((session) => session.projectKey === projectKey),
        },
      };
    },
  });

  await model.refreshSessions();
  assert.deepEqual(model.getSnapshot().sessions.map((session) => session.id), ['ssh-a']);

  model.setDshSessionId('session-b');
  // The switch itself is synchronous: the scoped lists clear before the Host
  // answers, so the panel can repaint without rebuilding every session view.
  assert.deepEqual(model.getSnapshot().reusableDevices, []);
  assert.deepEqual(model.getSnapshot().history, []);
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  assert.deepEqual(model.getSnapshot().sessions, []);
  assert.deepEqual(model.getSnapshot().reusableDevices, []);

  model.setDshSessionId('session-a');
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  assert.deepEqual(model.getSnapshot().sessions.map((session) => session.id), ['ssh-a']);
  assert.deepEqual(
    model.getSnapshot().reusableDevices.map((entry) => `${entry.user}@${entry.host}:${entry.port}`),
    ['u@h:22'],
    'coming back to a session restores its card and its device',
  );

  model.dispose();
});

test('SerialLogModel: devices and history have separate lifetimes', async () => {
  const ssh = {
    id: 'ssh-1',
    transport: 'ssh',
    host: 'h',
    user: 'u',
    port: 22,
    terminal: true,
    state: 'connected',
    projectKey: 'C:/work/a',
  };
  const make = () => createModel({
    listSessions: async () => ({
      ok: true,
      value: { projectKey: 'C:/work/a', sessions: [ssh] },
    }),
  });

  // Forgetting a history record must not forget the device.
  const historyFirst = make();
  await historyFirst.refreshSessions();
  const device = historyFirst.getSnapshot().reusableDevices[0];
  historyFirst.deleteHistoryEntry(historyFirst.getSnapshot().recentHistory[0].key);
  assert.deepEqual(historyFirst.getSnapshot().recentHistory, []);
  assert.deepEqual(historyFirst.getSnapshot().reusableDevices.map((entry) => entry.key), [device.key]);
  historyFirst.dispose();

  // Forgetting a device must not erase the session records that mention it.
  const deviceFirst = make();
  await deviceFirst.refreshSessions();
  const historyKey = deviceFirst.getSnapshot().recentHistory[0].key;
  await deviceFirst.deleteDeviceRecord(deviceFirst.getSnapshot().reusableDevices[0].key);
  assert.deepEqual(deviceFirst.getSnapshot().reusableDevices, []);
  assert.deepEqual(deviceFirst.getSnapshot().recentHistory.map((entry) => entry.key), [historyKey]);
  deviceFirst.dispose();
});

test('SerialLogModel: a deleted device does not come back on the next load', async () => {
  const storage = createStorage();
  const historyStore = new SerialLogHistoryStore(storage);
  historyStore.remember({
    key: 'ssh:ssh-1',
    transport: 'ssh',
    host: 'h',
    user: 'u',
    port: 22,
    terminal: true,
    projectKey: 'io-workbench-default',
    lastSessionId: 'ssh-1',
    lastUsedAt: 10,
    lines: [LINE],
  });

  const first = createModel({
    historyStore,
    deviceStore: new SerialLogDeviceStore(storage),
    projectKey: 'io-workbench-default',
  });
  const device = first.getSnapshot().reusableDevices[0];
  assert.ok(device, 'a fresh device store seeds from existing history');
  await first.deleteDeviceRecord(device.key);
  assert.deepEqual(first.getSnapshot().reusableDevices, []);
  first.dispose();

  const second = createModel({
    historyStore,
    deviceStore: new SerialLogDeviceStore(storage),
    projectKey: 'io-workbench-default',
  });
  assert.deepEqual(
    second.getSnapshot().reusableDevices,
    [],
    'a device the user deleted stays deleted; seeding happens once',
  );
  second.dispose();
});

// ──── Receive-line throttle ───────────────────────────────────────────────────────

// A stand-in for the per-session stream socket: the model opens streams through
// `openWebSocket`, and these cases drive frames through it.
function createStreamSocket() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
    removeEventListener(type, listener) {
      listeners.set(type, (listeners.get(type) ?? []).filter(item => item !== listener));
    },
    send() {},
    close() {},
    message(frame) {
      for (const listener of [...(listeners.get('message') ?? [])]) {
        listener({ data: JSON.stringify(frame) });
      }
    },
  };
}

function attachConnectedSession(model, socket) {
  assert.equal(model.attachSession({
    id: 's1',
    transport: 'serial',
    path: 'COM18',
    baudRate: 115200,
    state: 'connected',
    projectKey: 'io-workbench-default',
  }), true);
  socket.message({
    type: 'snapshot',
    session: { id: 's1', path: 'COM18', baudRate: 115200 },
    lines: [],
    droppedLines: 0,
  });
}

test('SerialLogModel: a burst repaints once when the 100 ms window ends, and not before', async () => {
  const socket = createStreamSocket();
  const model = createModel({ projectKey: 'io-workbench-default', openWebSocket: () => socket });
  attachConnectedSession(model, socket);

  let notifies = 0;
  model.subscribe(() => { notifies += 1; });
  notifies = 0;

  // The first receiving frame lands immediately and opens the window.
  socket.message({ type: 'data', lines: [{ text: 'window-0', hostTime: 0 }] });
  assert.equal(notifies, 1, 'the first frame repaints immediately');
  for (let index = 1; index < 20; index += 1) {
    socket.message({ type: 'data', lines: [{ text: `window-${index}`, hostTime: index }] });
  }
  assert.equal(notifies, 1, 'the rest of the burst waits behind the window');
  assert.equal(model.getSnapshot().sessions[0].lines.length, 20, 'the snapshot is fresh while the repaint is deferred');

  // Nothing else asks the pane to repaint, so the window ending is the only way
  // the tail of this burst can reach the screen.
  await new Promise((resolve) => { setTimeout(resolve, 150); });
  assert.equal(notifies, 2, 'the window ends with exactly one repaint');

  // One deferred repaint per window, not a repeating ticker.
  await new Promise((resolve) => { setTimeout(resolve, 150); });
  assert.equal(notifies, 2, 'and no second repaint follows it');

  model.dispose();
});

test('SerialLogModel: dispose clears the pending repaint timer instead of letting it fire', async () => {
  // The timer is private, and the `#disposed` guard would swallow its callback
  // anyway, so clearTimeout is the only place the release shows up: dispose has
  // to release the timer it armed instead of leaving a released panel scheduled
  // to wake up.
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const live = new Set();
  globalThis.setTimeout = (...args) => {
    const handle = realSetTimeout(...args);
    live.add(handle);
    return handle;
  };
  globalThis.clearTimeout = (handle) => {
    live.delete(handle);
    return realClearTimeout(handle);
  };

  try {
    const socket = createStreamSocket();
    const model = createModel({ projectKey: 'io-workbench-default', openWebSocket: () => socket });
    attachConnectedSession(model, socket);

    let notifies = 0;
    model.subscribe(() => { notifies += 1; });
    notifies = 0;

    // Open the window, then defer one repaint behind it.
    socket.message({ type: 'data', lines: [{ text: 'queued-0', hostTime: 0 }] });
    live.clear();
    socket.message({ type: 'data', lines: [{ text: 'queued-1', hostTime: 1 }] });
    const pending = [...live];
    assert.equal(pending.length, 1, 'the deferred repaint is one pending timer');
    assert.equal(notifies, 1, 'only the immediate repaint happened so far');

    model.dispose();
    assert.equal(live.has(pending[0]), false, 'dispose must clear the pending repaint timer');

    // The disposed guard swallows the callback too, but the timer itself has to
    // be gone: otherwise a released panel is still scheduled to wake up.
    await new Promise((resolve) => { setTimeout(resolve, 150); });
    assert.equal(notifies, 1, 'nothing repaints after the panel is gone');
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
});

test('SerialLogModel: history is scoped to the caller project, never to "all"', async () => {
  const historyStore = seedHistory([
    { key: 'serial:a', transport: 'serial', path: 'COM7', projectKey: 'proj-a', archivedAt: 1, lines: [LINE] },
    { key: 'serial:b', transport: 'serial', path: 'COM8', projectKey: 'proj-b', archivedAt: 1, lines: [LINE] },
    { key: 'serial:unscoped', transport: 'serial', path: 'COM9', archivedAt: 1, lines: [LINE] },
  ]);

  const scoped = createModel({ historyStore, projectKey: 'proj-a' });
  assert.deepEqual(scoped.getSnapshot().recentHistory.map((entry) => entry.key), ['serial:a']);
  scoped.dispose();

  const anonymous = createModel({
    historyStore,
    listSessions: async () => ({ ok: true, value: { projectKey: 'io-workbench-default', sessions: [] } }),
  });
  assert.deepEqual(
    anonymous.getSnapshot().recentHistory.map((entry) => entry.key),
    [],
    'before the Host reports a project the panel shows nothing',
  );
  await anonymous.refreshSessions();
  assert.deepEqual(
    anonymous.getSnapshot().recentHistory.map((entry) => entry.key),
    ['serial:unscoped'],
    'the Host reported the default project, so only the unscoped record is visible',
  );
  anonymous.dispose();
});

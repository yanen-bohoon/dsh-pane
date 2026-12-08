import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HistoryBrowserModel } from '../client-src/model/history-browser-model.js';

function entry(key, overrides = {}) {
  return { key, transport: 'ssh', terminal: true, lastSessionId: `session-${key}`, ...overrides };
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('HistoryBrowserModel: open/close/hide drive the open flag and notify once', () => {
  let changes = 0;
  const model = new HistoryBrowserModel({ entries: () => [], onChange: () => { changes += 1; } });

  model.open();
  assert.equal(model.isOpen, true);
  model.close();
  assert.equal(model.isOpen, false);
  assert.equal(changes, 2);

  assert.equal(model.hide(), false, 'hiding an already-closed browser is a no-op');
  assert.equal(changes, 2);
});

test('HistoryBrowserModel: open selects the first entry and loads its archive', async () => {
  const model = new HistoryBrowserModel({
    entries: () => [entry('a'), entry('b')],
    fetchArchive: async ({ sessionId }) => ({ value: { archive: { sessionId, lines: [] } } }),
  });

  model.open();
  await Promise.resolve();
  await Promise.resolve();

  const snapshot = model.getSnapshot();
  assert.equal(snapshot.historyOpen, true);
  assert.equal(snapshot.historyBrowser.selectedKey, 'a');
  assert.equal(snapshot.historyBrowser.loading, false);
  assert.equal(snapshot.historyBrowser.archive.sessionId, 'session-a');
});

test('HistoryBrowserModel: a plain serial row has no archive to load', async () => {
  let calls = 0;
  const model = new HistoryBrowserModel({
    entries: () => [entry('serial', { transport: 'serial' })],
    fetchArchive: async () => { calls += 1; return { value: { archive: null } }; },
  });

  model.open();
  await Promise.resolve();

  assert.equal(calls, 0);
  assert.equal(model.getSnapshot().historyBrowser.archive, null);
});

test('HistoryBrowserModel: selecting an unknown key changes nothing', () => {
  const model = new HistoryBrowserModel({ entries: () => [entry('a')] });

  model.select('missing');

  assert.equal(model.getSnapshot().historyBrowser.selectedKey, null);
});

test('HistoryBrowserModel: a stale archive reply is dropped after the selection moves', async () => {
  const first = deferred();
  const model = new HistoryBrowserModel({
    entries: () => [entry('a'), entry('b')],
    fetchArchive: ({ sessionId }) => (sessionId === 'session-a' ? first.promise : Promise.resolve({ value: { archive: { id: 'b' } } })),
  });

  model.select('a');
  model.select('b');
  first.resolve({ value: { archive: { id: 'a' } } });
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(model.getSnapshot().historyBrowser.archive.id, 'b');
});

test('HistoryBrowserModel: resync keeps a valid selection and re-derives a deleted one', () => {
  let entries = [entry('a'), entry('b')];
  const model = new HistoryBrowserModel({ entries: () => entries });

  model.open();
  assert.equal(model.getSnapshot().historyBrowser.selectedKey, 'a');

  entries = [entry('b')];
  model.resync();
  assert.equal(model.getSnapshot().historyBrowser.selectedKey, 'b');

  entries = [];
  model.resync();
  assert.equal(model.getSnapshot().historyBrowser.selectedKey, null);
});

test('HistoryBrowserModel: a failed archive fetch becomes a readable error, not a throw', async () => {
  const model = new HistoryBrowserModel({
    entries: () => [entry('a')],
    fetchArchive: async () => { throw new Error('gone'); },
  });

  model.open();
  await Promise.resolve();
  await Promise.resolve();

  const snapshot = model.getSnapshot().historyBrowser;
  assert.equal(snapshot.loading, false);
  assert.equal(snapshot.archive, null);
  assert.equal(typeof snapshot.error, 'string');
});

test('HistoryBrowserModel: hex is per serial entry and selects the row it turns on', () => {
  const serial = (key) => entry(key, { transport: 'serial', terminal: false, lastSessionId: '' });
  const model = new HistoryBrowserModel({
    entries: () => [serial('a'), serial('b')],
  });

  model.toggleHex('a');
  assert.deepEqual(model.getSnapshot().historyBrowser.hexKeys, ['a']);
  assert.equal(model.getSnapshot().historyBrowser.selectedKey, 'a', 'turning hex on shows its effect');

  model.toggleHex('b');
  assert.deepEqual([...model.getSnapshot().historyBrowser.hexKeys].sort(), ['a', 'b'], 'each row keeps its own mode');

  model.toggleHex('a');
  assert.deepEqual(model.getSnapshot().historyBrowser.hexKeys, ['b']);
});

test('HistoryBrowserModel: hex is refused for a terminal entry', () => {
  const model = new HistoryBrowserModel({ entries: () => [entry('t')] });

  model.toggleHex('t');
  assert.deepEqual(model.getSnapshot().historyBrowser.hexKeys, [], 'a terminal has no log lines to read as bytes');
  assert.equal(model.getSnapshot().historyBrowser.selectedKey, null);
});

test('HistoryBrowserModel: the Host saying "record gone" prunes the entry', async () => {
  const missing = [];
  const model = new HistoryBrowserModel({
    entries: () => [entry('a')],
    fetchArchive: async () => ({ ok: false, error: { code: 'ssh/archive-not-found', message: 'gone' } }),
    onMissing: (key) => missing.push(key),
  });

  model.open();
  await Promise.resolve();
  await Promise.resolve();

  assert.deepEqual(missing, ['a']);
  assert.equal(model.getSnapshot().historyBrowser.selectedKey, null);
  assert.equal(model.getSnapshot().historyBrowser.error, null, 'a pruned entry is not an error to show');
});

test('HistoryBrowserModel: a transport failure keeps the entry', async () => {
  const missing = [];
  const model = new HistoryBrowserModel({
    entries: () => [entry('a')],
    fetchArchive: async () => ({ ok: false, error: { code: 'ssh/archive-failed', message: 'io' } }),
    onMissing: (key) => missing.push(key),
  });

  model.open();
  await Promise.resolve();
  await Promise.resolve();

  assert.deepEqual(missing, [], 'a flaky RPC must not delete someone history');
  assert.equal(typeof model.getSnapshot().historyBrowser.error, 'string');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SshTerminalModel } from '../client-src/model/ssh-terminal-model.js';

function createModel(overrides = {}) {
  return new SshTerminalModel({
    sessionId: 'session-1',
    openSocket: () => null,
    sendInput: async () => ({ ok: true }),
    resize: async () => ({ ok: true }),
    ...overrides,
  });
}

test('SshTerminalModel: requires a session id and an openSocket function', () => {
  assert.throws(() => new SshTerminalModel(), /non-empty sessionId/);
  assert.throws(
    () => new SshTerminalModel({ sessionId: 's1' }),
    /openSocket function/,
  );
});

test('SshTerminalModel: starts in loading state with terminal defaults', () => {
  const model = createModel();

  const snapshot = model.getSnapshot();
  assert.equal(snapshot.status, 'loading');
  assert.equal(snapshot.connected, false);
  assert.equal(snapshot.cols, 120);
  assert.equal(snapshot.rows, 30);
  assert.deepEqual(snapshot.inputEvents, []);
  assert.equal(snapshot.stats, null);

  model.dispose();
});

test('SshTerminalModel: accepts explicit geometry and exposes subscribe', () => {
  const model = createModel({ cols: 80, rows: 24 });
  const seen = [];
  const unsubscribe = model.subscribe(() => seen.push(model.getSnapshot()));

  assert.equal(model.getSnapshot().cols, 80);
  assert.equal(model.getSnapshot().rows, 24);
  assert.equal(seen.length, 0, 'terminal model subscribe does not emit on attach');

  unsubscribe();
  model.dispose();
});

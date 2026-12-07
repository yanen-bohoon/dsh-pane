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

test('SshTerminalModel: a shell exit without a code is a normal disconnect, not an error', () => {
  const model = createModel();
  model.handleSocketMessage(JSON.stringify({ type: 'exit', code: null, signal: null }));

  const snapshot = model.getSnapshot();
  assert.equal(snapshot.status, 'disconnected');
  assert.equal(snapshot.connected, false);
  assert.equal(snapshot.error, null);

  model.dispose();
});

test('SshTerminalModel: a non-zero exit code is reported as an error', () => {
  const model = createModel();
  model.handleSocketMessage(JSON.stringify({ type: 'exit', code: 1, signal: null }));

  assert.equal(model.getSnapshot().status, 'error');
  assert.equal(model.getSnapshot().error.code, 'ssh/terminal-exit');

  model.dispose();
});

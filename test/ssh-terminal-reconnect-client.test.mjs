import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROJECT_KEY } from '../host/project-scope.js';
import {
  boot,
  prepare,
  loadEntry,
  makeRouter,
  fakeReact,
} from './client-harness.mjs';

function loadPlugin() {
  const loaded = loadEntry();
  const plugin = loaded.entry.factory((id) => {
    assert.equal(id, 'react');
    return fakeReact;
  });
  return { ...loaded, plugin };
}

class FakeTerminalAdapter {
  constructor({ reset = true, clear = false } = {}) {
    this.dataHandlers = [];
    this.resizeHandlers = [];
    this.writes = [];
    this.resetCalls = 0;
    this.clearCalls = 0;
    this.resizeCalls = [];
    if (reset) this.reset = () => { this.resetCalls += 1; };
    if (clear) this.clear = () => { this.clearCalls += 1; };
  }

  onData(handler) {
    this.dataHandlers.push(handler);
    return () => {
      this.dataHandlers = this.dataHandlers.filter((item) => item !== handler);
    };
  }

  onResize(handler) {
    this.resizeHandlers.push(handler);
    return () => {
      this.resizeHandlers = this.resizeHandlers.filter((item) => item !== handler);
    };
  }

  write(bytes) {
    this.writes.push(Buffer.from(bytes));
  }

  resize(cols, rows) {
    this.resizeCalls.push([cols, rows]);
  }
}

class FakeTerminalSocket {
  constructor(path = '') {
    this.path = path;
    this.binaryType = 'blob';
    this.closed = false;
    this.listeners = new Map();
  }

  addEventListener(type, handler) {
    const list = this.listeners.get(type) ?? [];
    list.push(handler);
    this.listeners.set(type, list);
  }

  close() {
    this.closed = true;
  }

  emit(type, event = {}) {
    for (const handler of [...(this.listeners.get(type) ?? [])]) handler(event);
  }
}

function makeModel(socket) {
  const { plugin } = loadPlugin();
  return new plugin.SshTerminalModel({
    sessionId: 'ssh-1',
    openSocket: () => socket,
    sendInput: () => ({ ok: true }),
    resize: () => ({ ok: true }),
  });
}

function waitFor(predicate, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error('timed out waiting for terminal reconnect'));
        return;
      }
      setTimeout(tick, 5);
    };
    tick();
  });
}

test('SshTerminalModel: ready snapshot resets the adapter before any live binary output', () => {
  const socket = new FakeTerminalSocket();
  const model = makeModel(socket);
  const adapter = new FakeTerminalAdapter();
  model.attach(adapter);
  socket.emit('open');

  const snapshot = '\x1b[31mSCREEN\x1b[0m';
  socket.emit('message', {
    data: JSON.stringify({
      type: 'ready',
      session: { id: 'ssh-1', transport: 'ssh', terminal: true, state: 'connected' },
      cols: 60,
      rows: 15,
      snapshot,
    }),
  });
  socket.emit('message', { data: new Uint8Array(Buffer.from('live bytes', 'utf8')) });

  assert.equal(adapter.resetCalls, 1);
  assert.deepEqual(adapter.resizeCalls, [[60, 15]]);
  assert.deepEqual(adapter.writes.map((chunk) => chunk.toString('utf8')), [snapshot, 'live bytes']);
  assert.equal(model.lastScreenSnapshot, snapshot);
  model.dispose();
});

test('SshTerminalModel: a screen frame clears replay bytes and becomes the new base state', () => {
  const socket = new FakeTerminalSocket();
  const model = makeModel(socket);
  const adapter = new FakeTerminalAdapter();
  model.attach(adapter);
  socket.emit('open');

  socket.emit('message', {
    data: JSON.stringify({
      type: 'ready',
      session: { id: 'ssh-1', transport: 'ssh', terminal: true, state: 'connected' },
      cols: 60,
      rows: 15,
    }),
  });
  // Legacy replay can arrive before the asynchronously generated screen
  // frame. It is written first, then the reset clears it.
  socket.emit('message', { data: new Uint8Array(Buffer.from('old replay bytes', 'utf8')) });
  socket.emit('message', {
    data: JSON.stringify({
      type: 'screen',
      snapshot: 'SNAPSHOT',
      cols: 80,
      rows: 24,
    }),
  });
  socket.emit('message', { data: new Uint8Array(Buffer.from('new live bytes', 'utf8')) });

  assert.equal(adapter.resetCalls, 1, 'the snapshot must reset the local terminal');
  assert.deepEqual(adapter.resizeCalls, [[80, 24]]);
  assert.deepEqual(adapter.writes.map((chunk) => chunk.toString('utf8')), [
    'old replay bytes',
    'SNAPSHOT',
    'new live bytes',
  ]);
  assert.equal(model.lastScreenSnapshot, 'SNAPSHOT');
  assert.equal(model.getSnapshot().cols, 80);
  assert.equal(model.getSnapshot().rows, 24);
  model.dispose();
});

test('SshTerminalModel: reattaching to an exited session shows error/disconnected but still renders the retained screen', () => {
  const socket = new FakeTerminalSocket();
  const model = makeModel(socket);
  const adapter = new FakeTerminalAdapter();
  model.attach(adapter);
  socket.emit('open');
  socket.emit('message', {
    data: JSON.stringify({
      type: 'ready',
      session: {
        id: 'ssh-1',
        transport: 'ssh',
        terminal: true,
        state: 'error',
        error: { code: 'ssh/terminal-exit', message: 'SSH terminal exited with code 255' },
      },
      cols: 60,
      rows: 15,
    }),
  });
  socket.emit('message', {
    data: JSON.stringify({ type: 'screen', snapshot: 'FINAL SCREEN', cols: 60, rows: 15, state: 'error' }),
  });

  assert.equal(model.getSnapshot().status, 'error');
  assert.equal(model.getSnapshot().connected, false);
  assert.equal(model.getSnapshot().error.code, 'ssh/terminal-exit');
  assert.deepEqual(adapter.writes.map((chunk) => chunk.toString('utf8')), ['FINAL SCREEN']);
  model.dispose();
});

test('SshTerminalModel: screen-snapshot frames use clear() when reset() is unavailable', () => {
  const socket = new FakeTerminalSocket();
  const model = makeModel(socket);
  const adapter = new FakeTerminalAdapter({ reset: false, clear: true });
  model.attach(adapter);
  socket.emit('open');

  socket.emit('message', {
    data: JSON.stringify({
      type: 'screen-snapshot',
      snapshot: 'CLEARED-SNAPSHOT',
      cols: 40,
      rows: 10,
    }),
  });

  assert.equal(adapter.clearCalls, 1);
  assert.deepEqual(adapter.writes.map((chunk) => chunk.toString('utf8')), ['CLEARED-SNAPSHOT']);
  model.dispose();
});

test('SshTerminalModel: a transient socket close reconnects and restores the screen snapshot', async () => {
  const { plugin } = loadPlugin();
  const sockets = [];
  const model = new plugin.SshTerminalModel({
    sessionId: 'ssh-1',
    openSocket: () => {
      const socket = new FakeTerminalSocket();
      sockets.push(socket);
      return socket;
    },
    sendInput: () => ({ ok: true }),
    resize: () => ({ ok: true }),
    reconnectDelayMs: 5,
  });
  const adapter = new FakeTerminalAdapter();
  model.attach(adapter);
  assert.equal(sockets.length, 1);
  sockets[0].emit('open');
  sockets[0].emit('close', { code: 1006 });
  assert.equal(model.getSnapshot().status, 'disconnected');

  await waitFor(() => sockets.length === 2);
  sockets[1].emit('open');
  sockets[1].emit('message', {
    data: JSON.stringify({
      type: 'ready',
      session: { id: 'ssh-1', transport: 'ssh', terminal: true, state: 'connected' },
      cols: 60,
      rows: 15,
    }),
  });
  sockets[1].emit('message', {
    data: JSON.stringify({ type: 'screen', snapshot: 'RESTORED SCREEN', cols: 60, rows: 15 }),
  });

  assert.equal(model.getSnapshot().status, 'connected');
  assert.equal(model.lastScreenSnapshot, 'RESTORED SCREEN');
  assert.equal(adapter.resetCalls, 1);
  assert.deepEqual(adapter.writes.map((chunk) => chunk.toString('utf8')), ['RESTORED SCREEN']);
  model.dispose();
});

test('SshTerminalModel: an exited SSH process is not reconnected', async () => {
  const { plugin } = loadPlugin();
  const sockets = [];
  const model = new plugin.SshTerminalModel({
    sessionId: 'ssh-1',
    openSocket: () => {
      const socket = new FakeTerminalSocket();
      sockets.push(socket);
      return socket;
    },
    sendInput: () => ({ ok: true }),
    resize: () => ({ ok: true }),
    reconnectDelayMs: 5,
  });
  model.attach(new FakeTerminalAdapter());
  sockets[0].emit('open');
  sockets[0].emit('message', {
    data: JSON.stringify({ type: 'exit', code: 255, signal: null }),
  });
  sockets[0].emit('close', { code: 1006 });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(sockets.length, 1, 'a dead SSH process must not trigger WS reconnect loops');
  assert.equal(model.getSnapshot().status, 'error');
  model.dispose();
});

test('SshTerminalModel: terminal stream requests screen-capable reconnect mode', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: [] } },
  });
  const booted = await prepare(boot({ router }));
  const socket = booted.logModel.openTerminalStream('ssh-terminal-1');
  assert.equal(
    socket.path,
    '/serialLog/ssh/terminal/stream?sessionId=ssh-terminal-1&screen=1&projectKey=' + DEFAULT_PROJECT_KEY,
    'the stream carries the scope, so the Host can refuse a cross-project id',
  );
});

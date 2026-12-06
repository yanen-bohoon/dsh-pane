import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boot,
  prepare,
  renderPanel,
  byClass,
  findAll,
  fakeReact,
  loadEntry,
  makeRouter,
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
  constructor() {
    this.dataHandlers = [];
    this.resizeHandlers = [];
    this.writes = [];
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

  emitData(data) {
    for (const handler of [...this.dataHandlers]) handler(data);
  }

  emitResize(cols, rows) {
    for (const handler of [...this.resizeHandlers]) handler({ cols, rows });
  }
}

class FakeTerminalSocket {
  constructor(path) {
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

test('SshTerminalModel: every terminal key maps to the same raw bytes and is sent unchanged', () => {
  const { plugin } = loadPlugin();
  assert.equal(plugin.keyEventToBytes({ key: 'Tab' }), '\t');
  assert.equal(plugin.keyEventToBytes({ key: 'Enter' }), '\r');
  assert.equal(plugin.keyEventToBytes({ key: 'Backspace' }), '\x7f');
  assert.equal(plugin.keyEventToBytes({ key: 'ArrowUp' }), '\x1b[A');
  assert.equal(plugin.keyEventToBytes({ key: 'ArrowDown' }), '\x1b[B');
  assert.equal(plugin.keyEventToBytes({ key: 'ArrowRight' }), '\x1b[C');
  assert.equal(plugin.keyEventToBytes({ key: 'ArrowLeft' }), '\x1b[D');
  assert.equal(plugin.keyEventToBytes({ key: 'Home' }), '\x1b[H');
  assert.equal(plugin.keyEventToBytes({ key: 'End' }), '\x1b[F');
  assert.equal(plugin.keyEventToBytes({ key: 'Delete' }), '\x1b[3~');
  assert.equal(plugin.keyEventToBytes({ key: 'c', ctrlKey: true }), '\x03');
  assert.equal(plugin.keyEventToBytes({ key: 'd', ctrlKey: true }), '\x04');
  assert.equal(plugin.keyEventToBytes({ key: 'z', ctrlKey: true }), '\x1a');
  assert.equal(plugin.keyEventToBytes({ key: 'l', ctrlKey: true }), '\x0c');
  assert.equal(plugin.keyEventToBytes({ key: 'i' }), 'i');
  assert.equal(plugin.keyEventToBytes({ key: 'Shift' }), null);
});

test('SshTerminalModel: adapter onData forwards Tab/arrows/Enter/Ctrl as raw input RPC payloads', async () => {
  const { plugin } = loadPlugin();
  const inputs = [];
  const resizes = [];
  const sockets = [];
  const model = new plugin.SshTerminalModel({
    sessionId: 'ssh-terminal-1',
    openSocket: () => {
      const socket = new FakeTerminalSocket('/serialLog/ssh/terminal/stream?sessionId=ssh-terminal-1');
      sockets.push(socket);
      return socket;
    },
    sendInput: (data) => {
      inputs.push(data);
      return { ok: true, value: { bytesWritten: data.length } };
    },
    resize: (cols, rows) => {
      resizes.push({ cols, rows });
      return { ok: true, value: { cols, rows } };
    },
  });
  const adapter = new FakeTerminalAdapter();
  model.attach(adapter);

  assert.equal(sockets.length, 1);
  assert.equal(sockets[0].path, '/serialLog/ssh/terminal/stream?sessionId=ssh-terminal-1');
  assert.equal(sockets[0].binaryType, 'arraybuffer');

  adapter.emitData('in\t');
  adapter.emitData('\x1b[A');
  adapter.emitData('\r');
  adapter.emitData('\x03');
  await Promise.resolve();

  assert.deepEqual(inputs.map(item => ({ ...item })), [
    { sessionId: 'ssh-terminal-1', data: 'in\t', encoding: 'utf8' },
    { sessionId: 'ssh-terminal-1', data: '\x1b[A', encoding: 'utf8' },
    { sessionId: 'ssh-terminal-1', data: '\r', encoding: 'utf8' },
    { sessionId: 'ssh-terminal-1', data: '\x03', encoding: 'utf8' },
  ]);
  assert.equal(model.lastInput, '\x03', 'the model stores exactly what the terminal emitted');

  adapter.emitResize(132, 43);
  assert.deepEqual(resizes, [{ cols: 132, rows: 43 }]);

  model.dispose();
  assert.equal(sockets[0].closed, true);
});

test('SshTerminalModel: ready frame and binary WebSocket frames write raw bytes into xterm adapter', async () => {
  const { plugin } = loadPlugin();
  const adapter = new FakeTerminalAdapter();
  const socket = new FakeTerminalSocket('');
  const model = new plugin.SshTerminalModel({
    sessionId: 'ssh-1',
    openSocket: () => socket,
    sendInput: () => ({ ok: true }),
    resize: () => ({ ok: true }),
  });
  model.attach(adapter);

  socket.emit('open');
  socket.emit('message', {
    data: JSON.stringify({
      type: 'ready',
      session: { id: 'ssh-1', transport: 'ssh', terminal: true, host: 'h', user: 'u', port: 22 },
      cols: 100,
      rows: 40,
    }),
  });
  assert.equal(model.getSnapshot().status, 'connected');
  assert.equal(model.getSnapshot().cols, 100);
  assert.equal(model.getSnapshot().rows, 40);

  socket.emit('message', { data: new Uint8Array(Buffer.from('prompt$ ', 'utf8')) });
  socket.emit('message', { data: Buffer.from('init\r\n', 'utf8') });
  assert.equal(adapter.writes.map((chunk) => chunk.toString('utf8')).join(''), 'prompt$ init\r\n');

  socket.emit('message', { data: JSON.stringify({ type: 'exit', code: 0, signal: null }) });
  assert.equal(model.getSnapshot().status, 'disconnected');

  model.dispose();
});

test('a Host terminal session renders the xterm terminal entry and no legacy inline CLI', async () => {
  const terminalSession = {
    id: 'ssh-terminal-9',
    transport: 'ssh',
    terminal: true,
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    label: 'dev@buildbox.example',
    state: 'connected',
    cols: 120,
    rows: 30,
  };
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: [terminalSession] } },
  });
  const booted = await prepare(boot({ router }));
  const tree = renderPanel(booted).tree;
  const terminalNodes = findAll(tree, node => node.type === booted.plugin.SshTerminalView);
  assert.equal(terminalNodes.length, 1);
  assert.equal(terminalNodes[0].props.session.id, 'ssh-terminal-9');
  assert.equal(terminalNodes[0].props.session.terminal, true);
  assert.equal(byClass(tree, 'dsl-term-input-line').length, 0, 'terminal sessions use the xterm entry, not the old inline CLI');
  assert.equal(byClass(tree, 'dsl-ssh-raw-input').length, 0, 'raw fallback appears only after a real load failure');
});

test('SSH login tries the terminal route first, adopts terminal:true, and sends host/user/port/identity/password', async () => {
  let openedPayload = null;
  let legacyCalls = 0;
  const router = makeRouter({
    'serialLog/ssh/terminal/open': (payload) => {
      openedPayload = payload;
      return {
        ok: true,
        value: {
          session: {
            id: 'ssh-terminal-login',
            transport: 'ssh',
            terminal: true,
            host: payload.host,
            user: payload.user,
            port: payload.port,
            label: `${payload.user}@${payload.host}`,
            state: 'connected',
            cols: 120,
            rows: 30,
          },
        },
      };
    },
    'serialLog/ssh/open': () => {
      legacyCalls += 1;
      return { ok: false, error: { code: 'ssh/open-failed', message: 'must not be used' } };
    },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.openSshLogin();
  booted.logModel.updateSshForm({
    host: 'buildbox.example',
    user: 'dev',
    port: '2222',
    identityFile: '~/.ssh/id_ed25519',
    password: 'secret',
  });
  const result = await booted.logModel.submitSshLogin();
  assert.equal(result.ok, true);
  assert.equal(legacyCalls, 0, 'a terminal-capable Host must not fall back to the line-log route');
  assert.deepEqual({ ...openedPayload }, {
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    origin: 'human',
    identityFile: '~/.ssh/id_ed25519',
    password: 'secret',
  });
  const snapshot = booted.logModel.getSnapshot();
  const session = snapshot.sessions.find(item => item.id === 'ssh-terminal-login');
  assert.equal(session.terminal, true);
  assert.equal(session.cols, 120);
  assert.equal(session.rows, 30);
});

test('SSH login falls back to legacy ssh/open only when the terminal route is unavailable', async () => {
  let terminalCalls = 0;
  let legacyCalls = 0;
  const router = makeRouter({
    'serialLog/ssh/terminal/open': () => {
      terminalCalls += 1;
      return { ok: false, error: { code: 'serialLog/unknown-endpoint', message: 'unknown' } };
    },
    'serialLog/ssh/open': (payload) => {
      legacyCalls += 1;
      return {
        ok: true,
        value: {
          session: {
            id: 'ssh-legacy',
            transport: 'ssh',
            host: payload.host,
            user: payload.user,
            port: payload.port,
            state: 'connected',
          },
        },
      };
    },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.openSshLogin();
  booted.logModel.updateSshForm({ host: 'h', user: 'u', port: '22' });
  const result = await booted.logModel.submitSshLogin();
  assert.equal(result.ok, true);
  assert.equal(terminalCalls, 1);
  assert.equal(legacyCalls, 1);
  assert.equal(booted.logModel.getSnapshot().sessions.find(item => item.id === 'ssh-legacy').terminal, false);
});

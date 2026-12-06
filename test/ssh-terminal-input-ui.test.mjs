import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadEntry, fakeReact, byClass, flattenText } from './client-harness.mjs';

function loadPlugin() {
  const loaded = loadEntry();
  const plugin = loaded.entry.factory((id) => {
    assert.equal(id, 'react');
    return fakeReact;
  });
  return { ...loaded, plugin };
}

class FakeTerminalSocket {
  constructor() {
    this.path = '';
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

class FakeTerminalAdapter {
  constructor() {
    this.dataHandlers = [];
    this.writes = [];
  }

  onData(handler) {
    this.dataHandlers.push(handler);
    return () => {
      this.dataHandlers = this.dataHandlers.filter((item) => item !== handler);
    };
  }

  write(bytes) {
    this.writes.push(Buffer.from(bytes));
  }
}

function fakeTranslate(key, params) {
  const dictionary = {
    sshTerminalInputHuman: '人类输入优先',
    sshTerminalInputHumanWaiting: '人类输入优先 · AI 等待 {count}',
    sshTerminalInputAgent: 'AI 正在运行 {operation}',
    sshTerminalInputAgentWaiting: 'AI 正在运行 {operation} · {count} 个等待',
    sshTerminalInputWaiting: 'AI 等待中 · {count}',
    sshTerminalInputEventAgent: 'AI',
    sshTerminalInputEventHuman: '人工',
    sshTerminalInputEventBytes: '{bytes} 字节',
    sshTerminalInputEventKeys: '按键 {keys}',
  };
  const template = dictionary[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match);
}

function fakeViewportStore(state = {}) {
  const snapshot = {
    searchOpen: false,
    query: '',
    resultCount: 0,
    resultIndex: 0,
    searchStatus: '',
    canSearch: true,
    copyStatus: '',
    ...state,
  };
  return {
    subscribe: () => () => {},
    getSnapshot: () => snapshot,
  };
}

test('SshTerminalModel: ready and input-state frames expose the AI owner/waiting state', () => {
  const { plugin } = loadPlugin();
  const socket = new FakeTerminalSocket();
  const model = new plugin.SshTerminalModel({
    sessionId: 'ssh-arbiter-1',
    openSocket: () => socket,
    sendInput: () => ({ ok: true }),
    resize: () => ({ ok: true }),
  });
  model.attach(new FakeTerminalAdapter());
  socket.emit('open');

  socket.emit('message', {
    data: JSON.stringify({
      type: 'ready',
      session: {
        id: 'ssh-arbiter-1',
        transport: 'ssh',
        terminal: true,
        host: 'h',
        user: 'u',
        port: 22,
        input: {
          owner: 'agent',
          humanActive: false,
          active: { actor: 'agent', operation: 'exec', kind: 'exec', label: 'echo hi' },
          waiting: [{ actor: 'agent', operation: 'input', kind: 'input', label: 'ls' }],
          queueLength: 1,
        },
      },
      cols: 80,
      rows: 24,
    }),
  });

  let snapshot = model.getSnapshot();
  assert.equal(snapshot.input.owner, 'agent');
  assert.equal(snapshot.input.active.operation, 'exec');
  assert.equal(snapshot.input.waiting.length, 1);
  assert.equal(snapshot.input.waiting[0].operation, 'input');

  socket.emit('message', {
    data: JSON.stringify({
      type: 'input-state',
      owner: 'human',
      humanActive: true,
      active: { actor: 'human', operation: 'input', kind: 'key' },
      waiting: [],
      queueLength: 0,
      event: 'agent-revoked',
      reason: 'human-priority',
    }),
  });
  snapshot = model.getSnapshot();
  assert.equal(snapshot.input.owner, 'human');
  assert.equal(snapshot.input.active.actor, 'human');
  assert.equal(snapshot.input.waiting.length, 0);

  model.dispose();
});

test('SshTerminalControls: the status bar shows AI running and waiting operations with a stable data marker', () => {
  const { plugin } = loadPlugin();
  const tree = plugin.SshTerminalControls({
    t: fakeTranslate,
    viewport: fakeViewportStore(),
    input: {
      owner: 'agent',
      humanActive: false,
      active: { actor: 'agent', operation: 'exec', kind: 'exec' },
      waiting: [{ actor: 'agent', operation: 'input', kind: 'input' }],
      queueLength: 1,
    },
  });

  const status = byClass(tree, 'dsl-ssh-terminal-input-status');
  assert.equal(status.length, 1);
  assert.equal(status[0].props['data-dsl-terminal-input-owner'], 'agent');
  assert.equal(status[0].props['data-dsl-terminal-input-waiting'], 1);
  assert.equal(flattenText(status[0]), 'AI 正在运行 exec · 1 个等待');

  const humanTree = plugin.SshTerminalControls({
    t: fakeTranslate,
    viewport: fakeViewportStore(),
    input: {
      owner: 'human',
      humanActive: true,
      active: { actor: 'human', operation: 'input', kind: 'key' },
      waiting: [],
      queueLength: 0,
    },
  });
  const humanStatus = byClass(humanTree, 'dsl-ssh-terminal-input-status');
  assert.equal(humanStatus.length, 1);
  assert.equal(humanStatus[0].props['data-dsl-terminal-input-owner'], 'human');
  assert.equal(flattenText(humanStatus[0]), '人类输入优先');
});

test('SshTerminalModel and controls: input-event frames keep actor-colored AI and human entries', () => {
  const { plugin } = loadPlugin();
  const socket = new FakeTerminalSocket();
  const model = new plugin.SshTerminalModel({
    sessionId: 'ssh-attribution-1',
    openSocket: () => socket,
    sendInput: () => ({ ok: true }),
    resize: () => ({ ok: true }),
  });
  model.attach(new FakeTerminalAdapter());
  socket.emit('open');
  socket.emit('message', {
    data: JSON.stringify({
      type: 'input-event',
      actor: 'agent',
      kind: 'type',
      bytes: 15,
      text: '[AI] echo ai-visible',
      at: 100,
    }),
  });
  socket.emit('message', {
    data: JSON.stringify({
      type: 'input-event',
      actor: 'human',
      kind: 'input',
      bytes: 2,
      text: '',
      at: 101,
    }),
  });
  const snapshot = model.getSnapshot();
  assert.equal(snapshot.inputEvents.length, 2);
  assert.equal(snapshot.inputEvents[0].actor, 'agent');
  assert.equal(snapshot.inputEvents[0].text, '[AI] echo ai-visible');
  assert.equal(snapshot.inputEvents[1].actor, 'human');
  assert.equal(snapshot.inputEvents[1].text, '');

  const tree = plugin.SshTerminalControls({
    t: fakeTranslate,
    viewport: fakeViewportStore(),
    events: snapshot.inputEvents,
    origin: 'human',
  });
  const events = byClass(tree, 'dsl-ssh-terminal-event');
  assert.equal(events.length, 1);
  assert.equal(events[0].props['data-dsl-terminal-event-actor'], 'agent');
  assert.match(flattenText(events[0]), /AI echo ai-visible/);
  const origin = byClass(tree, 'dsl-origin-badge');
  assert.equal(origin.length, 1);
  assert.equal(origin[0].props['data-dsl-terminal-origin'], 'human');
  model.dispose();
});

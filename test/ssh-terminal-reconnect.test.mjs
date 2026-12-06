import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TerminalScreen } from '../host/terminal-screen.js';
import { SshTerminalSession } from '../host/ssh-terminal-session.js';
import { registerSshTerminalStream, SSH_TERMINAL_STREAM_PATH } from '../host/ssh-terminal-stream.js';
import { SerialLogService } from '../host/serial-service.js';
import { createFakeTerminalTransportFactory } from './ssh-terminal-harness.mjs';

function waitFor(predicate, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error('timed out waiting for terminal reconnect state'));
        return;
      }
      setTimeout(tick, 5);
    };
    tick();
  });
}

function makeSession(overrides = {}) {
  const fake = createFakeTerminalTransportFactory();
  const session = new SshTerminalSession({
    id: 'ssh-reconnect-1',
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    cols: 40,
    rows: 8,
    transportFactory: fake.factory,
    ...overrides,
  });
  return { session, fake };
}

test('TerminalScreen: serialize restores visible screen, styles, scrollback and cursor', async () => {
  const screen = new TerminalScreen({ cols: 40, rows: 6, scrollback: 100 });
  screen.write('\x1b[31mred\x1b[0m first\r\nsecond\r\n');
  screen.write(Array.from({ length: 10 }, (_, index) => `history-${index}`).join('\r\n'));
  screen.write('\x1b[2;3H');
  const serialized = await screen.serialize();
  assert.equal(typeof serialized, 'string');
  assert.match(serialized, /\x1b\[31m/, 'foreground color is serialized');
  assert.match(serialized, /history-0/, 'scrollback is serialized');

  const restored = new TerminalScreen({ cols: 40, rows: 6, scrollback: 100 });
  restored.write(serialized);
  const snapshot = await restored.snapshot();
  assert.deepEqual(snapshot.lines, ['history-4', 'history-5', 'history-6', 'history-7', 'history-8', 'history-9']);
  assert.deepEqual(snapshot.cursor, { x: 2, y: 1 });
  screen.dispose();
  restored.dispose();
});

test('SshTerminalSession: first output subscription receives a screen snapshot before live output', async () => {
  const { session, fake } = makeSession();
  await session.open();
  fake.transports[0].emitData('dev@buildbox:~$ in\tinit\r\n');
  const frames = [];
  session.subscribeOutput((frame) => frames.push(frame), { screen: true });
  await waitFor(() => frames.some((frame) => frame.type === 'screen'));

  const readyIndex = frames.findIndex((frame) => frame.type === 'ready');
  const screenIndex = frames.findIndex((frame) => frame.type === 'screen');
  assert.equal(readyIndex, 0);
  assert.ok(screenIndex > readyIndex);
  assert.equal(
    frames.slice(readyIndex + 1, screenIndex).some((frame) => frame.type === 'output'),
    false,
    'the screen frame must precede live binary output for a screen-capable subscriber',
  );

  const screen = frames[screenIndex];
  assert.equal(screen.cols, 40);
  assert.equal(screen.rows, 8);
  assert.equal(screen.snapshotFormat, 'xterm');
  assert.match(screen.snapshot, /dev@buildbox:~\$ in/);
  assert.ok(screen.snapshot.includes('init'));
  assert.equal(frames.some((frame) => frame.type === 'output' && frame.replay === true), false,
    'a screen-capable subscriber does not need the raw replay');

  const restored = new TerminalScreen({ cols: screen.cols, rows: screen.rows });
  restored.write(screen.snapshot);
  const restoredSnapshot = await restored.snapshot();
  assert.ok(restoredSnapshot.lines.some((line) => line.replace(/\s+/g, ' ').includes('dev@buildbox:~$ in init')));

  fake.transports[0].emitData('fresh output');
  await waitFor(() => frames.some((frame) => frame.type === 'output'
    && frame.chunk.toString('utf8').includes('fresh output')));
  assert.equal(fake.transports.length, 1, 'screen serialization never creates a new PTY');
  restored.dispose();
  await session.close();
});

test('SshTerminalSession: output racing with the screen snapshot is not written twice', async () => {
  const { session, fake } = makeSession();
  await session.open();
  fake.transports[0].emitData('base-output\r\n');
  const frames = [];
  session.subscribeOutput((frame) => frames.push(frame), { screen: true });
  // Emitted while the initial snapshot is still being serialized; it belongs
  // to the snapshot and must not also arrive as a binary output frame.
  fake.transports[0].emitData('racing-output');
  await waitFor(() => frames.some((frame) => frame.type === 'screen'));
  const screen = frames.find((frame) => frame.type === 'screen');
  assert.match(screen.snapshot, /base-output/);
  assert.match(screen.snapshot, /racing-output/);
  assert.equal(frames.some((frame) => frame.type === 'output'), false);

  fake.transports[0].emitData('after-snapshot');
  await waitFor(() => frames.some((frame) => frame.type === 'output'
    && frame.chunk.toString('utf8').includes('after-snapshot')));
  const outputText = frames.filter((frame) => frame.type === 'output')
    .map((frame) => frame.chunk.toString('utf8')).join('');
  assert.equal(outputText, 'after-snapshot');
  await session.close();
});

test('SshTerminalSession: resubscribe reattaches to one PTY and multiple subscribers share the screen', async () => {
  const { session, fake } = makeSession({ cols: 80, rows: 20 });
  await session.open();
  fake.transports[0].emitData('shared-prompt$ ');
  session.resize(100, 24);

  const first = [];
  const second = [];
  const unsubscribeFirst = session.subscribeOutput((frame) => first.push(frame), { screen: true });
  const unsubscribeSecond = session.subscribeOutput((frame) => second.push(frame), { screen: true });
  await waitFor(() => first.some((frame) => frame.type === 'screen')
    && second.some((frame) => frame.type === 'screen'));

  assert.equal(fake.transports.length, 1, 'reattaching must not create a second SSH/PTY transport');
  const firstScreen = first.find((frame) => frame.type === 'screen');
  const secondScreen = second.find((frame) => frame.type === 'screen');
  assert.equal(firstScreen.cols, 100);
  assert.equal(firstScreen.rows, 24);
  assert.equal(secondScreen.cols, 100);
  assert.equal(secondScreen.rows, 24);
  assert.match(firstScreen.snapshot, /shared-prompt/);
  assert.match(secondScreen.snapshot, /shared-prompt/);

  fake.transports[0].emitData('broadcast');
  await waitFor(() => first.some((frame) => frame.type === 'output'
    && frame.chunk.toString('utf8').includes('broadcast')));
  assert.ok(second.some((frame) => frame.type === 'output'
    && frame.chunk.toString('utf8').includes('broadcast')));
  unsubscribeFirst();
  unsubscribeSecond();
  await session.close();
});

test('SshTerminalSession: process exit keeps the final screen and transcript viewable', async () => {
  const { session, fake } = makeSession();
  await session.open();
  fake.transports[0].emitData('last screen line\r\n');
  fake.transports[0].emitExit({ code: 255, signal: null });
  await waitFor(() => session.getState() === 'error');

  assert.equal(session.getInfo().error.code, 'ssh/terminal-exit');
  const screenSnapshot = await session.getScreenSnapshot();
  assert.ok(screenSnapshot.lines.some((line) => line.includes('last screen line')));
  const transcript = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(transcript.some((line) => line.includes('last screen line')));

  const frames = [];
  session.subscribeOutput((frame) => frames.push(frame), { screen: true });
  await waitFor(() => frames.some((frame) => frame.type === 'screen'));
  const screen = frames.find((frame) => frame.type === 'screen');
  assert.match(screen.snapshot, /last screen line/);
  assert.equal(frames[0].session.state, 'error');
  assert.equal(session.getState(), 'error');
  await session.close();
});

test('SshTerminalSession: clean exit is disconnected but still exposes the retained screen', async () => {
  const { session, fake } = makeSession();
  await session.open();
  fake.transports[0].emitData('clean exit screen');
  fake.transports[0].emitExit({ code: 0, signal: null });
  await waitFor(() => session.getState() === 'disconnected');

  const snapshot = await session.getScreenSnapshot();
  assert.ok(snapshot.lines.some((line) => line.includes('clean exit screen')));
  assert.equal(session.getInfo().state, 'disconnected');
  await session.close();
});

test('SshTerminalSession: replay ring stays bounded across repeated reconnects', async () => {
  const { session, fake } = makeSession({ maxRawBytes: 32, maxRawChunks: 4 });
  await session.open();
  for (let index = 0; index < 8; index += 1) {
    fake.transports[0].emitData(`chunk-${index}-0123456789`);
  }
  const before = session.getStats();
  assert.ok(before.replayBytes <= 32);
  assert.ok(before.replayChunks <= 4);

  for (let index = 0; index < 5; index += 1) {
    const unsubscribe = session.subscribeOutput(() => {});
    unsubscribe();
  }
  const after = session.getStats();
  assert.ok(after.replayBytes <= 32, 'subscribe/unsubscribe cycles cannot grow replay memory');
  assert.ok(after.replayChunks <= 4);
  assert.ok(session.getRawReplay().length <= 32);
  await session.close();
});

class FakeSocket {
  constructor() {
    this.writes = [];
    this.destroyed = false;
    this.closeHandlers = [];
  }

  write(text) {
    this.writes.push(text);
  }

  once(event, handler) {
    if (event === 'close') this.closeHandlers.push(handler);
  }

  destroy() {
    this.destroyed = true;
    for (const handler of this.closeHandlers.splice(0)) handler();
  }
}

class FakeWebSocket {
  constructor() {
    this.sent = [];
    this.options = [];
    this.handlers = new Map();
    this.bufferedAmount = 0;
  }

  on(event, handler) {
    const handlers = this.handlers.get(event) ?? [];
    handlers.push(handler);
    this.handlers.set(event, handlers);
  }

  send(payload, options) {
    this.sent.push(payload);
    this.options.push(options);
  }

  close() {}

  emit(event) {
    for (const handler of this.handlers.get(event) ?? []) handler();
  }
}

class FakeWebSocketServer {
  static instances = [];

  constructor() {
    this.upgrade = null;
    FakeWebSocketServer.instances.push(this);
  }

  handleUpgrade(request, socket, head, callback) {
    this.upgrade = { request, socket, head };
    const ws = new FakeWebSocket();
    this.lastSocket = ws;
    callback(ws);
  }

  close() {}
}

async function createStreamHarness() {
  FakeWebSocketServer.instances.length = 0;
  const fake = createFakeTerminalTransportFactory();
  const service = new SerialLogService({
    createSshTerminalSession: (options) => new SshTerminalSession({
      ...options,
      transportFactory: fake.factory,
    }),
  });
  const session = await service.openSshTerminal({ host: 'buildbox.example', user: 'dev', cols: 40, rows: 8 });
  const routes = [];
  const webServer = {
    registerUpgrade(route) {
      routes.push(route);
      return () => {};
    },
  };
  const cleanup = registerSshTerminalStream({
    webServer,
    connection: { admitConnection: () => ({ peer: {}, release: () => {} }) },
    service,
    WebSocketServer: FakeWebSocketServer,
  });
  return { fake, service, session, routes, cleanup };
}

async function connect(routes, url) {
  const socket = new FakeSocket();
  await routes[0].handler({ url }, socket, Buffer.alloc(0));
  return FakeWebSocketServer.instances.at(-1).lastSocket;
}

test('SerialLogService: resubscribing to the same session id never creates another PTY', async () => {
  const fake = createFakeTerminalTransportFactory();
  const service = new SerialLogService({
    createSshTerminalSession: (options) => new SshTerminalSession({
      ...options,
      transportFactory: fake.factory,
    }),
  });
  const session = await service.openSshTerminal({ host: 'buildbox.example', user: 'dev', cols: 40, rows: 8 });
  fake.transports[0].emitData('keep-alive');
  const frames = [];
  const unsubscribe = service.subscribeTerminal(session.id, (frame) => frames.push(frame), { screen: true });
  const unsubscribeAgain = service.subscribeTerminal(session.id, () => {}, { screen: true });
  await waitFor(() => frames.some((frame) => frame.type === 'screen'));
  assert.equal(fake.transports.length, 1);
  assert.match(frames.find((frame) => frame.type === 'screen').snapshot, /keep-alive/);
  unsubscribe();
  unsubscribeAgain();
  await service.close(session.id);
});

test('ssh terminal stream: screen-capable reconnect gets the snapshot and no raw replay', async () => {
  const h = await createStreamHarness();
  h.fake.transports[0].emitData('dev@buildbox:~$ prior');
  const ws = await connect(
    h.routes,
    `${SSH_TERMINAL_STREAM_PATH}?sessionId=${h.session.id}&screen=1`,
  );
  await waitFor(() => ws.sent.some((payload) => {
    try {
      return JSON.parse(payload).type === 'screen';
    } catch {
      return false;
    }
  }));
  const screen = ws.sent.map((payload) => {
    try {
      return JSON.parse(payload);
    } catch {
      return null;
    }
  }).find((frame) => frame?.type === 'screen');
  assert.match(screen.snapshot, /dev@buildbox:~\$ prior/);
  assert.equal(ws.sent.filter((payload) => Buffer.isBuffer(payload)).length, 0,
    'screen-capable reconnect must not receive the legacy raw replay');

  h.fake.transports[0].emitData('live-only');
  await waitFor(() => ws.sent.filter((payload) => Buffer.isBuffer(payload)).length > 0);
  const binary = ws.sent.filter((payload) => Buffer.isBuffer(payload))
    .map((payload) => payload.toString('utf8')).join('');
  assert.equal(binary, 'live-only');
  h.cleanup();
  await h.service.close(h.session.id);
});

test('ssh terminal stream: legacy subscriber still receives bounded raw replay and ignores the screen frame', async () => {
  const h = await createStreamHarness();
  h.fake.transports[0].emitData('legacy-replay');
  const ws = await connect(h.routes, `${SSH_TERMINAL_STREAM_PATH}?sessionId=${h.session.id}`);
  const ready = JSON.parse(ws.sent[0]);
  assert.equal(ready.type, 'ready');
  const binaryFrames = () => ws.sent.filter((payload) => Buffer.isBuffer(payload));
  assert.equal(binaryFrames().map((payload) => payload.toString('utf8')).join(''), 'legacy-replay');
  assert.deepEqual(ws.options[ws.sent.findIndex((payload) => Buffer.isBuffer(payload))], { binary: true });

  await waitFor(() => ws.sent.some((payload) => {
    try {
      return JSON.parse(payload).type === 'screen';
    } catch {
      return false;
    }
  }));
  h.fake.transports[0].emitData('legacy-live');
  await waitFor(() => ws.sent.filter((payload) => Buffer.isBuffer(payload)).length > 1);
  const binary = ws.sent.filter((payload) => Buffer.isBuffer(payload))
    .map((payload) => payload.toString('utf8')).join('');
  assert.equal(binary, 'legacy-replaylegacy-live');
  h.cleanup();
  await h.service.close(h.session.id);
});

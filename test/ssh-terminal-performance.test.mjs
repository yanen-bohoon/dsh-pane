import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SshTerminalSession } from '../host/ssh-terminal-session.js';
import { SerialLogService } from '../host/serial-service.js';
import { createSshTerminalTool } from '../host/ssh-tool.js';
import { registerSshTerminalStream, SSH_TERMINAL_STREAM_PATH } from '../host/ssh-terminal-stream.js';
import { createFakeTerminalTransportFactory } from './ssh-terminal-harness.mjs';
import { fakeReact, loadEntry } from './client-harness.mjs';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, timeoutMs = 3000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for terminal performance condition');
    await delay(5);
  }
}

function makeSession(overrides = {}) {
  const fake = createFakeTerminalTransportFactory();
  const session = new SshTerminalSession({
    id: 'ssh-performance-1',
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    cols: 120,
    rows: 30,
    transportFactory: fake.factory,
    ...overrides,
  });
  return { session, fake };
}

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
    this.closeCalls = [];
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

  close(code, reason) {
    this.closeCalls.push({ code, reason });
  }

  emit(event) {
    for (const handler of this.handlers.get(event) ?? []) handler();
  }
}

class FakeWebSocketServer {
  static instances = [];

  constructor(options) {
    this.options = options;
    this.closed = false;
    FakeWebSocketServer.instances.push(this);
  }

  handleUpgrade(request, socket, head, callback) {
    const ws = new FakeWebSocket();
    this.lastSocket = ws;
    callback(ws);
  }

  close() {
    this.closed = true;
  }
}

function registerStream(service, options = {}) {
  FakeWebSocketServer.instances.length = 0;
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
    ...options,
  });
  return { routes, cleanup };
}

async function connect(routes, url, bufferedAmount = 0) {
  const socket = new FakeSocket();
  await routes[0].handler({ url }, socket, Buffer.alloc(0));
  const ws = FakeWebSocketServer.instances.at(-1).lastSocket;
  ws.bufferedAmount = bufferedAmount;
  return ws;
}

function jsonFrames(ws) {
  return ws.sent
    .filter((payload) => typeof payload === 'string')
    .map((payload) => {
      try {
        return JSON.parse(payload);
      } catch {
        return null;
      }
    })
    .filter((frame) => frame !== null);
}

function binaryText(ws) {
  return ws.sent
    .filter((payload) => Buffer.isBuffer(payload))
    .map((payload) => payload.toString('utf8'))
    .join('');
}

function terminalService() {
  const fake = createFakeTerminalTransportFactory();
  let nextId = 0;
  const service = new SerialLogService({
    createSshTerminalSession: (options) => new SshTerminalSession({
      ...options,
      transportFactory: fake.factory,
    }),
    sshIdFactory: () => `ssh-perf-${++nextId}`,
  });
  return { service, fake };
}

test('SshTerminalSession: a 1 MB fake-PTY burst keeps replay bounded and exposes dropped counters', async () => {
  const { session, fake } = makeSession({
    maxRawBytes: 64 * 1024,
    maxRawChunks: 32,
    maxBytes: 4 * 1024 * 1024,
    maxLines: 20000,
  });
  await session.open();

  const outputFrames = [];
  session.subscribeOutput((frame) => outputFrames.push(frame));
  const ready = outputFrames[0];
  assert.equal(ready.type, 'ready');
  assert.equal(ready.stats.replayMaxBytes, 64 * 1024);
  assert.equal(ready.stats.replayMaxChunks, 32);
  assert.equal(ready.session.stats.replayMaxBytes, 64 * 1024);

  let receivedBytes = 0;
  session.subscribeOutput((frame) => {
    if (frame.type === 'output' && frame.replay !== true) receivedBytes += frame.chunk.length;
  });

  const transport = fake.transports[0];
  const chunk = Buffer.alloc(64 * 1024, 0x78);
  const started = Date.now();
  // One megabyte in one second: sixteen 64 KiB PTY chunks.
  for (let index = 0; index < 16; index += 1) transport.emitData(chunk);
  const elapsedMs = Date.now() - started;
  assert.equal(receivedBytes, 1024 * 1024, 'a live subscriber receives every byte before any drop window');
  assert.ok(elapsedMs < 5000, `the fake PTY reader must stay responsive, took ${elapsedMs}ms`);

  transport.emitData('\r\nFINAL-MARKER\r\n');

  const stats = session.getStats();
  assert.equal(stats.totalBytes, 1024 * 1024 + Buffer.byteLength('\r\nFINAL-MARKER\r\n'));
  assert.equal(stats.replayMaxBytes, 64 * 1024);
  assert.equal(stats.replayMaxChunks, 32);
  assert.ok(stats.replayBytes <= 64 * 1024, `replayBytes ${stats.replayBytes} must stay bounded`);
  assert.ok(stats.replayChunks <= 32, `replayChunks ${stats.replayChunks} must stay bounded`);
  assert.ok(session.getRawReplay().length <= 64 * 1024, 'the replay buffer itself must stay within its byte cap');
  assert.ok(stats.droppedReplayBytes > 900 * 1024, 'old replay bytes must be counted as dropped');
  assert.ok(stats.droppedReplayChunks > 0);
  assert.equal(stats.droppedLiveBytes, 0);

  // A reconnect/late subscriber immediately sees the same bounded-buffer
  // evidence in its `ready` frame, before any replay bytes arrive.
  const lateFrames = [];
  session.subscribeOutput((frame) => lateFrames.push(frame));
  assert.equal(lateFrames[0].type, 'ready');
  assert.equal(lateFrames[0].stats.replayMaxBytes, 64 * 1024);
  assert.ok(lateFrames[0].stats.droppedReplayBytes > 900 * 1024);

  const screen = await session.getScreenSnapshot();
  assert.ok(
    screen.lines.some((line) => line.includes('FINAL-MARKER')),
    `the headless mirror must keep processing output after replay drops: ${JSON.stringify(screen.lines.slice(-3))}`,
  );
  await session.close();
});

test('SshTerminalSession: close clears replay and dispose clears transcript buffers while keeping the final screen', async () => {
  const { session, fake } = makeSession({ maxRawBytes: 1024 });
  await session.open();
  const transport = fake.transports[0];
  const frames = [];
  session.subscribeOutput((frame) => frames.push(frame));
  transport.emitData('closed-buffer\r\n');

  assert.ok(session.getStats().replayBytes > 0);
  assert.ok(session.getStats().currentBufferBytes > 0);
  const before = await session.getScreenSnapshot();
  assert.ok(before.lines.some((line) => line.includes('closed-buffer')));

  await session.close();
  const closed = session.getStats();
  assert.equal(session.getState(), 'disconnected');
  assert.equal(closed.replayBytes, 0, 'raw replay bytes are released on close');
  assert.equal(closed.replayChunks, 0);
  assert.equal(closed.droppedReplayBytes, 0);
  assert.equal(transport.closed, true);
  const finalScreen = await session.getScreenSnapshot();
  assert.ok(finalScreen.lines.some((line) => line.includes('closed-buffer')), 'the final screen stays viewable');
  assert.ok(frames.some((frame) => frame.type === 'exit' && frame.reason === 'closed'));

  const closeCalls = transport.closeCalls;
  await session.close();
  assert.equal(transport.closeCalls, closeCalls, 'close must remain idempotent');

  await session.dispose();
  const disposed = session.getStats();
  assert.equal(disposed.replayBytes, 0);
  assert.equal(disposed.currentBufferBytes, 0, 'dispose releases the retained transcript buffer');
  assert.equal(disposed.currentBufferLines, 0);
});

test('SshTerminalSession: a failed SSH exit cleans the PTY and replay buffer but retains the screen', async () => {
  const { session, fake } = makeSession();
  await session.open();
  const transport = fake.transports[0];
  transport.emitData('before-exit\r\n');
  assert.ok(session.getStats().replayBytes > 0);

  transport.emitExit({ code: 255, signal: null });
  assert.equal(session.getState(), 'error');
  assert.equal(transport.closed, true, 'the failed PTY must be closed');
  assert.equal(session.getStats().replayBytes, 0, 'failure releases the replay buffer');
  const snapshot = await session.getScreenSnapshot();
  assert.ok(snapshot.lines.some((line) => line.includes('before-exit')));

  await assert.rejects(session.write('x'), (error) => error.code === 'session/not-connected');
  assert.throws(() => session.resize(80, 24), (error) => error.code === 'session/not-connected');
  await session.close();
});

test('SshTerminalSession: transport write and resize failures surface stable error codes and keep the session usable', async () => {
  const { session, fake } = makeSession();
  await session.open();
  const transport = fake.transports[0];

  transport.write = async () => {
    throw new Error('pty pipe broken');
  };
  await assert.rejects(session.write('ls'), (error) => {
    assert.equal(error.code, 'ssh/terminal-write-failed');
    assert.match(error.message, /pty pipe broken/);
    return true;
  });
  assert.equal(session.getState(), 'connected', 'a transport write failure must not tear down the session');

  transport.write = async (data) => ({ bytesWritten: Buffer.byteLength(data) });
  assert.deepEqual(await session.write('ls'), { bytesWritten: 2 });

  const originalResize = transport.resize.bind(transport);
  transport.resize = () => {
    throw new Error('setWindow failed');
  };
  assert.throws(() => session.resize(100, 40), (error) => error.code === 'ssh/resize-failed');
  assert.deepEqual({ cols: session.cols, rows: session.rows }, { cols: 120, rows: 30 });
  transport.resize = originalResize;
  assert.deepEqual(session.resize(100, 40), { cols: 100, rows: 40, changed: true });

  await session.close();
  await assert.rejects(session.write('x'), (error) => error.code === 'session/not-connected');
  assert.throws(() => session.resize(90, 20), (error) => error.code === 'session/not-connected');
});

test('SerialLogService + ssh_terminal: stats expose replay limits, replay drops and live drops to AI and session listings', async () => {
  const { service, fake } = terminalService();
  const session = await service.openSshTerminal({
    host: 'h',
    user: 'u',
    cols: 80,
    rows: 24,
    maxRawBytes: 8 * 1024,
    maxRawChunks: 8,
  });
  fake.transports[0].emitData(Buffer.alloc(32 * 1024, 0x61));

  const stats = service.getTerminalStats(session.id);
  assert.equal(stats.replayMaxBytes, 8 * 1024);
  assert.equal(stats.replayMaxChunks, 8);
  assert.ok(stats.droppedReplayBytes > 0);
  assert.ok(stats.droppedReplayChunks > 0);
  assert.equal(stats.droppedLiveBytes, 0);

  const listed = service.listSessions().find((entry) => entry.id === session.id);
  assert.equal(listed.stats.replayMaxBytes, 8 * 1024);
  assert.ok(listed.stats.droppedReplayBytes > 0);

  const tool = createSshTerminalTool({ service });
  const result = await tool.execute({ action: 'snapshot', sessionId: session.id });
  assert.equal(result.ok, true);
  assert.equal(result.stats.replayMaxBytes, 8 * 1024);
  assert.ok(result.stats.droppedReplayBytes > 0);
  assert.equal(result.stats.droppedLiveBytes, 0);
  await service.close(session.id);
});

test('ssh terminal stream: a slow WebSocket is skipped with visible stats and never blocks the PTY or a fast client', async () => {
  const { service, fake } = terminalService();
  const session = await service.openSshTerminal({
    host: 'h',
    user: 'u',
    cols: 80,
    rows: 24,
    maxRawBytes: 64 * 1024,
    maxRawChunks: 32,
  });
  const h = registerStream(service, {
    maxBufferedBytes: 4 * 1024,
    statsIntervalMs: 10,
    maxFrameBytes: 16 * 1024,
  });

  const url = `${SSH_TERMINAL_STREAM_PATH}?sessionId=${session.id}&screen=1`;
  const slow = await connect(h.routes, url, 1024 * 1024);
  const fast = await connect(h.routes, url, 0);
  await waitFor(() => jsonFrames(slow).some((frame) => frame.type === 'screen')
    && jsonFrames(fast).some((frame) => frame.type === 'screen'));

  const transport = fake.transports[0];
  const chunk = Buffer.alloc(64 * 1024, 0x62);
  for (let index = 0; index < 16; index += 1) transport.emitData(chunk);

  await waitFor(() => binaryText(fast).length === 1024 * 1024);
  assert.equal(binaryText(slow), '', 'the backpressured socket receives no live binary frames');
  await waitFor(() => jsonFrames(slow).some((frame) => frame.type === 'stats'
    && frame.connection?.droppedOutputBytes === 1024 * 1024));

  const statsFrame = jsonFrames(slow).find((frame) => frame.type === 'stats'
    && frame.connection?.droppedOutputBytes === 1024 * 1024);
  assert.equal(statsFrame.connection.droppedOutputFrames, 16);
  assert.equal(statsFrame.droppedOutputBytes, 1024 * 1024);
  assert.equal(statsFrame.stats.droppedLiveBytes, 1024 * 1024);
  assert.equal(statsFrame.stats.replayMaxBytes, 64 * 1024);

  const sessionStats = session.getStats();
  assert.equal(sessionStats.droppedLiveBytes, 1024 * 1024);
  assert.equal(sessionStats.droppedLiveFrames, 16);
  // The PTY input path is independent of a stuck output socket.
  assert.deepEqual(await service.writeTerminalInput(session.id, 'ok'), { bytesWritten: 2 });

  slow.bufferedAmount = 0;
  transport.emitData('TAIL-AFTER-DRAIN');
  await waitFor(() => binaryText(slow).includes('TAIL-AFTER-DRAIN'));

  slow.emit('close');
  fast.emit('close');
  h.cleanup();
  await service.close(session.id);
});

test('ssh terminal stream: two SSH sessions keep independent replay buffers and backpressure counters', async () => {
  const { service, fake } = terminalService();
  const first = await service.openSshTerminal({
    host: 'first.example',
    user: 'dev',
    cols: 80,
    rows: 24,
    maxRawBytes: 8 * 1024,
    maxRawChunks: 8,
  });
  const second = await service.openSshTerminal({
    host: 'second.example',
    user: 'dev',
    cols: 80,
    rows: 24,
    maxRawBytes: 8 * 1024,
    maxRawChunks: 8,
  });
  const h = registerStream(service, {
    maxBufferedBytes: 4 * 1024,
    statsIntervalMs: 10,
    maxFrameBytes: 16 * 1024,
  });
  const slowFirst = await connect(
    h.routes,
    `${SSH_TERMINAL_STREAM_PATH}?sessionId=${first.id}&screen=1`,
    1024 * 1024,
  );
  const fastSecond = await connect(
    h.routes,
    `${SSH_TERMINAL_STREAM_PATH}?sessionId=${second.id}&screen=1`,
    0,
  );
  await waitFor(() => jsonFrames(slowFirst).some((frame) => frame.type === 'screen')
    && jsonFrames(fastSecond).some((frame) => frame.type === 'screen'));

  fake.transports[0].emitData(Buffer.alloc(256 * 1024, 0x63));
  fake.transports[1].emitData('B-ALIVE\r\n');

  await waitFor(() => binaryText(fastSecond).includes('B-ALIVE'));
  await waitFor(() => first.getStats().droppedLiveBytes > 0);

  const firstStats = first.getStats();
  const secondStats = second.getStats();
  assert.ok(firstStats.droppedReplayBytes > 0);
  assert.ok(firstStats.droppedLiveBytes > 0);
  assert.ok(firstStats.replayBytes <= 8 * 1024);
  assert.equal(secondStats.droppedReplayBytes, 0, 'the quiet session must not inherit the noisy session drops');
  assert.equal(secondStats.droppedLiveBytes, 0);
  assert.equal(secondStats.droppedLiveFrames, 0);
  assert.ok(secondStats.replayBytes <= 8 * 1024);

  await service.close(first.id);
  assert.equal(second.getState(), 'connected', 'closing a noisy session must not close a quiet one');
  assert.equal(fake.transports[1].closed, false);
  fake.transports[1].emitData('B-AFTER-A-CLOSE');
  await waitFor(() => binaryText(fastSecond).includes('B-AFTER-A-CLOSE'));

  slowFirst.emit('close');
  fastSecond.emit('close');
  h.cleanup();
  await service.close(second.id);
});

test('ssh terminal stream: closing a slow socket unsubscribes and cancels its pending stats timer', async () => {
  FakeWebSocketServer.instances.length = 0;
  const harness = {};
  const routes = [];
  const subscriptions = [];
  const webServer = {
    registerUpgrade(route) {
      routes.push(route);
      return () => {};
    },
  };
  const service = {
    subscribeTerminal(sessionId, listener) {
      subscriptions.push({ sessionId, listener });
      listener({
        type: 'ready',
        session: { id: sessionId, transport: 'ssh', terminal: true, host: 'h', user: 'u', port: 22 },
        cols: 120,
        rows: 30,
      });
      return () => {
        harness.unsubscribed = true;
      };
    },
  };
  const cleanup = registerSshTerminalStream({
    webServer,
    connection: {
      admitConnection: () => ({
        peer: {},
        release: () => {
          harness.released = true;
        },
      }),
    },
    service,
    WebSocketServer: FakeWebSocketServer,
    maxBufferedBytes: 1024,
    statsIntervalMs: 50,
  });
  const ws = await connect(routes, `${SSH_TERMINAL_STREAM_PATH}?sessionId=ssh-slow`, 1024 * 1024);
  subscriptions[0].listener({ type: 'output', chunk: Buffer.from('dropped-by-slow-client') });
  assert.equal(ws.sent.filter((payload) => Buffer.isBuffer(payload)).length, 0);
  await waitFor(() => jsonFrames(ws).some((frame) => frame.type === 'stats'
    && frame.droppedOutputBytes > 0), 500);

  // Trigger another throttled stats job, then close before it can fire.
  subscriptions[0].listener({ type: 'output', chunk: Buffer.from('second-drop') });
  const sentBeforeClose = ws.sent.length;
  ws.emit('close');
  assert.equal(harness.unsubscribed, true);
  assert.equal(harness.released, true);
  await delay(80);
  assert.equal(ws.sent.length, sentBeforeClose, 'a pending stats timer must not fire after the socket closes');
  cleanup();
});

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

test('SshTerminalModel: stats frames make dropped replay/live counters visible to the client', () => {
  const { plugin } = loadPlugin();
  const socket = new FakeTerminalSocket();
  const model = new plugin.SshTerminalModel({
    sessionId: 'ssh-stats',
    openSocket: () => socket,
    sendInput: () => ({ ok: true }),
    resize: () => ({ ok: true }),
  });
  model.attach({
    onData: () => () => {},
  });
  socket.emit('open');
  socket.emit('message', {
    data: JSON.stringify({
      type: 'ready',
      session: {
        id: 'ssh-stats',
        transport: 'ssh',
        terminal: true,
        state: 'connected',
        stats: { replayMaxBytes: 65536, droppedReplayBytes: 12, droppedLiveBytes: 0 },
      },
      cols: 80,
      rows: 24,
      stats: { replayMaxBytes: 65536, droppedReplayBytes: 12, droppedLiveBytes: 0 },
    }),
  });
  assert.equal(model.getSnapshot().stats.replayMaxBytes, 65536);
  assert.equal(model.getSnapshot().stats.droppedReplayBytes, 12);

  socket.emit('message', {
    data: JSON.stringify({
      type: 'stats',
      sessionId: 'ssh-stats',
      stats: { replayMaxBytes: 65536, droppedReplayBytes: 12, droppedLiveBytes: 4096, droppedLiveFrames: 2 },
      connection: {
        bufferedAmount: 9000,
        droppedOutputFrames: 2,
        droppedOutputBytes: 4096,
        sentOutputFrames: 3,
        sentOutputBytes: 128,
      },
      droppedOutputFrames: 2,
      droppedOutputBytes: 4096,
    }),
  });
  const stats = model.getSnapshot().stats;
  assert.equal(stats.droppedLiveBytes, 4096);
  assert.equal(stats.droppedLiveFrames, 2);
  assert.equal(stats.droppedOutputFrames, 2);
  assert.equal(stats.droppedOutputBytes, 4096);
  assert.equal(stats.bufferedAmount, 9000);
  model.dispose();
});

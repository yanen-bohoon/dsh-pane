import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerSerialLogStream, SERIAL_LOG_STREAM_PATH } from '../host/stream.js';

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
    this.closeCalls = [];
    this.handlers = new Map();
  }

  on(event, handler) {
    const handlers = this.handlers.get(event) ?? [];
    handlers.push(handler);
    this.handlers.set(event, handlers);
  }

  send(payload) {
    this.sent.push(payload);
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
    this.upgrade = null;
    FakeWebSocketServer.instances.push(this);
  }

  handleUpgrade(request, socket, head, callback) {
    this.upgrade = { request, socket, head };
    const ws = new FakeWebSocket();
    this.lastSocket = ws;
    callback(ws);
  }

  close() {
    this.closed = true;
  }
}

function createHarness({ admission } = {}) {
  const harness = {};
  const actualAdmission = admission === undefined
    ? {
        peer: { id: 'peer-1' },
        release: () => {
          harness.released = true;
        },
      }
    : admission;
  const routes = [];
  const subscriptions = [];
  const webServer = {
    registerUpgrade(route) {
      routes.push(route);
      return () => {
        harness.routeDisposed = true;
      };
    },
  };
  const connection = {
    admitConnection() {
      return actualAdmission;
    },
  };
  const service = {
    subscribe(sessionId, listener) {
      subscriptions.push({ sessionId, listener });
      listener({ type: 'snapshot', session: { id: sessionId, path: 'COM3', baudRate: 115200 }, lines: [] });
      return () => {
        harness.unsubscribed = true;
      };
    },
  };

  return {
    harness,
    routes,
    subscriptions,
    webServer,
    connection,
    service,
    cleanup: registerSerialLogStream({
      webServer,
      connection,
      service,
      WebSocketServer: FakeWebSocketServer,
    }),
  };
}

test('stream: registers the exact upgrade path and bridges session frames to the socket', async () => {
  FakeWebSocketServer.instances.length = 0;
  const h = createHarness();
  assert.equal(h.routes.length, 1);
  assert.equal(h.routes[0].path, SERIAL_LOG_STREAM_PATH);
  assert.equal(typeof h.routes[0].handler, 'function');

  const socket = new FakeSocket();
  await h.routes[0].handler(
    { url: '/serialLog/stream?sessionId=session-1' },
    socket,
    Buffer.alloc(0),
  );

  assert.equal(h.subscriptions.length, 1);
  assert.equal(h.subscriptions[0].sessionId, 'session-1');
  const wss = FakeWebSocketServer.instances[0];
  assert.deepEqual(wss.options, { noServer: true });
  assert.equal(wss.lastSocket.sent.length, 1);
  assert.equal(JSON.parse(wss.lastSocket.sent[0]).type, 'snapshot');

  h.subscriptions[0].listener({ type: 'data', lines: [{ text: 'hello', hostTime: 1 }] });
  // Existing fields keep their exact meaning; the stream accounting is additive.
  assert.deepEqual(
    JSON.parse(wss.lastSocket.sent[1]),
    {
      type: 'data',
      lines: [{ text: 'hello', hostTime: 1 }],
      streamSeq: 2,
      streamLines: 1,
      streamDroppedFrames: 0,
      streamDroppedLines: 0,
    },
  );

  wss.lastSocket.emit('close');
  assert.equal(h.harness.unsubscribed, true);
  assert.equal(h.harness.released, true);

  h.cleanup();
  assert.equal(wss.closed, true);
  assert.equal(h.harness.routeDisposed, true);
});

test('stream: rejects an unauthenticated upgrade with 401 and never upgrades', async () => {
  FakeWebSocketServer.instances.length = 0;
  const h = createHarness({ admission: { rejection: 401 } });
  const socket = new FakeSocket();

  await h.routes[0].handler({ url: '/serialLog/stream' }, socket, Buffer.alloc(0));

  assert.equal(socket.writes.length, 1);
  assert.match(socket.writes[0], /^HTTP\/1\.1 401 /);
  assert.equal(socket.destroyed, true);
  const wss = FakeWebSocketServer.instances[0];
  assert.equal(wss.upgrade, null);
});

test('stream: closes a missing session with code 1008 and releases the admission', async () => {
  FakeWebSocketServer.instances.length = 0;
  const h = createHarness();
  const socket = new FakeSocket();

  await h.routes[0].handler({ url: '/serialLog/stream' }, socket, Buffer.alloc(0));

  const wss = FakeWebSocketServer.instances[0];
  assert.deepEqual(wss.lastSocket.closeCalls, [{ code: 1008, reason: 'session not found' }]);
  assert.equal(h.subscriptions.length, 0);
  assert.equal(h.harness.released, true);
});

test('stream: closes with 1008 when service.subscribe throws', async () => {
  FakeWebSocketServer.instances.length = 0;
  const h = createHarness();
  h.service.subscribe = () => {
    throw new Error('session/not-found');
  };

  const socket = new FakeSocket();
  await h.routes[0].handler(
    { url: '/serialLog/stream?sessionId=missing' },
    socket,
    Buffer.alloc(0),
  );

  const wss = FakeWebSocketServer.instances.at(-1);
  assert.deepEqual(wss.lastSocket.closeCalls, [{ code: 1008, reason: 'session not found' }]);
  assert.equal(h.harness.released, true);
});

test('stream: rejects an invalid admission shape with 403', async () => {
  FakeWebSocketServer.instances.length = 0;
  const h = createHarness({ admission: null });
  const socket = new FakeSocket();

  await h.routes[0].handler({ url: '/serialLog/stream' }, socket, Buffer.alloc(0));

  assert.match(socket.writes[0], /^HTTP\/1\.1 403 /);
  assert.equal(socket.destroyed, true);
  assert.equal(FakeWebSocketServer.instances[0].upgrade, null);
});

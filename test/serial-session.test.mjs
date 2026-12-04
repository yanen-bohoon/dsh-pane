import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialSession } from '../host/serial-session.js';
import { SerialPortTransport } from '../host/serial-transport.js';

class FakeTransport {
  constructor({ openError = null } = {}) {
    this.openError = openError;
    this.opened = false;
    this.closed = false;
    this.signals = [];
    this.dataListener = null;
    this.errorListener = null;
    this.closeListener = null;
  }

  async open() {
    if (this.openError !== null) throw this.openError;
    this.opened = true;
  }

  async close() {
    this.closed = true;
    this.closeListener?.();
  }

  onData(listener) {
    this.dataListener = listener;
    return () => {
      this.dataListener = null;
    };
  }

  onError(listener) {
    this.errorListener = listener;
    return () => {
      this.errorListener = null;
    };
  }

  onClose(listener) {
    this.closeListener = listener;
    return () => {
      this.closeListener = null;
    };
  }

  async setSignals(signals) {
    this.signals.push(signals);
  }

  emitData(chunk) {
    this.dataListener?.(chunk);
  }

  emitError(error) {
    this.errorListener?.(error);
  }
}

test('SerialSession: pending approval is in snapshots and emits approval frames', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'approval-session', path: 'COM22', baudRate: 115200, transport });
  await session.open();
  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  const pending = session.setPendingApproval({
    token: 'approval-token-1',
    action: 'flash',
    reason: 'write firmware',
    expiresAt: 123456,
  });

  assert.deepEqual(session.getPendingApproval(), pending);
  assert.deepEqual(session.getSnapshot().pendingApproval, pending);
  assert.deepEqual(frames.at(-1), {
    type: 'approval',
    token: 'approval-token-1',
    action: 'flash',
    reason: 'write firmware',
    expiresAt: 123456,
  });

  assert.equal(session.clearPendingApproval('wrong-token', 'rejected'), false);
  assert.equal(session.clearPendingApproval('approval-token-1', 'allowed-once'), true);
  assert.equal(session.getPendingApproval(), null);
  assert.equal(session.getSnapshot().pendingApproval, null);
  assert.deepEqual(frames.at(-1), {
    type: 'approval-resolved',
    token: 'approval-token-1',
    decision: 'allowed-once',
  });
});

test('SerialSession: suspendForFlash keeps the session and subscribers while releasing the transport', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 'flash-session',
    path: 'COM20',
    baudRate: 115200,
    transport,
    autoReconnect: true,
  });
  await session.open();
  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  await session.suspendForFlash();

  assert.equal(session.getState(), 'flashing');
  assert.equal(transport.closed, true);
  assert.deepEqual(session.getInfo(), {
    id: 'flash-session',
    path: 'COM20',
    baudRate: 115200,
  });
  assert.equal(frames.at(-1).state, 'flashing');
  assert.equal(frames.some((frame) => frame.state === 'reconnecting'), false);

  session.appendFlashOutput('flash line 1\nflash line 2\n');
  session.appendWorkflowEvent('plan ready', 'plan');
  const snapshot = session.getSnapshot();
  assert.deepEqual(snapshot.lines.map((line) => ({ text: line.text, source: line.source, kind: line.kind })), [
    { text: 'flash line 1', source: 'flash', kind: undefined },
    { text: 'flash line 2', source: 'flash', kind: undefined },
    { text: 'plan ready', source: 'agent', kind: 'plan' },
  ]);

  await session.resumeAfterFlash();
  assert.equal(session.getState(), 'connected');
  assert.equal(session.getInfo().id, 'flash-session');
  assert.equal(frames.some((frame) => frame.state === 'resuming'), true);
  assert.equal(frames.at(-1).state, 'connected');
});

test('SerialSession: resumeAfterFlash reports an error if the port cannot reopen', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'flash-fail', path: 'COM21', baudRate: 115200, transport });
  await session.open();
  await session.suspendForFlash();
  transport.openError = new Error('Access denied');

  await assert.rejects(session.resumeAfterFlash(), (error) => {
    assert.equal(error.code, 'port/busy');
    return true;
  });
  assert.equal(session.getState(), 'error');
});

test('SerialSession: open publishes connecting then connected and disables DTR/RTS', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 's1', path: 'COM3', baudRate: 115200, transport });
  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  await session.open();

  assert.equal(session.getState(), 'connected');
  assert.deepEqual(transport.signals, [{ dtr: false, rts: false }]);
  assert.deepEqual(frames, [
    {
      type: 'snapshot',
      session: { id: 's1', path: 'COM3', baudRate: 115200 },
      lines: [],
      droppedLines: 0,
      pendingApproval: null,
    },
    { type: 'state', state: 'connecting' },
    { type: 'state', state: 'connected' },
  ]);
  assert.deepEqual(session.getInfo(), {
    id: 's1',
    path: 'COM3',
    baudRate: 115200,
  });
  assert.deepEqual(session.getSnapshot(), {
    type: 'snapshot',
    session: { id: 's1', path: 'COM3', baudRate: 115200 },
    lines: [],
    droppedLines: 0,
    pendingApproval: null,
  });
});

test('SerialSession: data frames carry assembled lines and subscriber snapshots include history', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 's2', path: 'COM4', baudRate: 9600, transport });
  await session.open();

  const frames = [];
  const unsubscribe = session.subscribe((frame) => frames.push(frame));
  transport.emitData(Buffer.from('hello\r\nwor'));
  transport.emitData(Buffer.from('ld\n'));
  unsubscribe();

  assert.deepEqual(frames, [
    {
      type: 'snapshot',
      session: { id: 's2', path: 'COM4', baudRate: 9600 },
      lines: [],
      droppedLines: 0,
      pendingApproval: null,
    },
    {
      type: 'data',
      lines: [{ text: 'hello', hostTime: frames[1].lines[0].hostTime }],
    },
    {
      type: 'data',
      lines: [{ text: 'world', hostTime: frames[2].lines[0].hostTime }],
    },
  ]);
  assert.equal(typeof frames[1].lines[0].hostTime, 'number');
  assert.equal(typeof frames[2].lines[0].hostTime, 'number');

  const snapshot = [];
  const stop = session.subscribe((frame) => snapshot.push(frame));
  stop();
  assert.deepEqual(snapshot[0].lines.map((line) => line.text), ['hello', 'world']);
});

test('SerialSession: transport errors surface as an error state frame', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 's3', path: 'COM5', baudRate: 115200, transport });
  await session.open();

  const frames = [];
  session.subscribe((frame) => frames.push(frame));
  transport.emitError(new Error('read failed'));

  assert.equal(session.getState(), 'error');
  assert.deepEqual(frames.at(-1), { type: 'state', state: 'error', message: 'read failed' });
});

test('SerialSession: close flushes a final partial line, disposes the transport, and reports disconnected', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 's4', path: 'COM6', baudRate: 115200, transport });
  await session.open();

  const frames = [];
  session.subscribe((frame) => frames.push(frame));
  transport.emitData(Buffer.from('unterminated'));
  await session.close();

  assert.equal(transport.closed, true);
  assert.equal(session.getState(), 'disconnected');
  assert.ok(frames.some((frame) => frame.type === 'data' && frame.lines.some((line) => line.text === 'unterminated')));
  assert.deepEqual(frames.at(-1), { type: 'state', state: 'disconnected' });
});

test('SerialSession: open failures map to distinct port error codes and preserve the original message', async () => {
  const cases = [
    { message: 'Opening COM3: Access denied', code: 'port/busy' },
    { message: 'EBUSY: resource busy', code: 'port/busy' },
    { message: '端口被占用', code: 'port/busy' },
    { message: 'Error: not found', code: 'port/not-found' },
    { message: 'cannot find COM3', code: 'port/not-found' },
    { message: 'ENOENT: no such file or directory', code: 'port/not-found' },
    { message: 'driver missing', code: 'port/driver-missing' },
    { message: '未安装驱动', code: 'port/driver-missing' },
    { message: 'unsupported device', code: 'port/unsupported' },
    { message: 'not a serial port', code: 'port/unsupported' },
    { message: 'not a COM port', code: 'port/unsupported' },
    { message: 'something else went wrong', code: 'port/open-failed' },
  ];

  for (const testCase of cases) {
    const transport = new FakeTransport({ openError: new Error(testCase.message) });
    const session = new SerialSession({ id: 's5', path: 'COM7', baudRate: 115200, transport });

    await assert.rejects(session.open(), (error) => {
      assert.equal(error.code, testCase.code, testCase.message);
      assert.equal(error.message, testCase.message);
      return true;
    });
    assert.equal(session.getState(), 'error');
    assert.equal(transport.closed, true);
    assert.equal(transport.dataListener, null);
    assert.equal(transport.errorListener, null);
    assert.equal(transport.closeListener, null);
  }
});

test('SerialSession: open failure accepts an already-normalized port error code', async () => {
  const transport = new FakeTransport({
    openError: Object.assign(new Error('port is busy'), { code: 'port/busy' }),
  });
  const session = new SerialSession({ id: 's5b', path: 'COM7', baudRate: 115200, transport });

  await assert.rejects(session.open(), (error) => {
    assert.equal(error.code, 'port/busy');
    assert.equal(error.message, 'port is busy');
    return true;
  });
});

test('SerialSession: transportFactory receives session options when no transport is supplied', async () => {
  let factoryOptions = null;
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 's6',
    path: 'COM8',
    baudRate: 57600,
    kind: 'bridge',
    transportFactory: (options) => {
      factoryOptions = options;
      return transport;
    },
  });

  await session.open();
  assert.deepEqual(factoryOptions, {
    id: 's6',
    path: 'COM8',
    baudRate: 57600,
    kind: 'bridge',
  });
});

class FakeSerialPort {
  static instances = [];

  constructor(options) {
    this.options = options;
    this.isOpen = false;
    this.handlers = new Map();
    this.setCalls = [];
    this.closed = false;
    FakeSerialPort.instances.push(this);
  }

  on(event, handler) {
    const handlers = this.handlers.get(event) ?? [];
    handlers.push(handler);
    this.handlers.set(event, handlers);
  }

  off(event, handler) {
    const handlers = this.handlers.get(event) ?? [];
    this.handlers.set(event, handlers.filter((entry) => entry !== handler));
  }

  open(callback) {
    this.isOpen = true;
    callback(null);
  }

  set(options, callback) {
    this.setCalls.push(options);
    callback(null);
  }

  close(callback) {
    this.closed = true;
    this.isOpen = false;
    callback(null);
    for (const handler of this.handlers.get('close') ?? []) handler();
  }

  emitData(chunk) {
    for (const handler of this.handlers.get('data') ?? []) handler(chunk);
  }
}

test('SerialPortTransport: opens with autoOpen false, disables DTR/RTS, and forwards data', async () => {
  FakeSerialPort.instances.length = 0;
  const transport = new SerialPortTransport({
    path: 'COM9',
    baudRate: 115200,
    SerialPortClass: FakeSerialPort,
  });
  const data = [];
  transport.onData((chunk) => data.push(chunk));

  await transport.open();
  const port = FakeSerialPort.instances[0];
  assert.deepEqual(port.options, { path: 'COM9', baudRate: 115200, autoOpen: false });
  assert.deepEqual(port.setCalls, [{ dtr: false, rts: false }]);
  assert.equal(transport.isOpen, true);

  port.emitData(Buffer.from('hello'));
  assert.equal(data.length, 1);

  await transport.close();
  assert.equal(port.closed, true);
  assert.equal(transport.isOpen, false);
});

class HangingCloseSerialPort extends FakeSerialPort {
  static instances = [];

  constructor(options) {
    super(options);
    this.closeCalled = false;
    this.destroyed = false;
    HangingCloseSerialPort.instances.push(this);
  }

  close() {
    this.closeCalled = true;
    // Intentionally never invoke the callback and never emit 'close'.
  }

  destroy() {
    this.destroyed = true;
  }
}

test('SerialPortTransport: close resolves via destroy fallback when close hangs', async () => {
  HangingCloseSerialPort.instances.length = 0;
  const transport = new SerialPortTransport({
    path: 'COM10',
    baudRate: 115200,
    SerialPortClass: HangingCloseSerialPort,
    closeTimeoutMs: 25,
  });

  await transport.open();
  const port = HangingCloseSerialPort.instances[0];
  const started = Date.now();
  await transport.close();

  assert.equal(port.closeCalled, true);
  assert.equal(port.destroyed, true);
  assert.ok(Date.now() - started < 500, 'close must be bounded by the fallback timer');
  assert.equal(transport.isOpen, false);
});

class ReconnectTransport {
  constructor() {
    this.opened = false;
    this.closed = false;
    this.dataListener = null;
    this.errorListener = null;
    this.closeListener = null;
  }

  async open() {
    this.opened = true;
  }

  async close() {
    this.closed = true;
  }

  onData(listener) {
    this.dataListener = listener;
    return () => {
      this.dataListener = null;
    };
  }

  onError(listener) {
    this.errorListener = listener;
    return () => {
      this.errorListener = null;
    };
  }

  onClose(listener) {
    this.closeListener = listener;
    return () => {
      this.closeListener = null;
    };
  }

  async setSignals() {}

  emitClose() {
    this.closeListener?.();
  }

  emitError(error) {
    this.errorListener?.(error);
  }
}

async function waitFor(predicate, timeoutMs = 250) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

test('SerialSession: autoReconnect follows resolvePort to a new COM path and reconnects', async () => {
  const transports = [new ReconnectTransport(), new ReconnectTransport()];
  let factoryCalls = 0;
  let resolveCalls = 0;
  const session = new SerialSession({
    id: 'reconnect-1',
    path: 'COM3',
    baudRate: 115200,
    kind: 'native',
    autoReconnect: true,
    stableId: 'usb-stable-1',
    reconnectDelaysMs: [5, 5],
    transportFactory: () => transports[factoryCalls++],
    resolvePort: async () => {
      resolveCalls += 1;
      if (resolveCalls === 1) return null;
      return { path: 'COM9', baudRate: 921600 };
    },
  });

  await session.open();
  const frames = [];
  session.subscribe((frame) => frames.push(frame));
  transports[0].emitClose();

  await waitFor(() => session.getState() === 'connected');
  assert.ok(resolveCalls >= 2);
  assert.equal(transports[0].closed, false, 'the session should not manually close the old transport again');
  assert.equal(transports[1].opened, true);
  assert.equal(session.getInfo().path, 'COM9');
  assert.equal(session.getInfo().baudRate, 921600);
  assert.ok(frames.some((frame) => frame.type === 'state' && frame.state === 'reconnecting'));
  assert.deepEqual(frames.at(-1), { type: 'state', state: 'connected' });

  await session.close();
});

test('SerialSession: autoReconnect off leaves the session disconnected after transport close', async () => {
  const transport = new ReconnectTransport();
  let resolveCalls = 0;
  const session = new SerialSession({
    id: 'reconnect-2',
    path: 'COM4',
    baudRate: 115200,
    autoReconnect: false,
    stableId: 'usb-stable-2',
    transport,
    resolvePort: async () => {
      resolveCalls += 1;
      return { path: 'COM10' };
    },
  });

  await session.open();
  transport.emitClose();

  assert.equal(session.getState(), 'disconnected');
  assert.equal(resolveCalls, 0);
});

test('SerialSession: manual close cancels a pending reconnect timer', async () => {
  const first = new ReconnectTransport();
  let resolveCalls = 0;
  const session = new SerialSession({
    id: 'reconnect-3',
    path: 'COM5',
    baudRate: 115200,
    autoReconnect: true,
    stableId: 'usb-stable-3',
    transport: first,
    reconnectDelaysMs: [50],
    resolvePort: async () => {
      resolveCalls += 1;
      return null;
    },
  });

  await session.open();
  first.emitClose();
  assert.equal(session.getState(), 'reconnecting');

  await session.close();
  const callsAtClose = resolveCalls;
  await new Promise((resolve) => setTimeout(resolve, 80));

  assert.equal(session.getState(), 'disconnected');
  assert.equal(resolveCalls, callsAtClose, 'manual close must stop resolvePort calls');
});

test('SerialSession: transport errors enter reconnecting when autoReconnect is enabled', async () => {
  const transport = new ReconnectTransport();
  const session = new SerialSession({
    id: 'reconnect-4',
    path: 'COM6',
    baudRate: 115200,
    autoReconnect: true,
    stableId: 'usb-stable-4',
    transport,
    reconnectDelaysMs: [50],
    resolvePort: async () => null,
  });

  await session.open();
  const frames = [];
  session.subscribe((frame) => frames.push(frame));
  transport.emitError(new Error('read failed'));

  assert.equal(session.getState(), 'reconnecting');
  assert.equal(transport.closed, true);
  assert.deepEqual(frames.at(-1), {
    type: 'state',
    state: 'reconnecting',
    message: 'read failed',
  });
  await session.close();
});

test('SerialSession: bounded buffer emits dropped frames and snapshots include droppedLines', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 'buffer-1',
    path: 'COM11',
    baudRate: 115200,
    transport,
    maxLines: 2,
  });
  await session.open();

  const frames = [];
  session.subscribe((frame) => frames.push(frame));
  transport.emitData(Buffer.from('one\r\ntwo\r\nthree\r\n'));

  const dataFrame = frames.find((frame) => frame.type === 'data');
  assert.deepEqual(dataFrame.lines.map((entry) => entry.text), ['one', 'two', 'three']);
  const droppedFrame = frames.find((frame) => frame.type === 'dropped');
  assert.deepEqual(droppedFrame, { type: 'dropped', count: 1, total: 1 });

  const snapshot = [];
  session.subscribe((frame) => snapshot.push(frame));
  assert.deepEqual(snapshot[0].lines.map((entry) => entry.text), ['two', 'three']);
  assert.equal(snapshot[0].droppedLines, 1);
  assert.deepEqual(session.getStats(), {
    totalBytes: 11,
    totalLines: 3,
    currentBufferLines: 2,
    currentBufferBytes: 8,
    droppedLines: 1,
  });

  await session.close();
});

test('SerialSession: stats frames report rates and cumulative totals', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 'stats-1',
    path: 'COM12',
    baudRate: 115200,
    transport,
    statsIntervalMs: 10,
  });
  await session.open();

  const frames = [];
  session.subscribe((frame) => frames.push(frame));
  transport.emitData(Buffer.from('one\r\ntwo\r\n'));
  await waitFor(() => frames.some((frame) => frame.type === 'stats'));

  const stats = frames.find((frame) => frame.type === 'stats');
  assert.equal(typeof stats.bytesPerSecond, 'number');
  assert.equal(typeof stats.linesPerSecond, 'number');
  assert.equal(stats.totalBytes, 6);
  assert.equal(stats.totalLines, 2);
  assert.equal(stats.droppedLines, 0);

  await session.close();
});

test('SerialSession: 1 MB simulated stream stays within the configured buffer bounds', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 'stress-1',
    path: 'COM13',
    baudRate: 921600,
    transport,
    maxLines: 2000,
    maxBytes: 128 * 1024,
  });
  await session.open();

  const lineText = `${'x'.repeat(1023)}\n`;
  const payload = Buffer.from(lineText.repeat(1024), 'utf8');
  assert.equal(payload.byteLength, 1024 * 1024);

  for (let offset = 0; offset < payload.length; offset += 64 * 1024) {
    transport.emitData(payload.subarray(offset, offset + 64 * 1024));
  }

  const stats = session.getStats();
  assert.ok(stats.currentBufferLines <= 2000);
  assert.ok(stats.currentBufferBytes <= 128 * 1024);
  assert.ok(stats.totalLines >= 1024);
  assert.ok(stats.droppedLines > 0);

  await session.close();
});



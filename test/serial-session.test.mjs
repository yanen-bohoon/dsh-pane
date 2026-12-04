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
    },
    { type: 'state', state: 'connecting' },
    { type: 'state', state: 'connected' },
  ]);
  assert.deepEqual(session.getInfo(), {
    id: 's1',
    path: 'COM3',
    baudRate: 115200,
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

test('SerialSession: open failures are normalized to session/open-failed', async () => {
  const transport = new FakeTransport({ openError: new Error('access denied') });
  const session = new SerialSession({ id: 's5', path: 'COM7', baudRate: 115200, transport });

  await assert.rejects(session.open(), (error) => {
    assert.equal(error.code, 'session/open-failed');
    assert.match(error.message, /access denied/);
    return true;
  });
  assert.equal(session.getState(), 'error');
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


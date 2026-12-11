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
    this.writes = [];
    this.writeError = null;
  }

  async open() {
    if (this.openError !== null) throw this.openError;
    this.opened = true;
  }

  async write(data) {
    this.writes.push(data);
    if (this.writeError !== null) throw this.writeError;
    return { bytesWritten: data.length };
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
    dataBits: 8,
    parity: 'none',
    stopBits: 1,
    flow: 'none',
    rts: false,
    dtr: false,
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
    },
    { type: 'state', state: 'connecting' },
    { type: 'state', state: 'connected' },
  ]);
  assert.deepEqual(session.getInfo(), {
    id: 's1',
    path: 'COM3',
    baudRate: 115200,
    dataBits: 8,
    parity: 'none',
    stopBits: 1,
    flow: 'none',
    rts: false,
    dtr: false,
  });
  assert.deepEqual(session.getSnapshot(), {
    type: 'snapshot',
    session: { id: 's1', path: 'COM3', baudRate: 115200 },
    lines: [],
    droppedLines: 0,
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
  // Receive lines are coalesced into one frame per flush tick; the test asks
  // for that frame instead of waiting for the timer.
  session.flushPendingData();
  unsubscribe();

  assert.deepEqual(frames, [
    {
      type: 'snapshot',
      session: { id: 's2', path: 'COM4', baudRate: 9600 },
      lines: [],
      droppedLines: 0,
    },
    {
      type: 'data',
      lines: [
        { text: 'hello', hostTime: frames[1].lines[0].hostTime },
        { text: 'world', hostTime: frames[1].lines[1].hostTime },
      ],
    },
  ]);
  assert.equal(typeof frames[1].lines[0].hostTime, 'number');
  assert.equal(typeof frames[1].lines[1].hostTime, 'number');

  const snapshot = [];
  const stop = session.subscribe((frame) => snapshot.push(frame));
  stop();
  assert.deepEqual(snapshot[0].lines.map((line) => line.text), ['hello', 'world']);
});

test('SerialSession: a packet burst becomes one data frame instead of one per packet', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'flood-1', path: 'COM20', baudRate: 921600, transport });
  await session.open();

  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  // A USB CDC device reports one read per 64-byte packet; 500 packets in one
  // tick used to be 500 WebSocket messages.
  for (let i = 0; i < 500; i += 1) transport.emitData(Buffer.from(`pkt-${i}\r\n`));
  assert.equal(frames.filter((frame) => frame.type === 'data').length, 0, 'nothing is emitted before the tick');

  session.flushPendingData();
  const dataFrames = frames.filter((frame) => frame.type === 'data');
  assert.equal(dataFrames.length, 1);
  assert.equal(dataFrames[0].lines.length, 500);
  assert.equal(dataFrames[0].lines[0].text, 'pkt-0');
  assert.equal(dataFrames[0].lines.at(-1).text, 'pkt-499');

  await session.close();
});

test('SerialSession: a burst larger than the frame cap flushes early and stays ordered', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'flood-2', path: 'COM21', baudRate: 921600, transport });
  await session.open();

  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  for (let i = 0; i < 5000; i += 1) transport.emitData(Buffer.from(`line-${i}\r\n`));
  // The 2000-line cap flushes without waiting for the tick.
  const early = frames.filter((frame) => frame.type === 'data');
  assert.equal(early.length, 2);
  assert.equal(early[0].lines.length, 2000);

  session.flushPendingData();
  const lines = frames
    .filter((frame) => frame.type === 'data')
    .flatMap((frame) => frame.lines)
    .map((line) => line.text);
  assert.equal(lines.length, 5000);
  assert.equal(lines[0], 'line-0');
  assert.equal(lines.at(-1), 'line-4999');

  await session.close();
});

test('SerialSession: the 33 ms tick sends the coalesced frame without a test flush', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 'flood-tick',
    // A stats frame would flush the queue too, so keep it out of the window.
    statsIntervalMs: 5000,
    path: 'COM22',
    baudRate: 921600,
    transport,
  });
  await session.open();

  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  transport.emitData(Buffer.from('tick-0\r\ntick-1\r\n'));
  assert.equal(frames.filter((frame) => frame.type === 'data').length, 0, 'the lines wait for the tick');

  // Only the tick may release them: a test flush passing on behalf of the timer
  // is exactly the hole this case closes.
  const queuedAt = Date.now();
  await waitFor(() => frames.some((frame) => frame.type === 'data'));
  const waitedMs = Date.now() - queuedAt;
  assert.ok(waitedMs >= 25, `the frame must wait for the 33 ms tick, waited ${waitedMs} ms`);

  const data = frames.filter((frame) => frame.type === 'data');
  assert.equal(data.length, 1);
  assert.deepEqual(data[0].lines.map((line) => line.text), ['tick-0', 'tick-1']);

  await session.close();
});

test('SerialSession: a late subscriber sees queued lines once, from its snapshot only', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'order-late', path: 'COM40', baudRate: 115200, transport });
  await session.open();

  const early = [];
  const stopEarly = session.subscribe((frame) => early.push(frame));
  // One line arrives but is still inside the coalescing window.
  transport.emitData(Buffer.from('queued-line\r\n'));
  assert.equal(early.filter((frame) => frame.type === 'data').length, 0, 'the line is still queued');

  const late = [];
  const stopLate = session.subscribe((frame) => late.push(frame));
  // Whatever a late subscriber sees after its snapshot must be new lines only.
  session.flushPendingData();

  const lateTexts = late.flatMap((frame) => (Array.isArray(frame.lines)
    ? frame.lines.map((line) => line.text)
    : []));
  assert.equal(late[0].type, 'snapshot');
  assert.deepEqual(lateTexts, ['queued-line'], 'the snapshot is the only place the late subscriber sees the line');
  // The queued lines went to the subscribers that existed before the new one,
  // so the new one is never handed a replay of its own snapshot.
  assert.equal(early.filter((frame) => frame.type === 'data').length, 1);

  stopEarly();
  stopLate();
  await session.close();
});

test('SerialSession: TX, stats and state frames never overtake queued receive lines', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 'order-frames',
    path: 'COM41',
    baudRate: 115200,
    statsIntervalMs: 10,
    transport,
  });
  await session.open();

  const frames = [];
  const stop = session.subscribe((frame) => frames.push(frame));

  // TX: the write happens while a received line is still queued, so the TX
  // frame must wait for the line it followed in the device stream.
  transport.emitData(Buffer.from('rx-before-tx\r\n'));
  await session.write('TX\r\n');
  const dataTexts = frames
    .filter((frame) => frame.type === 'data')
    .flatMap((frame) => frame.lines.map((line) => line.text));
  assert.deepEqual(dataTexts, ['rx-before-tx', 'TX'], 'a TX line may not be shown above the RX line it follows');

  // Stats: the tick is a frame too, and the panel reads it as "what just
  // happened", so it must come after the lines it counts.
  const fromStats = frames.length;
  transport.emitData(Buffer.from('rx-before-stats\r\n'));
  await waitFor(() => frames.slice(fromStats).some((frame) => frame.type === 'stats')
    && frames.slice(fromStats).some((frame) => frame.type === 'data'));
  const afterStats = frames.slice(fromStats);
  const statsAt = afterStats.findIndex((frame) => frame.type === 'stats');
  const rxStatsAt = afterStats.findIndex((frame) => frame.type === 'data'
    && frame.lines.some((line) => line.text === 'rx-before-stats'));
  assert.ok(rxStatsAt >= 0 && rxStatsAt < statsAt, 'the stats frame must not overtake the lines it reports');

  // State: an error ends the session synchronously, so a queued line would be
  // lost behind the state frame unless it is flushed first.
  const fromState = frames.length;
  transport.emitData(Buffer.from('rx-before-error\r\n'));
  transport.emitError(new Error('boom'));
  assert.deepEqual(frames.slice(fromState).map((frame) => frame.type), ['data', 'state'],
    'the last received lines must reach the viewer before the state frame');

  stop();
  await session.close();
});

test('SerialSession: write sends one Buffer and records TX lines in a normal data frame', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'tx-1', path: 'COM30', baudRate: 115200, transport });
  await session.open();

  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  const result = await session.write('AT\r\nhello');

  assert.deepEqual(result, { bytesWritten: 9 });
  assert.equal(transport.writes.length, 1, 'transport.write must be called exactly once');
  assert.ok(Buffer.isBuffer(transport.writes[0]));
  assert.equal(transport.writes[0].toString('utf8'), 'AT\r\nhello');

  const frame = frames.at(-1);
  assert.equal(frame.type, 'data');
  assert.deepEqual(frame.lines.map((line) => line.text), ['AT', 'hello']);
  for (const line of frame.lines) {
    assert.equal(line.source, 'human');
    assert.equal(line.kind, 'tx');
    assert.equal(line.direction, 'tx');
    assert.equal(typeof line.hostTime, 'number');
  }

  const snapshot = session.getSnapshot();
  assert.deepEqual(
    snapshot.lines.map((line) => ({ text: line.text, source: line.source, kind: line.kind, direction: line.direction })),
    [
      { text: 'AT', source: 'human', kind: 'tx', direction: 'tx' },
      { text: 'hello', source: 'human', kind: 'tx', direction: 'tx' },
    ],
  );
});

test('SerialSession: write accepts Buffer and Uint8Array and honors a custom source', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'tx-2', path: 'COM31', baudRate: 115200, transport });
  await session.open();

  assert.deepEqual(await session.write(Buffer.from('one\n'), { source: 'agent' }), { bytesWritten: 4 });
  assert.deepEqual(await session.write(new Uint8Array(Buffer.from('two')), { source: 'panel' }), { bytesWritten: 3 });

  assert.equal(transport.writes[0].toString(), 'one\n');
  assert.equal(transport.writes[1].toString(), 'two');
  assert.deepEqual(session.getSnapshot().lines.map((line) => [line.text, line.source, line.kind]), [
    ['one', 'agent', 'tx'],
    ['two', 'panel', 'tx'],
  ]);
});

test('SerialSession: write while disconnected rejects with session/not-connected and sends nothing', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'tx-3', path: 'COM32', baudRate: 115200, transport });

  await assert.rejects(session.write('AT'), (error) => {
    assert.equal(error.name, 'SerialSessionError');
    assert.equal(error.code, 'session/not-connected');
    return true;
  });
  assert.equal(transport.writes.length, 0);

  await session.open();
  await session.close();
  assert.equal(session.getState(), 'disconnected');
  await assert.rejects(session.write('AT'), (error) => {
    assert.equal(error.code, 'session/not-connected');
    return true;
  });
  assert.equal(transport.writes.length, 0);
});

test('SerialSession: write requires a transport write method', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'tx-4', path: 'COM33', baudRate: 115200, transport });
  await session.open();
  transport.write = undefined;

  await assert.rejects(session.write('AT'), (error) => {
    assert.equal(error.name, 'SerialSessionError');
    assert.equal(error.code, 'session/write-unavailable');
    return true;
  });
});

test('SerialSession: a transport write failure rejects and does not add a TX line', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'tx-5', path: 'COM34', baudRate: 115200, transport });
  await session.open();

  transport.writeError = new Error('write failed');
  await assert.rejects(session.write('AT'), (error) => {
    assert.equal(error.name, 'SerialSessionError');
    assert.equal(error.code, 'session/write-failed');
    assert.equal(error.message, 'write failed');
    return true;
  });
  assert.deepEqual(session.getSnapshot().lines, []);

  transport.writeError = Object.assign(new Error('port vanished'), { code: 'port/not-open' });
  await assert.rejects(session.write('AT'), (error) => {
    assert.equal(error.code, 'port/not-open');
    return true;
  });
  assert.deepEqual(session.getSnapshot().lines, []);
});

test('SerialSession: RX data after a write is appended separately and never duplicated', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'tx-6', path: 'COM35', baudRate: 115200, transport });
  await session.open();

  await session.write('ping\n');
  transport.emitData(Buffer.from('pong\n'));

  assert.deepEqual(session.getSnapshot().lines.map((line) => ({
    text: line.text,
    source: line.source,
    kind: line.kind,
    direction: line.direction,
  })), [
    { text: 'ping', source: 'human', kind: 'tx', direction: 'tx' },
    { text: 'pong', source: undefined, kind: undefined, direction: undefined },
  ]);
  assert.equal(transport.writes.length, 1);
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
    dataBits: 8,
    parity: 'none',
    stopBits: 1,
    flow: 'none',
    rts: false,
    dtr: false,
  });
});

test('SerialSession: framing options are stored, exposed, and applied to transport and signals', async () => {
  let factoryOptions = null;
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 'framing-1',
    path: 'COM36',
    baudRate: 921600,
    dataBits: 7,
    parity: 'even',
    stopBits: 2,
    flow: 'rtscts',
    rts: true,
    dtr: true,
    transportFactory: (options) => {
      factoryOptions = options;
      return transport;
    },
  });

  await session.open();

  assert.deepEqual(factoryOptions, {
    id: 'framing-1',
    path: 'COM36',
    baudRate: 921600,
    kind: 'unknown',
    dataBits: 7,
    parity: 'even',
    stopBits: 2,
    flow: 'rtscts',
    rts: true,
    dtr: true,
  });
  assert.deepEqual(session.getInfo(), {
    id: 'framing-1',
    path: 'COM36',
    baudRate: 921600,
    dataBits: 7,
    parity: 'even',
    stopBits: 2,
    flow: 'rtscts',
    rts: true,
    dtr: true,
  });
  assert.deepEqual(transport.signals, [{ dtr: true, rts: true }]);

  await session.suspendForFlash();
  await session.resumeAfterFlash();
  assert.deepEqual(transport.signals.at(-1), { dtr: true, rts: true });
  assert.equal(session.getState(), 'connected');
});

test('SerialSession: framing options fall back to serialport-safe defaults', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'framing-2', path: 'COM37', baudRate: 115200, transport });
  await session.open();

  assert.deepEqual(session.getInfo(), {
    id: 'framing-2',
    path: 'COM37',
    baudRate: 115200,
    dataBits: 8,
    parity: 'none',
    stopBits: 1,
    flow: 'none',
    rts: false,
    dtr: false,
  });
  assert.deepEqual(transport.signals, [{ dtr: false, rts: false }]);
});

class FakeSerialPort {
  static instances = [];

  constructor(options) {
    this.options = options;
    this.isOpen = false;
    this.handlers = new Map();
    this.setCalls = [];
    this.closed = false;
    this.written = [];
    this.writeError = null;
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

  write(data, callback) {
    this.written.push(data);
    if (this.writeError !== null) {
      queueMicrotask(() => callback(this.writeError));
      return false;
    }
    queueMicrotask(() => callback(null));
    return true;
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

test('SerialPortTransport: framing options reach serialport open and RTS/DTR are applied', async () => {
  FakeSerialPort.instances.length = 0;
  const transport = new SerialPortTransport({
    path: 'COM9',
    baudRate: 921600,
    dataBits: 7,
    parity: 'even',
    stopBits: 2,
    flow: 'rtscts',
    rts: true,
    dtr: true,
    SerialPortClass: FakeSerialPort,
  });

  await transport.open();
  const port = FakeSerialPort.instances[0];
  assert.deepEqual(port.options, {
    path: 'COM9',
    baudRate: 921600,
    autoOpen: false,
    dataBits: 7,
    parity: 'even',
    stopBits: 2,
    rtscts: true,
  });
  assert.deepEqual(port.setCalls, [{ dtr: true, rts: true }]);
  await transport.close();
});

test('SerialPortTransport: explicit flow none is passed as rtscts false', async () => {
  FakeSerialPort.instances.length = 0;
  const transport = new SerialPortTransport({
    path: 'COM9',
    baudRate: 115200,
    dataBits: 8,
    parity: 'none',
    stopBits: 1,
    flow: 'none',
    SerialPortClass: FakeSerialPort,
  });

  await transport.open();
  const port = FakeSerialPort.instances[0];
  assert.equal(port.options.dataBits, 8);
  assert.equal(port.options.parity, 'none');
  assert.equal(port.options.stopBits, 1);
  assert.equal(port.options.rtscts, false);
  await transport.close();
});

test('SerialPortTransport: write sends a Buffer through the callback API and rejects when closed', async () => {
  FakeSerialPort.instances.length = 0;
  const transport = new SerialPortTransport({
    path: 'COM9',
    baudRate: 115200,
    SerialPortClass: FakeSerialPort,
  });

  await assert.rejects(transport.write('AT'), (error) => {
    assert.equal(error.code, 'port/not-open');
    return true;
  });

  await transport.open();
  const port = FakeSerialPort.instances[0];
  const result = await transport.write('AT\r\n');

  assert.deepEqual(result, { bytesWritten: 4 });
  assert.equal(port.written.length, 1);
  assert.ok(Buffer.isBuffer(port.written[0]));
  assert.equal(port.written[0].toString(), 'AT\r\n');

  await transport.close();
  await assert.rejects(transport.write(Buffer.from('x')), (error) => {
    assert.equal(error.code, 'port/not-open');
    return true;
  });
});

test('SerialPortTransport: write acknowledges on submit and reports callback errors asynchronously', async () => {
  FakeSerialPort.instances.length = 0;
  const transport = new SerialPortTransport({
    path: 'COM9',
    baudRate: 115200,
    SerialPortClass: FakeSerialPort,
  });
  await transport.open();
  const errors = [];
  transport.onError(error => errors.push(error));
  FakeSerialPort.instances[0].writeError = new Error('write failed');

  const result = await transport.write(Buffer.from('x'));
  assert.equal(result.bytesWritten, 1);
  await Promise.resolve();
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /write failed/);
  await transport.close();
});

test('SerialPortTransport: write resolves when the flush callback never fires', async () => {
  class HangingWriteSerialPort extends FakeSerialPort {
    write(data) {
      this.written.push(data);
      return true;
    }
  }
  HangingWriteSerialPort.instances = [];
  const transport = new SerialPortTransport({
    path: 'COM18',
    baudRate: 115200,
    SerialPortClass: HangingWriteSerialPort,
  });
  await transport.open();

  const result = await transport.write(Buffer.from('agent-test'));
  assert.equal(result.bytesWritten, 10);
  await transport.close();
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

test('SerialPortTransport: close reports the timeout instead of faking a release when close hangs', async () => {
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
  await assert.rejects(transport.close(), (error) => error.code === 'session/close-timeout');

  assert.equal(port.closeCalled, true);
  assert.equal(port.destroyed, false, 'destroy only tears down the JS object, it must not count as a release');
  assert.ok(Date.now() - started < 500, 'close must be bounded by the fallback timer');
  assert.equal(transport.isOpen, true, 'the OS still holds the handle, so the port is not closed');
});

class TimeoutOnceTransport extends FakeTransport {
  closeAttempts = 0;

  async close() {
    this.closeAttempts += 1;
    if (this.closeAttempts === 1) {
      throw Object.assign(new Error('Serial port close timed out; the operating system still holds the handle'), {
        code: 'session/close-timeout',
      });
    }
    this.closed = true;
    this.closeListener?.();
  }
}

test('SerialSession: reopening after a close timeout fails instead of reporting connected', async () => {
  HangingCloseSerialPort.instances.length = 0;
  const transport = new SerialPortTransport({
    path: 'COM10',
    baudRate: 115200,
    SerialPortClass: HangingCloseSerialPort,
    closeTimeoutMs: 25,
  });
  const session = new SerialSession({ id: 'held-reopen', path: 'COM10', baudRate: 115200, transport });
  const states = [];
  session.subscribe((frame) => {
    if (frame.type === 'state') states.push(frame.state);
  });

  await session.open();
  assert.equal(states.at(-1), 'connected');
  await assert.rejects(session.close(), (error) => error.code === 'session/close-timeout');
  assert.equal(transport.isOpen, true, 'the OS still holds the handle');

  // The panel used to show `connected` here while no port had been opened.
  await assert.rejects(session.open(), (error) => error.code === 'port/open-failed');
  assert.equal(states.at(-1), 'error', 'a held handle must not be reported as connected');
  assert.equal(HangingCloseSerialPort.instances.length, 1, 'no new port was opened');
});

test('SerialSession: a close timeout is reported as an error and the transport stays retryable', async () => {
  const transport = new TimeoutOnceTransport();
  const session = new SerialSession({
    id: 'close-timeout',
    path: 'COM21',
    baudRate: 115200,
    transport,
  });
  const states = [];
  session.subscribe((frame) => {
    if (frame.type === 'state') states.push(frame.state);
  });

  await session.open();
  await assert.rejects(session.close(), (error) => error.code === 'session/close-timeout');
  assert.equal(states.at(-1), 'error', 'a held handle must not be reported as disconnected');

  // The documented recovery path: the same session/close endpoint, once the
  // driver let go, and the session kept the transport instead of dropping it.
  await session.close();
  assert.equal(transport.closeAttempts, 2);
  assert.equal(states.at(-1), 'disconnected');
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
  session.flushPendingData();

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

test('SerialSession: a binary stream without newlines is split into bounded frames', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 'binary-1',
    path: 'COM15',
    baudRate: 115200,
    transport,
    maxLineChars: 256,
  });
  await session.open();

  const frames = [];
  session.subscribe((frame) => frames.push(frame));
  const chunk = Buffer.alloc(64, 0x5a);
  for (let i = 0; i < 4000; i += 1) transport.emitData(chunk);
  session.flushPendingData();

  const lines = frames
    .filter((frame) => frame.type === 'data')
    .flatMap((frame) => frame.lines);
  assert.ok(lines.length >= 999);
  assert.ok(lines.every((line) => line.text.length <= 256));
  assert.ok(lines.every((line) => line.truncated === true));
  const emittedChars = lines.reduce((total, line) => total + line.text.length, 0);
  assert.ok(emittedChars >= 4000 * 64 - 256, `emitted ${emittedChars} chars`);
  assert.ok(emittedChars <= 4000 * 64);

  const snapshot = [];
  session.subscribe((frame) => snapshot.push(frame));
  assert.ok(snapshot[0].lines.every((line) => line.text.length <= 256));

  await session.close();
});


test('SerialSession: panel snapshots keep only the newest bounded lines', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 'snapshot-cap-1',
    path: 'COM16',
    baudRate: 115200,
    transport,
    maxLines: 100000,
  });
  await session.open();

  const payload = Buffer.from(Array.from({ length: 5000 }, (_, index) => `line-${index}\n`).join(''));
  transport.emitData(payload);

  const frames = [];
  session.subscribe((frame) => frames.push(frame));
  assert.equal(frames[0].type, 'snapshot');
  assert.equal(frames[0].lines.length, 2000);
  assert.equal(frames[0].lines[0].text, 'line-3000');
  assert.equal(frames[0].lines.at(-1).text, 'line-4999');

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

test('SerialSession: a write whose transport never settles times out instead of hanging', async () => {
  const transport = new FakeTransport();
  transport.write = () => new Promise(() => {});
  const session = new SerialSession({
    id: 'write-hang',
    path: 'COM18',
    baudRate: 115200,
    writeTimeoutMs: 20,
    transport,
  });
  await session.open();

  await assert.rejects(
    session.write(Buffer.from('x')),
    error => error.code === 'session/write-timeout',
  );
  assert.equal(session.getState(), 'error');
});



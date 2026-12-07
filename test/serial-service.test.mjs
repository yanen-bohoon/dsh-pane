import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogService } from '../host/serial-service.js';

class FakeSession {
  constructor(options, events) {
    this.options = options;
    this.events = events;
    this.kind = options.kind ?? 'unknown';
    this.state = 'disconnected';
    this.closed = false;
    this.opened = false;
    this.listener = null;
    this.pendingApproval = null;
    this.writes = [];
  }

  async open() {
    this.opened = true;
    this.state = 'connected';
    this.events.push(`open:${this.options.id}`);
    return this;
  }

  async close() {
    this.closed = true;
    this.state = 'disconnected';
    this.events.push(`close:${this.options.id}`);
  }

  getInfo() {
    return {
      id: this.options.id,
      path: this.options.path,
      baudRate: this.options.baudRate,
      ...this.options.stableId === undefined ? {} : { stableId: this.options.stableId },
    };
  }

  getState() {
    return this.state;
  }

  async write(data, { source = 'human' } = {}) {
    this.writes.push({ data, source });
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    return { bytesWritten: buffer.length };
  }

  subscribe(listener) {
    this.listener = listener;
    listener({ type: 'snapshot', session: this.getInfo(), lines: [] });
    return () => {
      this.listener = null;
    };
  }

  async suspendForFlash() {
    this.events.push(`suspend:${this.options.id}`);
    return this;
  }

  appendFlashOutput(text) {
    this.events.push(`flash-output:${text}`);
  }

  appendWorkflowEvent(text, kind) {
    this.events.push(`workflow:${kind}:${text}`);
  }

  setPendingApproval(pending) {
    this.pendingApproval = { ...pending };
    this.events.push(`approval-set:${pending.token}`);
  }

  clearPendingApproval(token, decision) {
    const pending = this.pendingApproval;
    if (pending === null) return false;
    if (token !== undefined && token !== pending.token) return false;
    this.pendingApproval = null;
    this.events.push(`approval-clear:${pending.token}:${decision}`);
    return true;
  }

  getPendingApproval() {
    return this.pendingApproval === null ? null : { ...this.pendingApproval };
  }

  async resumeAfterFlash() {
    this.events.push(`resume:${this.options.id}`);
    return this;
  }

  async noteDeviceLost(reason) {
    this.events.push(`device-lost:${reason}`);
    this.state = 'waiting-device';
    return this.state;
  }
}

test('SerialLogService: open assigns unique ids and makes the newest session active', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  const first = await service.open({ path: 'COM1', baudRate: 115200 });
  const second = await service.open({ path: 'COM2', baudRate: 9600 });

  assert.equal(first.options.id, 'serial-log-1');
  assert.equal(second.options.id, 'serial-log-2');
  assert.equal(service.getActiveSession(), second);
  assert.equal(service.getSession('serial-log-1'), first);
  assert.equal(service.getSession('serial-log-2'), second);
  assert.equal(service.getSession('missing'), null);
  assert.deepEqual(events, ['open:serial-log-1', 'open:serial-log-2']);
});

test('SerialLogService: refuses a second open of the same serial path', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  const first = await service.open({ path: 'COM18', baudRate: 115200, kind: 'native' });
  await assert.rejects(
    service.open({ path: 'com18', baudRate: 921600, kind: 'native' }),
    (error) => {
      assert.equal(error.code, 'session/already-active');
      assert.equal(error.details.sessionId, 'serial-log-1');
      assert.equal(error.details.path, 'COM18');
      return true;
    },
  );
  assert.equal(first.opened, true);
  assert.deepEqual(service.listSessions().map((session) => session.id), ['serial-log-1']);

  await service.close('serial-log-1');
  const reopened = await service.open({ path: 'COM18', baudRate: 921600, kind: 'native' });
  assert.equal(reopened.opened, true);
  assert.deepEqual(service.listSessions().map((session) => session.id), ['serial-log-2']);
});

test('SerialLogService: opening a new session keeps the existing session open', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  const first = await service.open({ path: 'COM1', baudRate: 115200, kind: 'bridge' });
  const second = await service.open({ path: 'COM2', baudRate: 115200 });

  assert.equal(first.closed, false);
  assert.equal(first.opened, true);
  assert.equal(second.opened, true);
  assert.equal(service.getActiveSession(), second);
  assert.deepEqual(service.listSessions().map((session) => session.id), ['serial-log-1', 'serial-log-2']);
  assert.deepEqual(events, ['open:serial-log-1', 'open:serial-log-2']);
});

test('SerialLogService: listSessions reports id, path, baudRate, kind, state, and stableId', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  await service.open({
    path: 'COM7',
    baudRate: 115200,
    kind: 'native',
    stableId: 'usb-stable-1',
  });
  const second = await service.open({ path: 'COM3', baudRate: 9600, kind: 'bridge' });

  assert.deepEqual(service.listSessions(), [
    {
      id: 'serial-log-1',
      path: 'COM7',
      baudRate: 115200,
      kind: 'native',
      state: 'connected',
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
      flow: 'none',
      rts: false,
      dtr: false,
      stableId: 'usb-stable-1',
    },
    {
      id: 'serial-log-2',
      path: 'COM3',
      baudRate: 9600,
      kind: 'bridge',
      state: 'connected',
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
      flow: 'none',
      rts: false,
      dtr: false,
    },
  ]);

  await service.close(second.getInfo().id);
  assert.deepEqual(service.listSessions().map((session) => session.id), ['serial-log-1']);
});

test('SerialLogService: open forwards framing and signal options to the session', async () => {
  let sessionOptions = null;
  const service = new SerialLogService({
    createSession: (options) => {
      sessionOptions = options;
      return new FakeSession(options, []);
    },
  });

  await service.open({
    path: 'COM7',
    baudRate: 115200,
    dataBits: 7,
    parity: 'even',
    stopBits: 2,
    flow: 'rtscts',
    rts: true,
    dtr: true,
  });

  assert.equal(sessionOptions.dataBits, 7);
  assert.equal(sessionOptions.parity, 'even');
  assert.equal(sessionOptions.stopBits, 2);
  assert.equal(sessionOptions.flow, 'rtscts');
  assert.equal(sessionOptions.rts, true);
  assert.equal(sessionOptions.dtr, true);

  await service.open({ path: 'COM8', baudRate: 9600 });
  assert.equal('dataBits' in sessionOptions, false, 'omitted framing must fall back in SerialSession');
  assert.equal('parity' in sessionOptions, false);
  assert.equal('stopBits' in sessionOptions, false);
  assert.equal('flow' in sessionOptions, false);
  assert.equal('rts' in sessionOptions, false);
  assert.equal('dtr' in sessionOptions, false);
});

test('SerialLogService: listSessions reports framing and signal values from the session', async () => {
  const service = new SerialLogService({
    createSession: (options) => ({
      getInfo: () => ({
        id: options.id,
        path: options.path,
        baudRate: options.baudRate,
        kind: 'native',
        dataBits: 7,
        parity: 'odd',
        stopBits: 2,
        flow: 'rtscts',
        rts: true,
        dtr: true,
      }),
      getState: () => 'connected',
      async open() {},
      async close() {},
    }),
  });

  await service.open({ path: 'COM9', baudRate: 115200 });
  assert.deepEqual(service.listSessions(), [{
    id: 'serial-log-1',
    path: 'COM9',
    baudRate: 115200,
    kind: 'native',
    state: 'connected',
    dataBits: 7,
    parity: 'odd',
    stopBits: 2,
    flow: 'rtscts',
    rts: true,
    dtr: true,
  }]);
});

test('SerialLogService: close releases only the matching session', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  const session = await service.open({ path: 'COM1', baudRate: 115200 });
  const id = session.getInfo().id;

  assert.equal(await service.close('missing'), false);
  assert.equal(await service.close(id), true);
  assert.equal(session.closed, true);
  assert.equal(service.getActiveSession(), null);
  assert.equal(await service.close(id), false);
});

test('SerialLogService: two sessions stay open concurrently and closing one leaves the other', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  const first = await service.open({ path: 'COM1', baudRate: 115200 });
  const second = await service.open({ path: 'COM2', baudRate: 9600 });

  assert.equal(await service.close(second.getInfo().id), true);
  assert.equal(second.closed, true);
  assert.equal(first.closed, false);
  assert.equal(service.getSession(second.getInfo().id), null);
  assert.equal(service.getSession(first.getInfo().id), first);
  assert.equal(service.getActiveSession(), first, 'the remaining session becomes active');
  assert.deepEqual(service.listSessions().map((session) => session.id), [first.getInfo().id]);

  assert.equal(await service.close(first.getInfo().id), true);
  assert.equal(service.getActiveSession(), null);
  assert.deepEqual(service.listSessions(), []);
});

test('SerialLogService: subscribe and write work for any open session', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  const first = await service.open({ path: 'COM1', baudRate: 115200 });
  await service.open({ path: 'COM2', baudRate: 115200 });
  const firstId = first.getInfo().id;

  const frames = [];
  const unsubscribe = service.subscribe(firstId, (frame) => frames.push(frame));
  assert.deepEqual(frames, [
    {
      type: 'snapshot',
      session: { id: firstId, path: 'COM1', baudRate: 115200 },
      lines: [],
    },
  ]);
  unsubscribe();

  assert.deepEqual(await service.write(firstId, 'AT\r\n', { source: 'agent' }), { bytesWritten: 4 });
  assert.deepEqual(first.writes, [{ data: 'AT\r\n', source: 'agent' }]);

  await assert.rejects(
    service.write('missing', 'AT'),
    (error) => error.code === 'session/not-found',
  );
  assert.throws(
    () => service.subscribe('missing', () => {}),
    (error) => error.code === 'session/not-found',
  );
});

class TestSerialTransport {
  constructor() {
    this.opened = false;
    this.writes = [];
    this.dataListener = null;
  }

  async open() {
    this.opened = true;
  }

  async close() {
    this.opened = false;
    this.dataListener = null;
  }

  onData(listener) {
    this.dataListener = listener;
    return () => {
      this.dataListener = null;
    };
  }

  onError() {
    return () => {};
  }

  onClose() {
    return () => {};
  }

  async setSignals() {}

  async write(data) {
    this.writes.push(data);
    return { bytesWritten: data.length };
  }
}

test('SerialLogService: real sessions stay independent for RX, TX, list, and dispose', async () => {
  const transports = [];
  const service = new SerialLogService({
    transportFactory: () => {
      const transport = new TestSerialTransport();
      transports.push(transport);
      return transport;
    },
  });

  const first = await service.open({ path: 'COM1', baudRate: 115200, kind: 'native' });
  const second = await service.open({ path: 'COM2', baudRate: 9600, kind: 'bridge' });

  assert.deepEqual(
    service.listSessions().map((session) => [session.id, session.path, session.kind, session.state]),
    [
      [first.getInfo().id, 'COM1', 'native', 'connected'],
      [second.getInfo().id, 'COM2', 'bridge', 'connected'],
    ],
  );
  assert.equal(service.getActiveSession(), second);

  await service.write(second.getInfo().id, 'pong\n');
  assert.equal(transports[0].writes.length, 0);
  assert.equal(transports[1].writes[0].toString(), 'pong\n');
  assert.deepEqual(second.getSnapshot().lines.map((line) => [line.text, line.source, line.kind]), [
    ['pong', 'human', 'tx'],
  ]);

  transports[0].dataListener?.(Buffer.from('rx\n'));
  assert.deepEqual(first.getSnapshot().lines.map((line) => line.text), ['rx']);
  assert.deepEqual(second.getSnapshot().lines.map((line) => line.text), ['pong']);

  await service.dispose();
  assert.equal(transports[0].opened, false);
  assert.equal(transports[1].opened, false);
  assert.deepEqual(service.listSessions(), []);
});

test('SerialLogService: a close timeout keeps the transport available for retry', async () => {
  let closeAttempts = 0;
  const transport = {
    async open() {},
    async close() {
      closeAttempts += 1;
      if (closeAttempts === 1) {
        throw Object.assign(new Error('worker still owns the port'), { code: 'session/close-timeout' });
      }
    },
  };
  const service = new SerialLogService({ transportFactory: () => transport });
  const session = await service.open({ path: 'COM18', baudRate: 115200 });
  const { id } = session.getInfo();

  await assert.rejects(service.close(id), { code: 'session/close-timeout' });
  assert.equal(service.getActiveSession(), session);
  assert.equal(await service.close(id), true);
  assert.equal(closeAttempts, 2);
  assert.equal(service.getActiveSession(), null);
});

test('SerialLogService: subscribe delegates to the active session and reports unknown ids', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  const session = await service.open({ path: 'COM1', baudRate: 115200 });
  const frames = [];
  const unsubscribe = service.subscribe(session.getInfo().id, (frame) => frames.push(frame));

  assert.deepEqual(frames, [
    {
      type: 'snapshot',
      session: {
        id: 'serial-log-1',
        path: 'COM1',
        baudRate: 115200,
      },
      lines: [],
    },
  ]);
  unsubscribe();
  assert.throws(
    () => service.subscribe('missing', () => {}),
    (error) => error.code === 'session/not-found',
  );
});

test('SerialLogService: dispose closes the active session once', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  const session = await service.open({ path: 'COM1', baudRate: 115200 });
  await service.dispose();
  assert.equal(session.closed, true);
  assert.equal(service.getActiveSession(), null);
  await service.dispose();
  assert.deepEqual(events, ['open:serial-log-1', 'close:serial-log-1']);
});

test('SerialLogService: dispose closes every open session', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  const first = await service.open({ path: 'COM1', baudRate: 115200 });
  const second = await service.open({ path: 'COM2', baudRate: 9600 });
  await service.dispose();

  assert.equal(first.closed, true);
  assert.equal(second.closed, true);
  assert.equal(service.getActiveSession(), null);
  assert.deepEqual(service.listSessions(), []);
  assert.deepEqual(events, [
    'open:serial-log-1',
    'open:serial-log-2',
    'close:serial-log-1',
    'close:serial-log-2',
  ]);
});

test('SerialLogService: open rethrows normalized port errors instead of swallowing them', async () => {
  const service = new SerialLogService({
    createSession: (options) => ({
      options,
      getInfo: () => ({ id: options.id, path: options.path, baudRate: options.baudRate }),
      async open() {
        throw Object.assign(new Error('port is busy'), { code: 'port/busy' });
      },
      async close() {},
    }),
  });

  await assert.rejects(service.open({ path: 'COM1', baudRate: 115200 }), (error) => {
    assert.equal(error.code, 'port/busy');
    return true;
  });
  assert.equal(service.getActiveSession(), null);
});

test('SerialLogService: withFlashSuspended owns suspend, output, workflow events and resume', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });
  await service.open({ path: 'COM1', baudRate: 115200 });

  const result = await service.withFlashSuspended('flash', async (flash) => {
    flash.output('esptool output');
    flash.event('plan ready', 'plan');
    return { ok: true, action: 'flash' };
  });

  assert.deepEqual(result, { ok: true, action: 'flash' });
  assert.deepEqual(events, [
    'open:serial-log-1',
    'suspend:serial-log-1',
    'workflow:start:flash started; serial session suspended for esptool.',
    'flash-output:esptool output',
    'workflow:plan:plan ready',
    'resume:serial-log-1',
    'workflow:resume:Serial session resumed after flash.',
  ]);
});

test('SerialLogService: withFlashSuspended resumes when the work throws', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });
  await service.open({ path: 'COM1', baudRate: 115200 });

  await assert.rejects(
    service.withFlashSuspended('flash', async () => {
      throw new Error('esptool exploded');
    }),
    /esptool exploded/,
  );
  assert.ok(events.includes('suspend:serial-log-1'));
  assert.ok(events.includes('resume:serial-log-1'));
});

test('SerialLogService: withFlashSuspended parks a lost device instead of resuming it', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });
  await service.open({ path: 'COM1', baudRate: 115200 });

  await service.withFlashSuspended('flash', async (flash) => {
    flash.markDeviceLost('烧录期间设备离线');
    return { ok: false, error: { code: 'flash/device-lost', message: 'lost' } };
  });

  assert.equal(events.includes('resume:serial-log-1'), false, 'a lost device must not be resumed');
  assert.ok(events.includes('device-lost:烧录期间设备离线'));
  assert.ok(events.includes('workflow:offline:烧录期间设备离线'));
});

test('SerialLogService: withFlashSuspended rewrites a successful result when resume fails', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });
  const session = await service.open({ path: 'COM1', baudRate: 115200 });
  session.resumeAfterFlash = async () => {
    throw new Error('COM7 disappeared');
  };

  const result = await service.withFlashSuspended('flash', async () => ({ ok: true, action: 'flash' }));

  assert.deepEqual(result, {
    ok: false,
    error: { code: 'flash/resume-failed', message: 'COM7 disappeared' },
  });
});

test('SerialLogService: withFlashSuspended fails fast without an active session', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  await assert.rejects(
    service.withFlashSuspended('flash', async () => ({ ok: true })),
    (error) => {
      assert.equal(error.code, 'session/not-found');
      return true;
    },
  );
  assert.equal(events.length, 0);
});

test('SerialLogService: panel approval is one-time for allow-once and reject', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });
  const session = await service.open({ path: 'COM1', baudRate: 115200 });
  const id = session.getInfo().id;

  const allow = service.requestApproval({ sessionId: id, action: 'flash', reason: 'write firmware', timeoutMs: 1000 });
  const allowPending = session.getPendingApproval();
  assert.ok(allowPending);
  assert.equal(allowPending.action, 'flash');
  assert.equal(allowPending.reason, 'write firmware');
  assert.equal(service.resolveApproval(allowPending.token, 'allow-once'), true);
  assert.equal(await allow, 'allowed-once');
  assert.equal(session.getPendingApproval(), null);
  assert.equal(service.resolveApproval(allowPending.token, 'allow-once'), false);

  const reject = service.requestApproval({ sessionId: id, action: 'erase', reason: 'erase flash', timeoutMs: 1000 });
  const rejectPending = session.getPendingApproval();
  assert.equal(service.resolveApproval(rejectPending.token, 'reject'), true);
  assert.equal(await reject, 'rejected');
  assert.equal(session.getPendingApproval(), null);
});

test('SerialLogService: panel approval cancels on abort, times out, and fails closed without a session', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });
  const session = await service.open({ path: 'COM1', baudRate: 115200 });
  const id = session.getInfo().id;

  const controller = new AbortController();
  const cancelled = service.requestApproval({
    sessionId: id,
    action: 'flash',
    reason: 'cancel me',
    timeoutMs: 1000,
    signal: controller.signal,
  });
  controller.abort();
  assert.equal(await cancelled, 'cancelled');
  assert.equal(session.getPendingApproval(), null);

  const timeout = await service.requestApproval({
    sessionId: id,
    action: 'flash',
    reason: 'never answered',
    timeoutMs: 20,
  });
  assert.equal(timeout, 'timeout');
  assert.equal(session.getPendingApproval(), null);

  const pendingWhileClosing = service.requestApproval({
    sessionId: id,
    action: 'flash',
    reason: 'close me',
    timeoutMs: 1000,
  });
  await service.close(id);
  assert.equal(await pendingWhileClosing, 'cancelled');

  await service.close(id);
  assert.equal(await service.requestApproval({ sessionId: id, action: 'flash', reason: 'no session', timeoutMs: 20 }), 'unavailable');
});

test('SerialLogService: stableId resolves the current path through the catalog', async () => {
  let ports = [
    { stableId: 'usb-stable', path: 'COM7' },
    { stableId: 'other', path: 'COM8' },
  ];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, []),
    catalog: {
      list: async () => ports,
    },
  });

  const session = await service.open({
    path: 'COM7',
    baudRate: 115200,
    kind: 'native',
    stableId: 'usb-stable',
    autoReconnect: true,
    maxLines: 500,
    maxBytes: 65536,
  });

  assert.equal(session.options.stableId, 'usb-stable');
  assert.equal(session.options.autoReconnect, true);
  assert.equal(session.options.maxLines, 500);
  assert.equal(session.options.maxBytes, 65536);
  assert.deepEqual(await session.options.resolvePort(), { path: 'COM7' });

  ports = [{ stableId: 'usb-stable', path: 'COM9' }];
  assert.deepEqual(await session.options.resolvePort(), { path: 'COM9' });

  ports = [];
  assert.equal(await session.options.resolvePort(), null);
});

class FakeSshSession {
  constructor(options, events = []) {
    this.options = options;
    this.events = events;
    this.transport = 'ssh';
    this.state = 'disconnected';
    this.closed = false;
    this.opened = false;
    this.writes = [];
    this.listeners = new Set();
  }

  getInfo() {
    return {
      id: this.options.id,
      transport: 'ssh',
      host: this.options.host,
      user: this.options.user,
      port: this.options.port,
      label: `${this.options.user}@${this.options.host}`,
      state: this.state,
    };
  }

  getState() {
    return this.state;
  }

  async open() {
    this.opened = true;
    this.state = 'connected';
    this.events.push(`open:${this.options.id}`);
    return this;
  }

  async close() {
    this.closed = true;
    this.state = 'disconnected';
    this.events.push(`close:${this.options.id}`);
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener({ type: 'snapshot', session: this.getInfo(), lines: [], droppedLines: 0 });
    return () => {
      this.listeners.delete(listener);
    };
  }

  async write(data, { source = 'human' } = {}) {
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    this.writes.push({ data, source });
    return { bytesWritten: buffer.length };
  }
}

test('SerialLogService: openSsh stores SSH sessions without replacing the active serial session', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
    createSshSession: (options) => new FakeSshSession(options, events),
  });

  const serial = await service.open({ path: 'COM1', baudRate: 115200 });
  const firstSsh = await service.openSsh({ host: 'example.com', user: 'alice' });
  const secondSsh = await service.openSsh({ host: '10.0.0.2', user: 'bob', port: 2222 });

  assert.equal(firstSsh.getInfo().id, 'ssh-1');
  assert.equal(secondSsh.getInfo().id, 'ssh-2');
  assert.equal(service.getSshSession('ssh-1'), firstSsh);
  assert.equal(service.getSshSession('ssh-2'), secondSsh);
  assert.equal(service.getSshSession(serial.getInfo().id), null);
  assert.equal(service.getSession('ssh-2'), secondSsh);
  assert.equal(service.getActiveSshSession(), secondSsh);
  assert.equal(service.getActiveSession(), serial, 'the latest serial session stays active for serial tools');
  assert.equal(service.listSessions()[0].transport, undefined, 'serial entries keep their existing shape');
  assert.deepEqual(service.listSessions()[1], {
    id: 'ssh-1',
    transport: 'ssh',
    host: 'example.com',
    user: 'alice',
    port: 22,
    label: 'alice@example.com',
    state: 'connected',
  });
  assert.deepEqual(service.listSessions()[2], {
    id: 'ssh-2',
    transport: 'ssh',
    host: '10.0.0.2',
    user: 'bob',
    port: 2222,
    label: 'bob@10.0.0.2',
    state: 'connected',
  });

  assert.equal(await service.close(secondSsh.getInfo().id), true);
  assert.equal(secondSsh.closed, true);
  assert.equal(service.getActiveSession(), serial);
  assert.equal(service.getActiveSshSession(), firstSsh);

  await service.dispose();
  assert.equal(serial.closed, true);
  assert.equal(firstSsh.closed, true);
});

test('SerialLogService: SSH subscriptions and writes reuse the per-session API', async () => {
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, []),
    createSshSession: (options) => new FakeSshSession(options, []),
  });
  const ssh = await service.openSsh({ host: 'h', user: 'u' });
  const id = ssh.getInfo().id;

  const frames = [];
  const unsubscribe = service.subscribe(id, (frame) => frames.push(frame));
  assert.equal(frames[0].type, 'snapshot');
  assert.equal(frames[0].session.transport, 'ssh');
  unsubscribe();

  assert.deepEqual(await service.write(id, 'ls\n', { source: 'agent' }), { bytesWritten: 3 });
  assert.equal(ssh.writes[0].data, 'ls\n');
  assert.equal(ssh.writes[0].source, 'agent');

  await assert.rejects(service.write('missing', 'x'), (error) => error.code === 'session/not-found');
  assert.throws(() => service.subscribe('missing', () => {}), (error) => error.code === 'session/not-found');
  await service.dispose();
});

test('SerialLogService: openSsh applies defaults, forwards limits, and rejects invalid options', async () => {
  let sessionOptions = null;
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, []),
    createSshSession: (options) => {
      sessionOptions = options;
      return new FakeSshSession(options);
    },
  });

  await service.openSsh({
    host: ' h ',
    user: ' u ',
    identityFile: 'C:\\keys\\id',
    password: 'secret',
    maxLines: 500,
    maxBytes: 65536,
  });
  assert.deepEqual(sessionOptions, {
    id: 'ssh-1',
    host: 'h',
    user: 'u',
    port: 22,
    connectTimeoutMs: 10000,
    cols: 120,
    rows: 30,
    identityFile: 'C:\\keys\\id',
    password: 'secret',
    maxLines: 500,
    maxBytes: 65536,
  });

  await assert.rejects(service.openSsh({ host: '', user: 'u' }), (error) => {
    assert.equal(error.code, 'ssh/validation-failed');
    return true;
  });
  await assert.rejects(service.openSsh({ host: 'h', user: 'u', maxLines: 0 }), (error) => {
    assert.equal(error.code, 'ssh/validation-failed');
    return true;
  });
  await assert.rejects(service.openSsh(null), (error) => {
    assert.equal(error.code, 'ssh/validation-failed');
    return true;
  });
  assert.deepEqual(service.listSessions().map((session) => session.id), ['ssh-1']);
});

test('SerialLogService: a failed openSsh removes the session and rethrows its code', async () => {
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, []),
    createSshSession: (options) => ({
      ...new FakeSshSession(options),
      async open() {
        throw Object.assign(new Error('Permission denied (publickey)'), { code: 'ssh/auth-failed' });
      },
    }),
  });

  await assert.rejects(service.openSsh({ host: 'h', user: 'u' }), (error) => {
    assert.equal(error.code, 'ssh/auth-failed');
    return true;
  });
  assert.equal(service.getSession('ssh-1'), null);
  assert.equal(service.getActiveSshSession(), null);
  assert.deepEqual(service.listSessions(), []);
});

test('SerialLogService: onLine forwards data frames only and onSessionEnd fires on close', async () => {
  const lines = [];
  const ends = [];
  const listeners = new Set();
  class TapSession {
    constructor(options) {
      this.id = options.id;
    }
    async open() {
      return this;
    }
    async close() {}
    getInfo() {
      return { id: this.id, path: 'COM1', baudRate: 115200 };
    }
    subscribe(listener) {
      listeners.add(listener);
      listener({ type: 'snapshot', lines: [{ text: 'history' }] });
      return () => listeners.delete(listener);
    }
    emit(frame) {
      for (const listener of [...listeners]) listener(frame);
    }
  }
  const service = new SerialLogService({ createSession: (options) => new TapSession(options) });
  const offLine = service.onLine(({ sessionId, line }) => lines.push(`${sessionId}:${line.text}`));
  const offEnd = service.onSessionEnd(({ sessionId }) => ends.push(sessionId));
  const session = await service.open({ path: 'COM1', baudRate: 115200 });
  const id = session.getInfo().id;

  session.emit({ type: 'data', lines: [{ text: 'new-1' }, { text: 'new-2' }] });
  assert.deepEqual(lines, [`${id}:new-1`, `${id}:new-2`], 'snapshot lines must not be replayed');

  await service.close(id);
  assert.deepEqual(ends, [id]);

  offLine();
  offEnd();
  await service.dispose();
});

test('SerialLogService.write serialises concurrent writes to one session', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });
  const session = await service.open({ path: 'COM18', baudRate: 115200 });
  const order = [];
  session.write = async (data) => {
    order.push(`start:${data}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    order.push(`end:${data}`);
    return { bytesWritten: String(data).length };
  };

  await Promise.all([
    service.write(session.getInfo().id, 'A'),
    service.write(session.getInfo().id, 'B'),
  ]);

  assert.deepEqual(order, ['start:A', 'end:A', 'start:B', 'end:B']);
  service.dispose();
});

test('SerialLogService.open resolves kind and chip from the port catalog', async () => {
  const seen = [];
  const service = new SerialLogService({
    catalog: {
      list: async () => [{ path: 'COM18', kind: 'native', chip: 'ESP32 USB Serial/JTAG', stableId: 'usb-303a' }],
    },
    createSession: (options) => {
      seen.push(options);
      return new FakeSession(options, []);
    },
  });

  await service.open({ path: 'COM18', baudRate: 115200 });

  assert.equal(seen.length, 1);
  assert.equal(seen[0].kind, 'native');
  assert.equal(seen[0].chip, 'ESP32 USB Serial/JTAG');
  service.dispose();
});

test('SerialLogService detects a disappearing intermittent port through the catalog', async () => {
  const ports = [{ path: 'COM19', stableId: 'usb-19', kind: 'native' }];
  const lost = [];
  const service = new SerialLogService({
    catalog: { list: async () => ports.slice() },
    createSession: (options) => {
      const session = new FakeSession(options, []);
      session.noteDeviceLost = async (reason) => {
        lost.push(reason);
      };
      const baseInfo = session.getInfo.bind(session);
      session.getInfo = () => ({ ...baseInfo(), state: session.state });
      return session;
    },
  });

  await service.open({ path: 'COM19', baudRate: 115200, presencePolicy: 'intermittent', stableId: 'usb-19' });
  ports.length = 0;
  await new Promise((resolve) => setTimeout(resolve, 2300));

  assert.equal(lost.length >= 1, true, 'device loss should be reported');
  service.dispose();
});

test('SerialLogService does not guess another device with the same VID/PID', async () => {
  let captured = null;
  const service = new SerialLogService({
    catalog: {
      list: async () => [{ path: 'COM19', stableId: 'esp32-two', vendorId: '303A', productId: '1001' }],
    },
    createSession: (options) => {
      captured = options;
      return new FakeSession(options, []);
    },
  });

  await service.open({
    path: 'COM19',
    baudRate: 115200,
    presencePolicy: 'intermittent',
    stableId: 'esp32-two',
  });

  service.catalog = {
    list: async () => [{ path: 'COM18', stableId: 'esp32-one', vendorId: '303A', productId: '1001' }],
  };
  const resolved = await captured.resolvePort();
  assert.equal(resolved, null, 'a different board with the same VID/PID must not be adopted');
  assert.equal(captured.vendorId, '303A');
  assert.equal(captured.productId, '1001');
  service.dispose();
});

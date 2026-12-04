import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogService } from '../host/serial-service.js';

class FakeSession {
  constructor(options, events) {
    this.options = options;
    this.events = events;
    this.closed = false;
    this.opened = false;
    this.listener = null;
  }

  async open() {
    this.opened = true;
    this.events.push(`open:${this.options.id}`);
    return this;
  }

  async close() {
    this.closed = true;
    this.events.push(`close:${this.options.id}`);
  }

  getInfo() {
    return {
      id: this.options.id,
      path: this.options.path,
      baudRate: this.options.baudRate,
    };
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

  async resumeAfterFlash() {
    this.events.push(`resume:${this.options.id}`);
    return this;
  }
}

test('SerialLogService: open returns the session and assigns increasing ids', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  const first = await service.open({ path: 'COM1', baudRate: 115200 });
  const second = await service.open({ path: 'COM2', baudRate: 9600 });

  assert.equal(first.options.id, 'serial-log-1');
  assert.equal(second.options.id, 'serial-log-2');
  assert.equal(service.getActiveSession(), second);
  assert.deepEqual(events, ['open:serial-log-1', 'close:serial-log-1', 'open:serial-log-2']);
});

test('SerialLogService: opening a new session closes the old one before opening the replacement', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });

  const first = await service.open({ path: 'COM1', baudRate: 115200, kind: 'bridge' });
  await service.open({ path: 'COM2', baudRate: 115200 });

  assert.equal(first.closed, true);
  assert.equal(first.opened, true);
  assert.deepEqual(events, ['open:serial-log-1', 'close:serial-log-1', 'open:serial-log-2']);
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

test('SerialLogService: exposes suspend, flash output, workflow events, and resume for the active session', async () => {
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => new FakeSession(options, events),
  });
  await service.open({ path: 'COM1', baudRate: 115200 });

  await service.suspendForFlash();
  service.appendFlashOutput('esptool output');
  service.appendWorkflowEvent('started', 'start');
  await service.resumeAfterFlash();

  assert.deepEqual(events, [
    'open:serial-log-1',
    'suspend:serial-log-1',
    'flash-output:esptool output',
    'workflow:start:started',
    'resume:serial-log-1',
  ]);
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

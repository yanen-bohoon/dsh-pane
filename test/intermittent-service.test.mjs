import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogService } from '../host/serial-service.js';
import { createSerialLogTool } from '../host/agent-tool.js';
import { createSerialSessionTool } from '../host/session-tool.js';
import { createSerialFlashTool } from '../host/flash-tool.js';

class FakeTransport {
  constructor() {
    this.opened = false;
    this.closed = false;
    this.dataListener = null;
    this.errorListener = null;
    this.closeListener = null;
    this.writes = [];
  }

  async open() {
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

  async setSignals() {}

  async write(data) {
    this.writes.push(data);
    return { bytesWritten: data.length };
  }

  emitData(chunk) {
    this.dataListener?.(chunk);
  }

  emitError(error) {
    this.errorListener?.(error);
  }

  emitClose() {
    this.closeListener?.();
  }
}

function createHarness({ ports = [] } = {}) {
  const state = { ports };
  const transports = [];
  const service = new SerialLogService({
    catalog: {
      list: async () => state.ports,
    },
    transportFactory: () => {
      const transport = new FakeTransport();
      transports.push(transport);
      return transport;
    },
  });
  return { service, transports, state };
}

async function waitFor(predicate, timeoutMs = 800) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

test('intermittent service: offline open returns a pending session that is active and listed', async () => {
  const { service, transports } = createHarness({ ports: [] });

  const session = await service.open({
    path: 'COM18',
    baudRate: 115200,
    stableId: 'svc-stable-1',
    presencePolicy: 'intermittent',
    waitForDeviceMs: 0,
    reconnectDelaysMs: [10],
  });
  const id = session.getInfo().id;

  assert.equal(session.getState(), 'waiting-device');
  assert.equal(transports.length, 0);
  assert.equal(service.getActiveSession(), session);
  assert.equal(service.getSession(id), session);

  const listed = service.listSessions()[0];
  assert.equal(listed.id, id);
  assert.equal(listed.state, 'waiting-device');
  assert.equal(listed.presencePolicy, 'intermittent');
  assert.equal(listed.stableId, 'svc-stable-1');
  assert.equal(listed.lastSeen, null);
  assert.equal(typeof listed.offlineSince, 'number');
  assert.equal(typeof listed.reconnectAttempt, 'number');

  await assert.rejects(service.write(id, 'AT\n'), (error) => error.code === 'device/offline');

  await service.dispose();
});

test('intermittent service: write while waiting-device never touches the transport', async () => {
  const { service, transports } = createHarness({ ports: [] });
  const session = await service.open({
    path: 'COM18',
    baudRate: 115200,
    stableId: 'svc-stable-write',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [1000],
  });

  await assert.rejects(service.write(session.getInfo().id, 'AT\n'), (error) => {
    assert.equal(error.name, 'SerialSessionError');
    assert.equal(error.code, 'device/offline');
    return true;
  });
  assert.equal(transports.length, 0);
  await service.dispose();
});

test('intermittent service: pending session auto-recovers on a new COM and keeps its id and logs', async () => {
  const { service, transports, state } = createHarness({ ports: [] });
  const session = await service.open({
    path: 'COM18',
    baudRate: 115200,
    stableId: 'svc-stable-2',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [5],
  });
  const id = session.getInfo().id;
  session.appendWorkflowEvent('pending log line', 'event');

  state.ports = [{ path: 'COM21', stableId: 'svc-stable-2' }];
  await waitFor(() => session.getState() === 'connected');

  const info = session.getInfo();
  assert.equal(info.id, id);
  assert.equal(info.path, 'COM21');
  assert.equal(transports.length, 1);
  assert.equal(transports[0].opened, true);
  assert.equal(typeof info.lastSeen, 'number');
  assert.equal(info.offlineSince, null);

  const lines = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(lines.includes('pending log line'));
  assert.ok(lines.includes('设备重新上线，路径 COM18 → COM21'));

  const listed = service.listSessions()[0];
  assert.equal(listed.state, 'connected');
  assert.equal(listed.path, 'COM21');
  assert.equal(listed.lastSeen, info.lastSeen);
  assert.equal(listed.offlineSince, null);

  await service.dispose();
});

test('intermittent service: a transport loss keeps the same session and then follows the stable id', async () => {
  const { service, transports, state } = createHarness({
    ports: [{ path: 'COM3', stableId: 'svc-stable-3' }],
  });
  const session = await service.open({
    path: 'COM3',
    baudRate: 115200,
    stableId: 'svc-stable-3',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [5],
  });
  const id = session.getInfo().id;
  transports[0].emitData(Buffer.from('line before unplug\n'));

  transports[0].emitError(new Error('device unplugged'));

  assert.equal(session.getState(), 'waiting-device');
  assert.equal(service.getActiveSession(), session);
  assert.deepEqual(service.listSessions().map((entry) => entry.id), [id]);

  state.ports = [{ path: 'COM8', stableId: 'svc-stable-3' }];
  await waitFor(() => session.getState() === 'connected' && transports.length === 2);

  assert.equal(session.getInfo().id, id);
  assert.equal(session.getInfo().path, 'COM8');
  assert.equal(transports[1].opened, true);
  const lines = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(lines.includes('line before unplug'));
  assert.ok(lines.includes('设备重新上线，路径 COM3 → COM8'));

  await service.dispose();
});

test('intermittent service: waitForDeviceMs>0 times out and removes the failed session', async () => {
  const { service } = createHarness({ ports: [] });

  await assert.rejects(
    service.open({
      path: 'COM18',
      baudRate: 115200,
      stableId: 'svc-stable-timeout',
      presencePolicy: 'intermittent',
      waitForDeviceMs: 25,
      reconnectDelaysMs: [5],
    }),
    (error) => error.code === 'device/timeout',
  );

  assert.equal(service.getActiveSession(), null);
  assert.deepEqual(service.listSessions(), []);
  await service.dispose();
});

test('intermittent service: multiple matching stable ids reject open as device/ambiguous', async () => {
  const { service, transports } = createHarness({
    ports: [
      { path: 'COM3', stableId: 'svc-stable-dup' },
      { path: 'COM4', stableId: 'svc-stable-dup' },
    ],
  });

  await assert.rejects(
    service.open({
      path: 'COM3',
      baudRate: 115200,
      stableId: 'svc-stable-dup',
      presencePolicy: 'intermittent',
      waitForDeviceMs: 0,
    }),
    (error) => error.code === 'device/ambiguous',
  );
  assert.equal(service.getActiveSession(), null);
  assert.equal(transports.length, 0);
  await service.dispose();
});

test('intermittent service: ambiguity after a loss keeps the session and stops guessing', async () => {
  const { service, transports, state } = createHarness({
    ports: [{ path: 'COM3', stableId: 'svc-stable-amb' }],
  });
  const session = await service.open({
    path: 'COM3',
    baudRate: 115200,
    stableId: 'svc-stable-amb',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [5],
  });
  assert.equal(session.getState(), 'connected');

  state.ports = [
    { path: 'COM3', stableId: 'svc-stable-amb' },
    { path: 'COM4', stableId: 'svc-stable-amb' },
  ];
  transports[0].emitClose();
  await waitFor(() => session.getState() === 'ambiguous');

  assert.equal(service.getActiveSession(), session);
  const listed = service.listSessions()[0];
  assert.equal(listed.state, 'ambiguous');
  assert.equal(listed.presencePolicy, 'intermittent');
  await assert.rejects(service.write(session.getInfo().id, 'AT'), (error) => error.code === 'device/ambiguous');

  const transportsAtAmbiguous = transports.length;
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(transports.length, transportsAtAmbiguous, 'ambiguous sessions must not keep opening ports');

  await service.dispose();
});

test('intermittent service: noteDeviceLost keeps a flashing session in waiting-device', async () => {
  const { service } = createHarness({
    ports: [{ path: 'COM7', stableId: 'svc-stable-flash' }],
  });
  const session = await service.open({
    path: 'COM7',
    baudRate: 115200,
    stableId: 'svc-stable-flash',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [1000],
  });
  session.appendWorkflowEvent('flash log stays', 'event');
  await session.suspendForFlash();
  assert.equal(session.getState(), 'flashing');

  await service.noteDeviceLost('烧录期间设备离线');
  assert.equal(session.getState(), 'waiting-device');
  assert.equal(service.listSessions()[0].state, 'waiting-device');
  assert.ok(session.getSnapshot().lines.some((line) => line.text === 'flash log stays'));

  await service.close(session.getInfo().id);
  assert.equal(service.getActiveSession(), null);
  await service.dispose();
});

test('intermittent service: forwards presence options to the session and only requires a path for strict', async () => {
  let captured = null;
  const events = [];
  const service = new SerialLogService({
    createSession: (options) => {
      captured = options;
      return {
        getInfo: () => ({ id: options.id, path: options.path ?? '', baudRate: options.baudRate }),
        getState: () => 'waiting-device',
        async open() {
          events.push('open');
        },
        async close() {},
        appendWorkflowEvent() {},
      };
    },
  });

  await service.open({
    baudRate: 115200,
    stableId: 'svc-stable-forward',
    presencePolicy: 'intermittent',
    absenceTimeoutMs: 0,
    reconnectDelaysMs: [10, 20],
    waitForDeviceMs: 0,
  });
  assert.equal(captured.path, '');
  assert.equal(captured.stableId, 'svc-stable-forward');
  assert.equal(captured.presencePolicy, 'intermittent');
  assert.equal(captured.absenceTimeoutMs, 0);
  assert.deepEqual(captured.reconnectDelaysMs, [10, 20]);
  assert.equal(captured.waitForDeviceMs, 0);
  assert.deepEqual(events, ['open']);

  await assert.rejects(service.open({
    path: 'COM1',
    baudRate: 115200,
    stableId: 'x',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [],
  }), (error) => error.code === 'session/validation-failed');

  await assert.rejects(service.open({
    path: 'COM1',
    baudRate: 115200,
    presencePolicy: 'sometimes',
  }), (error) => error.code === 'session/validation-failed');

  await assert.rejects(service.open({
    path: 'COM1',
    baudRate: 115200,
    presencePolicy: 'intermittent',
  }), (error) => error.code === 'session/validation-failed');

  await service.dispose();
});

test('intermittent service: real session, serial_log tail, and serial_session wait-online work together', async () => {
  const { service, transports, state } = createHarness({ ports: [] });
  const session = await service.open({
    path: 'COM18',
    baudRate: 115200,
    stableId: 'svc-stable-tools',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [5],
  });
  session.appendWorkflowEvent('buffered before wake', 'event');

  const catalog = { list: async () => state.ports };
  const logTool = createSerialLogTool({ service, catalog });
  const offlineTail = await logTool.execute({ action: 'tail', limit: 10 }, {});
  assert.equal(offlineTail.ok, true);
  assert.equal(offlineTail.state, 'waiting-device');
  assert.ok(offlineTail.lines.some((line) => line.text === 'buffered before wake'));

  const sessionTool = createSerialSessionTool({ service });
  const waiting = sessionTool.execute({ action: 'wait-online', stableId: 'svc-stable-tools', timeoutMs: 1000 }, {});
  state.ports = [{ path: 'COM22', stableId: 'svc-stable-tools' }];
  const waited = await waiting;

  assert.equal(waited.ok, true);
  assert.equal(waited.online, true);
  assert.equal(waited.state, 'connected');
  assert.equal(waited.session.path, 'COM22');
  assert.equal(transports.length, 1);

  const onlineTail = await logTool.execute({ action: 'tail', limit: 10 }, {});
  assert.equal(onlineTail.state, 'connected');
  assert.ok(onlineTail.lines.some((line) => line.text === '设备重新上线，路径 COM18 → COM22'));

  await service.dispose();
});

test('intermittent service: serial_flash refuses a real waiting-device session without suspending', async () => {
  const { service } = createHarness({ ports: [] });
  const session = await service.open({
    path: 'COM18',
    baudRate: 115200,
    stableId: 'svc-stable-flash-offline',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [1000],
  });
  let processCalls = 0;
  const flashTool = createSerialFlashTool({
    service,
    processRunner: async () => {
      processCalls += 1;
      return { exitCode: 0, stdout: '', stderr: '' };
    },
    fileSystem: {
      async stat() {
        return { isFile: () => true, size: 4 };
      },
      async readFile() {
        return Buffer.from('firm');
      },
    },
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await flashTool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
  }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'device/offline');
  assert.equal(processCalls, 0);
  assert.equal(session.getState(), 'waiting-device');
  assert.equal(service.getActiveSession(), session);

  await service.dispose();
});

test('intermittent service: a device lost during a real flash keeps the session waiting-device', async () => {
  const { service, transports } = createHarness({
    ports: [{ path: 'COM7', stableId: 'svc-stable-flash-lost' }],
  });
  const session = await service.open({
    path: 'COM7',
    baudRate: 115200,
    stableId: 'svc-stable-flash-lost',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [1000],
  });
  transports[0].emitData(Buffer.from('line before flash\n'));

  const flashTool = createSerialFlashTool({
    service,
    processRunner: async () => ({
      exitCode: 1,
      stdout: '',
      stderr: 'A fatal error occurred: The device disconnected while flashing',
    }),
    fileSystem: {
      async stat() {
        return { isFile: () => true, size: 4 };
      },
      async readFile() {
        return Buffer.from('firm');
      },
    },
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  const result = await flashTool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
  }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'flash/device-lost');
  assert.equal(session.getState(), 'waiting-device');
  assert.equal(service.getActiveSession(), session);
  assert.equal(transports[0].closed, true, 'suspend releases the transport');
  const lines = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(lines.includes('line before flash'));
  assert.ok(lines.some((line) => line.includes('烧录期间设备离线')));
  assert.deepEqual(service.listSessions().map((entry) => entry.id), [session.getInfo().id]);

  await service.dispose();
});

test('intermittent service: strict sessions reject offline open with port errors', async () => {
  const service = new SerialLogService({
    catalog: { list: async () => [] },
    transportFactory: () => {
      const transport = new FakeTransport();
      transport.open = async () => {
        throw new Error('cannot find COM18');
      };
      return transport;
    },
  });

  await assert.rejects(
    service.open({ path: 'COM18', baudRate: 115200, stableId: 'strict-stable' }),
    (error) => error.code === 'port/not-found',
  );
  assert.equal(service.getActiveSession(), null);
  await service.dispose();
});
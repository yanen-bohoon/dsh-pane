import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialSession } from '../host/serial-session.js';

class FakeTransport {
  constructor() {
    this.opened = false;
    this.closed = false;
    this.signals = [];
    this.writes = [];
    this.dataListener = null;
    this.errorListener = null;
    this.closeListener = null;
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

  async setSignals(signals) {
    this.signals.push(signals);
  }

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

async function waitFor(predicate, timeoutMs = 500) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

test('intermittent: a lost transport keeps the session alive with its buffered lines', async () => {
  const transports = [];
  const session = new SerialSession({
    id: 'int-buffer',
    path: 'COM3',
    baudRate: 115200,
    kind: 'native',
    stableId: 'usb-stable-buffer',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [1000],
    resolvePort: async () => ({ path: 'COM3' }),
    transportFactory: () => {
      const created = new FakeTransport();
      transports.push(created);
      return created;
    },
  });

  await session.open();
  assert.equal(session.getState(), 'connected');
  transports[0].emitData(Buffer.from('before loss\n'));
  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  transports[0].emitError(new Error('device unplugged'));

  assert.equal(session.getState(), 'waiting-device');
  const info = session.getInfo();
  assert.equal(info.id, 'int-buffer');
  assert.equal(info.presencePolicy, 'intermittent');
  assert.equal(info.stableId, 'usb-stable-buffer');
  assert.equal(info.state, 'waiting-device');
  assert.equal(typeof info.lastSeen, 'number');
  assert.equal(typeof info.offlineSince, 'number');
  assert.equal(typeof info.reconnectAttempt, 'number');

  const lines = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(lines.includes('before loss'), 'buffered data must survive the transport loss');
  assert.ok(lines.includes('设备离线，等待重新出现'));
  const offlineState = frames.find((frame) => frame.type === 'state' && frame.state === 'waiting-device');
  assert.ok(offlineState);
  assert.equal(offlineState.path, 'COM3');
  assert.equal(typeof offlineState.offlineSince, 'number');
  assert.equal(typeof offlineState.lastSeen, 'number');
  assert.equal(typeof offlineState.reconnectAttempt, 'number');

  // Subscribers stay attached across the offline period.
  session.appendWorkflowEvent('still subscribed', 'event');
  assert.ok(frames.some((frame) => frame.type === 'data' && frame.lines.some((line) => line.text === 'still subscribed')));

  assert.equal(await session.write('AT').then(() => 'wrote', (error) => error.code), 'device/offline');
  assert.equal(transports[0].writes.length, 0);

  await session.close();
  assert.equal(session.getState(), 'disconnected');
});

test('intermittent: the same device reappearing on a different COM updates the path and reconnects', async () => {
  const transports = [];
  let resolved = { path: 'COM3' };
  const session = new SerialSession({
    id: 'int-path',
    path: '',
    baudRate: 115200,
    kind: 'native',
    stableId: 'usb-stable-path',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [5],
    resolvePort: async () => resolved,
    transportFactory: () => {
      const transport = new FakeTransport();
      transports.push(transport);
      return transport;
    },
  });

  await session.open();
  assert.equal(session.getInfo().path, 'COM3');
  transports[0].emitData(Buffer.from('first life\n'));
  transports[0].emitClose();
  assert.equal(session.getState(), 'waiting-device');

  resolved = { path: 'COM9' };
  await waitFor(() => session.getState() === 'connected');

  assert.equal(session.getInfo().id, 'int-path');
  assert.equal(session.getInfo().path, 'COM9');
  assert.equal(transports.length, 2);
  assert.equal(transports[1].opened, true);
  assert.ok(session.getInfo().reconnectAttempt >= 1);
  assert.equal(session.getInfo().offlineSince, null);
  const lines = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(lines.includes('设备重新上线，路径 COM3 → COM9'), lines.join(' | '));
  assert.ok(lines.includes('first life'));

  await session.close();
});

test('intermittent: the same device reappearing on the same COM reconnects without changing the path', async () => {
  const transports = [];
  const session = new SerialSession({
    id: 'int-same',
    path: '',
    baudRate: 115200,
    stableId: 'usb-stable-same',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [5],
    resolvePort: async () => ({ path: 'COM6' }),
    transportFactory: () => {
      const transport = new FakeTransport();
      transports.push(transport);
      return transport;
    },
  });

  await session.open();
  transports[0].emitClose();
  await waitFor(() => session.getState() === 'connected' && transports.length === 2);
  assert.equal(session.getInfo().path, 'COM6');
  assert.ok(session.getSnapshot().lines.some((line) => line.text === '设备重新上线，路径 COM6 → COM6'));
  await session.close();
});

test('intermittent: discovery uses a backoff and does not busy-loop while the device is absent', async () => {
  let resolveCalls = 0;
  const session = new SerialSession({
    id: 'int-backoff',
    path: '',
    baudRate: 115200,
    stableId: 'usb-stable-backoff',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [10, 20, 40],
    resolvePort: async () => {
      resolveCalls += 1;
      return null;
    },
    transportFactory: () => new FakeTransport(),
  });

  await session.open();
  assert.equal(session.getState(), 'waiting-device');
  const callsAtLoss = resolveCalls;
  await new Promise((resolve) => setTimeout(resolve, 90));

  assert.ok(resolveCalls - callsAtLoss >= 2, `expected repeated discovery, saw ${resolveCalls - callsAtLoss}`);
  assert.ok(resolveCalls - callsAtLoss <= 8, `expected backoff, saw ${resolveCalls - callsAtLoss} discovery calls in 90ms`);
  assert.equal(session.getInfo().reconnectAttempt, 0, 'discovery scans are not connection attempts');
  await session.close();
});

test('intermittent: absenceTimeoutMs turns a long offline wait into a timeout but keeps the logs', async () => {
  const frames = [];
  const session = new SerialSession({
    id: 'int-absence',
    path: '',
    baudRate: 115200,
    stableId: 'usb-stable-absence',
    presencePolicy: 'intermittent',
    absenceTimeoutMs: 40,
    reconnectDelaysMs: [1000],
    resolvePort: async () => null,
    transportFactory: () => new FakeTransport(),
  });
  session.subscribe((frame) => frames.push(frame));

  await session.open();
  assert.equal(session.getState(), 'waiting-device');
  session.appendWorkflowEvent('kept line', 'event');

  await waitFor(() => session.getState() === 'error', 1000);
  assert.equal(session.getState(), 'error');
  const stateFrame = frames.filter((frame) => frame.type === 'state').at(-1);
  assert.equal(stateFrame.state, 'error');
  assert.equal(stateFrame.code, 'device/timeout');
  const lines = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(lines.includes('kept line'), 'logs must survive an absence timeout');
  assert.equal(typeof session.getInfo().offlineSince, 'number');
  assert.equal(session.getInfo().id, 'int-absence');

  await session.close();
});

test('intermittent: absence timeout after a transport loss keeps the session and its logs', async () => {
  const transports = [];
  let resolved = { path: 'COM3' };
  const frames = [];
  const session = new SerialSession({
    id: 'int-loss-timeout',
    path: 'COM3',
    baudRate: 115200,
    stableId: 'usb-stable-loss-timeout',
    presencePolicy: 'intermittent',
    absenceTimeoutMs: 40,
    reconnectDelaysMs: [5],
    resolvePort: async () => resolved,
    transportFactory: () => {
      const transport = new FakeTransport();
      transports.push(transport);
      return transport;
    },
  });
  await session.open();
  transports[0].emitData(Buffer.from('before the sleep\n'));
  session.subscribe((frame) => frames.push(frame));

  resolved = null;
  transports[0].emitError(new Error('device unplugged'));
  assert.equal(session.getState(), 'waiting-device');
  await waitFor(() => session.getState() === 'error', 1000);

  assert.equal(session.getInfo().state, 'error');
  assert.equal(session.getInfo().id, 'int-loss-timeout');
  assert.equal(typeof session.getInfo().offlineSince, 'number');
  const errorState = frames.filter((frame) => frame.type === 'state').at(-1);
  assert.equal(errorState.state, 'error');
  assert.equal(errorState.code, 'device/timeout');
  const lines = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(lines.includes('before the sleep'));
  assert.ok(lines.includes('设备离线，等待重新出现'));

  await session.close();
});

test('intermittent: multiple stable-id matches become ambiguous and stop automatic discovery', async () => {
  const transports = [];
  let resolved = { path: 'COM3' };
  let resolveCalls = 0;
  const session = new SerialSession({
    id: 'int-ambiguous',
    path: '',
    baudRate: 115200,
    stableId: 'usb-stable-ambiguous',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [5],
    resolvePort: async () => {
      resolveCalls += 1;
      return resolved;
    },
    transportFactory: () => {
      const transport = new FakeTransport();
      transports.push(transport);
      return transport;
    },
  });

  await session.open();
  transports[0].emitClose();
  resolved = {
    ambiguous: true,
    matches: [{ path: 'COM3' }, { path: 'COM4' }],
  };
  await waitFor(() => session.getState() === 'ambiguous');

  assert.equal(session.getInfo().state, 'ambiguous');
  assert.equal(session.getInfo().id, 'int-ambiguous');
  const message = session.getSnapshot().lines.map((line) => line.text).find((text) => text.includes('COM3'));
  assert.ok(message.includes('COM4'));

  const callsAtAmbiguous = resolveCalls;
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(resolveCalls, callsAtAmbiguous, 'ambiguous sessions must not keep guessing');

  assert.equal(await session.write('AT').then(() => 'wrote', (error) => error.code), 'device/ambiguous');
  assert.ok(session.getSnapshot().lines.length > 0);
  await session.close();
});

test('intermittent: opening offline with waitForDeviceMs=0 returns a pending session', async () => {
  const transports = [];
  let resolved = null;
  const session = new SerialSession({
    id: 'int-pending',
    path: 'COM18',
    baudRate: 115200,
    stableId: 'usb-stable-pending',
    presencePolicy: 'intermittent',
    waitForDeviceMs: 0,
    reconnectDelaysMs: [5],
    resolvePort: async () => resolved,
    transportFactory: () => {
      const transport = new FakeTransport();
      transports.push(transport);
      return transport;
    },
  });

  await session.open();
  assert.equal(session.getState(), 'waiting-device');
  assert.equal(transports.length, 0, 'a pending session must not open the stale COM path');
  const info = session.getInfo();
  assert.equal(info.id, 'int-pending');
  assert.equal(info.path, 'COM18');
  assert.equal(info.presencePolicy, 'intermittent');
  assert.equal(info.lastSeen, null);
  assert.equal(typeof info.offlineSince, 'number');
  assert.equal(info.reconnectAttempt, 0);

  resolved = { path: 'COM20' };
  await waitFor(() => session.getState() === 'connected');
  assert.equal(session.getInfo().path, 'COM20');
  assert.equal(transports.length, 1);
  assert.equal(session.getInfo().lastSeen !== null, true);
  await session.close();
});

test('intermittent: opening with waitForDeviceMs waits for discovery and returns connected', async () => {
  let resolveCalls = 0;
  const transports = [];
  const session = new SerialSession({
    id: 'int-wait-ok',
    path: '',
    baudRate: 115200,
    stableId: 'usb-stable-wait-ok',
    presencePolicy: 'intermittent',
    waitForDeviceMs: 500,
    reconnectDelaysMs: [5],
    resolvePort: async () => {
      resolveCalls += 1;
      return resolveCalls >= 3 ? { path: 'COM25' } : null;
    },
    transportFactory: () => {
      const transport = new FakeTransport();
      transports.push(transport);
      return transport;
    },
  });

  await session.open();
  assert.equal(session.getState(), 'connected');
  assert.equal(session.getInfo().path, 'COM25');
  assert.ok(resolveCalls >= 3);
  await session.close();
});

test('intermittent: opening with waitForDeviceMs rejects device/timeout when the device never appears', async () => {
  const session = new SerialSession({
    id: 'int-wait-timeout',
    path: '',
    baudRate: 115200,
    stableId: 'usb-stable-wait-timeout',
    presencePolicy: 'intermittent',
    waitForDeviceMs: 30,
    reconnectDelaysMs: [5],
    resolvePort: async () => null,
    transportFactory: () => new FakeTransport(),
  });

  await assert.rejects(session.open(), (error) => {
    assert.equal(error.code, 'device/timeout');
    return true;
  });
  assert.equal(session.getState(), 'error');
});

test('intermittent: waitForOnline resolves when the device reappears and times out cleanly', async () => {
  let resolved = null;
  const session = new SerialSession({
    id: 'int-wait-online',
    path: '',
    baudRate: 115200,
    stableId: 'usb-stable-wait-online',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [5],
    resolvePort: async () => resolved,
    transportFactory: () => new FakeTransport(),
  });

  await session.open();
  const pending = session.waitForOnline({ timeoutMs: 500 });
  resolved = { path: 'COM31' };
  const online = await pending;
  assert.equal(online.online, true);
  assert.equal(online.state, 'connected');

  await session.close();

  const offlineSession = new SerialSession({
    id: 'int-wait-online-2',
    path: '',
    baudRate: 115200,
    stableId: 'usb-stable-wait-online-2',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [1000],
    resolvePort: async () => null,
    transportFactory: () => new FakeTransport(),
  });
  await offlineSession.open();
  const timedOut = await offlineSession.waitForOnline({ timeoutMs: 20 });
  assert.equal(timedOut.online, false);
  assert.equal(timedOut.timeout, true);
  assert.equal(timedOut.state, 'waiting-device');
  await offlineSession.close();
});

test('intermittent: a device lost during a flash keeps the session in waiting-device', async () => {
  const transports = [];
  const session = new SerialSession({
    id: 'int-flash',
    path: 'COM7',
    baudRate: 115200,
    stableId: 'usb-stable-flash',
    presencePolicy: 'intermittent',
    reconnectDelaysMs: [1000],
    resolvePort: async () => ({ path: 'COM7' }),
    transportFactory: () => {
      const transport = new FakeTransport();
      transports.push(transport);
      return transport;
    },
  });

  await session.open();
  assert.equal(session.getState(), 'connected');
  session.appendWorkflowEvent('before flash', 'event');
  await session.suspendForFlash();
  assert.equal(session.getState(), 'flashing');

  const state = await session.noteDeviceLost('烧录期间设备离线');
  assert.equal(state, 'waiting-device');
  const lines = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(lines.includes('before flash'));
  assert.equal(session.getInfo().presencePolicy, 'intermittent');

  await session.close();
});

test('intermittent: strict sessions keep the legacy info shape and online-only behavior', async () => {
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 'strict-1',
    path: 'COM8',
    baudRate: 115200,
    transport,
  });
  await session.open();

  const info = session.getInfo();
  assert.equal(info.presencePolicy, undefined);
  assert.equal(info.lastSeen, undefined);
  assert.equal(info.offlineSince, undefined);
  assert.equal(info.reconnectAttempt, undefined);

  transport.emitError(new Error('read failed'));
  assert.equal(session.getState(), 'error');
  await session.close();
});

test('intermittent: a session without a stableId is rejected', () => {
  assert.throws(
    () => new SerialSession({ id: 'no-stable', path: 'COM1', presencePolicy: 'intermittent' }),
    (error) => error.code === 'session/validation-failed',
  );
});
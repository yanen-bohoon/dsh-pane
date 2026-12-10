import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSerialSessionTool } from '../host/session-tool.js';
import { createSerialLogTool } from '../host/agent-tool.js';
import { createSerialFlashTool } from '../host/flash-tool.js';

const FIRMWARE = Buffer.from('intermittent-firmware');

function tick() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/* ------------------------------------------------------------------ */
/* serial_session                                                      */
/* ------------------------------------------------------------------ */

function pendingInfo(overrides = {}) {
  return {
    id: 'session-pending',
    path: 'COM18',
    baudRate: 115200,
    stableId: 'tool-stable',
    presencePolicy: 'intermittent',
    state: 'waiting-device',
    lastSeen: null,
    offlineSince: 1234,
    reconnectAttempt: 2,
    ...overrides,
  };
}

class FakeWaitingSession {
  constructor({ state = 'waiting-device', onWait = null } = {}) {
    this.state = state;
    this.onWait = onWait;
    this.waitCalls = [];
  }

  getInfo() {
    return pendingInfo({ state: this.state });
  }

  getState() {
    return this.state;
  }

  async waitForOnline(options) {
    this.waitCalls.push(options);
    return this.onWait(options, this);
  }

  async close() {
    this.state = 'disconnected';
  }
}

function onlineOnWait(options, session) {
  session.state = 'connected';
  return { online: true, state: 'connected', lastSeen: 4321 };
}

function timeoutOnWait(options, session) {
  return { online: false, timeout: true, state: session.state };
}

function createSessionService({ active = null, sessions = [], found = undefined, openResult = null } = {}) {
  const calls = [];
  return {
    calls,
    getActiveSession: () => active,
    getSession: (id) => sessions.find((session) => session.getInfo().id === id) ?? null,
    listSessions: () => sessions.map((session) => session.getInfo()),
    findSerialSession: found ?? (({ stableId } = {}) => sessions.find((session) => session.getInfo().stableId === stableId) ?? null),
    async open(options) {
      calls.push(options);
      const session = openResult ?? new FakeWaitingSession();
      if (active === null) active = session;
      return session;
    },
    async close() {
      active = null;
      return true;
    },
  };
}

test('serial_session open forwards presence options and permits an intermittent open without portPath', async () => {
  const session = new FakeWaitingSession();
  const service = createSessionService({ openResult: session });
  const tool = createSerialSessionTool({ service });

  const result = await tool.execute({
    action: 'open',
    stableId: ' tool-stable ',
    presencePolicy: 'intermittent',
    waitForDeviceMs: 0,
    absenceTimeoutMs: 0,
    reconnectDelaysMs: [5, 10],
  }, {});

  assert.equal(result.ok, true);
  assert.deepEqual(service.calls, [{
    baudRate: 115200,
    stableId: 'tool-stable',
    presencePolicy: 'intermittent',
    waitForDeviceMs: 0,
    absenceTimeoutMs: 0,
    reconnectDelaysMs: [5, 10],
    channel: 'tool',
  }]);
  assert.equal(result.session.state, 'waiting-device');
});

test('serial_session open rejects intermittent without a stableId before calling the service', async () => {
  const service = createSessionService();
  const tool = createSerialSessionTool({ service });

  const result = await tool.execute({
    action: 'open',
    portPath: 'COM18',
    presencePolicy: 'intermittent',
  }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'session/validation-failed');
  assert.equal(service.calls.length, 0);
});

test('serial_session wait-online prefers an existing matching session and reports online state', async () => {
  const session = new FakeWaitingSession({ onWait: onlineOnWait });
  const service = createSessionService({ sessions: [session] });
  const tool = createSerialSessionTool({ service });

  const result = await tool.execute({ action: 'wait-online', stableId: 'tool-stable', timeoutMs: 1000 }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'wait-online');
  assert.equal(result.online, true);
  assert.equal(result.timeout, false);
  assert.equal(result.created, false);
  assert.equal(result.state, 'connected');
  assert.equal(session.waitCalls[0].timeoutMs, 1000);
  assert.equal(service.calls.length, 0, 'an existing session must be reused');
});

test('serial_session wait-online reports a bounded timeout without inventing a session', async () => {
  const session = new FakeWaitingSession({ onWait: timeoutOnWait });
  const service = createSessionService({ sessions: [session] });
  const tool = createSerialSessionTool({ service });

  const result = await tool.execute({ action: 'wait-online', stableId: 'tool-stable', timeoutMs: 1000 }, {});

  assert.equal(result.ok, true);
  assert.equal(result.online, false);
  assert.equal(result.timeout, true);
  assert.equal(result.state, 'waiting-device');
  assert.equal(result.session.state, 'waiting-device');
});

test('serial_session wait-online opens a pending session when only a stableId is known', async () => {
  const session = new FakeWaitingSession({ onWait: onlineOnWait });
  const service = createSessionService({ openResult: session });
  const tool = createSerialSessionTool({ service });

  const result = await tool.execute({
    action: 'wait-online',
    stableId: 'tool-stable',
    portPath: 'COM18',
    timeoutMs: 1000,
  }, {});

  assert.equal(result.ok, true);
  assert.equal(result.created, true);
  assert.equal(result.online, true);
  assert.deepEqual(service.calls, [{
    path: 'COM18',
    baudRate: 115200,
    stableId: 'tool-stable',
    presencePolicy: 'intermittent',
    waitForDeviceMs: 0,
  }]);
});

test('serial_session wait-online never falls back to a mismatched active session', async () => {
  const other = new FakeWaitingSession({ onWait: onlineOnWait });
  other.getInfo = () => pendingInfo({ id: 'other-session', stableId: 'other-stable' });
  const service = createSessionService({ active: other, sessions: [other] });
  const tool = createSerialSessionTool({ service });

  const result = await tool.execute({ action: 'wait-online', stableId: 'tool-stable', timeoutMs: 1000 }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'session/not-found');
  assert.equal(other.waitCalls.length, 0);
});

test('serial_session wait-online surfaces device/ambiguous and guidance without a session', async () => {
  const ambiguous = new FakeWaitingSession({
    onWait: async () => {
      throw Object.assign(new Error('multiple matches'), { code: 'device/ambiguous' });
    },
  });
  const ambiguousService = createSessionService({ sessions: [ambiguous] });
  const ambiguousTool = createSerialSessionTool({ service: ambiguousService });
  const ambiguousResult = await ambiguousTool.execute({ action: 'wait-online', stableId: 'tool-stable', timeoutMs: 1000 }, {});
  assert.equal(ambiguousResult.ok, false);
  assert.equal(ambiguousResult.error.code, 'device/ambiguous');

  const emptyService = createSessionService();
  const emptyTool = createSerialSessionTool({ service: emptyService });
  const emptyResult = await emptyTool.execute({ action: 'wait-online', timeoutMs: 1000 }, {});
  assert.equal(emptyResult.ok, false);
  assert.equal(emptyResult.error.code, 'session/not-found');
});

test('serial_session status and list expose state, lastSeen, offlineSince, and reconnectAttempt', async () => {
  const session = new FakeWaitingSession();
  const service = createSessionService({ active: session, sessions: [session] });
  const tool = createSerialSessionTool({ service });

  const status = await tool.execute({ action: 'status' }, {});
  assert.equal(status.ok, true);
  assert.equal(status.session.state, 'waiting-device');
  assert.equal(status.session.presencePolicy, 'intermittent');
  assert.equal(status.session.lastSeen, null);
  assert.equal(status.session.offlineSince, 1234);
  assert.equal(status.session.reconnectAttempt, 2);

  const list = await tool.execute({ action: 'list' }, {});
  assert.equal(list.ok, true);
  assert.equal(list.sessions.length, 1);
  assert.equal(list.sessions[0].state, 'waiting-device');
  assert.equal(list.sessions[0].stableId, 'tool-stable');
});

/* ------------------------------------------------------------------ */
/* serial_log                                                          */
/* ------------------------------------------------------------------ */

class FakeLogSession {
  constructor({ lines = [], state = 'waiting-device' } = {}) {
    this.lines = lines.map((line) => ({ ...line }));
    this.state = state;
    this.listeners = new Set();
  }

  getInfo() {
    return {
      id: 'log-session',
      path: 'COM18',
      baudRate: 115200,
      stableId: 'tool-stable',
      presencePolicy: 'intermittent',
      state: this.state,
    };
  }

  getState() {
    return this.state;
  }

  getSnapshot() {
    return {
      type: 'snapshot',
      session: this.getInfo(),
      lines: this.lines.map((line) => ({ ...line })),
      droppedLines: 0,
    };
  }

  getStats() {
    return {
      totalBytes: 0,
      totalLines: this.lines.length,
      currentBufferLines: this.lines.length,
      currentBufferBytes: 0,
      droppedLines: 0,
    };
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(frame) {
    for (const listener of [...this.listeners]) listener(frame);
  }

  setState(state) {
    this.state = state;
    this.emit({ type: 'state', state });
  }
}

function logToolFor(session) {
  return createSerialLogTool({
    service: { getActiveSession: () => session },
    catalog: { list: async () => [] },
  });
}

test('serial_log tail and search work on a waiting-device session from the retained buffer', async () => {
  const session = new FakeLogSession({
    lines: [
      { text: 'boot while online', hostTime: 100 },
      { text: '设备离线，等待重新出现', hostTime: 200, source: 'agent', kind: 'offline' },
    ],
  });
  const tool = logToolFor(session);

  const tail = await tool.execute({ action: 'tail', limit: 10 }, {});
  assert.equal(tail.ok, true);
  assert.equal(tail.state, 'waiting-device');
  assert.equal(tail.online, false);
  assert.deepEqual(tail.lines.map((line) => line.text), ['boot while online', '设备离线，等待重新出现']);

  const search = await tool.execute({ action: 'search', query: 'boot' }, {});
  assert.equal(search.ok, true);
  assert.equal(search.state, 'waiting-device');
  assert.equal(search.totalMatches, 1);
  assert.equal(search.matches[0].text, 'boot while online');
});

test('serial_log wait with waitForDevice ignores offline data until the device is online', async () => {
  const session = new FakeLogSession({ state: 'waiting-device' });
  const tool = logToolFor(session);

  let settled = false;
  const pending = tool.execute({
    action: 'wait',
    query: 'ready',
    waitForDevice: true,
    timeoutMs: 1000,
  }, {});
  pending.then(() => {
    settled = true;
  });

  await tick();
  session.emit({ type: 'data', lines: [{ text: 'ready? not yet', hostTime: 300 }] });
  await tick();
  assert.equal(settled, false, 'offline workflow lines must not satisfy a waitForDevice wait');

  session.setState('connected');
  session.emit({ type: 'data', lines: [{ text: 'E ready now', hostTime: 400 }] });
  const result = await pending;

  assert.equal(result.ok, true);
  assert.equal(result.matched, true);
  assert.equal(result.state, 'connected');
  assert.deepEqual(result.matches.map((match) => match.text), ['E ready now']);
});

test('serial_log wait with waitForDevice still returns a bounded timeout', async () => {
  const session = new FakeLogSession({ state: 'waiting-device' });
  const tool = logToolFor(session);

  const result = await tool.execute({
    action: 'wait',
    query: 'never',
    waitForDevice: true,
    timeoutMs: 1000,
  }, {});

  assert.equal(result.ok, true);
  assert.equal(result.matched, false);
  assert.equal(result.timeout, true);
  assert.equal(result.state, 'waiting-device');
});

test('serial_log wait fails fast on an ambiguous session', async () => {
  const session = new FakeLogSession({ state: 'ambiguous' });
  const tool = logToolFor(session);
  const result = await tool.execute({ action: 'wait', query: 'never', timeoutMs: 1000 }, {});
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'device/ambiguous');
});

test('serial_log still returns connection guidance when no session exists', async () => {
  const tool = createSerialLogTool({
    service: { getActiveSession: () => null },
    catalog: { list: async () => [] },
  });
  const result = await tool.execute({ action: 'tail' }, {});
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'session/not-found');
  assert.equal(result.error.message, '请先在 Serial Log 面板连接设备');
});

/* ------------------------------------------------------------------ */
/* serial_flash                                                        */
/* ------------------------------------------------------------------ */

function createFileSystem() {
  return {
    async stat() {
      return { isFile: () => true, size: FIRMWARE.byteLength };
    },
    async readFile() {
      return FIRMWARE;
    },
  };
}

function createFlashHarness({ state = 'connected', waitOnline = null } = {}) {
  const events = [];
  let currentState = state;
  const session = {
    getInfo: () => ({
      id: 'flash-session',
      path: currentState === 'waiting-device' ? '' : 'COM7',
      baudRate: 115200,
      stableId: 'flash-stable',
      presencePolicy: 'intermittent',
      state: currentState,
    }),
    getState: () => currentState,
    async waitForOnline(options) {
      if (waitOnline === null) return { online: false, timeout: true, state: currentState };
      return waitOnline(options, (next) => {
        currentState = next;
      });
    },
  };

  const service = {
    events,
    getActiveSession: () => session,
    appendWorkflowEvent(text, kind) {
      events.push(`workflow:${kind}:${text}`);
    },
    // Mirrors the real window's observable contract; the protocol itself is
    // covered in serial-service.test.mjs.
    async withFlashSuspended(_label, work) {
      events.push('suspend');
      currentState = 'flashing';
      let deviceLost = false;
      try {
        return await work({
          output: () => {},
          event: (text, kind) => events.push(`workflow:${kind}:${text}`),
          markDeviceLost: (reason) => {
            deviceLost = true;
            events.push(`device-lost:${reason}`);
            currentState = 'waiting-device';
          },
        });
      } finally {
        if (!deviceLost) {
          events.push('resume');
          currentState = 'connected';
        }
      }
    },
  };

  const process = { calls: [], queue: [] };
  const processRunner = async (command, args, options) => {
    process.calls.push({ command, args, options });
    if (process.queue.length === 0) return { exitCode: 0, stdout: '', stderr: '' };
    const next = process.queue.shift();
    if (next instanceof Error) throw next;
    return next;
  };

  const tool = createSerialFlashTool({
    service,
    processRunner,
    fileSystem: createFileSystem(),
    resolveEsptool: async () => ({ command: 'python', args: ['-m', 'esptool'] }),
    now: () => 1000,
  });

  return { tool, process, service, session, events, getState: () => currentState };
}

test('serial_flash: an offline (waiting-device) session fails with device/offline without suspending', async () => {
  const harness = createFlashHarness({ state: 'waiting-device' });

  const result = await harness.tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
  }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'device/offline');
  assert.equal(result.state, 'waiting-device');
  assert.equal(harness.process.calls.length, 0);
  assert.equal(harness.events.includes('suspend'), false);
});

test('serial_flash: probe on an ambiguous session fails with device/ambiguous and never touches esptool', async () => {
  const harness = createFlashHarness({ state: 'ambiguous' });

  const result = await harness.tool.execute({ action: 'probe' }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'device/ambiguous');
  assert.equal(harness.process.calls.length, 0);
  assert.equal(harness.events.includes('suspend'), false);
});

test('serial_flash: waitForDeviceMs waits for an intermittent device and then flashes on the new path', async () => {
  const harness = createFlashHarness({
    state: 'waiting-device',
    waitOnline: async (_options, setState) => {
      setState('connected');
      return { online: true, state: 'connected' };
    },
  });
  harness.process.queue.push({ exitCode: 0, stdout: 'wrote firmware', stderr: '' });

  const result = await harness.tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    waitForDeviceMs: 5000,
  }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'flash');
  assert.ok(harness.events.includes('suspend'));
  assert.ok(harness.events.includes('resume'));
  assert.equal(harness.process.calls.length, 1);
  assert.deepEqual(harness.process.calls[0].args.slice(0, 5), ['-m', 'esptool', '--chip', 'esp32', '--port']);
  assert.equal(harness.process.calls[0].args[5], 'COM7');
});

test('serial_flash: waitForDeviceMs times out with device/timeout before any port operation', async () => {
  const harness = createFlashHarness({
    state: 'waiting-device',
    waitOnline: async () => ({ online: false, timeout: true, state: 'waiting-device' }),
  });

  const result = await harness.tool.execute({
    action: 'erase',
    waitForDeviceMs: 50,
  }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'device/timeout');
  assert.equal(harness.process.calls.length, 0);
  assert.equal(harness.events.includes('suspend'), false);
});

test('serial_flash: a device lost during the write returns flash/device-lost and keeps the session offline', async () => {
  const harness = createFlashHarness({ state: 'connected' });
  harness.process.queue.push({
    exitCode: 1,
    stdout: '',
    stderr: 'A fatal error occurred: Failed to connect to ESP32: Device disconnected',
  });

  const result = await harness.tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
  }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'flash/device-lost');
  assert.ok(harness.events.includes('suspend'));
  assert.ok(harness.events.some((event) => event.startsWith('device-lost:')));
  assert.equal(harness.events.includes('resume'), false, 'a lost device must not be resumed');
  assert.equal(harness.getState(), 'waiting-device');
});

test('serial_flash: a device lost during the chip probe also reports flash/device-lost', async () => {
  const harness = createFlashHarness({ state: 'connected' });
  harness.process.queue.push({
    exitCode: 1,
    stdout: '',
    stderr: 'Failed to connect to ESP32: Timed out waiting for packet header',
  });

  const result = await harness.tool.execute({
    action: 'flash',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
    expectedChip: 'esp32s3',
  }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'flash/device-lost');
  assert.ok(harness.events.some((event) => event.startsWith('device-lost:')));
  assert.equal(harness.process.calls.some((call) => call.args.includes('write_flash')), false);
});

test('serial_flash plan: an offline session fails with device/offline without building a plan', async () => {
  const harness = createFlashHarness({ state: 'waiting-device' });

  const result = await harness.tool.execute({
    action: 'plan',
    firmwarePath: 'C:\\firmware.bin',
    offset: '0x10000',
  }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'device/offline');
  assert.equal(harness.process.calls.length, 0);
});

test('serial_flash probe: an offline session is refused before suspending', async () => {
  const harness = createFlashHarness({ state: 'waiting-device' });

  const result = await harness.tool.execute({ action: 'probe', portPath: 'COM7' }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'device/offline');
  assert.equal(harness.process.calls.length, 0);
  assert.equal(harness.events.includes('suspend'), false);
});
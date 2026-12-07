import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialWatchService } from '../host/serial-watch-service.js';

function createFakeSerial() {
  const lineListeners = new Set();
  const endListeners = new Set();
  return {
    onLine(listener) {
      lineListeners.add(listener);
      return () => lineListeners.delete(listener);
    },
    onSessionEnd(listener) {
      endListeners.add(listener);
      return () => endListeners.delete(listener);
    },
    emitLine(sessionId, line) {
      for (const listener of [...lineListeners]) listener({ sessionId, line });
    },
    emitEnd(sessionId) {
      for (const listener of [...endListeners]) listener({ sessionId });
    },
    getSession: () => ({}),
  };
}

function createClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimer(callback, delayMs) {
      const id = ++seq;
      timers.set(id, { callback, at: now + delayMs });
      return { id, unref() {} };
    },
    clearTimer(timer) {
      if (timer !== null && timer !== undefined) timers.delete(timer.id);
    },
    tick(ms) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.callback();
        }
      }
    },
  };
}

function createService(clock = createClock()) {
  const serial = createFakeSerial();
  const service = new SerialWatchService({
    serial,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  return { serial, service, clock };
}

test('serial_watch: create returns immediately and a substring match settles wait', async () => {  const { serial, service } = createService();
  const created = service.create({ sessionId: 'serial-log-1', pattern: 'RX_PKT' });

  assert.equal(created.state, 'watching');
  assert.match(created.watchId, /^watch-/);

  const waiting = service.wait(created.watchId, { timeoutMs: 5000 });
  serial.emitLine('serial-log-1', { text: 'boot', hostTime: 1 });
  serial.emitLine('serial-log-1', { text: 'RX_PKT type=0x30 base=0x0001', hostTime: 2 });

  const result = await waiting;
  assert.equal(result.state, 'watching');
  assert.equal(result.matchCount, 1);
  assert.equal(result.lastMatch, 'RX_PKT type=0x30 base=0x0001');

  service.dispose();
});

test('serial_watch: regex mode matches and an invalid regex is rejected', () => {
  const { serial, service } = createService();
  const created = service.create({ sessionId: 's1', pattern: 'ERROR|WARN', matchMode: 'regex' });
  serial.emitLine('s1', { text: 'WARN low heap' });

  assert.equal(service.list()[0].matchCount, 1);
  assert.throws(
    () => service.create({ sessionId: 's1', pattern: '(', matchMode: 'regex' }),
    (error) => error.code === 'watch/invalid-pattern',
  );
  service.dispose();
});

test('serial_watch: timeout fires once with a timeout state', () => {
  const { service, clock } = createService();
  const created = service.create({ sessionId: 's1', pattern: 'never', timeoutMs: 1000 });

  clock.tick(1000);

  const watch = service.list().find((item) => item.watchId === created.watchId);
  assert.equal(watch.state, 'timeout');
  service.dispose();
});

test('serial_watch: cooldown suppresses repeated matches inside the window', () => {
  const { serial, service, clock } = createService();
  service.create({ sessionId: 's1', pattern: 'RX', cooldownMs: 5000 });

  serial.emitLine('s1', { text: 'RX one' });
  serial.emitLine('s1', { text: 'RX two' });
  clock.tick(5000);
  serial.emitLine('s1', { text: 'RX three' });

  assert.equal(service.list()[0].matchCount, 2);
  service.dispose();
});

test('serial_watch: maxMatches finishes the watch', () => {
  const { serial, service } = createService();
  service.create({ sessionId: 's1', pattern: 'RX', maxMatches: 1, cooldownMs: 0 });

  serial.emitLine('s1', { text: 'RX one' });

  assert.equal(service.list()[0].state, 'matched');
  service.dispose();
});

test('serial_watch: closing the session cancels its watches', () => {
  const { serial, service } = createService();
  service.create({ sessionId: 's1', pattern: 'RX' });
  service.create({ sessionId: 's2', pattern: 'RX' });

  serial.emitEnd('s1');

  const states = service.list().map((item) => `${item.sessionId}:${item.state}`);
  assert.ok(states.includes('s1:cancelled'));
  assert.ok(states.includes('s2:watching'));
  service.dispose();
});

test('serial_watch: cancel rejects unknown ids', () => {
  const { service } = createService();
  assert.throws(
    () => service.cancel('watch-missing'),
    (error) => error.code === 'watch/not-found',
  );
  service.dispose();
});

test('serial_watch: wait without waitTimeoutMs blocks until a match (no 30s cap)', async () => {
  const { serial, service } = createService();
  const created = service.create({ sessionId: 'serial-log-1', pattern: 'DONE' });

  let settled = false;
  const waiting = service.wait(created.watchId).then((value) => {
    settled = true;
    return value;
  });

  await Promise.resolve();
  assert.equal(settled, false, 'wait must not settle without a match');

  serial.emitLine('serial-log-1', { text: 'DONE ok', hostTime: 3 });
  const result = await waiting;
  assert.equal(result.matchCount, 1);

  service.dispose();
});

test('serial_watch: followup notify payload carries the DSH session id', () => {
  const clock = createClock();
  const serial = createFakeSerial();
  const notifications = [];
  const service = new SerialWatchService({
    serial,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    notify: (payload) => notifications.push(payload),
  });

  service.create({ sessionId: 'serial-log-1', pattern: 'RX', notify: 'followup', dshSessionId: 'dsh-1' });
  serial.emitLine('serial-log-1', { text: 'RX ready', hostTime: 1 });

  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].kind, 'match');
  assert.equal(notifications[0].watch.dshSessionId, 'dsh-1');

  service.dispose();
});

test('serial_watch: timeout defaults to six hours and rejects permanent watches', () => {
  const { service } = createService();
  const created = service.create({ sessionId: 'serial-log-1', pattern: 'RX' });

  assert.equal(created.timeoutMs, 6 * 60 * 60 * 1000);
  assert.throws(
    () => service.create({ sessionId: 'serial-log-2', pattern: 'RX', timeoutMs: 0 }),
    (error) => error.code === 'watch/invalid-timeout',
  );
  assert.throws(
    () => service.create({ sessionId: 'serial-log-3', pattern: 'RX', timeoutMs: 8 * 24 * 60 * 60 * 1000 }),
    (error) => error.code === 'watch/invalid-timeout',
  );

  service.dispose();
});

test('serial_watch: one active watch per serial session', () => {
  const { service } = createService();
  service.create({ sessionId: 'serial-log-1', pattern: 'RX' });

  assert.throws(
    () => service.create({ sessionId: 'serial-log-1', pattern: 'ERROR' }),
    (error) => error.code === 'watch/session-busy',
  );

  service.dispose();
});

test('serial_watch: internal wait is capped at 60 seconds', async () => {
  const clock = createClock();
  const { service } = createService(clock);
  const created = service.create({ sessionId: 'serial-log-1', pattern: 'RX' });

  const pending = service.wait(created.watchId, { timeoutMs: 10 * 60 * 1000 });
  clock.tick(60000);
  const settled = await pending;

  assert.equal(settled.waited, true);
  assert.equal(settled.state, 'watching');

  service.dispose();
});

test('serial_watch tool: wait is not exposed to agents', async () => {
  const { createSerialWatchTool } = await import('../host/serial-watch-tool.js');
  const tool = createSerialWatchTool({
    watchService: { create() {}, cancel() {}, list() { return []; } },
  });

  const result = await tool.execute({ action: 'wait', watchId: 'watch-1' }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'watch/invalid-action');
});

test('serial_watch: one watch per serial session, four per DSH session', () => {
  const { service } = createService();
  const dsh = 'dsh-1';

  for (let index = 1; index <= 4; index += 1) {
    service.create({ sessionId: `serial-log-${index}`, pattern: 'RX', dshSessionId: dsh });
  }
  assert.throws(
    () => service.create({ sessionId: 'serial-log-5', pattern: 'RX', dshSessionId: dsh }),
    (error) => error.code === 'watch/dsh-session-limit',
  );
  assert.throws(
    () => service.create({ sessionId: 'serial-log-1', pattern: 'ERROR', dshSessionId: 'dsh-2' }),
    (error) => error.code === 'watch/session-busy',
  );

  service.dispose();
});

test('serial_watch tool: takes the DSH session id from exec.agent.id first', async () => {
  const { createSerialWatchTool } = await import('../host/serial-watch-tool.js');
  const { service } = createService();
  const tool = createSerialWatchTool({ watchService: service });

  const created = await tool.execute(
    { action: 'create', sessionId: 'serial-log-1', pattern: 'RX' },
    { agent: { id: 'dsh-agent-1' }, dshSessionId: 'dsh-exec', sessionId: 'dsh-session-field' },
  );

  assert.equal(created.dshSessionId, 'dsh-agent-1');
  service.dispose();
});

test('serial_watch tool: falls back to exec.agent.session.header.id', async () => {
  const { createSerialWatchTool } = await import('../host/serial-watch-tool.js');
  const { service } = createService();
  const tool = createSerialWatchTool({ watchService: service });

  const created = await tool.execute(
    { action: 'create', sessionId: 'serial-log-1', pattern: 'RX' },
    { agent: { session: { header: { id: 'dsh-header-1' } } } },
  );

  assert.equal(created.dshSessionId, 'dsh-header-1');
  service.dispose();
});

test('serial_watch tool: explicit dshSessionId argument is the last fallback', async () => {
  const { createSerialWatchTool } = await import('../host/serial-watch-tool.js');
  const { service } = createService();
  const tool = createSerialWatchTool({ watchService: service });

  const created = await tool.execute(
    { action: 'create', sessionId: 'serial-log-1', pattern: 'RX', dshSessionId: 'dsh-explicit' },
    {},
  );

  assert.equal(created.dshSessionId, 'dsh-explicit');
  service.dispose();
});

test('serial_watch: notify defaults to followup when a DSH session is known', () => {
  const notifications = [];
  const serial = createFakeSerial();
  const service = new SerialWatchService({
    serial,
    notify: (payload) => notifications.push(payload),
  });

  service.create({ sessionId: 'serial-log-1', pattern: 'RX', dshSessionId: 'dsh-1' });
  serial.emitLine('serial-log-1', { text: 'RX ready', hostTime: 1 });

  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].watch.dshSessionId, 'dsh-1');

  service.dispose();
});

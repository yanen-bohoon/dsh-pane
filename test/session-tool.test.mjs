import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSerialSessionTool, registerSerialSessionTool } from '../host/session-tool.js';

function createFakeService() {
  const calls = [];
  let active = null;
  const createSession = (options) => ({
    getInfo: () => ({
      id: options.id ?? 'session-1',
      path: options.path,
      baudRate: options.baudRate,
      ...options.kind === undefined ? {} : { kind: options.kind },
      ...options.stableId === undefined ? {} : { stableId: options.stableId },
    }),
    close: async () => {
      calls.push('session.close');
    },
  });
  return {
    calls,
    getActiveSession: () => active,
    async open(options) {
      calls.push(['service.open', options]);
      active = createSession({ ...options, id: 'session-1' });
      return active;
    },
    async close(id) {
      calls.push(['service.close', id]);
      if (active === null || active.getInfo().id !== id) return false;
      active = null;
      return true;
    },
    setActive(session) {
      active = session;
    },
  };
}

test('serial_session open/close/status use the shared service without a human gate', async () => {
  const service = createFakeService();
  const tool = createSerialSessionTool({ service });

  const opened = await tool.execute({
    action: 'open',
    portPath: 'COM7',
    baudRate: 921600,
    kind: 'native',
    stableId: 'stable-7',
    autoReconnect: true,
  }, {});

  assert.equal(opened.ok, true);
  assert.equal(opened.action, 'open');
  assert.deepEqual(opened.session, {
    id: 'session-1',
    path: 'COM7',
    baudRate: 921600,
    kind: 'native',
    stableId: 'stable-7',
  });
  assert.deepEqual(service.calls[0], ['service.open', {
    path: 'COM7',
    baudRate: 921600,
    kind: 'native',
    stableId: 'stable-7',
    autoReconnect: true,
    origin: 'ai',
  }]);

  const status = await tool.execute({ action: 'status' }, {});
  assert.equal(status.ok, true);
  assert.equal(status.session.id, 'session-1');

  const closed = await tool.execute({ action: 'close' }, {});
  assert.equal(closed.ok, true);
  assert.equal(closed.closed, true);
  assert.equal(status.session.id, 'session-1');
  assert.deepEqual(service.calls.at(-1), ['service.close', 'session-1']);

  const empty = await tool.execute({ action: 'status' }, {});
  assert.equal(empty.ok, true);
  assert.equal(empty.session, null);
});

test('serial_session refuses to replace an existing active session and does not close it', async () => {
  const service = createFakeService();
  const existing = {
    getInfo: () => ({ id: 'human-session', path: 'COM8', baudRate: 115200 }),
  };
  service.setActive(existing);
  const tool = createSerialSessionTool({ service });

  const result = await tool.execute({ action: 'open', portPath: 'COM9' }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'session/already-active');
  assert.equal(service.calls.length, 0);
  assert.equal(service.getActiveSession(), existing);
});

test('serial_session registration is optional and uses the expected effect label', () => {
  let registered = null;
  let effectLabel = null;
  const ctx = {
    inject(names, callback) {
      assert.deepEqual(names, ['tools']);
      callback({
        effect(callbackFn, label) {
          effectLabel = label;
          return callbackFn();
        },
        tools: {
          register(tool) {
            registered = tool;
            return () => {};
          },
        },
      });
    },
  };

  registerSerialSessionTool(ctx, { service: createFakeService() });
  assert.equal(registered.name, 'serial_session');
  assert.equal(effectLabel, 'serial-log: session tool');
  assert.doesNotThrow(() => registerSerialSessionTool({ inject() {} }, {}));
  assert.doesNotThrow(() => registerSerialSessionTool({}, {}));
});

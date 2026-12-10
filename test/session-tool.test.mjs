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
    findSerialSession({ sessionId, stableId } = {}) {
      if (typeof sessionId === 'string' && sessionId !== '') {
        return active !== null && active.getInfo().id === sessionId ? active : null;
      }
      if (typeof stableId === 'string' && stableId !== '') {
        return active !== null && active.getInfo().stableId === stableId ? active : null;
      }
      return active;
    },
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
    channel: 'tool',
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

test('serial_session open carries the caller workspace from the Agent Session', async () => {
  const service = createFakeService();
  const tool = createSerialSessionTool({ service });

  const opened = await tool.execute({
    action: 'open',
    portPath: 'COM7',
    baudRate: 115200,
    kind: 'native',
  }, {
    agent: { session: { id: 'agent-session-1', header: { cwd: 'C:/work/a' } } },
  });

  assert.equal(opened.ok, true);
  assert.deepEqual(service.calls[0], ['service.open', {
    path: 'COM7',
    baudRate: 115200,
    kind: 'native',
    channel: 'tool',
    dshSessionId: 'agent-session-1',
    projectKey: 'C:/work/a',
  }]);
});

test('serial_session opens another port without closing the existing session', async () => {
  const sessions = new Map();
  const calls = [];
  const service = {
    calls,
    getActiveSession: () => null,
    getSession: (id) => sessions.get(id) ?? null,
    async open(options) {
      const session = {
        getInfo: () => ({ id: `s-${options.path}`, path: options.path, baudRate: options.baudRate }),
      };
      sessions.set(`s-${options.path}`, session);
      calls.push(['service.open', options]);
      return session;
    },
    async close(id) {
      calls.push(['service.close', id]);
      return sessions.delete(id);
    },
  };
  const tool = createSerialSessionTool({ service });

  const first = await tool.execute({ action: 'open', portPath: 'COM18' }, {});
  const second = await tool.execute({ action: 'open', portPath: 'COM19' }, {});

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(sessions.size, 2);

  const closed = await tool.execute({ action: 'close', sessionId: 's-COM19' }, {});
  assert.equal(closed.ok, true);
  assert.equal(closed.sessionId, 's-COM19');
  assert.equal(sessions.has('s-COM18'), true);
  assert.equal(sessions.has('s-COM19'), false);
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

test('serial_session write reuses the active session as source=agent', async () => {
  const writes = [];
  const session = {
    getInfo: () => ({ id: 'session-1', path: 'COM18' }),
    write: async (data, options) => {
      writes.push([Buffer.from(data).toString('utf8'), options]);
      return { bytesWritten: data.length };
    },
  };
  const service = {
    getActiveSession: () => session,
    findSerialSession: () => session,
  };
  const tool = createSerialSessionTool({ service });

  const result = await tool.execute({ action: 'write', data: 'test\r\n' }, {});
  assert.equal(result.ok, true);
  assert.equal(result.action, 'write');
  assert.equal(result.bytesWritten, 6);
  assert.deepEqual(writes, [['test\r\n', { source: 'agent' }]]);
});

test('serial_session write accepts hex and rejects malformed hex', async () => {
  const writes = [];
  const session = {
    getInfo: () => ({ id: 'session-1' }),
    write: async (data) => {
      writes.push(Buffer.from(data).toString('hex'));
      return { bytesWritten: data.length };
    },
  };
  const service = {
    getActiveSession: () => session,
    findSerialSession: () => session,
  };
  const tool = createSerialSessionTool({ service });

  const ok = await tool.execute({ action: 'write', data: '01 0A ff', encoding: 'hex' }, {});
  assert.equal(ok.ok, true);
  assert.deepEqual(writes, ['010aff']);

  const bad = await tool.execute({ action: 'write', data: 'xyz', encoding: 'hex' }, {});
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'session/validation-failed');

  const missing = await tool.execute({ action: 'write' }, {});
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'session/validation-failed');
});

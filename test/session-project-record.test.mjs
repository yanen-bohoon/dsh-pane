import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogService } from '../host/serial-service.js';

/** Minimal session the service can register and describe. */
class FakeSession {
  constructor(options) {
    this.options = options;
    this.state = 'connected';
  }

  getInfo() {
    return {
      id: this.options.id,
      path: this.options.path,
      baudRate: this.options.baudRate,
      kind: 'native',
      state: this.state,
    };
  }

  getState() {
    return this.state;
  }

  async open() {}

  async close() {}

  subscribe() {
    return () => {};
  }
}

const workspace = 'C:\\work\\a';

test('service: a record opened for a caller session carries that caller project', async () => {
  const service = new SerialLogService({ createSession: (options) => new FakeSession(options) });
  service.setCallerScopeResolver((dshSessionId) => (dshSessionId === 's1' ? workspace : null));

  await service.open({ path: 'COM1', baudRate: 115200, dshSessionId: 's1' });

  const [session] = service.listSessions();
  assert.equal(session.projectKey, workspace);

  service.dispose();
});

test('service: an explicit project key wins over the derived one', async () => {
  const service = new SerialLogService({ createSession: (options) => new FakeSession(options) });
  service.setCallerScopeResolver(() => workspace);

  await service.open({ path: 'COM1', baudRate: 115200, projectKey: 'C:\\work\\b', dshSessionId: 's1' });

  const [session] = service.listSessions();
  assert.equal(session.projectKey, 'C:\\work\\b');

  service.dispose();
});

test('service: an unknown caller records no project rather than a wrong one', async () => {
  const service = new SerialLogService({ createSession: (options) => new FakeSession(options) });
  service.setCallerScopeResolver(() => null);

  await service.open({ path: 'COM1', baudRate: 115200, dshSessionId: 'missing' });

  const [session] = service.listSessions();
  assert.equal(session.projectKey, undefined);

  service.dispose();
});

test('service: without a resolver the caller project stays unknown', async () => {
  const service = new SerialLogService({ createSession: (options) => new FakeSession(options) });

  await service.open({ path: 'COM1', baudRate: 115200, dshSessionId: 's1' });

  const [session] = service.listSessions();
  assert.equal(session.projectKey, undefined);

  service.dispose();
});

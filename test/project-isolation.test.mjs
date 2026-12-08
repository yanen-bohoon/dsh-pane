import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogService } from '../host/serial-service.js';
import { createSshTerminalTool } from '../host/ssh-tool.js';
import { createSerialLogRpcHandler } from '../host/rpc.js';
import { DEFAULT_PROJECT_KEY, resolveProjectKey, scopeAllows } from '../host/project-scope.js';

/**
 * Project isolation for the SSH half.
 *
 * The requirement: an agent working in project A must not see the SSH devices
 * of project B — not in `list`, and not by guessing an id.
 */

const PROJECT_A = 'project-a';
const PROJECT_B = 'project-b';

function fakeTerminalSession(options) {
  const info = {
    id: options.id,
    transport: 'ssh',
    terminal: true,
    host: options.host,
    user: options.user,
    port: options.port ?? 22,
    label: `${options.user}@${options.host}`,
    state: 'connected',
    cols: options.cols ?? 80,
    rows: options.rows ?? 24,
    altScreen: false,
    title: '',
  };
  return {
    id: options.id,
    transport: 'ssh',
    terminal: true,
    async open() {},
    async close() {},
    subscribe: () => () => {},
    getInfo: () => info,
    getState: () => 'connected',
    getStats: () => ({ totalBytes: 0, totalLines: 0, droppedLines: 0 }),
    getScreenSnapshot: async () => ({ lines: ['prompt$'], cursor: { x: 0, y: 0 }, cols: info.cols, rows: info.rows, altScreen: false, title: '' }),
    getTranscriptLines: () => [{ text: 'prompt$', hostTime: 1 }],
    getInputEvents: () => [],
    subscribeOutput: () => () => {},
    async write() { return { bytesWritten: 0 }; },
    resize: (cols, rows) => ({ cols, rows, changed: true }),
  };
}

function createService() {
  let nextId = 0;
  return new SerialLogService({
    createSshTerminalSession: (options) => fakeTerminalSession(options),
    sshIdFactory: () => `ssh-${++nextId}`,
  });
}

async function openIn(service, projectKey, host) {
  return service.openSshTerminal({ host, user: 'dev', projectKey });
}

test('project scope: an absent key means the default project, never "all projects"', () => {
  assert.equal(resolveProjectKey(undefined), DEFAULT_PROJECT_KEY);
  assert.equal(resolveProjectKey('   '), DEFAULT_PROJECT_KEY);
  assert.equal(resolveProjectKey(' project-a '), 'project-a');

  assert.equal(scopeAllows(undefined, DEFAULT_PROJECT_KEY), true, 'a record without a key is in the default project');
  assert.equal(scopeAllows(PROJECT_A, PROJECT_A), true);
  assert.equal(scopeAllows(PROJECT_A, PROJECT_B), false);
  assert.equal(scopeAllows(PROJECT_A, undefined), false, 'omitting the key must not widen the view');
});

test('project scope: reserved keys and oversized keys are refused', () => {
  for (const bad of ['__proto__', 'constructor', 'prototype']) {
    assert.throws(() => resolveProjectKey(bad), /not allowed/);
  }
  assert.throws(() => resolveProjectKey('x'.repeat(513)), /too long/);
  assert.throws(() => resolveProjectKey(42), /non-empty string/);
});

test('project scope: listSessions only reports the caller project', async () => {
  const service = createService();
  const a = await openIn(service, PROJECT_A, 'a.example');
  const b = await openIn(service, PROJECT_B, 'b.example');

  const fromA = service.listSessions({ projectKey: PROJECT_A });
  assert.deepEqual(fromA.map((entry) => entry.id), [a.getInfo().id]);

  const fromB = service.listSessions({ projectKey: PROJECT_B });
  assert.deepEqual(fromB.map((entry) => entry.id), [b.getInfo().id]);

  assert.equal(service.listSessions({ projectKey: 'project-c' }).length, 0);
  assert.equal(service.listSessions().length, 2, 'no argument is the Host-internal form and still sees both');

  await service.dispose();
});

test('project scope: a session id from another project reads as absent', async () => {
  const service = createService();
  const a = await openIn(service, PROJECT_A, 'a.example');
  const b = await openIn(service, PROJECT_B, 'b.example');

  const idA = a.getInfo().id;
  const idB = b.getInfo().id;

  assert.equal(service.getSshTerminalSession(idA, { projectKey: PROJECT_A }), a);
  assert.equal(service.getSshTerminalSession(idB, { projectKey: PROJECT_A }), null);
  assert.equal(service.getSession(idB, { projectKey: PROJECT_A }), null);
  assert.equal(service.getActiveSshTerminalSession({ projectKey: PROJECT_A }), a);
  assert.equal(service.getActiveSshTerminalSession({ projectKey: PROJECT_B }), b);
  assert.equal(service.getActiveSshTerminalSession({ projectKey: 'project-c' }), null);

  await service.dispose();
});

test('project scope: ssh_terminal list shows only the agent project', async () => {
  const service = createService();
  const a = await openIn(service, PROJECT_A, 'a.example');
  await openIn(service, PROJECT_B, 'b.example');

  const tool = createSshTerminalTool({ service });
  const listedA = await tool.execute({ action: 'list' }, { projectKey: PROJECT_A });
  assert.equal(listedA.ok, true);
  assert.deepEqual(listedA.sessions.map((entry) => entry.id), [a.getInfo().id]);
  assert.equal(listedA.activeSessionId, a.getInfo().id);

  const listedB = await tool.execute({ action: 'list' }, { projectKey: PROJECT_B });
  assert.equal(listedB.sessions.length, 1);
  assert.notEqual(listedB.sessions[0].id, a.getInfo().id);

  const listedDefault = await tool.execute({ action: 'list' }, {});
  assert.deepEqual(listedDefault.sessions, [], 'an agent without a project sees no other project');

  await service.dispose();
});

test('project scope: ssh_terminal cannot read or close another project session by id', async () => {
  const service = createService();
  await openIn(service, PROJECT_A, 'a.example');
  const b = await openIn(service, PROJECT_B, 'b.example');
  const idB = b.getInfo().id;

  const tool = createSshTerminalTool({ service });

  const snapshot = await tool.execute({ action: 'snapshot', sessionId: idB }, { projectKey: PROJECT_A });
  assert.equal(snapshot.ok, false);
  assert.equal(snapshot.error.code, 'ssh/not-found');

  const read = await tool.execute({ action: 'read', sessionId: idB }, { projectKey: PROJECT_A });
  assert.equal(read.ok, false);
  assert.equal(read.error.code, 'ssh/not-found');

  const write = await tool.execute({ action: 'write', sessionId: idB, text: 'ls' }, { projectKey: PROJECT_A });
  assert.equal(write.ok, false);
  assert.equal(write.error.code, 'ssh/not-found');

  const close = await tool.execute({ action: 'close', sessionId: idB }, { projectKey: PROJECT_A });
  assert.equal(close.ok, false);
  assert.equal(close.error.code, 'ssh/not-found');

  assert.equal(service.getSshTerminalSession(idB, { projectKey: PROJECT_B }), b, 'the other project session is untouched');

  await service.dispose();
});

test('project scope: an agent cannot attach to another project by omitting the id', async () => {
  const service = createService();
  await openIn(service, PROJECT_B, 'b.example');

  const tool = createSshTerminalTool({ service });
  const snapshot = await tool.execute({ action: 'snapshot' }, { projectKey: PROJECT_A });
  assert.equal(snapshot.ok, false);
  assert.equal(snapshot.error.code, 'ssh/not-found', 'the latest-session fallback must not cross projects');

  await service.dispose();
});

test('project scope: an opened session carries the agent project into its meta', async () => {
  const service = createService();
  const tool = createSshTerminalTool({ service });

  const opened = await tool.execute({ action: 'open', host: 'a.example', user: 'dev' }, { projectKey: PROJECT_A });
  assert.equal(opened.ok, true);

  const listed = service.listSessions({ projectKey: PROJECT_A });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].projectKey, PROJECT_A);

  assert.deepEqual(service.listSessions({ projectKey: PROJECT_B }), []);

  await service.dispose();
});

test('project scope: the RPC terminal surface refuses another project session', async () => {
  const service = createService();
  await openIn(service, PROJECT_A, 'a.example');
  const b = await openIn(service, PROJECT_B, 'b.example');
  const idB = b.getInfo().id;
  const handler = createSerialLogRpcHandler({ service });

  const input = await handler('ssh/terminal/input', { sessionId: idB, data: 'x', projectKey: PROJECT_A }, undefined, {});
  assert.equal(input.ok, false);
  assert.equal(input.error.code, 'session/not-found');

  const resize = await handler('ssh/terminal/resize', { sessionId: idB, cols: 100, rows: 40, projectKey: PROJECT_A }, undefined, {});
  assert.equal(resize.ok, false);
  assert.equal(resize.error.code, 'session/not-found');

  const own = await handler('ssh/terminal/resize', { sessionId: idB, cols: 100, rows: 40, projectKey: PROJECT_B }, undefined, {});
  assert.equal(own.ok, true, 'the owning project can still act on it');

  await service.dispose();
});

test('project scope: session/list never widens when the caller names no project', async () => {
  const service = createService();
  const a = await openIn(service, PROJECT_A, 'a.example');
  await openIn(service, PROJECT_B, 'b.example');
  const handler = createSerialLogRpcHandler({ service });

  const scoped = await handler('session/list', { projectKey: PROJECT_A }, undefined, {});
  assert.deepEqual(scoped.value.sessions.map((entry) => entry.id), [a.getInfo().id]);

  // Omitting the key means the default project, not "every project". A caller
  // that never declares a scope is the one most likely to be an agent, so this
  // is the case that must not leak.
  const unscoped = await handler('session/list', {}, undefined, {});
  assert.deepEqual(unscoped.value.sessions, [], 'neither session belongs to the default project');

  const wrongType = await handler('session/list', { projectKey: 42 }, undefined, {});
  assert.equal(wrongType.ok, false);
  assert.equal(wrongType.error.code, 'ssh/validation-failed');

  await service.dispose();
});

test('project scope: a stream subscription is scoped like any other read', async () => {
  const service = createService();
  await openIn(service, PROJECT_A, 'a.example');
  const b = await openIn(service, PROJECT_B, 'b.example');
  const idB = b.getInfo().id;

  const isNotFound = (error) => error?.code === 'session/not-found';

  assert.throws(
    () => service.subscribe(idB, () => {}, { projectKey: PROJECT_A }),
    isNotFound,
    'a guessed session id must not open a stream across projects',
  );
  assert.throws(
    () => service.subscribe(idB, () => {}),
    isNotFound,
    'omitting the key must not widen to every project',
  );

  const unsubscribe = service.subscribe(idB, () => {}, { projectKey: PROJECT_B });
  assert.equal(typeof unsubscribe, 'function', 'the owning project can still stream it');
  unsubscribe();

  await service.dispose();
});

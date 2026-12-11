import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SERVICE_ERROR_PREFIXES,
  errorMessage,
  executionSessionMeta,
  operationErrorMessage,
  failure,
  serviceErrorCode,
  sessionInfo,
  sessionState,
  sessionStats,
  snapshotOf,
} from '../host/operation-result.js';
import { createSshTerminalTool } from '../host/ssh-tool.js';
import { createSerialSessionTool } from '../host/session-tool.js';

test('operationErrorMessage: the close timeout carries user-facing copy, other codes stay raw', () => {
  const timeout = Object.assign(new Error('Serial port close timed out; the operating system still holds the handle'), {
    code: 'session/close-timeout',
  });
  assert.match(operationErrorMessage(timeout), /驱动仍握有串口句柄/);
  assert.match(operationErrorMessage(timeout), /重新插拔设备/);

  // Everything else keeps the Host's own wording: only codes the panel cannot
  // explain get curated copy, and this is not a place to hide real messages.
  const offline = Object.assign(new Error('设备的 USB 连接断开'), { code: 'device/offline' });
  assert.equal(operationErrorMessage(offline), '设备的 USB 连接断开');
  assert.equal(operationErrorMessage(new Error('Opening COM3: Access denied')), 'Opening COM3: Access denied');
  assert.equal(operationErrorMessage('boom'), 'boom');
});

test('serviceErrorCode: every Host-owned prefix survives', () => {
  for (const prefix of SERVICE_ERROR_PREFIXES) {
    const error = Object.assign(new Error('boom'), { code: `${prefix}example` });
    assert.equal(serviceErrorCode(error, 'fallback'), `${prefix}example`, prefix);
  }
});

test('serviceErrorCode: device/ and terminal/ reach every surface', () => {
  // The regression this module exists for: ssh-tool's allowlist dropped
  // `device/`, and session-tool's dropped `terminal/`. The same service error
  // therefore kept its code on one surface and lost it on another.
  assert.equal(serviceErrorCode({ code: 'device/offline' }, 'fallback'), 'device/offline');
  assert.equal(serviceErrorCode({ code: 'terminal/busy' }, 'fallback'), 'terminal/busy');
  assert.equal(serviceErrorCode({ code: 'flash/resume-failed' }, 'fallback'), 'flash/resume-failed');
});

test('serviceErrorCode: foreign codes become the fallback', () => {
  assert.equal(serviceErrorCode(Object.assign(new Error('x'), { code: 'ENOENT' }), 'fallback'), 'fallback');
  assert.equal(serviceErrorCode({ code: 42 }, 'fallback'), 'fallback');
  assert.equal(serviceErrorCode({ code: '' }, 'fallback'), 'fallback');
  assert.equal(serviceErrorCode(null, 'fallback'), 'fallback');
  assert.equal(serviceErrorCode(undefined, 'fallback'), 'fallback');
  assert.equal(serviceErrorCode(new Error('no code'), 'fallback'), 'fallback');
});

test('serviceErrorCode: prefixes can be narrowed for a smaller vocabulary', () => {
  const sshOnly = Object.freeze(['ssh/']);
  assert.equal(serviceErrorCode({ code: 'ssh/key-missing' }, 'fallback', sshOnly), 'ssh/key-missing');
  assert.equal(serviceErrorCode({ code: 'session/not-found' }, 'fallback', sshOnly), 'fallback');
});

test('session projections answer null instead of throwing on a foreign object', () => {
  const session = {
    getInfo: () => ({ id: 'session-1' }),
    getState: () => 'connected',
    getStats: () => ({ lines: 3 }),
    getSnapshot: () => ({ lines: [] }),
  };

  assert.deepEqual(sessionInfo(session), { id: 'session-1' });
  assert.equal(sessionState(session), 'connected');
  assert.deepEqual(sessionStats(session), { lines: 3 });
  assert.deepEqual(snapshotOf(session), { lines: [] });

  for (const empty of [null, undefined, {}, 'not a session']) {
    assert.equal(sessionInfo(empty), null);
    assert.equal(sessionState(empty), null);
    assert.equal(sessionStats(empty), null);
    assert.equal(snapshotOf(empty), null);
  }
});

test('executionSessionMeta: takes the first non-empty alias and trims it', () => {
  assert.deepEqual(
    executionSessionMeta({ sessionId: '  dsh-1  ', projectKey: ' /repo ' }),
    { channel: 'tool', dshSessionId: 'dsh-1', projectKey: '/repo' },
  );

  // The nested DSH shape, and the workspace/cwd aliases.
  assert.deepEqual(
    executionSessionMeta({ session: { id: 'nested-1', workspace: '/w' } }),
    { channel: 'tool', dshSessionId: 'nested-1', projectKey: '/w' },
  );

  // Blank strings are skipped rather than trimmed to ''.
  assert.deepEqual(
    executionSessionMeta({ sessionId: '   ', agentSessionId: 'agent-2', workspace: '  ', cwd: '/c' }),
    { channel: 'tool', dshSessionId: 'agent-2', projectKey: '/c' },
  );

  // A real DSH tool execution carries the Agent and its Session here.
  assert.deepEqual(
    executionSessionMeta({ agent: { session: { id: 'agent-session-1', header: { cwd: 'C:/work/a' } } } }),
    { channel: 'tool', dshSessionId: 'agent-session-1', projectKey: 'C:/work/a' },
  );

  // Nothing to report still carries the origin.
  assert.deepEqual(executionSessionMeta(), { channel: 'tool' });
  assert.deepEqual(executionSessionMeta(null), { channel: 'tool' });
});

test('errorMessage: reads a thrown value without assuming it is an Error', () => {
  assert.equal(errorMessage(new Error('boom')), 'boom');
  assert.equal(errorMessage('plain'), 'plain');
  assert.equal(errorMessage(undefined), 'undefined');
});

test('failure: the bare envelope has no details key', () => {
  const result = failure('session/not-found', 'nothing is open');

  assert.deepEqual(result, { ok: false, error: { code: 'session/not-found', message: 'nothing is open' } });
  assert.equal('details' in result.error, false);
});

test('failure: details stay inside the error, everything else lands on the result', () => {
  const withDetails = failure('terminal/busy', 'busy', { details: { queueLength: 2 } });
  assert.deepEqual(withDetails.error, { code: 'terminal/busy', message: 'busy', details: { queueLength: 2 } });
  assert.equal('queueLength' in withDetails, false);

  const withExtra = failure('device/offline', 'offline', { state: 'waiting-device', session: { id: 's1' } });
  assert.deepEqual(withExtra, {
    ok: false,
    error: { code: 'device/offline', message: 'offline' },
    state: 'waiting-device',
    session: { id: 's1' },
  });
  assert.equal('details' in withExtra.error, false);

  const both = failure('device/timeout', 'timed out', { details: { elapsedMs: 10 }, state: 'error' });
  assert.deepEqual(both, {
    ok: false,
    error: { code: 'device/timeout', message: 'timed out', details: { elapsedMs: 10 } },
    state: 'error',
  });
});

test('failure: a non-object details value is dropped instead of serialised', () => {
  for (const details of [undefined, null, 'text', 42, true]) {
    const result = failure('ssh/wait-failed', 'failed', { details });
    assert.equal('details' in result.error, false, String(details));
  }
});

test('ssh_terminal: a device/ code from the service reaches the caller', async () => {
  const tool = createSshTerminalTool({
    service: {
      async openSshTerminal() {
        throw Object.assign(new Error('the device went away'), { code: 'device/offline' });
      },
    },
  });

  const result = await tool.execute({ action: 'open', host: 'h', user: 'u' }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'device/offline');
});

test('serial_session: a terminal/ code from the service reaches the caller', async () => {
  const session = { getInfo: () => ({ id: 'serial-log-1', state: 'connected' }) };
  const tool = createSerialSessionTool({
    service: {
      getActiveSession: () => session,
      getSession: () => session,
      async close() {
        throw Object.assign(new Error('the agent still holds this terminal'), { code: 'terminal/busy' });
      },
    },
  });

  const result = await tool.execute({ action: 'close' }, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'terminal/busy');
});

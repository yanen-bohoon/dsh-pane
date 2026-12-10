import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSerialLogFetchHandler, createSerialLogRpcHandler } from '../host/rpc.js';

function pendingSessionInfo(options) {
  return {
    id: 'session-pending',
    path: options.path ?? '',
    baudRate: options.baudRate,
    stableId: options.stableId,
    presencePolicy: 'intermittent',
    state: 'waiting-device',
    lastSeen: null,
    offlineSince: 1234,
    reconnectAttempt: 0,
  };
}

test('session/open forwards intermittent presence options to the service', async () => {
  let openedOptions = null;
  const handler = createSerialLogRpcHandler({
    service: {
      async open(options) {
        openedOptions = options;
        return { getInfo: () => pendingSessionInfo(options) };
      },
      async close() {},
    },
  });

  const result = await handler('session/open', {
    path: ' COM18 ',
    baudRate: 115200,
    stableId: ' rpc-stable-1 ',
    presencePolicy: 'intermittent',
    absenceTimeoutMs: 0,
    reconnectDelaysMs: [10, 20, 40],
    waitForDeviceMs: 0,
  }, undefined, {});

  assert.deepEqual(openedOptions, {
    path: 'COM18',
    baudRate: 115200,
    stableId: 'rpc-stable-1',
    presencePolicy: 'intermittent',
    absenceTimeoutMs: 0,
    reconnectDelaysMs: [10, 20, 40],
    waitForDeviceMs: 0,
    channel: 'panel',
  });
  assert.deepEqual(result, {
    ok: true,
    value: {
      session: {
        id: 'session-pending',
        path: 'COM18',
        baudRate: 115200,
        stableId: 'rpc-stable-1',
        presencePolicy: 'intermittent',
        state: 'waiting-device',
        lastSeen: null,
        offlineSince: 1234,
        reconnectAttempt: 0,
      },
    },
  });
});

test('session/open allows an intermittent open without a port path but keeps strict path validation', async () => {
  let openedOptions = null;
  const handler = createSerialLogRpcHandler({
    service: {
      async open(options) {
        openedOptions = options;
        return { getInfo: () => pendingSessionInfo(options) };
      },
    },
  });

  const result = await handler('session/open', {
    baudRate: 115200,
    stableId: 'rpc-stable-nopath',
    presencePolicy: 'intermittent',
    waitForDeviceMs: 0,
  }, undefined, {});

  assert.equal(result.ok, true);
  assert.deepEqual(openedOptions, {
    baudRate: 115200,
    stableId: 'rpc-stable-nopath',
    presencePolicy: 'intermittent',
    waitForDeviceMs: 0,
    channel: 'panel',
  });
  assert.equal(result.value.session.path, '');
  assert.equal(result.value.session.state, 'waiting-device');

  const strict = await handler('session/open', { baudRate: 115200 }, undefined, {});
  assert.equal(strict.ok, false);
  assert.equal(strict.error.code, 'session/validation-failed');
});

test('session/open rejects invalid presence options before touching the service', async () => {
  let called = false;
  const handler = createSerialLogRpcHandler({
    service: {
      async open() {
        called = true;
        throw new Error('must not be called');
      },
    },
  });

  const invalidPayloads = [
    { path: 'COM3', baudRate: 115200, presencePolicy: 'intermittent' },
    { path: 'COM3', baudRate: 115200, presencePolicy: 'sleepy', stableId: 'x' },
    { path: 'COM3', baudRate: 115200, stableId: 'x', presencePolicy: 'intermittent', absenceTimeoutMs: -1 },
    { path: 'COM3', baudRate: 115200, stableId: 'x', presencePolicy: 'intermittent', absenceTimeoutMs: 1.5 },
    { path: 'COM3', baudRate: 115200, stableId: 'x', presencePolicy: 'intermittent', waitForDeviceMs: -5 },
    { path: 'COM3', baudRate: 115200, stableId: 'x', presencePolicy: 'intermittent', waitForDeviceMs: '0' },
    { path: 'COM3', baudRate: 115200, stableId: 'x', presencePolicy: 'intermittent', reconnectDelaysMs: [] },
    { path: 'COM3', baudRate: 115200, stableId: 'x', presencePolicy: 'intermittent', reconnectDelaysMs: 'fast' },
    { path: 'COM3', baudRate: 115200, stableId: 'x', presencePolicy: 'intermittent', reconnectDelaysMs: [10, -1] },
    { path: 'COM3', baudRate: 115200, stableId: 'x', presencePolicy: 'intermittent', reconnectDelaysMs: [10, '20'] },
    { path: 'COM3', baudRate: 115200, stableId: 42, presencePolicy: 'intermittent' },
  ];

  for (const payload of invalidPayloads) {
    const result = await handler('session/open', payload, undefined, {});
    assert.equal(result.ok, false, JSON.stringify(payload));
    assert.equal(result.error.code, 'session/validation-failed', JSON.stringify(payload));
  }
  assert.equal(called, false);
});

test('session/open passes device/* codes through for offline, timeout, and ambiguous results', async () => {
  for (const code of ['device/offline', 'device/timeout', 'device/ambiguous']) {
    const handler = createSerialLogRpcHandler({
      service: {
        async open() {
          throw Object.assign(new Error(`offline: ${code}`), { code });
        },
      },
    });
    const result = await handler('session/open', {
      path: 'COM3',
      baudRate: 115200,
      stableId: 'rpc-stable-code',
      presencePolicy: 'intermittent',
    }, undefined, {});
    assert.equal(result.ok, false);
    assert.equal(result.error.code, code);
    assert.match(result.error.message, /offline/);
  }
});

test('session/write and session/close pass device/* codes through', async () => {
  const writeHandler = createSerialLogRpcHandler({
    service: {
      async write() {
        throw Object.assign(new Error('waiting for the device'), { code: 'device/offline' });
      },
    },
  });
  const writeResult = await writeHandler('session/write', { sessionId: 's1', data: 'AT' }, undefined, {});
  assert.equal(writeResult.ok, false);
  assert.equal(writeResult.error.code, 'device/offline');

  const closeHandler = createSerialLogRpcHandler({
    service: {
      async close() {
        throw Object.assign(new Error('ambiguous device'), { code: 'device/ambiguous' });
      },
    },
  });
  const closeResult = await closeHandler('session/close', { sessionId: 's1' }, undefined, {});
  assert.equal(closeResult.ok, false);
  assert.equal(closeResult.error.code, 'device/ambiguous');
});

test('session/list passes intermittent presence fields through unchanged', async () => {
  const sessions = [{
    id: 'session-pending',
    path: 'COM18',
    baudRate: 115200,
    kind: 'native',
    state: 'waiting-device',
    stableId: 'rpc-stable-list',
    presencePolicy: 'intermittent',
    lastSeen: null,
    offlineSince: 1234,
    reconnectAttempt: 2,
  }];
  const handler = createSerialLogRpcHandler({
    service: {
      listSessions: () => sessions,
    },
  });

  const result = await handler('session/list', {}, undefined, {});
  assert.deepEqual(result, { ok: true, value: { projectKey: 'io-workbench-default', sessions } });
});

test('session/open Fetch route accepts intermittent options end to end', async () => {
  const handler = createSerialLogRpcHandler({
    service: {
      async open(options) {
        return {
          getInfo: () => ({
            ...pendingSessionInfo(options),
            id: 'session-route',
          }),
        };
      },
    },
  });
  const fetchRoute = createSerialLogFetchHandler({
    handler,
    method: 'serialLog/session/open',
    endpoint: 'session/open',
  });

  const response = await fetchRoute(new Request('http://localhost/api/serialLog/session/open', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: 'rpc-intermittent-open',
      method: 'serialLog/session/open',
      payload: {
        path: 'COM18',
        baudRate: 115200,
        stableId: 'rpc-stable-route',
        presencePolicy: 'intermittent',
        waitForDeviceMs: 0,
      },
    }),
  }));

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.result.ok, true);
  assert.equal(body.result.value.session.state, 'waiting-device');
  assert.equal(body.result.value.session.presencePolicy, 'intermittent');
  assert.equal(body.result.value.session.stableId, 'rpc-stable-route');
});
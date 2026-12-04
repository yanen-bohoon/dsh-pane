import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSerialLogFetchHandler,
  createSerialLogRpcHandler,
} from '../host/rpc.js';

const PORTS = [
  {
    path: 'COM3',
    name: 'CP2102 USB to UART Bridge (COM3)',
    manufacturer: 'Silicon Labs',
    serialNumber: '0001',
    pnpId: 'USB\\VID_10C4&PID_EA60\\0001',
    vendorId: '10C4',
    productId: 'EA60',
    kind: 'bridge',
    chip: 'CP210x',
    stableId: 'USB\\VID_10C4&PID_EA60\\0001',
  },
];

test('ports/list returns the catalog ports in the RPC success envelope', async () => {
  let observedOptions;
  const signal = new AbortController().signal;
  const peer = { id: 'test-peer' };
  const handler = createSerialLogRpcHandler({
    catalog: {
      list: async (options) => {
        observedOptions = options;
        return PORTS;
      },
    },
  });

  const result = await handler('ports/list', { refresh: true }, signal, peer);

  assert.deepEqual(result, { ok: true, value: { ports: PORTS } });
  assert.equal(observedOptions.signal, signal);
  assert.equal(observedOptions.peer, peer);
});

test('ports/list converts catalog failures into port/list-failed', async () => {
  const handler = createSerialLogRpcHandler({
    catalog: {
      list: async () => {
        throw new Error('access denied');
      },
    },
  });

  const result = await handler('ports/list', {}, undefined, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'port/list-failed');
  assert.equal(result.error.message, 'access denied');
  assert.deepEqual(result.error.details, {});
});

test('unknown endpoints return serialLog/unknown-endpoint without touching the catalog', async () => {
  let called = false;
  const handler = createSerialLogRpcHandler({
    catalog: {
      list: async () => {
        called = true;
        return PORTS;
      },
    },
  });

  const result = await handler('ports/connect', {}, undefined, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'serialLog/unknown-endpoint');
  assert.deepEqual(result.error.details, {});
  assert.equal(called, false);
});

test('session/open validates its payload and returns the opened session', async () => {
  let openedOptions;
  const handler = createSerialLogRpcHandler({
    catalog: { list: async () => PORTS },
    service: {
      async open(options) {
        openedOptions = options;
        return {
          getInfo: () => ({
            id: 'session-1',
            path: options.path,
            baudRate: options.baudRate,
            kind: options.kind,
          }),
        };
      },
      async close() {
        return true;
      },
    },
  });

  const result = await handler('session/open', {
    path: ' COM3 ',
    baudRate: 115200,
    kind: 'bridge',
    maxLines: 500,
    maxBytes: 65536,
  }, undefined, {});

  assert.deepEqual(result, {
    ok: true,
    value: {
      session: { id: 'session-1', path: 'COM3', baudRate: 115200, kind: 'bridge' },
    },
  });
  assert.deepEqual(openedOptions, {
    path: 'COM3',
    baudRate: 115200,
    kind: 'bridge',
    maxLines: 500,
    maxBytes: 65536,
  });
});

test('session/open forwards stableId and autoReconnect and keeps the stable id in session info', async () => {
  let openedOptions;
  const handler = createSerialLogRpcHandler({
    catalog: { list: async () => PORTS },
    service: {
      async open(options) {
        openedOptions = options;
        return {
          getInfo: () => ({
            id: 'session-stable',
            path: options.path,
            baudRate: options.baudRate,
            stableId: options.stableId,
          }),
        };
      },
      async close() {
        return true;
      },
    },
  });

  const result = await handler('session/open', {
    path: 'COM3',
    baudRate: 115200,
    kind: 'native',
    stableId: 'usb-stable-1',
    autoReconnect: true,
  }, undefined, {});

  assert.deepEqual(openedOptions, {
    path: 'COM3',
    baudRate: 115200,
    kind: 'native',
    stableId: 'usb-stable-1',
    autoReconnect: true,
  });
  assert.deepEqual(result, {
    ok: true,
    value: {
      session: {
        id: 'session-stable',
        path: 'COM3',
        baudRate: 115200,
        stableId: 'usb-stable-1',
      },
    },
  });
});

test('session/open rejects invalid payloads with session/validation-failed', async () => {
  const handler = createSerialLogRpcHandler({
    catalog: { list: async () => PORTS },
    service: {
      async open() {
        throw new Error('must not be called');
      },
      async close() {
        return true;
      },
    },
  });

  const invalidPayloads = [
    null,
    {},
    { path: '   ', baudRate: 115200 },
    { path: 'COM3', baudRate: '115200' },
    { path: 'COM3', baudRate: 0 },
    { path: 'COM3', baudRate: 115200, kind: 'usb' },
    { path: 'COM3', baudRate: 115200, stableId: 42 },
    { path: 'COM3', baudRate: 115200, autoReconnect: 'yes' },
    { path: 'COM3', baudRate: 115200, maxLines: 0 },
    { path: 'COM3', baudRate: 115200, maxBytes: '1024' },
  ];

  for (const payload of invalidPayloads) {
    const result = await handler('session/open', payload, undefined, {});
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'session/validation-failed', JSON.stringify(payload));
  }
});

test('session/open converts service failures into session/open-failed', async () => {
  const handler = createSerialLogRpcHandler({
    catalog: { list: async () => PORTS },
    service: {
      async open() {
        throw new Error('port is busy');
      },
      async close() {
        return true;
      },
    },
  });

  const result = await handler('session/open', { path: 'COM3', baudRate: 115200 }, undefined, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'session/open-failed');
  assert.match(result.error.message, /port is busy/);
});

test('session/open passes through mapped port error codes', async () => {
  const handler = createSerialLogRpcHandler({
    catalog: { list: async () => PORTS },
    service: {
      async open() {
        throw Object.assign(new Error('Opening COM3: Access denied'), { code: 'port/busy' });
      },
      async close() {
        return true;
      },
    },
  });

  const result = await handler('session/open', { path: 'COM3', baudRate: 115200 }, undefined, {});

  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'port/busy');
  assert.match(result.error.message, /Access denied/);
});

test('session/close closes the matching session and reports missing sessions', async () => {
  const handler = createSerialLogRpcHandler({
    catalog: { list: async () => PORTS },
    service: {
      async open() {
        throw new Error('not used');
      },
      async close(sessionId) {
        return sessionId === 'session-1';
      },
    },
  });

  assert.deepEqual(await handler('session/close', { sessionId: 'session-1' }, undefined, {}), {
    ok: true,
    value: { closed: true },
  });

  const missing = await handler('session/close', { sessionId: 'missing' }, undefined, {});
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'session/not-found');

  const invalid = await handler('session/close', {}, undefined, {});
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, 'session/validation-failed');
});

test('session/open Fetch route dispatches the short session/open endpoint', async () => {
  const handler = createSerialLogRpcHandler({
    catalog: { list: async () => PORTS },
    service: {
      async open(options) {
        return { getInfo: () => ({ id: 'session-2', ...options }) };
      },
      async close() {
        return true;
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
      rpcId: 'rpc-open',
      method: 'serialLog/session/open',
      payload: { path: 'COM3', baudRate: 115200 },
    }),
  }));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    type: 'server-response',
    rpcId: 'rpc-open',
    result: {
      ok: true,
      value: {
        session: { id: 'session-2', path: 'COM3', baudRate: 115200 },
      },
    },
  });
});

test('the Fetch route accepts a client-request envelope and returns a server-response envelope', async () => {
  const handler = createSerialLogRpcHandler({
    catalog: { list: async () => PORTS },
  });
  const fetchRoute = createSerialLogFetchHandler({ handler });

  const response = await fetchRoute(new Request('http://localhost/api/serialLog/ports/list', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: 'rpc-1',
      method: 'serialLog/ports/list',
      payload: {},
    }),
  }));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    type: 'server-response',
    rpcId: 'rpc-1',
    result: { ok: true, value: { ports: PORTS } },
  });
});

test('the Fetch route rejects malformed and mismatched client-request envelopes with 400', async () => {
  const handler = createSerialLogRpcHandler({
    catalog: { list: async () => PORTS },
  });
  const fetchRoute = createSerialLogFetchHandler({ handler });

  const malformed = await fetchRoute(new Request('http://localhost/api/serialLog/ports/list', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{',
  }));
  assert.equal(malformed.status, 400);

  const mismatched = await fetchRoute(new Request('http://localhost/api/serialLog/ports/list', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: 'rpc-2',
      method: 'serialLog/ports/connect',
      payload: {},
    }),
  }));
  assert.equal(mismatched.status, 400);
  assert.deepEqual(await mismatched.json(), {
    type: 'server-response',
    rpcId: 'rpc-2',
    result: {
      ok: false,
      error: {
        code: 'gateway/bad-request',
        message: 'invalid client-request message',
        details: {},
      },
    },
  });
});

test('session/current returns the active session info or null', async () => {
  let active = {
    getInfo: () => ({ id: 'session-1', path: 'COM3', baudRate: 115200 }),
  };
  const handler = createSerialLogRpcHandler({
    service: {
      getActiveSession: () => active,
    },
  });

  const present = await handler('session/current', {}, undefined, {});
  assert.deepEqual(present, {
    ok: true,
    value: { session: { id: 'session-1', path: 'COM3', baudRate: 115200 } },
  });

  active = null;
  const empty = await handler('session/current', {}, undefined, {});
  assert.deepEqual(empty, { ok: true, value: { session: null } });
});

test('flash/approval validates decisions and resolves one-time tokens', async () => {
  const resolved = [];
  const handler = createSerialLogRpcHandler({
    service: {
      resolveApproval(token, decision) {
        resolved.push([token, decision]);
        return token === 'approval-1';
      },
    },
  });

  const result = await handler('flash/approval', { token: 'approval-1', decision: 'allow-once' }, undefined, {});
  assert.deepEqual(result, { ok: true, value: { resolved: true } });
  assert.deepEqual(resolved, [['approval-1', 'allow-once']]);

  const unknown = await handler('flash/approval', { token: 'approval-2', decision: 'reject' }, undefined, {});
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error.code, 'flash/approval-not-found');

  const invalid = await handler('flash/approval', { token: 'approval-1', decision: 'allow' }, undefined, {});
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, 'session/validation-failed');
});

test('the Host plugin registers all five exact Fetch routes and the stream upgrade', async () => {
  const mod = await import('../index.js');
  const effects = [];
  const fetchRoutes = [];
  const upgradeRoutes = [];
  const ctx = {
    effect(callback, label) {
      const dispose = callback();
      effects.push({ label, dispose });
      return dispose;
    },
    inject() {
      // The optional tools service is not present in this routing test.
    },
    connection: {
      admitConnection() {
        return { peer: { id: 'test-peer' }, release: () => {} };
      },
      fetch: {
        register(route) {
          fetchRoutes.push(route);
          return () => {};
        },
      },
    },
    webServer: {
      registerUpgrade(route) {
        upgradeRoutes.push(route);
        return () => {};
      },
    },
  };

  mod.apply(ctx);

  assert.deepEqual(mod.inject, ['connection', 'webServer']);
  assert.deepEqual(
    fetchRoutes.map((route) => route.path).sort(),
    [
      '/api/serialLog/flash/approval',
      '/api/serialLog/ports/list',
      '/api/serialLog/session/close',
      '/api/serialLog/session/current',
      '/api/serialLog/session/open',
    ],
  );
  for (const route of fetchRoutes) {
    assert.deepEqual(route.methods, ['POST']);
    assert.equal(route.requestBody, 'buffered');
    assert.equal(typeof route.fetch, 'function');
  }

  assert.equal(upgradeRoutes.length, 1);
  assert.equal(upgradeRoutes[0].path, '/serialLog/stream');
  assert.equal(typeof upgradeRoutes[0].handler, 'function');

  const malformed = await fetchRoutes
    .find((route) => route.path.endsWith('/ports/list'))
    .fetch(new Request('http://localhost/api/serialLog/ports/list', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    }));
  assert.equal(malformed.status, 400);
  assert.ok(effects.some((entry) => entry.label === 'serial-log: rpc ports/list'));
  assert.ok(effects.some((entry) => entry.label === 'serial-log: stream'));
  assert.ok(effects.some((entry) => entry.label === 'serial-log: service'));
});

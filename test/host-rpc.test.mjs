import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSerialLogFetchHandler, createSerialLogRpcHandler } from '../host/rpc.js';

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

test('the Host plugin registers the exact /api/serialLog/ports/list Fetch route', async () => {
  const mod = await import('../index.js');
  const registrations = [];
  const ctx = {
    effect(callback, label) {
      const dispose = callback();
      registrations.push({ label, dispose });
      return dispose;
    },
    connection: {
      fetch: {
        register(route) {
          registrations.push({ route });
          return () => {};
        },
      },
    },
  };

  mod.apply(ctx);

  assert.deepEqual(mod.inject, ['connection']);
  const registration = registrations.find((entry) => entry.route);
  assert.ok(registration, 'a Fetch route must be registered');
  assert.equal(registration.route.path, '/api/serialLog/ports/list');
  assert.deepEqual(registration.route.methods, ['POST']);
  assert.equal(registration.route.requestBody, 'buffered');
  assert.equal(typeof registration.route.fetch, 'function');
  const malformed = await registration.route.fetch(new Request('http://localhost/api/serialLog/ports/list', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{',
  }));
  assert.equal(malformed.status, 400);
  assert.ok(
    registrations.some((entry) => entry.label === 'serial-log: rpc'),
    'the Fetch route registration must be owned by the serial-log effect',
  );
});

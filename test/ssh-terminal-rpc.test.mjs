import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSerialLogRpcHandler, createSerialLogFetchHandler } from '../host/rpc.js';
import { SerialLogService } from '../host/serial-service.js';
import { SshTerminalSession } from '../host/ssh-terminal-session.js';
import { createFakeTerminalTransportFactory } from './ssh-terminal-harness.mjs';
import { waitFor } from './ssh-harness.mjs';

test('ssh/terminal/input: decodes utf8 and base64 exactly and rejects malformed payloads', async () => {
  const writes = [];
  const handler = createSerialLogRpcHandler({
    service: {
      async writeTerminalInput(sessionId, data) {
        writes.push({ sessionId, data: Buffer.from(data) });
        return { bytesWritten: data.length };
      },
      resizeTerminal() {
        return { cols: 80, rows: 24, changed: true };
      },
    },
  });

  const utf8 = await handler('ssh/terminal/input', { sessionId: 'ssh-1', data: 'in\t', encoding: 'utf8' }, undefined, {});
  assert.deepEqual(utf8, { ok: true, value: { bytesWritten: 3 } });
  assert.equal(writes[0].data.toString('utf8'), 'in\t');

  const base64 = await handler('ssh/terminal/input', {
    sessionId: 'ssh-1',
    data: Buffer.from([0x03, 0x04]).toString('base64'),
    encoding: 'base64',
  }, undefined, {});
  assert.deepEqual(base64, { ok: true, value: { bytesWritten: 2 } });
  assert.deepEqual([...writes[1].data], [0x03, 0x04]);

  const invalid = [
    null,
    {},
    { sessionId: '', data: 'x' },
    { sessionId: 's', data: '' },
    { sessionId: 's', data: 'x', encoding: 'hex' },
    { sessionId: 's', data: '@@@@', encoding: 'base64' },
    { sessionId: 's', data: [256] },
    { sessionId: 's', data: 42 },
    { sessionId: 's', data: 'x'.repeat(1024 * 1024 + 1) },
  ];
  for (const payload of invalid) {
    const result = await handler('ssh/terminal/input', payload, undefined, {});
    assert.equal(result.ok, false, JSON.stringify(payload));
    assert.equal(result.error.code, 'ssh/validation-failed', JSON.stringify(payload));
  }
});

test('ssh/terminal/resize: validates cols/rows and returns the applied size', async () => {
  const calls = [];
  const handler = createSerialLogRpcHandler({
    service: {
      resizeTerminal(sessionId, cols, rows) {
        calls.push({ sessionId, cols, rows });
        return { cols, rows, changed: true };
      },
    },
  });
  const result = await handler('ssh/terminal/resize', { sessionId: 'ssh-1', cols: 132, rows: 43 }, undefined, {});
  assert.deepEqual(result, { ok: true, value: { cols: 132, rows: 43 } });
  assert.deepEqual(calls, [{ sessionId: 'ssh-1', cols: 132, rows: 43 }]);

  for (const payload of [
    null,
    {},
    { sessionId: 's', cols: 0, rows: 30 },
    { sessionId: 's', cols: 120, rows: 0 },
    { sessionId: 's', cols: 120.5, rows: 30 },
    { sessionId: 's', cols: '120', rows: 30 },
  ]) {
    const invalid = await handler('ssh/terminal/resize', payload, undefined, {});
    assert.equal(invalid.ok, false, JSON.stringify(payload));
    assert.equal(invalid.error.code, 'ssh/validation-failed');
  }
});

test('ssh/terminal input/resize: unknown sessions surface service errors', async () => {
  const handler = createSerialLogRpcHandler({
    service: {
      async writeTerminalInput() {
        throw Object.assign(new Error('no session'), { code: 'session/not-found' });
      },
      resizeTerminal() {
        throw Object.assign(new Error('no session'), { code: 'session/not-found' });
      },
    },
  });
  const input = await handler('ssh/terminal/input', { sessionId: 'missing', data: 'x' }, undefined, {});
  assert.equal(input.error.code, 'session/not-found');
  const resize = await handler('ssh/terminal/resize', { sessionId: 'missing', cols: 80, rows: 24 }, undefined, {});
  assert.equal(resize.error.code, 'session/not-found');
});

test('ssh terminal: fake PTY end to end — open, raw in<Tab>, output, snapshot, and close', async () => {
  const fake = createFakeTerminalTransportFactory();
  const service = new SerialLogService({
    createSshTerminalSession: (options) => new SshTerminalSession({
      ...options,
      transportFactory: fake.factory,
    }),
  });

  const handler = createSerialLogRpcHandler({ service });
  const opened = await handler('ssh/terminal/open', {
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    cols: 120,
    rows: 30,
  }, undefined, {});
  assert.equal(opened.ok, true);
  assert.equal(opened.value.session.terminal, true);
  assert.equal(opened.value.session.cols, 120);
  assert.equal(opened.value.session.rows, 30);

  const sessionId = opened.value.session.id;
  const transport = fake.transports[0];
  assert.equal(transport.opened, true);

  const output = [];
  const unsubscribe = service.subscribeTerminal(sessionId, (frame) => output.push(frame));
  assert.equal(output[0].type, 'ready');
  assert.equal(output[0].rows, 30);

  transport.afterWrite = (buffer, fakeTransport) => {
    // Simulate the remote shell echoing the typed bytes and completing `init`.
    fakeTransport.emitData(Buffer.from('dev@buildbox:~$ ', 'utf8'));
    fakeTransport.emitData(buffer);
    if (buffer.toString('utf8').includes('\t')) {
      fakeTransport.emitData('init\r\ndev@buildbox:~$ ');
    } else {
      fakeTransport.emitData('\r\nhi\r\ndev@buildbox:~$ ');
    }
  };

  const input = await handler('ssh/terminal/input', {
    sessionId,
    data: 'in\t',
    encoding: 'utf8',
  }, undefined, {});
  assert.equal(input.ok, true);
  assert.equal(input.value.bytesWritten, 3);
  assert.equal(transport.writtenText(), 'in\t');
  await waitFor(() => output.filter((frame) => frame.type === 'output').length >= 2);

  const session = service.getSshTerminalSession(sessionId);
  assert.ok(session);
  const transcript = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(transcript.some((line) => line.includes('init')), `transcript: ${JSON.stringify(transcript)}`);
  const raw = Buffer.concat(output.filter((frame) => frame.type === 'output').map((frame) => frame.chunk)).toString('utf8');
  assert.match(raw, /dev@buildbox:~\$ in\tinit/);
  assert.equal(raw.includes('[input]'), false);

  const resize = await handler('ssh/terminal/resize', { sessionId, cols: 100, rows: 40 }, undefined, {});
  assert.equal(resize.ok, true);
  assert.deepEqual(transport.resizes, [[100, 40]]);

  const closed = await handler('session/close', { sessionId }, undefined, {});
  assert.deepEqual(closed, { ok: true, value: { closed: true } });
  assert.equal(transport.closed, true);
  unsubscribe();
});

test('ssh/open with terminal:true opens a terminal session through the legacy entry', async () => {
  const fake = createFakeTerminalTransportFactory();
  const service = new SerialLogService({
    createSshTerminalSession: (options) => new SshTerminalSession({
      ...options,
      transportFactory: fake.factory,
    }),
  });
  const handler = createSerialLogRpcHandler({ service });
  const result = await handler('ssh/open', { host: 'h', user: 'u', terminal: true }, undefined, {});
  assert.equal(result.ok, true);
  assert.equal(result.value.session.terminal, true);
  await service.close(result.value.session.id);
});

test('ssh/terminal/open Fetch route dispatches the short endpoint', async () => {
  const handler = createSerialLogRpcHandler({
    service: {
      async openSshTerminal(options) {
        return {
          getInfo: () => ({ id: 'ssh-t1', transport: 'ssh', terminal: true, host: options.host, user: options.user, port: 22, cols: 120, rows: 30 }),
        };
      },
    },
  });
  const fetchRoute = createSerialLogFetchHandler({
    handler,
    method: 'serialLog/ssh/terminal/open',
    endpoint: 'ssh/terminal/open',
  });
  const response = await fetchRoute(new Request('http://localhost/api/serialLog/ssh/terminal/open', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: 'rpc-t1',
      method: 'serialLog/ssh/terminal/open',
      payload: { host: 'h', user: 'u' },
    }),
  }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.result.value.session.terminal, true);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ChildProcessSerialTransport } from '../host/serial-transport.js';

class FakeChild extends EventEmitter {
  constructor(onSend) {
    super();
    this.onSend = onSend;
    this.sent = [];
    this.killed = [];
  }

  send(message) {
    this.sent.push(message);
    this.onSend?.(this, message);
  }

  kill(signal) {
    this.killed.push(signal);
    this.emit('exit', null, signal);
  }
}

function createForked(handler) {
  const children = [];
  const forkImpl = (workerPath, args, options) => {
    const child = new FakeChild(handler);
    child.workerPath = workerPath;
    child.args = args;
    child.options = options;
    children.push(child);
    return child;
  };
  return { forkImpl, children };
}

test('ChildProcessSerialTransport: opens, streams data, forwards signals, and closes', async () => {
  const { forkImpl, children } = createForked((child, message) => {
    if (message.type === 'open') {
      queueMicrotask(() => child.emit('message', { type: 'open' }));
    } else if (message.type === 'setSignals') {
      queueMicrotask(() => child.emit('message', { type: 'signal-result', id: message.id }));
    } else if (message.type === 'close') {
      queueMicrotask(() => {
        child.emit('message', { type: 'closed' });
        child.emit('exit', 0, null);
      });
    }
  });
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 115200,
    forkImpl,
    workerPath: 'worker.js',
    closeTimeoutMs: 300,
  });
  const data = [];
  const closes = [];
  transport.onData((chunk) => data.push(chunk));
  transport.onClose(() => closes.push('close'));

  await transport.open();
  assert.equal(transport.isOpen, true);
  assert.equal(children[0].options.env.ELECTRON_RUN_AS_NODE, '1');
  assert.deepEqual(children[0].sent[0], { type: 'open', path: 'COM18', baudRate: 115200 });

  children[0].emit('message', { type: 'data', chunk: Buffer.from('hello') });
  children[0].emit('message', { type: 'data', chunk: { type: 'Buffer', data: [119, 111, 114, 108, 100] } });
  assert.deepEqual(data.map((chunk) => chunk.toString()), ['hello', 'world']);

  await transport.setSignals({ dtr: false, rts: false });
  assert.equal(children[0].sent[1].type, 'setSignals');

  await transport.close();
  assert.equal(transport.isOpen, false);
  assert.equal(closes.length, 1);
});

test('ChildProcessSerialTransport: open errors reject with the worker error code', async () => {
  const { forkImpl } = createForked((child, message) => {
    if (message.type === 'open') {
      queueMicrotask(() => child.emit('message', {
        type: 'open-error',
        error: { message: 'Access denied', code: 'port/busy' },
      }));
    }
  });
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 115200,
    forkImpl,
    workerPath: 'worker.js',
    openTimeoutMs: 300,
  });

  await assert.rejects(transport.open(), (error) => {
    assert.equal(error.code, 'port/busy');
    assert.match(error.message, /Access denied/);
    return true;
  });
});

test('ChildProcessSerialTransport: close waits for child exit and uses forceKill if needed', async () => {
  const { forkImpl, children } = createForked((child, message) => {
    if (message.type === 'open') queueMicrotask(() => child.emit('message', { type: 'open' }));
  });
  const forced = [];
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 115200,
    forkImpl,
    workerPath: 'worker.js',
    closeTimeoutMs: 20,
    forceKillTimeoutMs: 300,
    forceKill: (child) => {
      forced.push(child);
      child.emit('exit', null, 'SIGTERM');
    },
  });

  await transport.open();
  await transport.close();
  assert.equal(transport.isOpen, false);
  assert.equal(forced.length, 1);
});

test('ChildProcessSerialTransport: closed message alone is not enough and a stuck worker raises session/close-timeout', async () => {
  const { forkImpl, children } = createForked((child, message) => {
    if (message.type === 'open') queueMicrotask(() => child.emit('message', { type: 'open' }));
    if (message.type === 'close') queueMicrotask(() => child.emit('message', { type: 'closed' }));
  });
  const forced = [];
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 115200,
    forkImpl,
    workerPath: 'worker.js',
    closeTimeoutMs: 20,
    forceKillTimeoutMs: 20,
    forceKill: (child) => {
      forced.push(child);
    },
  });

  await transport.open();
  await assert.rejects(transport.close(), (error) => {
    assert.equal(error.code, 'session/close-timeout');
    return true;
  });
  assert.equal(forced.length, 1);
});

test('ChildProcessSerialTransport: remote exit reports error and close without hanging the Host', async () => {
  const { forkImpl, children } = createForked((child, message) => {
    if (message.type === 'open') queueMicrotask(() => child.emit('message', { type: 'open' }));
  });
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 115200,
    forkImpl,
    workerPath: 'worker.js',
    closeTimeoutMs: 300,
  });
  const errors = [];
  const closes = [];
  transport.onError((error) => errors.push(error));
  transport.onClose(() => closes.push('close'));

  await transport.open();
  children[0].emit('exit', 1, null);

  assert.equal(transport.isOpen, false);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, 'session/transport-exited');
  assert.equal(closes.length, 1);
});

test('ChildProcessSerialTransport: open timeout kills the child and rejects', async () => {
  const { forkImpl, children } = createForked(() => {});
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 115200,
    forkImpl,
    workerPath: 'worker.js',
    openTimeoutMs: 20,
    closeTimeoutMs: 300,
  });

  await assert.rejects(transport.open(), /timed out/);
  assert.equal(children[0].killed[0], 'SIGTERM');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ChildProcessSerialTransport } from '../host/serial-transport.js';
import { operationErrorMessage } from '../host/operation-result.js';
import { createSerialOpenOptions } from '../host/serial-open-options.js';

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

test('ChildProcessSerialTransport: accepts base64 batched data from the worker', async () => {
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
  const data = [];
  transport.onData((chunk) => data.push(chunk));

  await transport.open();
  children[0].emit('message', {
    type: 'data',
    chunk: Buffer.from('batched-payload').toString('base64'),
    encoding: 'base64',
  });

  assert.equal(data.length, 1);
  assert.equal(data[0].toString(), 'batched-payload');
});

test('serial worker open options carry framing and flow control into serialport', () => {
  assert.deepEqual(createSerialOpenOptions({
    path: 'COM18',
    baudRate: 921600,
    dataBits: 6,
    parity: 'odd',
    stopBits: 2,
    rtscts: true,
  }), {
    path: 'COM18',
    baudRate: 921600,
    autoOpen: false,
    dataBits: 6,
    parity: 'odd',
    stopBits: 2,
    rtscts: true,
  });

  assert.deepEqual(createSerialOpenOptions({ path: 'COM18' }), {
    path: 'COM18',
    baudRate: 115200,
    autoOpen: false,
  });
});

test('ChildProcessSerialTransport: framing options are included in the worker open message', async () => {
  const { forkImpl, children } = createForked((child, message) => {
    if (message.type === 'open') queueMicrotask(() => child.emit('message', { type: 'open' }));
    if (message.type === 'close') {
      queueMicrotask(() => {
        child.emit('message', { type: 'closed' });
        child.emit('exit', 0, null);
      });
    }
  });
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 921600,
    dataBits: 6,
    parity: 'odd',
    stopBits: 2,
    flow: 'rtscts',
    rts: true,
    dtr: true,
    forkImpl,
    workerPath: 'worker.js',
    closeTimeoutMs: 300,
  });

  await transport.open();
  assert.deepEqual(children[0].sent[0], {
    type: 'open',
    path: 'COM18',
    baudRate: 921600,
    dataBits: 6,
    parity: 'odd',
    stopBits: 2,
    rtscts: true,
  });
  await transport.close();
});

test('ChildProcessSerialTransport: writes a byte array to the worker and resolves write-result', async () => {
  const { forkImpl, children } = createForked((child, message) => {
    if (message.type === 'open') {
      queueMicrotask(() => child.emit('message', { type: 'open' }));
    } else if (message.type === 'write') {
      queueMicrotask(() => child.emit('message', {
        type: 'write-result',
        id: message.id,
        bytesWritten: Buffer.from(message.data).length,
      }));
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

  await transport.open();
  const result = await transport.write('AT\r\n');

  assert.deepEqual(result, { bytesWritten: 4 });
  const message = children[0].sent.find((entry) => entry.type === 'write');
  assert.equal(typeof message.id, 'string');
  assert.ok(Array.isArray(message.data));
  assert.deepEqual(message.data, [...Buffer.from('AT\r\n')]);
  assert.equal(Buffer.from(message.data).toString(), 'AT\r\n');

  await transport.close();
});

test('ChildProcessSerialTransport: write rejects when the worker reports an error', async () => {
  const { forkImpl } = createForked((child, message) => {
    if (message.type === 'open') {
      queueMicrotask(() => child.emit('message', { type: 'open' }));
    } else if (message.type === 'write') {
      queueMicrotask(() => child.emit('message', {
        type: 'write-result',
        id: message.id,
        error: { message: 'write failed', code: 'port/write-failed' },
      }));
    }
  });
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 115200,
    forkImpl,
    workerPath: 'worker.js',
    closeTimeoutMs: 300,
  });

  await transport.open();
  await assert.rejects(transport.write('AT'), (error) => {
    assert.equal(error.code, 'port/write-failed');
    assert.match(error.message, /write failed/);
    return true;
  });
});

test('ChildProcessSerialTransport: write times out without a worker answer', async () => {
  const { forkImpl } = createForked((child, message) => {
    if (message.type === 'open') queueMicrotask(() => child.emit('message', { type: 'open' }));
  });
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 115200,
    forkImpl,
    workerPath: 'worker.js',
    writeTimeoutMs: 20,
    closeTimeoutMs: 300,
  });

  await transport.open();
  await assert.rejects(transport.write('AT'), (error) => {
    assert.equal(error.code, 'session/write-timeout');
    return true;
  });
});

test('ChildProcessSerialTransport: an explicit closeTimeoutMs also bounds write requests', async () => {
  const { forkImpl } = createForked((child, message) => {
    if (message.type === 'open') queueMicrotask(() => child.emit('message', { type: 'open' }));
  });
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 115200,
    forkImpl,
    workerPath: 'worker.js',
    closeTimeoutMs: 20,
  });

  await transport.open();
  await assert.rejects(transport.write('AT'), (error) => {
    assert.equal(error.code, 'session/write-timeout');
    return true;
  });
});

test('ChildProcessSerialTransport: write against a closed transport rejects without sending', async () => {
  const { forkImpl, children } = createForked(() => {});
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 115200,
    forkImpl,
    workerPath: 'worker.js',
  });

  await assert.rejects(transport.write('AT'), (error) => {
    assert.equal(error.code, 'port/not-open');
    return true;
  });
  assert.equal(children.length, 0);
});

test('ChildProcessSerialTransport: a pending write rejects when the worker exits', async () => {
  const { forkImpl, children } = createForked((child, message) => {
    if (message.type === 'open') queueMicrotask(() => child.emit('message', { type: 'open' }));
  });
  const transport = new ChildProcessSerialTransport({
    path: 'COM18',
    baudRate: 115200,
    forkImpl,
    workerPath: 'worker.js',
    writeTimeoutMs: 1000,
  });

  await transport.open();
  const pending = transport.write('AT');
  children[0].emit('exit', 1, null);

  await assert.rejects(pending, (error) => {
    assert.equal(error.code, 'session/transport-exited');
    return true;
  });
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

test('ChildProcessSerialTransport: a stuck worker has its own code and never wears the driver copy', async () => {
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
  const driverCopy = operationErrorMessage({ code: 'session/close-timeout' });
  const workerCopy = operationErrorMessage({ code: 'session/worker-close-timeout' });
  assert.notEqual(workerCopy, driverCopy, '两种持有者不许共用一句文案');
  assert.match(workerCopy, /子进程/);
  assert.doesNotMatch(workerCopy, /驱动/);
  await assert.rejects(transport.close(), (error) => {
    assert.equal(error.code, 'session/worker-close-timeout');
    assert.deepEqual(error.details, { cause: 'SerialWorkerUnreleased' });
    assert.equal(operationErrorMessage(error), workerCopy);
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

test('ChildProcessSerialTransport: 源头回压的 pauseRead/resumeRead 按顺序投给 worker', async () => {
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

  assert.equal(transport.pauseReading(), false, '还没打开时没有可暂停的读');
  await transport.open();
  assert.equal(transport.pauseReading(), true);
  assert.equal(transport.pauseReading(), false, '重复按住不该重复投');
  transport.resumeReading();
  transport.resumeReading();
  assert.deepEqual(
    children[0].sent.map((message) => message.type),
    ['open', 'pauseRead', 'resumeRead'],
    '按住/放开各投一次，顺序与调用一致',
  );

  // worker 崩了：暂停状态必须跟着作废，否则重连后永远「暂停」。
  children[0].emit('exit', 1, null);
  assert.equal(transport.pauseReading(), false, '进程没了就没有可暂停的读');

  await transport.close().catch(() => {});
});

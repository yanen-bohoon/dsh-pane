import { EventEmitter } from 'node:events';

/**
 * Fake SshPtyTransport. It records the exact bytes written and lets a test
 * inject stdout/stderr or exit events without any real SSH connection.
 */
export class FakeSshPtyTransport extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = { ...options };
    this.openCalls = 0;
    this.opened = false;
    this.closed = false;
    this.closeCalls = 0;
    this.openError = null;
    this.writes = [];
    this.resizes = [];
    this.dataListeners = new Set();
    this.exitListeners = new Set();
    this.afterWrite = null;
  }

  async open() {
    this.openCalls += 1;
    if (this.openError !== null) throw this.openError;
    this.opened = true;
    return this;
  }

  onData(listener) {
    this.dataListeners.add(listener);
    return () => this.dataListeners.delete(listener);
  }

  onExit(listener) {
    this.exitListeners.add(listener);
    return () => this.exitListeners.delete(listener);
  }

  async write(data) {
    if (this.closed) {
      throw Object.assign(new Error('transport closed'), { code: 'ssh/not-connected' });
    }
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
    this.writes.push(buffer);
    if (typeof this.afterWrite === 'function') this.afterWrite(buffer, this);
    return { bytesWritten: buffer.length };
  }

  resize(cols, rows) {
    this.resizes.push([cols, rows]);
    this.options.cols = cols;
    this.options.rows = rows;
  }

  async close() {
    this.closeCalls += 1;
    this.closed = true;
  }

  emitData(chunk) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    for (const listener of [...this.dataListeners]) listener(buffer);
  }

  emitExit(event = {}) {
    for (const listener of [...this.exitListeners]) listener(event);
  }

  writtenText() {
    return Buffer.concat(this.writes).toString('utf8');
  }
}

/**
 * Create a transport factory that records every transport it creates, so a
 * test can drive the same session object the Host service holds.
 */
export function createFakeTerminalTransportFactory() {
  const transports = [];
  const factory = (options) => {
    const transport = new FakeSshPtyTransport(options);
    transports.push(transport);
    return transport;
  };
  return { factory, transports };
}

/** Minimal fake ssh2 Channel used by the default-transport contract test. */
export class FakeSsh2Channel extends EventEmitter {
  constructor() {
    super();
    this.stderr = new EventEmitter();
    this.writes = [];
    this.ended = false;
    this.window = null;
  }

  write(data, callback) {
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    this.writes.push(buffer);
    if (typeof callback === 'function') queueMicrotask(() => callback(null));
    return true;
  }

  setWindow(rows, cols, height, width) {
    this.window = { rows, cols, height, width };
  }

  end() {
    this.ended = true;
    queueMicrotask(() => this.emit('close', 0, null));
  }
}

/** Minimal fake ssh2 Client used by the default-transport contract test. */
export class FakeSsh2Client extends EventEmitter {
  constructor({ shellError = null } = {}) {
    super();
    this.connectConfig = null;
    this.shellOptions = null;
    this.channel = null;
    this.ended = false;
    this.shellError = shellError;
  }

  connect(config) {
    this.connectConfig = config;
    queueMicrotask(() => this.emit('ready'));
  }

  shell(options, callback) {
    this.shellOptions = options;
    this.channel = new FakeSsh2Channel();
    if (this.shellError !== null) {
      queueMicrotask(() => callback(this.shellError));
      return;
    }
    queueMicrotask(() => callback(null, this.channel));
  }

  end() {
    this.ended = true;
    queueMicrotask(() => this.emit('close'));
  }
}

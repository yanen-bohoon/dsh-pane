import { SerialPort as NativeSerialPort } from 'serialport';
import { fork, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createSerialOpenOptions } from './serial-open-options.js';

const DEFAULT_WORKER_PATH = fileURLToPath(new URL('./serial-worker.js', import.meta.url));
const DEFAULT_CLOSE_TIMEOUT_MS = 1000;
const DEFAULT_WRITE_TIMEOUT_MS = 5000;

function toTransportError(error, fallbackCode = 'session/transport-failed') {
  let value;
  if (error instanceof Error) {
    value = error;
  } else if (error !== null && typeof error === 'object') {
    value = new Error(typeof error.message === 'string' ? error.message : String(error));
    if (typeof error.name === 'string') value.name = error.name;
    if (typeof error.code === 'string' && error.code.length > 0) value.code = error.code;
  } else {
    value = new Error(String(error ?? 'Serial transport failed'));
  }
  if (typeof value.code !== 'string' || value.code.length === 0) value.code = fallbackCode;
  return value;
}

function toChunk(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value !== null && typeof value === 'object' && value.type === 'Buffer' && Array.isArray(value.data)) {
    return Buffer.from(value.data);
  }
  if (value instanceof Uint8Array) return Buffer.from(value);
  return Buffer.from(String(value ?? ''));
}

function defaultForceKill(child) {
  if (child === null || child === undefined) return;
  const pid = child.pid;
  if (process.platform === 'win32' && typeof pid === 'number' && pid > 0) {
    try {
      const result = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      if (result.status === 0) return;
    } catch {
      // Fall through to kill if taskkill itself cannot start.
    }
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // The process may already have exited.
  }
}

/**
 * Transport seam for the serial session. Tests inject a fake implementation
 * with the same methods; `SerialPortTransport` is the real one.
 */
export class SerialTransport {
  async open() {
    throw new Error('SerialTransport.open must be implemented');
  }

  async close() {
    throw new Error('SerialTransport.close must be implemented');
  }

  onData() {
    throw new Error('SerialTransport.onData must be implemented');
  }

  onError() {
    throw new Error('SerialTransport.onError must be implemented');
  }

  onClose() {
    throw new Error('SerialTransport.onClose must be implemented');
  }

  async setSignals() {
    throw new Error('SerialTransport.setSignals must be implemented');
  }

  async write() {
    throw new Error('SerialTransport.write must be implemented');
  }
}

function invokeCallbackMethod(target, method, args) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (error) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve();
    };

    let result;
    try {
      result = target[method](...args, done);
    } catch (error) {
      reject(error);
      return;
    }

    if (result !== null && result !== undefined && typeof result.then === 'function') {
      result.then(() => done(), done);
    }
  });
}

function closeTimeoutError(cause) {
  const error = new Error('Serial port close timed out');
  error.name = 'SerialPortCloseTimeoutError';
  error.code = 'session/close-timeout';
  if (cause !== undefined) error.cause = cause;
  return error;
}

/**
 * Real serialport transport. Opening explicitly disables DTR and RTS so an
 * ESP32 attached to the port is not reset and is not pulled into download mode.
 */
export class SerialPortTransport extends SerialTransport {
  #port = null;
  #dataListeners = new Set();
  #errorListeners = new Set();
  #closeListeners = new Set();
  #portListeners = [];
  closeTimeoutMs;

  constructor({
    path,
    baudRate = 115200,
    dataBits,
    parity,
    stopBits,
    flow,
    rts = false,
    dtr = false,
    SerialPortClass = NativeSerialPort,
    SerialPort: InjectedSerialPort,
    serialPort: InjectedSerialPortLowercase,
    SerialPortFactory,
    portFactory,
    closeTimeoutMs = 1800,
  } = {}) {
    super();
    if (typeof path !== 'string' || path.length === 0) {
      throw new TypeError('SerialPortTransport requires a non-empty path');
    }
    if (!Number.isFinite(closeTimeoutMs) || closeTimeoutMs <= 0) {
      throw new TypeError('SerialPortTransport closeTimeoutMs must be a positive number');
    }
    this.path = path;
    this.baudRate = baudRate;
    this.dataBits = Number.isInteger(dataBits) ? dataBits : null;
    this.parity = typeof parity === 'string' ? parity : null;
    this.stopBits = Number.isInteger(stopBits) ? stopBits : null;
    this.flow = flow === 'rtscts' || flow === 'none' ? flow : null;
    this.rts = rts === true;
    this.dtr = dtr === true;
    this.SerialPortClass = InjectedSerialPort ?? InjectedSerialPortLowercase ?? SerialPortClass;
    this.portFactory = SerialPortFactory ?? portFactory ?? null;
    this.closeTimeoutMs = closeTimeoutMs;
  }

  get isOpen() {
    return this.#port !== null && this.#port.isOpen === true;
  }

  async open() {
    if (this.#port !== null) return;

    const options = createSerialOpenOptions({
      path: this.path,
      baudRate: this.baudRate,
      dataBits: this.dataBits,
      parity: this.parity,
      stopBits: this.stopBits,
      rtscts: this.flow === null ? null : this.flow === 'rtscts',
    });
    const port = this.portFactory === null
      ? new this.SerialPortClass(options)
      : this.portFactory(options);
    this.#port = port;

    const onData = (chunk) => {
      for (const listener of this.#dataListeners) listener(chunk);
    };
    const onError = (error) => {
      for (const listener of this.#errorListeners) listener(error);
    };
    const onClose = () => {
      for (const listener of this.#closeListeners) listener();
    };

    if (typeof port.on === 'function') {
      port.on('data', onData);
      port.on('error', onError);
      port.on('close', onClose);
      this.#portListeners = [
        ['data', onData],
        ['error', onError],
        ['close', onClose],
      ];
    }

    try {
      await invokeCallbackMethod(port, 'open', []);
      await invokeCallbackMethod(port, 'set', [{ dtr: this.dtr, rts: this.rts }]);
    } catch (error) {
      this.#detachPortListeners(port);
      this.#port = null;
      try {
        if (typeof port.close === 'function') await this.#closePort(port);
      } catch {
        // The original open error is the useful one.
      }
      throw error;
    }
  }

  async close() {
    const port = this.#port;
    if (port === null) return;

    this.#port = null;
    try {
      await this.#closePort(port);
    } finally {
      this.#detachPortListeners(port);
    }
  }

  /**
   * Close a port with a bounded fallback. serialport's callback is the normal
   * completion signal, but some USB CDC drivers (notably ESP32 native USB)
   * can leave it and the close event pending forever. Waiting for either
   * signal plus a timeout prevents plugin teardown from hanging.
   */
  #closePort(port) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;
      let removeCloseListener = () => {};

      const finish = (error) => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        removeCloseListener();
        if (error) reject(error);
        else resolve();
      };

      const onClose = () => finish();
      if (typeof port.once === 'function') {
        port.once('close', onClose);
        removeCloseListener = () => {
          if (typeof port.off === 'function') port.off('close', onClose);
          else if (typeof port.removeListener === 'function') port.removeListener('close', onClose);
        };
      } else if (typeof port.on === 'function') {
        port.on('close', onClose);
        removeCloseListener = () => {
          if (typeof port.off === 'function') port.off('close', onClose);
          else if (typeof port.removeListener === 'function') port.removeListener('close', onClose);
        };
      }

      timer = setTimeout(() => {
        if (settled) return;
        try {
          if (typeof port.destroy !== 'function') {
            finish(closeTimeoutError());
            return;
          }
          const result = port.destroy();
          if (result !== null && result !== undefined && typeof result.then === 'function') {
            result.then(() => finish(), (error) => finish(closeTimeoutError(error)));
          } else {
            finish();
          }
        } catch (error) {
          finish(closeTimeoutError(error));
        }
      }, this.closeTimeoutMs);

      try {
        const result = typeof port.close === 'function'
          ? port.close((error) => finish(error))
          : undefined;
        if (result !== null && result !== undefined && typeof result.then === 'function') {
          result.then(() => finish(), (error) => finish(error));
        }
      } catch (error) {
        finish(error);
      }
    });
  }

  onData(listener) {
    if (typeof listener !== 'function') throw new TypeError('onData requires a function');
    this.#dataListeners.add(listener);
    return () => this.#dataListeners.delete(listener);
  }

  onError(listener) {
    if (typeof listener !== 'function') throw new TypeError('onError requires a function');
    this.#errorListeners.add(listener);
    return () => this.#errorListeners.delete(listener);
  }

  onClose(listener) {
    if (typeof listener !== 'function') throw new TypeError('onClose requires a function');
    this.#closeListeners.add(listener);
    return () => this.#closeListeners.delete(listener);
  }

  async setSignals({ dtr, rts } = {}) {
    if (this.#port === null) throw new Error('Serial port is not open');
    await invokeCallbackMethod(this.#port, 'set', [{ dtr, rts }]);
  }

  /**
   * Write a Buffer through serialport's callback API. Rejects when the port is
   * not open or the write callback reports an error.
   *
   * @param {string | Buffer | Uint8Array} data
   * @returns {Promise<{bytesWritten: number}>}
   */
  async write(data) {
    const port = this.#port;
    if (port === null || port.isOpen !== true) {
      throw Object.assign(new Error('Serial port is not open'), { code: 'port/not-open' });
    }

    const buffer = toChunk(data);
    const onWriteError = (error) => {
      const normalized = toTransportError(error, 'session/write-failed');
      for (const listener of this.#errorListeners) listener(normalized);
    };
    try {
      // Acknowledge once the OS accepts the bytes. Waiting for serialport's
      // flush callback hangs forever on ESP32 USB Serial/JTAG.
      const result = port.write(buffer, onWriteError);
      if (result !== null && result !== undefined && typeof result.then === 'function') {
        result.catch(onWriteError);
      }
    } catch (error) {
      throw toTransportError(error, 'session/write-failed');
    }

    return { bytesWritten: buffer.length };
  }

  #detachPortListeners(port) {
    if (port !== null && typeof port.off === 'function') {
      for (const [event, listener] of this.#portListeners) port.off(event, listener);
    } else if (port !== null && typeof port.removeListener === 'function') {
      for (const [event, listener] of this.#portListeners) port.removeListener(event, listener);
    }
    this.#portListeners = [];
  }
}

/**
 * Production serial transport: the native serialport handle lives in a child
 * process. Killing that process is the only reliable way to release an ESP32
 * native-USB COM handle on Windows when serialport's close callback hangs.
 */
export class ChildProcessSerialTransport extends SerialTransport {
  #path;
  #baudRate;
  #dataBits;
  #parity;
  #stopBits;
  #flow;
  #rts;
  #dtr;
  #forkImpl;
  #workerPath;
  #closeTimeoutMs;
  #openTimeoutMs;
  #writeTimeoutMs;
  #forceKill;
  #forceKillTimeoutMs;
  #child = null;
  #opened = false;
  #closing = false;
  #exitHandled = false;
  #dataListeners = new Set();
  #errorListeners = new Set();
  #closeListeners = new Set();
  #signalWaiters = new Map();
  #nextSignalId = 0;
  #writeWaiters = new Map();
  #nextWriteId = 0;
  #openWaiter = null;
  #closeNotified = false;
  #exitWaiters = new Set();

  constructor({
    path,
    baudRate = 115200,
    dataBits,
    parity,
    stopBits,
    flow,
    rts = false,
    dtr = false,
    forkImpl = fork,
    workerPath = DEFAULT_WORKER_PATH,
    closeTimeoutMs = DEFAULT_CLOSE_TIMEOUT_MS,
    openTimeoutMs = 10000,
    writeTimeoutMs,
    forceKill = defaultForceKill,
    forceKillTimeoutMs = 4000,
  } = {}) {
    super();
    // An explicitly tightened closeTimeoutMs also bounds write requests, so
    // the existing request timeout pattern applies. Otherwise writes get a
    // longer budget than a close.
    const resolvedWriteTimeoutMs = writeTimeoutMs
      ?? (closeTimeoutMs === DEFAULT_CLOSE_TIMEOUT_MS ? DEFAULT_WRITE_TIMEOUT_MS : closeTimeoutMs);
    if (typeof path !== 'string' || path.length === 0) {
      throw new TypeError('ChildProcessSerialTransport requires a non-empty path');
    }
    if (!Number.isInteger(baudRate) || baudRate <= 0) {
      throw new TypeError('ChildProcessSerialTransport requires a positive baudRate');
    }
    if (typeof forkImpl !== 'function') {
      throw new TypeError('ChildProcessSerialTransport requires a fork function');
    }
    if (typeof workerPath !== 'string' || workerPath.length === 0) {
      throw new TypeError('ChildProcessSerialTransport requires a workerPath');
    }
    if (!Number.isFinite(closeTimeoutMs) || closeTimeoutMs <= 0) {
      throw new TypeError('ChildProcessSerialTransport closeTimeoutMs must be positive');
    }
    if (!Number.isFinite(openTimeoutMs) || openTimeoutMs <= 0) {
      throw new TypeError('ChildProcessSerialTransport openTimeoutMs must be positive');
    }
    if (!Number.isFinite(resolvedWriteTimeoutMs) || resolvedWriteTimeoutMs <= 0) {
      throw new TypeError('ChildProcessSerialTransport writeTimeoutMs must be positive');
    }
    if (typeof forceKill !== 'function') {
      throw new TypeError('ChildProcessSerialTransport forceKill must be a function');
    }
    if (!Number.isFinite(forceKillTimeoutMs) || forceKillTimeoutMs <= 0) {
      throw new TypeError('ChildProcessSerialTransport forceKillTimeoutMs must be positive');
    }
    this.#path = path;
    this.#baudRate = baudRate;
    this.#dataBits = Number.isInteger(dataBits) ? dataBits : null;
    this.#parity = typeof parity === 'string' ? parity : null;
    this.#stopBits = Number.isInteger(stopBits) ? stopBits : null;
    this.#flow = flow === 'rtscts' || flow === 'none' ? flow : null;
    this.#rts = rts === true;
    this.#dtr = dtr === true;
    this.#forkImpl = forkImpl;
    this.#workerPath = workerPath;
    this.#closeTimeoutMs = closeTimeoutMs;
    this.#openTimeoutMs = openTimeoutMs;
    this.#writeTimeoutMs = resolvedWriteTimeoutMs;
    this.#forceKill = forceKill;
    this.#forceKillTimeoutMs = forceKillTimeoutMs;
  }

  get isOpen() {
    return this.#opened && this.#child !== null;
  }

  async open() {
    if (this.#child !== null) return;

    let child;
    try {
      child = this.#forkImpl(this.#workerPath, [], {
        execPath: process.execPath,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      });
    } catch (error) {
      throw toTransportError(error, 'port/open-failed');
    }
    if (child === null || typeof child !== 'object' || typeof child.send !== 'function') {
      throw toTransportError(new Error('Serial worker did not provide an IPC channel'), 'port/open-failed');
    }

    this.#child = child;
    this.#opened = false;
    this.#closing = false;
    this.#closeNotified = false;
    this.#exitHandled = false;
    this.#attachChild(child);

    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.#openWaiter?.finish === finish) this.#openWaiter = null;
        if (error) reject(error);
        else resolve();
      };
      this.#openWaiter = { finish };
      const timer = setTimeout(() => {
        const error = toTransportError(new Error('Serial worker open timed out'), 'port/open-failed');
        finish(error);
        this.#terminateChild();
      }, this.#openTimeoutMs);

      try {
        const openMessage = { type: 'open', path: this.#path, baudRate: this.#baudRate };
        if (this.#dataBits !== null) openMessage.dataBits = this.#dataBits;
        if (this.#parity !== null) openMessage.parity = this.#parity;
        if (this.#stopBits !== null) openMessage.stopBits = this.#stopBits;
        if (this.#flow !== null) openMessage.rtscts = this.#flow === 'rtscts';
        child.send(openMessage);
      } catch (error) {
        this.#terminateChild();
        finish(toTransportError(error, 'port/open-failed'));
      }
    });

    return this;
  }

  async close() {
    const child = this.#child;
    if (child === null) return;

    this.#closing = true;
    this.#rejectWriteWaiters(toTransportError(new Error('Serial worker closing'), 'session/closed'));
    try {
      child.send({ type: 'close' });
    } catch {
      // The child may already be gone; exit/close below is authoritative.
    }

    let exited = await this.#waitForExit(this.#closeTimeoutMs);
    if (!exited) {
      await this.#forceKillChild(child);
      exited = await this.#waitForExit(this.#forceKillTimeoutMs);
    }

    if (!exited) {
      this.#closing = false;
      throw toTransportError(
        new Error('Serial worker did not exit after close/force-kill; COM handle is still held'),
        'session/close-timeout',
      );
    }

    this.#child = null;
    this.#opened = false;
    this.#closing = false;
    this.#rejectSignalWaiters(toTransportError(new Error('Serial worker closed'), 'session/closed'));
    this.#notifyClose();
  }

  async setSignals({ dtr, rts } = {}) {
    const child = this.#child;
    if (!this.#opened || child === null) throw toTransportError(new Error('Serial port is not open'), 'port/not-open');
    const id = String(++this.#nextSignalId);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#signalWaiters.delete(id);
        reject(toTransportError(new Error('Serial signal request timed out'), 'session/signal-timeout'));
      }, this.#closeTimeoutMs);
      timer.unref?.();
      this.#signalWaiters.set(id, { resolve, reject, timer });
      try {
        child.send({ type: 'setSignals', id, dtr: dtr === true, rts: rts === true });
      } catch (error) {
        clearTimeout(timer);
        this.#signalWaiters.delete(id);
        reject(toTransportError(error, 'session/signal-failed'));
      }
    });
  }

  /**
   * Send a write request to the worker and wait for its `write-result`. Bytes
   * are sent as a byte array so child_process JSON serialization cannot mangle
   * a Buffer. Rejects when the worker reports an error, exits, closes, or does
   * not answer within `writeTimeoutMs`.
   *
   * @param {string | Buffer | Uint8Array} data
   * @returns {Promise<{bytesWritten: number}>}
   */
  async write(data) {
    const child = this.#child;
    if (!this.#opened || this.#closing || child === null) {
      throw toTransportError(new Error('Serial port is not open'), 'port/not-open');
    }

    const buffer = toChunk(data);
    const bytesWritten = buffer.length;
    const id = String(++this.#nextWriteId);

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#writeWaiters.delete(id);
        reject(toTransportError(new Error('Serial write timed out'), 'session/write-timeout'));
      }, this.#writeTimeoutMs);
      timer.unref?.();
      this.#writeWaiters.set(id, { resolve, reject, timer });

      try {
        child.send({
          type: 'write',
          id,
          data: [...buffer],
        });
      } catch (error) {
        clearTimeout(timer);
        this.#writeWaiters.delete(id);
        reject(toTransportError(error, 'session/write-failed'));
      }
    });

    return { bytesWritten };
  }

  onData(listener) {
    if (typeof listener !== 'function') throw new TypeError('onData requires a function');
    this.#dataListeners.add(listener);
    return () => this.#dataListeners.delete(listener);
  }

  onError(listener) {
    if (typeof listener !== 'function') throw new TypeError('onError requires a function');
    this.#errorListeners.add(listener);
    return () => this.#errorListeners.delete(listener);
  }

  onClose(listener) {
    if (typeof listener !== 'function') throw new TypeError('onClose requires a function');
    this.#closeListeners.add(listener);
    return () => this.#closeListeners.delete(listener);
  }

  #attachChild(child) {
    child.on?.('message', (message) => this.#handleMessage(message));
    child.on?.('error', (error) => this.#handleChildError(error));
    child.on?.('exit', (code, signal) => this.#handleChildExit(code, signal));
    child.on?.('close', (code, signal) => this.#handleChildExit(code, signal));
  }

  #handleMessage(message) {
    if (message === null || typeof message !== 'object') return;
    if (message.type === 'data') {
      let chunk;
      if (typeof message.chunk === 'string') {
        chunk = message.encoding === 'base64'
          ? Buffer.from(message.chunk, 'base64')
          : Buffer.from(message.chunk, 'utf8');
      } else {
        chunk = toChunk(message.chunk);
      }
      for (const listener of this.#dataListeners) listener(chunk);
      return;
    }
    if (message.type === 'open') {
      this.#opened = true;
      this.#openWaiter?.finish();
      return;
    }
    if (message.type === 'open-error' || (message.type === 'error' && !this.#opened)) {
      this.#opened = false;
      this.#openWaiter?.finish(toTransportError(message.error, 'port/open-failed'));
      this.#handleChildError(message.error);
      return;
    }
    if (message.type === 'error') {
      this.#handleChildError(message.error);
      return;
    }
    if (message.type === 'close' || message.type === 'closed') {
      this.#opened = false;
      this.#rejectWriteWaiters(toTransportError(new Error('Serial worker closed'), 'session/closed'));
      return;
    }
    if (message.type === 'write-result') {
      const waiter = this.#writeWaiters.get(String(message.id));
      if (waiter === undefined) return;
      this.#writeWaiters.delete(String(message.id));
      clearTimeout(waiter.timer);
      if (message.error) waiter.reject(toTransportError(message.error, 'session/write-failed'));
      else waiter.resolve();
      return;
    }
    if (message.type === 'signal-result') {
      const waiter = this.#signalWaiters.get(String(message.id));
      if (waiter === undefined) return;
      this.#signalWaiters.delete(String(message.id));
      clearTimeout(waiter.timer);
      if (message.error) waiter.reject(toTransportError(message.error, 'session/signal-failed'));
      else waiter.resolve();
    }
  }

  #handleChildError(error) {
    const normalized = toTransportError(error, 'session/transport-failed');
    this.#rejectWriteWaiters(normalized);
    if (this.#openWaiter !== null) {
      this.#openWaiter.finish(normalized);
      return;
    }
    for (const listener of this.#errorListeners) listener(normalized);
  }

  #handleChildExit(code, signal) {
    if (this.#exitHandled) return;
    this.#exitHandled = true;
    const wasOpen = this.#opened;
    this.#opened = false;
    const exitedError = toTransportError(
      new Error(`Serial worker exited unexpectedly (code ${String(code)}, signal ${String(signal)})`),
      'session/transport-exited',
    );
    if (this.#openWaiter !== null) {
      this.#openWaiter.finish(exitedError);
    } else if (wasOpen && !this.#closing) {
      for (const listener of this.#errorListeners) listener(exitedError);
    }
    this.#rejectWriteWaiters(exitedError);
    this.#notifyClose();
    for (const waiter of [...this.#signalWaiters.values()]) {
      clearTimeout(waiter.timer);
      waiter.reject(exitedError);
    }
    this.#signalWaiters.clear();
    for (const waiter of [...this.#exitWaiters]) waiter();
    this.#exitWaiters.clear();
    if (this.#child !== null) this.#child = null;
  }

  #notifyClose() {
    if (this.#closeNotified) return;
    this.#closeNotified = true;
    for (const listener of this.#closeListeners) listener();
  }

  #rejectSignalWaiters(error) {
    for (const waiter of this.#signalWaiters.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    this.#signalWaiters.clear();
  }

  #rejectWriteWaiters(error) {
    for (const waiter of this.#writeWaiters.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    this.#writeWaiters.clear();
  }

  #terminateChild() {
    const child = this.#child;
    if (child === null) return;
    try {
      child.kill('SIGTERM');
    } catch {
      // The process may already have exited.
    }
    const killTimer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // The process may already have exited.
      }
    }, 300);
    killTimer.unref?.();
  }

  async #forceKillChild(child) {
    try {
      await this.#forceKill(child);
    } catch {
      // A force-kill failure is followed by the exit wait and close timeout.
    }
  }

  #waitForExit(ms) {
    if (this.#child === null) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.#exitWaiters.delete(finish);
        resolve(value);
      };
      const timer = setTimeout(() => finish(false), ms);
      this.#exitWaiters.add(finish);
    });
  }
}

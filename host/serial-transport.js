import { SerialPort as NativeSerialPort } from 'serialport';
import { fork, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createSerialOpenOptions } from './serial-open-options.js';
import { purgeNativeSerialInput } from './serial-native-close.js';

const DEFAULT_WORKER_PATH = fileURLToPath(new URL('./serial-worker.js', import.meta.url));
const DEFAULT_CLOSE_TIMEOUT_MS = 1000;
const DEFAULT_WRITE_TIMEOUT_MS = 5000;
// Caps the pre-close receive purge: a wedged driver must not turn the purge
// itself into the thing that delays the disconnect.
const PURGE_TIMEOUT_MS = 300;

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

  /**
   * 源头回压：按住接收，让字节停在驱动缓冲里（串口是一个流，支持暂停）。
   *
   * 返回 false 表示这次没有停住——端口没开，或这个实现没有可暂停的读。
   * 默认实现就是「停不住」，这样只实现读/写的假传输层不会被回压流程要求
   * 额外的能力。
   */
  pauseReading() {
    return false;
  }

  /** 放开接收；与 pauseReading() 成对，可重复调用。 */
  resumeReading() {}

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
  // The message is what the user sees when the OS never gave the handle back;
  // it must not read like a successful disconnect.
  const error = new Error('Serial port close timed out; the operating system still holds the handle');
  error.name = 'SerialPortCloseTimeoutError';
  error.code = 'session/close-timeout';
  // 机器与日志要分得清「句柄没交还」和「端口打不开」，所以原因随错误走。
  error.details = { cause: 'SessionClosePending' };
  if (cause !== undefined) error.cause = cause;
  return error;
}

/** Resolve with a bounded wait, falling back when the promise does not settle. */
function raceTimeout(promise, timeoutMs, fallback) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(fallback);
    }, timeoutMs);
    timer.unref?.();
    const done = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    promise.then(done, () => done(fallback));
  });
}

/**
 * Real serialport transport. Opening explicitly disables DTR and RTS so an
 * ESP32 attached to the port is not reset and is not pulled into download mode.
 *
 * Closing means "let go now": the received-but-undelivered backlog is discarded
 * before the close, and the port reference is only dropped once the operating
 * system really released the handle.
 */
export class SerialPortTransport extends SerialTransport {
  #port = null;
  // One close at a time. Kept after a timeout, because the handle is still ours
  // and a second close must not be reported as a release.
  #closeRun = null;
  #closeError = null;
  #handleHeld = false;
  #dataListeners = new Set();
  #errorListeners = new Set();
  #closeListeners = new Set();
  #portListeners = [];
  #readingPaused = false;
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
    nativePurge = purgeNativeSerialInput,
    closeTimeoutMs = 1800,
  } = {}) {
    super();
    if (typeof path !== 'string' || path.length === 0) {
      throw new TypeError('SerialPortTransport requires a non-empty path');
    }
    if (!Number.isFinite(closeTimeoutMs) || closeTimeoutMs <= 0) {
      throw new TypeError('SerialPortTransport closeTimeoutMs must be a positive number');
    }
    if (typeof nativePurge !== 'function') {
      throw new TypeError('SerialPortTransport nativePurge must be a function');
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
    this.nativePurge = nativePurge;
    this.closeTimeoutMs = closeTimeoutMs;
  }

  get isOpen() {
    if (this.#port === null) return false;
    // A close that timed out keeps the OS handle, so reporting "closed" here is
    // exactly the lie that leaves the port locked behind a finished session.
    return this.#handleHeld || this.#port.isOpen === true;
  }

  async open() {
    // 这个守卫只对**同一个** transport 实例有意义：上一次关闭超时把 port 对象
    // 与 OS 句柄留在实例上，此时是「再 open 同一实例」。生产里服务每次 open 都走
    // transportFactory 新建一个 transport（serial-service.js 默认 / index.js 注入），
    // 新实例的 #port 是 null，这段永远进不来——它不覆盖生产路径，别拿它当生产的闸。
    if (this.#port !== null) {
      if (!this.#handleHeld) return;
      // A timed-out close keeps the port object (and the OS handle) on purpose.
      // Returning quietly would let a caller "reopen" a session into a state it
      // reports as connected while no port was opened at all, so say it plainly.
      // The wording avoids "driver/busy/access denied" on purpose: the session
      // maps those words to other open-error codes that would blame the wrong
      // cause (host/serial-session.js OPEN_ERROR_PATTERNS).
      const error = new Error('串口还没有从上一次关闭中释放出来，暂时不能重新打开：请稍后再试一次；仍然失败请重新插拔设备或重启宿主。');
      error.name = 'SerialPortClosePendingError';
      error.code = 'session/close-timeout';
      error.details = { cause: 'SessionClosePending' };
      throw error;
    }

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
    this.#readingPaused = false;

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
      // 打不开是端口/驱动的事，与「句柄没交还」是两件事。
      if (error !== null && typeof error === 'object' && error.details === undefined) {
        error.details = { cause: 'PortOpenFailed' };
      }
      this.#detachPortListeners(port);
      this.#port = null;
      try {
        if (typeof port.close === 'function') await this.#closePort(port, this.#nativeFdOf(port));
      } catch {
        // The original open error is the useful one.
      }
      throw error;
    }
  }

  async close() {
    // 关闭前先放开接收，否则暂停中的流会让 close 流程卡在等待上。注意：放开之后
    // 紧跟着的 #discardReceive 会 PurgeComm(PURGE_RXCLEAR) 把驱动里已收到、还没
    // 交出的字节丢掉——这是本类「断开就是立刻放手」的既有语义，不是「会读出来」。
    // 暂停中关闭因此会丢尾巴，丢多少由会话侧按码率估算后记进 dropped 账
    // （host/serial-session.js 的 #accountPausedClose）。
    this.resumeReading();
    const port = this.#port;
    if (port === null) return;

    if (this.#closeRun !== null) {
      // A close that timed out left the handle with the OS. Re-sending close is
      // pointless (serialport already cleared its fd) and reporting success
      // would be false, so the retry gets the same honest timeout. Once the
      // driver lets go, the port reference is dropped and this call succeeds.
      if (this.#closeError !== null) throw this.#closeError;
      await this.#closeRun;
      return;
    }

    // The binding clears its own fd the moment close starts, so the native
    // handle has to be captured first or a timed-out close has nothing to retry.
    const nativeFd = this.#nativeFdOf(port);
    this.#closeRun = this.#closePort(port, nativeFd);
    try {
      await this.#closeRun;
    } catch (error) {
      this.#closeError = error;
      this.#handleHeld = true;
      throw error;
    } finally {
      this.#detachPortListeners(port);
    }
    this.#port = null;
    this.#handleHeld = false;
    this.#closeRun = null;
    this.#closeError = null;
  }

  /**
   * Close a port with a bounded fallback.
   *
   * serialport's callback is the normal completion signal, but a USB CDC driver
   * that still holds received bytes (notably ESP32 native USB) can leave it and
   * the close event pending forever. Waiting for either signal plus a timeout
   * keeps plugin teardown from hanging.
   */
  async #closePort(port, nativeFd) {
    await this.#discardReceive(port, nativeFd);
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;
      let removeCloseListener = () => {};

      // Only a completed close proves the OS gave the handle back. A late
      // callback after a timeout counts too: the driver did eventually let go,
      // so the port must stop looking occupied.
      const onHandleReleased = () => {
        if (this.#port !== port) return;
        this.#port = null;
        this.#handleHeld = false;
        this.#closeRun = null;
        this.#closeError = null;
      };

      const finish = (error) => {
        if (!error) onHandleReleased();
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
        // Destroying the port only tears down the JavaScript object: the COM
        // handle stayed open (reopening the same port returned "Access denied"),
        // so resolving here claimed a release that never happened. Give the
        // driver one last chance to drop its pending reads, then report the
        // timeout as what it is.
        this.#abortPendingIo(port, nativeFd);
        finish(closeTimeoutError());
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

  /**
   * Throw away the bytes the driver has received but not handed over yet.
   *
   * Disconnecting means "let go now", not "keep showing what already arrived":
   * the tail is deliberately lost, and losing it is what lets CloseHandle stop
   * waiting for the driver to drain its queue. serialport's `flush()` is the
   * only discard primitive the binding exposes (PurgeComm with
   * PURGE_RXCLEAR|PURGE_TXABORT|PURGE_TXCLEAR on Windows, see
   * @serialport/bindings-cpp/src/serialport_win.cpp). `drain()` waits for the
   * transmit side instead, which is the opposite of what is needed here.
   */
  async #discardReceive(port, nativeFd) {
    // One budget for the whole discard phase (still shorter than the close
    // timeout). Two separate windows would let a wedged driver stretch the worst
    // case to purge x2 + close, which is why the bound is shared.
    const deadline = Date.now() + Math.min(this.closeTimeoutMs, PURGE_TIMEOUT_MS);
    if (typeof port.flush === 'function') {
      const flushed = await raceTimeout(
        invokeCallbackMethod(port, 'flush', []).then(() => true, () => false),
        Math.max(0, deadline - Date.now()),
        false,
      );
      if (flushed) return true;
    }
    // No binding-level discard, or it failed: fall back to PurgeComm directly.
    // The close still has to run when neither works, it just reverts to waiting
    // for the driver.
    return raceTimeout(this.#invokeNativePurge(port, nativeFd, false), Math.max(0, deadline - Date.now()), false);
  }

  #invokeNativePurge(port, nativeFd, abort) {
    try {
      const result = this.nativePurge({ port, fd: nativeFd, abort });
      if (result !== null && result !== undefined && typeof result.then === 'function') {
        return result.then((value) => value === true, () => false);
      }
      return Promise.resolve(result === true);
    } catch {
      return Promise.resolve(false);
    }
  }

  /**
   * Last attempt on a timed-out close: drop buffered RX again and cancel the
   * pending reads. CloseHandle is already in flight there, and calling it twice
   * on the same handle is undefined behaviour, so this stops at
   * CancelIoEx/PurgeComm(PURGE_RXABORT).
   */
  #abortPendingIo(port, nativeFd) {
    try {
      const result = this.nativePurge({ port, fd: nativeFd, abort: true });
      if (result !== null && result !== undefined && typeof result.then === 'function') {
        result.catch(() => {});
      }
    } catch {
      // A driver that ignores this keeps the handle; the close reports that.
    }
  }

  #nativeFdOf(port) {
    const fd = port?.port?.fd;
    return typeof fd === 'number' && fd > 0 ? fd : null;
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

  /**
   * 按住接收。SerialPort 本身就是一个 Duplex 流：`pause()` 之后 Node 不再发起
   * 新的 `_read`，绑定层的 pending read 也就不会再要字节，数据停在驱动 RX
   * 缓冲里——这是「传输中途不丢帧」的前提。
   *
   * 已经在暂停时返回 false：重复调用不该被记成再一次暂停。
   */
  pauseReading() {
    const port = this.#port;
    if (port === null || typeof port.pause !== 'function' || this.#readingPaused) return false;
    port.pause();
    this.#readingPaused = true;
    return true;
  }

  resumeReading() {
    if (!this.#readingPaused) return;
    this.#readingPaused = false;
    const port = this.#port;
    if (port === null || typeof port.resume !== 'function') return;
    port.resume();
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
  #readingPaused = false;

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
    this.#readingPaused = false;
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
    // 关闭前先放开接收：暂停中的流不应该影响 close 与退出等待。
    this.resumeReading();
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
      // 父进程拿不回子进程，是「读端进程没退出」，不是「驱动还握着句柄」。
      // 文案表只认 code，所以这里必须用自己的 code，不能借 session/close-timeout。
      const error = toTransportError(
        new Error('Serial worker did not exit after close/force-kill; COM handle is still held'),
        'session/worker-close-timeout',
      );
      error.details = { cause: 'SerialWorkerUnreleased' };
      throw error;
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

  /**
   * 按住接收（跨进程）。真正的串口句柄在 worker 里，所以这里只是把一个
   * `pauseRead` 请求按顺序投过去；worker 收到后先把它已经读出来的那批字节
   * flush 掉，再 `port.pause()`。
   *
   * 返回 true 表示请求已交给 worker，worker 在同一批 IPC 消息里执行——背压
   * 只要求尽快停住，不需要为此多一次往返。
   */
  pauseReading() {
    const child = this.#child;
    if (child === null || !this.#opened || this.#readingPaused || this.#closing) return false;
    this.#readingPaused = true;
    try {
      child.send({ type: 'pauseRead' });
      return true;
    } catch {
      this.#readingPaused = false;
      return false;
    }
  }

  resumeReading() {
    if (!this.#readingPaused) return;
    this.#readingPaused = false;
    const child = this.#child;
    if (child === null) return;
    try {
      child.send({ type: 'resumeRead' });
    } catch {
      // worker 已经走了：读随进程一起消失，不需要再恢复。
    }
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
      this.#readingPaused = false;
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
    // 进程没了，读也一起没了：暂停状态必须清掉，否则重连后永远「暂停」。
    this.#readingPaused = false;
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

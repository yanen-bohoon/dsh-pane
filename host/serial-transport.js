import { SerialPort as NativeSerialPort } from 'serialport';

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
    this.SerialPortClass = InjectedSerialPort ?? InjectedSerialPortLowercase ?? SerialPortClass;
    this.portFactory = SerialPortFactory ?? portFactory ?? null;
    this.closeTimeoutMs = closeTimeoutMs;
  }

  get isOpen() {
    return this.#port !== null && this.#port.isOpen === true;
  }

  async open() {
    if (this.#port !== null) return;

    const options = {
      path: this.path,
      baudRate: this.baudRate,
      autoOpen: false,
    };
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
      await invokeCallbackMethod(port, 'set', [{ dtr: false, rts: false }]);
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

  #detachPortListeners(port) {
    if (port !== null && typeof port.off === 'function') {
      for (const [event, listener] of this.#portListeners) port.off(event, listener);
    } else if (port !== null && typeof port.removeListener === 'function') {
      for (const [event, listener] of this.#portListeners) port.removeListener(event, listener);
    }
    this.#portListeners = [];
  }
}

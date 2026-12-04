import { LineAssembler } from './line-assembler.js';

const OPEN_FAILED = 'session/open-failed';
const CLOSE_FAILED = 'session/close-failed';
const STREAM_FAILED = 'session/stream-failed';

/** Error with a stable Serial Log error code. */
export class SerialSessionError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SerialSessionError';
    this.code = code;
    this.details = details;
  }
}

function normalizeError(error, fallbackCode) {
  const message = error instanceof Error ? error.message : String(error);
  const code = error !== null && typeof error === 'object' && typeof error.code === 'string' && error.code.startsWith('session/')
    ? error.code
    : fallbackCode;
  return new SerialSessionError(code, message, {
    cause: error instanceof Error ? error.name : undefined,
  });
}

/**
 * One active serial session. The session owns the line assembler, the
 * transport lifecycle, and the frame stream consumed by subscribers.
 */
export class SerialSession {
  #transport = null;
  #fixedTransport = null;
  #transportFactory = null;
  #transportUnsubscribers = [];
  #listeners = new Set();
  #state = 'disconnected';
  #assembler = new LineAssembler();

  constructor({
    id,
    path,
    baudRate = 115200,
    kind = 'unknown',
    transport,
    transportFactory,
  } = {}) {
    if (typeof id !== 'string' || id.length === 0) {
      throw new TypeError('SerialSession requires a non-empty id');
    }
    if (typeof path !== 'string' || path.length === 0) {
      throw new TypeError('SerialSession requires a non-empty path');
    }

    this.id = id;
    this.path = path;
    this.baudRate = baudRate;
    this.kind = kind;
    this.lines = [];
    this.#fixedTransport = transport ?? null;
    this.#transportFactory = transportFactory ?? null;
  }

  getInfo() {
    return {
      id: this.id,
      path: this.path,
      baudRate: this.baudRate,
    };
  }

  getState() {
    return this.#state;
  }

  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('subscribe requires a function');
    this.#listeners.add(listener);
    listener(this.#snapshotFrame());
    return () => {
      this.#listeners.delete(listener);
    };
  }

  async open() {
    if (this.#state === 'connecting' || this.#state === 'connected') {
      throw new SerialSessionError('session/already-open', `Session ${this.id} is already open`);
    }

    this.#setState('connecting');

    let transport = this.#transport;
    if (transport === null) {
      transport = this.#fixedTransport;
    }
    if (transport === null && this.#transportFactory !== null) {
      transport = this.#transportFactory({
        id: this.id,
        path: this.path,
        baudRate: this.baudRate,
        kind: this.kind,
      });
    }
    if (transport === null || typeof transport.open !== 'function') {
      const error = new SerialSessionError(OPEN_FAILED, 'No serial transport is available');
      this.#setState('error', error.message);
      throw error;
    }

    this.#transport = transport;
    this.#attachTransport(transport);

    try {
      await transport.open();
      if (typeof transport.setSignals === 'function') {
        await transport.setSignals({ dtr: false, rts: false });
      }
      this.#setState('connected');
      return this;
    } catch (error) {
      this.#detachTransport();
      this.#transport = null;
      try {
        if (typeof transport.close === 'function') await transport.close();
      } catch {
        // Preserve the original open failure.
      }
      const normalized = normalizeError(error, OPEN_FAILED);
      this.#setState('error', normalized.message);
      throw normalized;
    }
  }

  async close() {
    if (this.#state === 'disconnected' && this.#transport === null) return;

    this.#flush();
    const transport = this.#transport;
    this.#transport = null;
    this.#detachTransport();

    if (transport !== null && typeof transport.close === 'function') {
      try {
        await transport.close();
      } catch (error) {
        const normalized = normalizeError(error, CLOSE_FAILED);
        this.#setState('error', normalized.message);
        throw normalized;
      }
    }

    this.#setState('disconnected');
  }

  #attachTransport(transport) {
    if (typeof transport.onData === 'function') {
      this.#transportUnsubscribers.push(transport.onData((chunk) => this.#handleData(chunk)));
    }
    if (typeof transport.onError === 'function') {
      this.#transportUnsubscribers.push(transport.onError((error) => this.#handleError(error)));
    }
    if (typeof transport.onClose === 'function') {
      this.#transportUnsubscribers.push(transport.onClose(() => this.#handleClose()));
    }
  }

  #detachTransport() {
    for (const unsubscribe of this.#transportUnsubscribers.splice(0)) {
      try {
        unsubscribe?.();
      } catch {
        // Cleanup must not mask the session error.
      }
    }
  }

  #handleData(chunk) {
    const lines = this.#assembler.push(chunk, Date.now());
    if (lines.length > 0) this.#appendLines(lines);
  }

  #handleError(error) {
    const normalized = normalizeError(error, STREAM_FAILED);
    this.#setState('error', normalized.message);
  }

  #handleClose() {
    if (this.#state === 'disconnected' || this.#state === 'error') return;
    this.#flush();
    this.#setState('disconnected');
  }

  #flush() {
    const lines = this.#assembler.flush(Date.now());
    if (lines.length > 0) this.#appendLines(lines);
  }

  #appendLines(lines) {
    this.lines.push(...lines);
    this.#emit({ type: 'data', lines });
  }

  #snapshotFrame() {
    return {
      type: 'snapshot',
      session: {
        id: this.id,
        path: this.path,
        baudRate: this.baudRate,
      },
      lines: this.lines.map((line) => ({ text: line.text, hostTime: line.hostTime })),
    };
  }

  #setState(state, message) {
    if (this.#state === state && message === undefined) return;
    this.#state = state;
    const frame = { type: 'state', state };
    if (message !== undefined) frame.message = message;
    this.#emit(frame);
  }

  #emit(frame) {
    for (const listener of [...this.#listeners]) {
      try {
        listener(frame);
      } catch {
        // One bad subscriber must not stop the serial reader or other subscribers.
      }
    }
  }
}

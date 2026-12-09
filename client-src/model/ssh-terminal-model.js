import { normalizeError, errorFromThrow } from '../lib/errors.js';
import { errorMessage } from '../lib/settings-helpers.js';
import {
  normalizeTerminalInputState, normalizeTerminalInputEvent, normalizeTerminalStats,
} from '../lib/model-normalizers.js';
import {
  SSH_TERMINAL_DEFAULT_COLS, SSH_TERMINAL_DEFAULT_ROWS,
  SSH_TERMINAL_RECONNECT_DELAY_MS, SSH_TERMINAL_RECONNECT_MAX_ATTEMPTS,
} from '../lib/model-constants.js';

export class SshTerminalModel {
  #sessionId;
  #openSocket;
  #sendInput;
  #resize;
  #socket = null;
  #adapter = null;
  #unsubscribeData = null;
  #unsubscribeResize = null;
  #listeners = new Set();
  #pendingBytes = [];
  #flushHandle = null;
  #disposed = false;
  #lastInput = '';
  #lastScreenSnapshot = null;
  #snapshot;
  #reconnectTimer = null;
  #reconnectAttempts = 0;
  #exitReceived = false;
  #reconnectDelayMs;
  #reconnectMaxAttempts;
  #onInputEvent = null;
  #onHumanInput = null;

  constructor({
    sessionId,
    openSocket,
    sendInput,
    resize,
    cols,
    rows,
    input = null,
    reconnectDelayMs = SSH_TERMINAL_RECONNECT_DELAY_MS,
    reconnectMaxAttempts = SSH_TERMINAL_RECONNECT_MAX_ATTEMPTS,
  } = {}) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      throw new TypeError('SshTerminalModel requires a non-empty sessionId');
    }
    if (typeof openSocket !== 'function') {
      throw new TypeError('SshTerminalModel requires an openSocket function');
    }
    this.#sessionId = sessionId;
    this.#openSocket = openSocket;
    this.#sendInput = typeof sendInput === 'function' ? sendInput : () => Promise.resolve(null);
    this.#resize = typeof resize === 'function' ? resize : () => Promise.resolve(null);
    this.#reconnectDelayMs = Number.isFinite(reconnectDelayMs) && reconnectDelayMs >= 0
      ? reconnectDelayMs
      : SSH_TERMINAL_RECONNECT_DELAY_MS;
    this.#reconnectMaxAttempts = Number.isInteger(reconnectMaxAttempts) && reconnectMaxAttempts > 0
      ? reconnectMaxAttempts
      : SSH_TERMINAL_RECONNECT_MAX_ATTEMPTS;
    this.#snapshot = Object.freeze({
      status: 'loading',
      connected: false,
      error: null,
      cols: Number.isInteger(cols) && cols > 0 ? cols : SSH_TERMINAL_DEFAULT_COLS,
      rows: Number.isInteger(rows) && rows > 0 ? rows : SSH_TERMINAL_DEFAULT_ROWS,
      title: '',
      exitCode: null,
      input: normalizeTerminalInputState(input),
      inputEvents: Object.freeze([]),
      blocked: Object.freeze([]),
      stats: null,
    });
  }

  getSnapshot = () => this.#snapshot;

  subscribe = (listener) => {
    if (this.#disposed || typeof listener !== 'function') return () => {};
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  get lastInput() {
    return this.#lastInput;
  }

  /** Last ANSI screen snapshot applied to the xterm adapter, if any. */
  get lastScreenSnapshot() {
    return this.#lastScreenSnapshot;
  }

  /** Observe agent input events synchronously, before echoed bytes arrive. */
  setInputEventHandler(handler) {
    this.#onInputEvent = typeof handler === 'function' ? handler : null;
    return this;
  }

  /** Observe locally typed human input before it is sent to the Host. */
  setHumanInputHandler(handler) {
    this.#onHumanInput = typeof handler === 'function' ? handler : null;
    return this;
  }

  /** Attach an xterm-compatible adapter and open the terminal stream. */
  attach(adapter) {
    if (this.#disposed) return this;
    if (adapter === null || typeof adapter !== 'object' || typeof adapter.onData !== 'function') {
      throw new TypeError('SshTerminalModel.attach requires an adapter with onData');
    }
    this.#adapter = adapter;
    this.#unsubscribeData = adapter.onData((data) => {
      try {
        this.#onHumanInput?.(data);
      } catch {
        // Human attribution is a visual aid; never break raw input.
      }
      void this.send(data);
    });
    if (typeof adapter.onResize === 'function') {
      this.#unsubscribeResize = adapter.onResize(({ cols, rows } = {}) => {
        void this.resize(cols, rows);
      });
    }
    this.#openConnection();
    return this;
  }

  #openConnection() {
    let socket;
    try {
      socket = this.#openSocket();
    } catch (error) {
      this.fail('ssh/terminal-stream-open-failed', errorMessage(error));
      return;
    }
    if (!socket
      || typeof socket.addEventListener !== 'function'
      || typeof socket.close !== 'function') {
      this.fail('ssh/terminal-stream-invalid', 'terminal stream is unavailable');
      return;
    }
    this.#socket = socket;
    try {
      socket.binaryType = 'arraybuffer';
    } catch {
      // Some hosts expose a read-only binaryType; ArrayBuffer handling
      // below also accepts typed arrays and Blobs.
    }
    socket.addEventListener('open', () => {
      if (this.#disposed || this.#socket !== socket) return;
      this.#reconnectAttempts = 0;
      this.#update({ status: 'connected', connected: true, error: null });
    });
    socket.addEventListener('message', (event) => {
      if (this.#disposed || this.#socket !== socket) return;
      this.handleSocketMessage(event !== null && typeof event === 'object' ? event.data : event);
    });
    socket.addEventListener('error', () => {
      if (this.#disposed || this.#socket !== socket) return;
      this.#update({
        status: 'error',
        error: { code: 'ssh/terminal-stream-error', message: 'terminal stream error' },
      });
    });
    socket.addEventListener('close', (event) => {
      if (this.#disposed || this.#socket !== socket) return;
      this.#socket = null;
      if (this.#exitReceived) {
        // The SSH process is gone; there is nothing to reattach to. Keep
        // the final screen visible and the explicit terminal state.
        this.#update({
          status: this.#snapshot.status === 'error' ? 'error' : 'disconnected',
          connected: false,
        });
        return;
      }
      this.#update({ status: 'disconnected', connected: false });
      if (event !== null && typeof event === 'object' && event.code === 1008) return;
      this.#scheduleReconnect();
    });
  }

  #scheduleReconnect() {
    if (this.#disposed || this.#exitReceived || this.#reconnectTimer !== null) return;
    if (this.#reconnectAttempts >= this.#reconnectMaxAttempts) return;
    this.#reconnectAttempts += 1;
    const timer = setTimeout(() => {
      if (this.#reconnectTimer !== timer) return;
      this.#reconnectTimer = null;
      if (this.#disposed || this.#exitReceived || this.#socket !== null) return;
      this.#openConnection();
    }, this.#reconnectDelayMs);
    timer.unref?.();
    this.#reconnectTimer = timer;
  }

  #cancelReconnect() {
    if (this.#reconnectTimer === null) return;
    clearTimeout(this.#reconnectTimer);
    this.#reconnectTimer = null;
  }

  /** Handle one WebSocket payload: JSON control frame or raw binary bytes. */
  handleSocketMessage(data) {
    if (this.#disposed) return;
    if (typeof data === 'string') {
      let frame;
      try {
        frame = JSON.parse(data);
      } catch {
        return;
      }
      if (frame === null || typeof frame !== 'object') return;
      if (frame.type === 'ready') {
        this.#exitReceived = false;
        this.#reconnectAttempts = 0;
        this.#cancelReconnect();
        const session = frame.session !== null && typeof frame.session === 'object' ? frame.session : {};
        // A retained session can be reattached after its SSH process
        // exited. `ready` must reflect that terminal state instead of
        // pretending a dead shell is connected; the screen frame still
        // restores the final view for inspection.
        const sessionState = typeof session.state === 'string' ? session.state : null;
        if (sessionState === 'error' || sessionState === 'disconnected') this.#exitReceived = true;
        const failed = sessionState === 'error';
        const disconnected = sessionState === 'disconnected';
        const sessionError = failed
          ? normalizeError(session.error, 'ssh/terminal-failed')
          : null;
        this.#update({
          status: failed ? 'error' : disconnected ? 'disconnected' : 'connected',
          connected: !failed && !disconnected,
          error: sessionError,
          cols: Number.isInteger(frame.cols) ? frame.cols : this.#snapshot.cols,
          rows: Number.isInteger(frame.rows) ? frame.rows : this.#snapshot.rows,
          title: typeof session.title === 'string' ? session.title : this.#snapshot.title,
          input: normalizeTerminalInputState(session.input) ?? this.#snapshot.input,
          blocked: Array.isArray(frame.blocked)
            ? Object.freeze(frame.blocked.filter((notice) => notice !== null && typeof notice === 'object').slice(-20))
            : this.#snapshot.blocked,
          stats: normalizeTerminalStats(frame.stats) ?? normalizeTerminalStats(session.stats) ?? this.#snapshot.stats,
        });
        // A Host with an idle screen can fold the snapshot into `ready`;
        // otherwise a separate `screen` frame follows before live bytes.
        if (typeof frame.snapshot === 'string') {
          this.#applyScreenSnapshot({ ...frame, session });
        }
        return;
      }
      if (frame.type === 'screen' || frame.type === 'screen-snapshot') {
        this.#applyScreenSnapshot(frame);
        this.#update({
          cols: Number.isInteger(frame.cols) ? frame.cols : this.#snapshot.cols,
          rows: Number.isInteger(frame.rows) ? frame.rows : this.#snapshot.rows,
          title: typeof frame.title === 'string' ? frame.title : this.#snapshot.title,
        });
        return;
      }
      if (frame.type === 'input-state') {
        this.#update({ input: normalizeTerminalInputState(frame) });
        return;
      }
      if (frame.type === 'input-event') {
        const event = normalizeTerminalInputEvent(frame);
        if (event !== null) {
          try {
            this.#onInputEvent?.(event);
          } catch {
            // Attribution is a visual aid; never break the stream.
          }
          const events = [...(this.#snapshot.inputEvents ?? []), event].slice(-8);
          const blocked = event.kind === 'blocked'
            ? Object.freeze([...(this.#snapshot.blocked ?? []), { text: event.text, rule: null, at: event.at }].slice(-20))
            : this.#snapshot.blocked;
          this.#update({ inputEvents: Object.freeze(events), blocked });
        }
        return;
      }
      if (frame.type === 'stats') {
        this.#update({
          stats: normalizeTerminalStats(frame.stats, frame.connection ?? frame) ?? this.#snapshot.stats,
        });
        return;
      }
      if (frame.type === 'resize') {
        this.#update({
          cols: Number.isInteger(frame.cols) ? frame.cols : this.#snapshot.cols,
          rows: Number.isInteger(frame.rows) ? frame.rows : this.#snapshot.rows,
        });
        return;
      }
      if (frame.type === 'exit') {
        this.#exitReceived = true;
        this.#cancelReconnect();
        // A shell exit is a normal end of the terminal session. Windows OpenSSH
        // reports 127 for a bare `exit`, so 0 and 127 are both treated as a
        // clean close; other codes and explicit transport messages stay errors.
        const code = Number.isInteger(frame.code) ? frame.code : null;
        const failed = (typeof frame.message === 'string' && frame.message !== '')
          || (code !== null && code !== 0 && code !== 127);
        this.#update({
          status: failed ? 'error' : 'disconnected',
          connected: false,
          exitCode: Number.isInteger(frame.code) ? frame.code : null,
          ...failed
            ? { error: { code: 'ssh/terminal-exit', message: typeof frame.message === 'string' ? frame.message : 'terminal exited' } }
            : {},
        });
        return;
      }
      if (frame.type === 'state') {
        if (frame.state === 'connected') this.#update({ status: 'connected', connected: true, error: null });
        else if (frame.state === 'disconnected') this.#update({ status: 'disconnected', connected: false });
        else if (frame.state === 'error') {
          this.#update({
            status: 'error',
            connected: false,
            error: {
              code: typeof frame.code === 'string' ? frame.code : 'ssh/terminal-failed',
              message: typeof frame.message === 'string' ? frame.message : 'terminal failed',
            },
          });
        }
      }
      return;
    }
    if (data instanceof ArrayBuffer) {
      this.#writeRaw(new Uint8Array(data));
      return;
    }
    if (ArrayBuffer.isView(data)) {
      this.#writeRaw(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      return;
    }
    if (data !== null && typeof data === 'object' && typeof data.arrayBuffer === 'function') {
      void data.arrayBuffer().then((buffer) => {
        if (!this.#disposed) this.#writeRaw(new Uint8Array(buffer));
      });
    }
  }

  /**
   * Rebuild the local xterm screen from a Host screen snapshot.
   *
   * The adapter is reset (or cleared) first so bytes from the legacy raw
   * replay that may have arrived earlier cannot survive as duplicate
   * history. Resizing before the write keeps wrapped rows and the cursor
   * identical to the Host screen, then the serialized ANSI text restores
   * content, styles, scrollback and the cursor position.
   */
  #applyScreenSnapshot(frame) {
    const snapshot = frame !== null && typeof frame === 'object' && typeof frame.snapshot === 'string'
      ? frame.snapshot
      : null;
    const adapter = this.#adapter;
    if (snapshot === null || adapter === null) return false;
    let cleared = false;
    try {
      if (typeof adapter.reset === 'function') {
        adapter.reset();
        cleared = true;
      } else if (typeof adapter.clear === 'function') {
        adapter.clear();
        cleared = true;
      }
    } catch {
      cleared = false;
    }
    if (!cleared && typeof adapter.write === 'function') {
      try {
        adapter.write('\x1b[2J\x1b[H');
      } catch {
        // Fall through to the snapshot write; xterm may already be gone.
      }
    }
    if (Number.isInteger(frame.cols) && frame.cols > 0
      && Number.isInteger(frame.rows) && frame.rows > 0
      && typeof adapter.resize === 'function') {
      try {
        adapter.resize(frame.cols, frame.rows);
      } catch {
        // A failed resize must not prevent restoring the screen text.
      }
    }
    if (typeof adapter.write === 'function') {
      try {
        adapter.write(snapshot);
      } catch {
        return false;
      }
    }
    this.#lastScreenSnapshot = snapshot;
    return true;
  }

  #writeRaw(bytes) {
    if (this.#adapter === null || typeof this.#adapter.write !== 'function' || bytes.length === 0) return;
    if (typeof requestAnimationFrame !== 'function') {
      this.#adapter.write(bytes);
      return;
    }
    this.#pendingBytes.push(bytes);
    if (this.#flushHandle !== null) return;
    this.#flushHandle = requestAnimationFrame(() => {
      this.#flushHandle = null;
      this.#flushPendingBytes();
    });
  }

  #flushPendingBytes() {
    if (this.#pendingBytes.length === 0) return;
    let total = 0;
    for (const chunk of this.#pendingBytes) total += chunk.length;
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of this.#pendingBytes) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    this.#pendingBytes = [];
    try {
      this.#adapter?.write?.(merged);
    } catch {
      // A disposed xterm must not break the stream reader.
    }
  }

  /** Send raw input text; no local echo, marker, or key filtering. */
  send(data) {
    if (this.#disposed) return Promise.resolve(null);
    if (typeof data !== 'string' || data.length === 0) return Promise.resolve(null);
    this.#lastInput = data;
    let request;
    try {
      request = this.#sendInput({
        sessionId: this.#sessionId,
        data,
        encoding: 'utf8',
      });
    } catch (error) {
      request = Promise.reject(error);
    }
    return Promise.resolve(request).then((result) => {
      if (this.#disposed) return result;
      if (result !== null && typeof result === 'object' && result.ok === false) {
        this.#update({
          error: normalizeError(result.error, 'ssh/terminal-input-failed'),
        });
      }
      return result;
    }, (error) => {
      if (!this.#disposed) {
        this.#update({ error: normalizeError(errorFromThrow(error), 'ssh/terminal-input-failed') });
      }
      return null;
    });
  }

  /** Ask the Host to resize the remote terminal. */
  resize(cols, rows) {
    if (this.#disposed || !Number.isInteger(cols) || !Number.isInteger(rows)) return Promise.resolve(null);
    this.#update({ cols, rows });
    let request;
    try {
      request = this.#resize(cols, rows);
    } catch (error) {
      request = Promise.reject(error);
    }
    return Promise.resolve(request).then(
      (result) => result,
      () => null, // A transient resize failure must not surface as an unhandled rejection.
    );
  }

  fail(code, message) {
    if (this.#disposed) return;
    this.#update({
      status: 'error',
      connected: false,
      error: normalizeError({ code, message }, 'ssh/terminal-load-failed'),
    });
  }

  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelReconnect();
    try {
      this.#unsubscribeData?.();
    } catch {
      // Adapter cleanup is best effort.
    }
    try {
      this.#unsubscribeResize?.();
    } catch {
      // Adapter cleanup is best effort.
    }
    this.#unsubscribeData = null;
    this.#unsubscribeResize = null;
    if (this.#flushHandle !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.#flushHandle);
    }
    this.#flushHandle = null;
    this.#pendingBytes = [];
    const socket = this.#socket;
    this.#socket = null;
    try {
      socket?.close?.();
    } catch {
      // A socket that already closed ignores close().
    }
    this.#adapter = null;
    this.#listeners.clear();
  }

  #update(patch) {
    if (this.#disposed) return;
    const next = { ...this.#snapshot, ...patch };
    this.#snapshot = Object.freeze(next);
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch {
        // One listener must not break the terminal stream reader.
      }
    }
  }
}

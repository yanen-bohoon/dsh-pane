import headless from '@xterm/headless';
import { SerializeAddon } from '@xterm/addon-serialize';
import {
  boundTerminalLines,
  sanitizeTerminalText,
  sanitizeTerminalTitle,
  DEFAULT_MAX_ROWS,
  DEFAULT_MAX_CHARS,
} from './terminal-text.js';

const { Terminal } = headless;

/**
 * Headless terminal screen mirror for one SSH PTY.
 *
 * This is a deep, SSH-agnostic module: it accepts the same raw bytes the remote
 * PTY produced and exposes a stable, bounded snapshot for AI readers. xterm.js
 * (human view) and this module consume the same byte stream from the same
 * `SshTerminalSession`; there is no second SSH connection or hidden terminal.
 *
 * `write()` is asynchronous inside xterm's parser, so `snapshot()` waits for
 * queued writes to be parsed before reading the buffer. `snapshotSync()` is
 * available for callers that already know the queue is idle (for example the
 * session's synchronous metadata getters).
 */

const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 30;
const DEFAULT_SCROLLBACK = 1000;
const MIN_DIMENSION = 1;
const MAX_DIMENSION = 1000;

/** Error with a stable headless-screen error code. */
export class TerminalScreenError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'TerminalScreenError';
    this.code = code;
    this.details = details;
  }
}

function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message;
  return String(error);
}

function normalizeBytes(data) {
  if (Buffer.isBuffer(data)) return data;
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  if (data instanceof Uint8Array) return Buffer.from(data);
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  if (data !== null && typeof data === 'object' && data.type === 'Buffer' && Array.isArray(data.data)) {
    return Buffer.from(data.data);
  }
  throw new TypeError('TerminalScreen.write requires a string, Buffer, or Uint8Array');
}

function normalizeDimension(value, name) {
  if (!Number.isInteger(value) || value < MIN_DIMENSION || value > MAX_DIMENSION) {
    throw new TerminalScreenError(
      'terminal/screen-validation-failed',
      `${name} must be an integer between ${MIN_DIMENSION} and ${MAX_DIMENSION}`,
    );
  }
  return value;
}

export class TerminalScreen {
  #terminal;
  #title = '';
  #titleSubscription = null;
  #serializeAddon = null;
  #serializeError = null;
  #pendingWrites = 0;
  #idleWaiters = [];
  #disposed = false;
  #maxSnapshotRows;
  #maxSnapshotChars;

  /**
   * @param {{
   *   cols?: number,
   *   rows?: number,
   *   scrollback?: number,
   *   maxSnapshotRows?: number,
   *   maxSnapshotChars?: number,
   *   terminalFactory?: (options: object) => object,
   *   serializeAddonFactory?: () => { serialize: (options?: object) => string, dispose?: () => void },
   * }} [options]
   */
  constructor({
    cols = DEFAULT_COLS,
    rows = DEFAULT_ROWS,
    scrollback = DEFAULT_SCROLLBACK,
    maxSnapshotRows = undefined,
    maxSnapshotChars = undefined,
    maxRows = undefined,
    maxChars = undefined,
    terminalFactory,
    serializeAddonFactory,
  } = {}) {
    this.cols = normalizeDimension(cols, 'cols');
    this.rows = normalizeDimension(rows, 'rows');
    if (scrollback !== undefined && (!Number.isInteger(scrollback) || scrollback < 0)) {
      throw new TerminalScreenError('terminal/screen-validation-failed', 'scrollback must be a non-negative integer');
    }
    const rowLimit = maxSnapshotRows ?? maxRows;
    const charLimit = maxSnapshotChars ?? maxChars;
    this.#maxSnapshotRows = Number.isInteger(rowLimit) && rowLimit > 0
      ? rowLimit
      : DEFAULT_MAX_ROWS;
    this.#maxSnapshotChars = Number.isInteger(charLimit) && charLimit > 0
      ? charLimit
      : DEFAULT_MAX_CHARS;

    const createTerminal = typeof terminalFactory === 'function'
      ? terminalFactory
      : (options) => new Terminal(options);
    this.#terminal = createTerminal({
      cols: this.cols,
      rows: this.rows,
      scrollback,
      allowProposedApi: true,
      convertEol: false,
    });
    if (this.#terminal === null || typeof this.#terminal !== 'object'
      || typeof this.#terminal.write !== 'function'
      || typeof this.#terminal.dispose !== 'function') {
      throw new TypeError('TerminalScreen terminalFactory must return an xterm-compatible Terminal');
    }
    if (typeof this.#terminal.onTitleChange === 'function') {
      this.#titleSubscription = this.#terminal.onTitleChange((title) => {
        this.#title = typeof title === 'string' ? title : String(title ?? '');
      });
    }
    try {
      const createSerializer = typeof serializeAddonFactory === 'function'
        ? serializeAddonFactory
        : () => new SerializeAddon();
      const addon = createSerializer();
      if (addon !== null && typeof addon === 'object' && typeof addon.serialize === 'function') {
        if (typeof this.#terminal.loadAddon === 'function') {
          this.#terminal.loadAddon(addon);
        } else if (typeof addon.activate === 'function') {
          addon.activate(this.#terminal);
        }
        this.#serializeAddon = addon;
      }
    } catch (error) {
      // The screen remains usable for AI snapshots even when the optional
      // serializer cannot be loaded; only reconnect serialization is lost.
      this.#serializeError = error;
    }
  }

  /** Feed raw PTY bytes into the screen. Writes are serialized by xterm. */
  write(data) {
    if (this.#disposed) {
      throw new TerminalScreenError('terminal/screen-disposed', 'Terminal screen has been disposed');
    }
    const buffer = normalizeBytes(data);
    if (buffer.length === 0) return;
    this.#pendingWrites += 1;
    try {
      this.#terminal.write(buffer, () => this.#settleWrite());
    } catch (error) {
      this.#pendingWrites -= 1;
      this.#resolveIdleWaiters();
      throw new TerminalScreenError(
        'terminal/screen-write-failed',
        `Cannot write to terminal screen: ${errorMessage(error)}`,
      );
    }
  }

  /** Wait until every write queued before this call has been parsed. */
  async flush() {
    if (this.#disposed) {
      throw new TerminalScreenError('terminal/screen-disposed', 'Terminal screen has been disposed');
    }
    if (this.#pendingWrites === 0) return;
    await new Promise((resolve) => {
      this.#idleWaiters.push(resolve);
    });
  }

  /**
   * Read a bounded snapshot of the current visible screen.
   *
   * @param {{maxRows?: number, maxChars?: number}} [options]
   * @returns {Promise<{
   *   cols: number,
   *   rows: number,
   *   cursor: {x: number, y: number},
   *   altScreen: boolean,
   *   title: string,
   *   lines: string[],
   *   lineCount: number,
   *   totalLines: number,
   *   truncatedRows: number,
   *   truncatedChars: boolean,
   *   truncated: boolean,
   * }>}
   */
  async snapshot(options = {}) {
    await this.flush();
    return this.snapshotSync(options);
  }

  /** Alias for callers that read a snapshot through a `get*` API. */
  async getSnapshot(options = {}) {
    return this.snapshot(options);
  }

  /** Synchronous snapshot for callers that already drained `flush()`. */
  snapshotSync(options = {}) {
    if (this.#disposed) {
      throw new TerminalScreenError('terminal/screen-disposed', 'Terminal screen has been disposed');
    }
    const info = this.getInfo();
    const buffer = this.#terminal.buffer.active;
    const viewportStart = Math.max(0, Math.min(
      Number.isInteger(buffer.viewportY) ? buffer.viewportY : 0,
      Math.max(0, buffer.length - 1),
    ));
    const visible = [];
    for (let y = viewportStart; y < viewportStart + info.rows; y += 1) {
      const line = typeof buffer.getLine === 'function' ? buffer.getLine(y) : undefined;
      visible.push(line === undefined ? '' : sanitizeTerminalText(line.translateToString(true)));
    }
    while (visible.length > 0 && visible[visible.length - 1] === '') visible.pop();

    const bounded = boundTerminalLines(visible, {
      maxRows: options.maxRows ?? this.#maxSnapshotRows,
      maxChars: options.maxChars ?? this.#maxSnapshotChars,
    });
    return {
      ...info,
      lines: bounded.lines,
      lineCount: bounded.lines.length,
      totalLines: bounded.totalLines,
      truncatedRows: bounded.truncatedRows,
      truncatedChars: bounded.truncatedChars,
      truncated: bounded.truncated,
    };
  }

  /** True when every write queued so far has been parsed into the grid. */
  isIdle() {
    return !this.#disposed && this.#pendingWrites === 0;
  }

  /**
   * Serialize the terminal into ANSI text that can be written into a fresh
   * xterm.js terminal to restore the screen, scrollback, styles and cursor.
   *
   * This is the reconnect payload used by `SshTerminalSession`: the receiving
   * terminal is reset and then fed this string before any live PTY bytes. The
   * serialization is derived from the same headless mirror as AI snapshots, so
   * a refreshed human view and the AI view describe the same terminal state.
   *
   * @param {{scrollback?: number}} [options] rows of scrollback to include;
   *   omitted means the whole bounded xterm scrollback.
   * @returns {Promise<string>}
   */
  async serialize(options = {}) {
    await this.flush();
    return this.serializeSync(options);
  }

  /** Synchronous serialize for callers that already drained `flush()`. */
  serializeSync(options = {}) {
    if (this.#disposed) {
      throw new TerminalScreenError('terminal/screen-disposed', 'Terminal screen has been disposed');
    }
    if (this.#serializeAddon === null) {
      throw new TerminalScreenError(
        'terminal/screen-serialize-unavailable',
        this.#serializeError === null
          ? 'Terminal screen serializer is unavailable'
          : `Terminal screen serializer is unavailable: ${errorMessage(this.#serializeError)}`,
      );
    }
    const serializeOptions = {};
    if (options !== null && typeof options === 'object' && options.scrollback !== undefined) {
      if (!Number.isInteger(options.scrollback) || options.scrollback < 0) {
        throw new TerminalScreenError(
          'terminal/screen-validation-failed',
          'scrollback must be a non-negative integer',
        );
      }
      serializeOptions.scrollback = options.scrollback;
    }
    try {
      return this.#serializeAddon.serialize(serializeOptions);
    } catch (error) {
      throw new TerminalScreenError(
        'terminal/screen-serialize-failed',
        `Cannot serialize terminal screen: ${errorMessage(error)}`,
      );
    }
  }

  /** Synchronous, unbounded metadata for session info and ready frames. */
  getInfo() {
    if (this.#disposed) {
      throw new TerminalScreenError('terminal/screen-disposed', 'Terminal screen has been disposed');
    }
    const buffer = this.#terminal.buffer.active;
    return {
      cols: this.#terminal.cols,
      rows: this.#terminal.rows,
      cursor: {
        x: Number.isInteger(buffer.cursorX) ? buffer.cursorX : 0,
        y: Number.isInteger(buffer.cursorY) ? buffer.cursorY : 0,
      },
      altScreen: buffer.type === 'alternate',
      title: sanitizeTerminalTitle(this.#title),
    };
  }

  /** Resize the screen grid. The caller also resizes the remote PTY. */
  resize(cols, rows) {
    if (this.#disposed) {
      throw new TerminalScreenError('terminal/screen-disposed', 'Terminal screen has been disposed');
    }
    const nextCols = normalizeDimension(cols, 'cols');
    const nextRows = normalizeDimension(rows, 'rows');
    if (nextCols === this.#terminal.cols && nextRows === this.#terminal.rows) return;
    this.#terminal.resize(nextCols, nextRows);
  }

  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#pendingWrites = 0;
    this.#resolveIdleWaiters();
    try {
      this.#titleSubscription?.dispose?.();
    } catch {
      // A disposed event emitter is already clean.
    }
    this.#titleSubscription = null;
    try {
      this.#serializeAddon?.dispose?.();
    } catch {
      // Serializer cleanup is best effort.
    }
    this.#serializeAddon = null;
    this.#terminal.dispose();
  }

  #settleWrite() {
    if (this.#pendingWrites > 0) this.#pendingWrites -= 1;
    if (this.#pendingWrites === 0) this.#resolveIdleWaiters();
  }

  #resolveIdleWaiters() {
    if (this.#idleWaiters.length === 0) return;
    const waiters = this.#idleWaiters;
    this.#idleWaiters = [];
    for (const resolve of waiters) resolve();
  }
}

export { DEFAULT_COLS, DEFAULT_ROWS };

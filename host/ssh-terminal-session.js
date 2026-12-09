import { LineAssembler } from './line-assembler.js';
import { LogRingBuffer } from './log-ring-buffer.js';
import { maskControlCharacters, normalizeSshOptions } from './ssh-options.js';
import { TerminalInputArbiter } from './terminal-input-arbiter.js';
import { ShellIntegrationTracker } from './terminal-shell-integration.js';
import { TerminalScreen } from './terminal-screen.js';
import { waitForTerminal } from './terminal-wait.js';

/**
 * One interactive SSH terminal session.
 *
 * The session is a deep module with three independent output taps over one SSH
 * PTY:
 *  - raw bytes for the human xterm.js view (bounded replay ring buffer for
 *    legacy clients and live output);
 *  - a headless terminal screen mirror used for AI snapshots and serialized
 *    ANSI snapshots that restore a refreshed/reconnecting xterm.js view;
 *  - a line transcript for the existing log/AI compatibility path.
 *
 * All three taps read exactly the same remote output: the human view and the
 * AI snapshot never involve a second SSH connection. It owns no RPC,
 * WebSocket, or DOM concepts. `SerialLogService` composes it with the
 * session registry; `host/ssh-terminal-stream.js` bridges raw output to a
 * binary WebSocket.
 *
 * Raw input is never decorated with a local `[input]` marker: the remote shell
 * echo is the only representation of typing on screen. Agent input additionally
 * appends a `source: 'agent'` audit event to the transcript before the bytes are
 * sent, so a human can see what the AI typed even when remote echo is disabled.
 * The transcript tap also receives the same remote stdout/stderr bytes as the
 * screen, so a terminal session can still be read by the legacy line-log
 * readers.
 *
 * Input ownership is delegated to `TerminalInputArbiter`: human RPC input wins
 * immediately, agent type/keys/exec operations acquire a serialized lease, and
 * ownership/waiting changes are emitted as `input-state` frames on both the raw
 * terminal stream and the transcript tap. There is no direct PTY write path
 * that bypasses the arbiter.
 */

const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 30;
const DEFAULT_TERM = 'xterm-256color';
const DEFAULT_MAX_LINES = 100000;
const DEFAULT_MAX_TRANSCRIPT_BYTES = 32 * 1024 * 1024;
const DEFAULT_MAX_RAW_BYTES = 1024 * 1024;
const DEFAULT_MAX_RAW_CHUNKS = 4096;
const DEFAULT_RECONNECT_SCROLLBACK = 1000;
const DEFAULT_CLOSE_TIMEOUT_MS = 1000;
const DIMENSION_MIN = 1;
const DIMENSION_MAX = 1000;
const MAX_AGENT_EVENT_CHARS = 240;

/** Error with a stable SSH terminal error code. */
export class SshTerminalError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SshTerminalError';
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
  throw new TypeError('SshTerminalSession.write requires a string, Buffer, or Uint8Array');
}

function normalizeDimension(value, name) {
  if (!Number.isInteger(value) || value < DIMENSION_MIN || value > DIMENSION_MAX) {
    throw new SshTerminalError('ssh/validation-failed', `${name} must be an integer between ${DIMENSION_MIN} and ${DIMENSION_MAX}`);
  }
  return value;
}

function boundAgentEventText(text) {
  const value = typeof text === 'string' ? text : String(text ?? '');
  return value.length <= MAX_AGENT_EVENT_CHARS
    ? value
    : `${value.slice(0, MAX_AGENT_EVENT_CHARS)}…`;
}

function defaultAgentInputText(buffer) {
  // Line endings are transport controls, not part of the submitted command.
  const raw = buffer.toString('utf8').replace(/[\r\n]+$/, '');
  const masked = maskControlCharacters(raw);
  return `[AI] ${boundAgentEventText(masked)}`;
}

/**
 * Bounded raw-byte replay buffer. Old chunks are dropped first so a slow or
 * absent viewer can never grow Host memory without limit.
 *
 * Dropped counters are cumulative for the lifetime of the session so client
 * and AI readers can tell that replay is incomplete. `clear()` releases the
 * retained bytes on close/failure while preserving those counters; `reset()`
 * is the full teardown used by `dispose()`.
 */
class RawRingBuffer {
  #chunks = [];
  #bytes = 0;
  #droppedBytes = 0;
  #droppedChunks = 0;
  #maxBytes;
  #maxChunks;

  constructor({ maxBytes = DEFAULT_MAX_RAW_BYTES, maxChunks = DEFAULT_MAX_RAW_CHUNKS } = {}) {
    if (!Number.isInteger(maxBytes) || maxBytes <= 0) {
      throw new TypeError('RawRingBuffer maxBytes must be a positive integer');
    }
    if (!Number.isInteger(maxChunks) || maxChunks <= 0) {
      throw new TypeError('RawRingBuffer maxChunks must be a positive integer');
    }
    this.#maxBytes = maxBytes;
    this.#maxChunks = maxChunks;
  }

  append(chunk) {
    const copy = Buffer.from(chunk);
    if (copy.length === 0) return;
    this.#chunks.push(copy);
    this.#bytes += copy.length;
    while (this.#chunks.length > this.#maxChunks || this.#bytes > this.#maxBytes) {
      const removed = this.#chunks.shift();
      this.#bytes -= removed.length;
      this.#droppedBytes += removed.length;
      this.#droppedChunks += 1;
    }
  }

  replay() {
    return Buffer.concat(this.#chunks);
  }

  getStats() {
    return {
      bytes: this.#bytes,
      chunks: this.#chunks.length,
      maxBytes: this.#maxBytes,
      maxChunks: this.#maxChunks,
      droppedBytes: this.#droppedBytes,
      droppedChunks: this.#droppedChunks,
    };
  }

  clear() {
    this.#chunks = [];
    this.#bytes = 0;
  }

  reset() {
    this.clear();
    this.#droppedBytes = 0;
    this.#droppedChunks = 0;
  }
}

export class SshTerminalSession {
  #assembler = new LineAssembler({ crMode: 'overwrite' });
  #shellIntegration = new ShellIntegrationTracker();
  #transcriptBuffer;
  #rawBuffer;
  #screen;
  #screenError = null;
  #transcriptListeners = new Set();
  #outputListeners = new Set();
  #inputArbiter;
  #unsubscribeInputState = null;
  #state = 'disconnected';
  #transport = null;
  #transportFactory;
  #openPromise = null;
  #closing = false;
  #manualClose = false;
  #exitEmitted = false;
  #lastError = null;
  #password = null;
  #privateKey = null;
  #hostVerifier = null;
  #profileId = null;
  #totalOutputBytes = 0;
  #totalOutputChunks = 0;
  #totalTranscriptLines = 0;
  #humanInputBuffer = '';
  #agentCommandLine = '';
  #commandGuard = null;
  #blockedNotices = [];
  #inputEvents = [];
  #droppedLiveBytes = 0;
  #droppedLiveFrames = 0;
  #reconnectScrollback;
  #now;
  #closeTimeoutMs;

  constructor({
    id,
    name,
    host,
    user,
    port,
    identityFile,
    password,
    privateKey,
    hostVerifier,
    profileId,
    connectTimeoutMs,
    cols,
    rows,
    term,
    maxLines = DEFAULT_MAX_LINES,
    maxBytes = DEFAULT_MAX_TRANSCRIPT_BYTES,
    maxRawBytes = DEFAULT_MAX_RAW_BYTES,
    maxRawChunks = DEFAULT_MAX_RAW_CHUNKS,
    reconnectScrollback = DEFAULT_RECONNECT_SCROLLBACK,
    maxSnapshotRows = undefined,
    maxSnapshotChars = undefined,
    scrollback = undefined,
    closeTimeoutMs = DEFAULT_CLOSE_TIMEOUT_MS,
    transportFactory,
    transport,
    screenFactory,
    inputArbiter,
    humanIdleMs,
    agentLeaseMs,
    queueTimeoutMs,
    inputQueueMax,
    now,
    commandGuard,
  } = {}) {
    if (typeof id !== 'string' || id.length === 0) {
      throw new TypeError('SshTerminalSession requires a non-empty id');
    }
    const normalized = normalizeSshOptions({
      host,
      user,
      port,
      identityFile,
      password,
      connectTimeoutMs,
      cols,
      rows,
    });
    if (typeof transportFactory !== 'function' && (transport === null || typeof transport !== 'object')) {
      throw new TypeError('SshTerminalSession requires a transportFactory or transport');
    }

    this.id = id;
    this.name = typeof name === 'string' && name.trim() !== '' ? name.trim() : '';
    this.transport = 'ssh';
    this.terminal = true;
    this.host = normalized.host;
    this.user = normalized.user;
    this.port = normalized.port;
    if (normalized.identityFile !== undefined) this.identityFile = normalized.identityFile;
    this.connectTimeoutMs = normalized.connectTimeoutMs;
    this.cols = normalized.cols ?? DEFAULT_COLS;
    this.rows = normalized.rows ?? DEFAULT_ROWS;
    this.term = typeof term === 'string' && term.length > 0 ? term : DEFAULT_TERM;
    this.#reconnectScrollback = Number.isInteger(reconnectScrollback) && reconnectScrollback >= 0
      ? reconnectScrollback
      : DEFAULT_RECONNECT_SCROLLBACK;
    this.label = this.name || `${this.user}@${this.host}`;
    this.#password = normalized.password ?? null;
    if (privateKey !== undefined && privateKey !== null) {
      this.#privateKey = Buffer.isBuffer(privateKey) ? Buffer.from(privateKey) : Buffer.from(String(privateKey), 'utf8');
    }
    if (hostVerifier !== undefined && hostVerifier !== null) {
      if (typeof hostVerifier !== 'function') throw new TypeError('SshTerminalSession hostVerifier must be a function');
      this.#hostVerifier = hostVerifier;
    }
    if (typeof profileId === 'string' && profileId.length > 0) this.#profileId = profileId;
    this.#transportFactory = typeof transportFactory === 'function'
      ? transportFactory
      : () => transport;
    this.#transcriptBuffer = new LogRingBuffer({ maxLines, maxBytes });
    this.#rawBuffer = new RawRingBuffer({ maxBytes: maxRawBytes, maxChunks: maxRawChunks });
    const createScreen = typeof screenFactory === 'function'
      ? screenFactory
      : (options) => new TerminalScreen(options);
    this.#screen = createScreen({
      cols: this.cols,
      rows: this.rows,
      ...scrollback === undefined ? {} : { scrollback },
      ...maxSnapshotRows === undefined ? {} : { maxSnapshotRows },
      ...maxSnapshotChars === undefined ? {} : { maxSnapshotChars },
    });
    if (this.#screen === null || typeof this.#screen !== 'object'
      || typeof this.#screen.write !== 'function'
      || typeof this.#screen.snapshot !== 'function') {
      throw new TypeError('SshTerminalSession screenFactory must return a TerminalScreen-compatible object');
    }
    this.#now = typeof now === 'function' ? now : Date.now;
    this.#commandGuard = commandGuard !== null && typeof commandGuard === 'object'
      && typeof commandGuard.inspect === 'function'
      ? commandGuard
      : null;
    this.#closeTimeoutMs = typeof closeTimeoutMs === 'number'
      && Number.isFinite(closeTimeoutMs)
      && closeTimeoutMs > 0
      ? closeTimeoutMs
      : DEFAULT_CLOSE_TIMEOUT_MS;
    this.#inputArbiter = inputArbiter ?? new TerminalInputArbiter({
      now: this.#now,
      ...humanIdleMs === undefined ? {} : { humanIdleMs },
      ...agentLeaseMs === undefined ? {} : { agentLeaseMs },
      ...queueTimeoutMs === undefined ? {} : { queueTimeoutMs },
      ...inputQueueMax === undefined ? {} : { maxQueue: inputQueueMax },
    });
    if (this.#inputArbiter === null || typeof this.#inputArbiter !== 'object'
      || typeof this.#inputArbiter.getState !== 'function'
      || typeof this.#inputArbiter.subscribe !== 'function'
      || typeof this.#inputArbiter.writeHuman !== 'function'
      || typeof this.#inputArbiter.acquireAgent !== 'function') {
      throw new TypeError('SshTerminalSession inputArbiter must implement the terminal input arbiter contract');
    }
    this.#unsubscribeInputState = this.#inputArbiter.subscribe((frame) => this.#handleInputState(frame));
  }

  getInfo() {
    const info = {
      id: this.id,
      ...this.name === '' ? {} : { name: this.name },
      transport: 'ssh',
      terminal: true,
      host: this.host,
      user: this.user,
      port: this.port,
      label: this.label,
      state: this.#state,
      cols: this.cols,
      rows: this.rows,
      term: this.term,
    };
    const input = this.getInputState();
    info.input = input;
    info.inputOwner = input.owner;
    info.inputWaiting = input.waiting.length;
    const screen = this.getScreenInfo();
    info.altScreen = screen.altScreen === true;
    info.title = typeof screen.title === 'string' ? screen.title : '';
    info.cursor = screen.cursor ?? { x: 0, y: 0 };
    if (typeof this.identityFile === 'string' && this.identityFile.length > 0) {
      info.identityFile = this.identityFile;
    }
    if (this.#profileId !== null) info.profileId = this.#profileId;
    info.stats = this.getStats();
    if (this.#lastError !== null) info.error = { ...this.#lastError };
    return info;
  }

  getState() {
    return this.#state;
  }

  /**
   * Current input ownership state: `owner` (`human` / `agent` / null),
   * active operation, queued agent operations and a revision counter.
   */
  getInputState() {
    return this.#inputArbiter.getState();
  }

  /**
   * Acquire a lease for one multi-step agent operation (for example `exec`).
   * The caller must release the lease in a finally block.
   *
   * @param {{operation?: string, kind?: string, label?: string, queue?: boolean | 'auto', timeoutMs?: number, signal?: AbortSignal | null}} [options]
   * @returns {Promise<import('./terminal-input-arbiter.js').TerminalInputLease>}
   */
  async beginAgentOperation(options = {}) {
    if (this.#state !== 'connected') {
      throw new SshTerminalError('session/not-connected', `SSH terminal session ${this.id} is not connected`);
    }
    return this.#inputArbiter.acquireAgent(options);
  }

  /** Release a lease acquired from `beginAgentOperation`. */
  endAgentOperation(lease, outcome = 'completed') {
    return this.#inputArbiter.release(lease, outcome);
  }

  getStats() {
    const transcript = this.#transcriptBuffer.getStats();
    const raw = this.#rawBuffer.getStats();
    return {
      totalBytes: this.#totalOutputBytes,
      totalChunks: this.#totalOutputChunks,
      totalLines: this.#totalTranscriptLines,
      currentBufferLines: transcript.lines,
      currentBufferBytes: transcript.bytes,
      droppedLines: transcript.droppedLines,
      replayBytes: raw.bytes,
      replayChunks: raw.chunks,
      replayMaxBytes: raw.maxBytes,
      replayMaxChunks: raw.maxChunks,
      droppedReplayBytes: raw.droppedBytes,
      droppedReplayChunks: raw.droppedChunks,
      // Live output skipped for a slow WebSocket consumer. Reported by the
      // terminal stream through `noteOutputDropped()`; the headless screen is
      // unaffected because the PTY stream itself is never paused or dropped.
      droppedLiveBytes: this.#droppedLiveBytes,
      droppedLiveFrames: this.#droppedLiveFrames,
    };
  }

  /**
   * Return the bounded line transcript for a closed-session archive.
   *
   * @param {{limit?: number}} [options]
   * @returns {string[]}
   */
  getTranscriptLines({ limit = 4000 } = {}) {
    const max = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100000) : 4000;
    const lines = this.#transcriptBuffer.snapshot().lines
      .slice(-max)
      .map((line) => (typeof line.text === 'string' ? line.text : ''));
    return lines;
  }

  /**
   * Return input attribution events for archive overlays. Only the actor and
   * command text are exposed; raw bytes and sensitive values stay local.
   *
   * @param {{limit?: number}} [options]
   * @returns {{actor: string, text: string, at: number}[]}
   */
  getInputEvents({ limit = 2000 } = {}) {
    const max = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 10000) : 2000;
    return this.#inputEvents.slice(-max).map(event => ({ ...event }));
  }

  /** Recent blocked commands, replayed to late-attached terminal viewers. */
  getBlockedNotices() {
    return this.#blockedNotices.map(notice => ({
      text: notice.text,
      rule: { ...notice.rule },
      at: notice.at,
    }));
  }

  /**
   * Record raw output that a slow client could not receive. This is a
   * per-session counter: one slow viewer never affects another session's
   * counters or its PTY reader.
   *
   * @param {number} bytes
   * @returns {boolean}
   */
  noteOutputDropped(bytes) {
    const value = typeof bytes === 'number' && Number.isFinite(bytes)
      ? Math.max(0, Math.trunc(bytes))
      : 0;
    if (value <= 0) return false;
    this.#droppedLiveBytes += value;
    this.#droppedLiveFrames += 1;
    return true;
  }

  /**
   * Latest shell-integration state parsed from the raw PTY stream.
   *
   * `supported` becomes true as soon as the remote shell emits an OSC 133/633
   * marker; `phase` is one of `unknown`, `prompt`, `command`, `output`, or
   * `finished`. `lastExitCode` is the exit status from the most recent D mark.
   */
  getShellIntegrationState() {
    return this.#shellIntegration.getState();
  }

  /** Start the SSH connection and remote shell. */
  async open() {
    if (this.#state === 'connecting' || this.#state === 'connected') {
      throw new SshTerminalError('session/already-open', `SSH terminal session ${this.id} is already open`);
    }
    if (this.#openPromise !== null) return this.#openPromise;

    this.#manualClose = false;
    this.#closing = false;
    this.#lastError = null;
    this.#exitEmitted = false;
    this.#shellIntegration.reset();
    this.#setState('connecting');

    const promise = (async () => {
      let transport;
      try {
        transport = this.#transportFactory({
          host: this.host,
          user: this.user,
          port: this.port,
          ...this.identityFile === undefined ? {} : { identityFile: this.identityFile },
          ...this.#password === null ? {} : { password: this.#password },
          ...this.#privateKey === null ? {} : { privateKey: Buffer.from(this.#privateKey) },
          ...this.#hostVerifier === null ? {} : { hostVerifier: this.#hostVerifier },
          ...this.#profileId === null ? {} : { profileId: this.#profileId },
          connectTimeoutMs: this.connectTimeoutMs,
          cols: this.cols,
          rows: this.rows,
          term: this.term,
        });
      } catch (error) {
        const wrapped = new SshTerminalError(
          typeof error?.code === 'string' ? error.code : 'ssh/terminal-open-failed',
          `Cannot create SSH terminal transport: ${errorMessage(error)}`,
        );
        this.#failOpen(wrapped);
        throw wrapped;
      }

      if (transport === null || typeof transport !== 'object'
        || typeof transport.onData !== 'function'
        || typeof transport.onExit !== 'function'
        || typeof transport.open !== 'function') {
        const wrapped = new SshTerminalError(
          'ssh/terminal-open-failed',
          'SSH terminal transport does not implement the PTY contract',
        );
        this.#failOpen(wrapped);
        throw wrapped;
      }

      this.#transport = transport;
      transport.onData((chunk) => this.#handleOutput(chunk));
      transport.onExit((event) => this.#handleExit(event));
      try {
        await transport.open();
      } catch (error) {
        const code = typeof error?.code === 'string' && error.code.startsWith('ssh/')
          ? error.code
          : 'ssh/terminal-open-failed';
        const wrapped = new SshTerminalError(code, errorMessage(error), { cause: error?.name });
        this.#failOpen(wrapped);
        throw wrapped;
      }
      this.#setState('connected');
      return this;
    })();

    this.#openPromise = promise;
    try {
      return await promise;
    } finally {
      if (this.#openPromise === promise) this.#openPromise = null;
    }
  }

  #failOpen(error) {
    this.#lastError = { code: error.code, message: error.message };
    this.#setState('error', error.message, error.code);
    this.#disposeTransport();
    this.#rawBuffer.reset();
    this.#transcriptBuffer.clear();
    this.#inputArbiter.cancelAll?.('open-failed');
    this.#password = null;
    this.#privateKey?.fill(0);
    this.#privateKey = null;
  }

  /** Subscribe to transcript frames (legacy line-log / AI compatibility). */
  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('SshTerminalSession.subscribe requires a function');
    this.#transcriptListeners.add(listener);
    listener(this.#snapshotFrame());
    return () => {
      this.#transcriptListeners.delete(listener);
    };
  }

  /**
   * Subscribe to raw terminal output.
   *
   * Every subscriber receives a `ready` control frame first. A complete
   * `screen` frame (ANSI text produced from the headless mirror) follows so a
   * refreshed or reattached xterm.js view can reset and restore the current
   * screen, cursor, styles and scrollback without replaying historical commands.
   *
   * Backwards compatibility:
   *  - old subscribers that do not pass `{screen: true}` still receive the
   *    bounded raw replay right after `ready`, exactly as before; they simply
   *    ignore the later unknown `screen` frame.
   *  - upgraded subscribers pass `{screen: true}` and receive the screen frame
   *    before any live bytes instead of the raw replay. Output frames that race
   *    with the asynchronous screen serialization are suppressed for this
   *    subscriber because they are already baked into the snapshot.
   */
  subscribeOutput(listener, options = {}) {
    if (typeof listener !== 'function') throw new TypeError('SshTerminalSession.subscribeOutput requires a function');
    const wantsScreen = options === true
      || (options !== null && typeof options === 'object'
        && (options.screen === true || options.snapshot === true));
    let active = true;
    let screenPending = wantsScreen;
    const deliver = (frame) => {
      if (!active) return;
      if (screenPending && frame !== null && typeof frame === 'object'
        && (frame.type === 'output' || frame.type === 'interrupt')) {
        // Bytes emitted while the snapshot is being generated are already part
        // of that snapshot; forwarding them would duplicate terminal content.
        return;
      }
      try {
        listener(frame);
      } catch {
        // One bad terminal subscriber must not stop the SSH reader.
      }
    };

    const ready = {
      type: 'ready',
      session: this.getInfo(),
      cols: this.cols,
      rows: this.rows,
      term: this.term,
      // Bounded-memory evidence for reconnecting clients: replay limits,
      // cumulative replay drops and live drops caused by slow WS consumers.
      stats: this.getStats(),
      blocked: this.getBlockedNotices(),
    };
    this.#outputListeners.add(deliver);
    deliver(ready);
    if (wantsScreen) {
      const syncFrame = this.#trySynchronousScreenFrame();
      if (syncFrame !== null) {
        deliver(syncFrame);
        screenPending = false;
      } else {
        void this.#emitScreenFrame(deliver, () => {
          screenPending = false;
        });
      }
    } else {
      // Compatibility subscribers also get the screen frame; unknown frame
      // types are ignored by old clients and upgraded clients that forgot to
      // request `screen` still recover by resetting before writing it.
      const syncFrame = this.#trySynchronousScreenFrame();
      if (syncFrame !== null) deliver(syncFrame);
      const replay = this.#rawBuffer.replay();
      if (replay.length > 0) deliver({ type: 'output', chunk: replay, replay: true });
      if (syncFrame === null) void this.#emitScreenFrame(deliver, () => {});
    }
    return () => {
      active = false;
      this.#outputListeners.delete(deliver);
    };
  }

  /** Build the serializable screen frame used by reconnect/reattach. */
  #screenFrame(snapshot) {
    const info = this.getScreenInfo();
    return {
      type: 'screen',
      sessionId: this.id,
      snapshot,
      snapshotFormat: 'xterm',
      cols: Number.isInteger(info.cols) ? info.cols : this.cols,
      rows: Number.isInteger(info.rows) ? info.rows : this.rows,
      cursor: info.cursor ?? { x: 0, y: 0 },
      altScreen: info.altScreen === true,
      title: typeof info.title === 'string' ? info.title : '',
      state: this.#state,
    };
  }

  #trySynchronousScreenFrame() {
    const screen = this.#screen;
    if (this.#screenError !== null || typeof screen.serializeSync !== 'function') return null;
    if (typeof screen.isIdle === 'function' && !screen.isIdle()) return null;
    try {
      return this.#screenFrame(screen.serializeSync({ scrollback: this.#reconnectScrollback }));
    } catch {
      return null;
    }
  }

  async #emitScreenFrame(deliver, onDone) {
    let frame;
    try {
      frame = this.#screenFrame(await this.#serializeScreen({ scrollback: this.#reconnectScrollback }));
    } catch (error) {
      const code = typeof error?.code === 'string' && error.code.startsWith('ssh/')
        ? error.code
        : 'ssh/screen-unavailable';
      frame = {
        type: 'screen',
        sessionId: this.id,
        snapshot: '',
        snapshotFormat: 'xterm',
        cols: this.cols,
        rows: this.rows,
        cursor: this.getScreenInfo().cursor ?? { x: 0, y: 0 },
        altScreen: this.getScreenInfo().altScreen === true,
        title: this.getScreenInfo().title ?? '',
        state: this.#state,
        error: { code, message: errorMessage(error) },
      };
    }
    try {
      deliver(frame);
    } finally {
      onDone();
    }
  }

  async #serializeScreen(options = {}) {
    if (this.#screenError !== null) {
      throw new SshTerminalError(
        'ssh/screen-unavailable',
        `SSH terminal screen is unavailable: ${errorMessage(this.#screenError)}`,
      );
    }
    const screen = this.#screen;
    try {
      if (typeof screen.serialize === 'function') return await screen.serialize(options);
      if (typeof screen.serializeSync === 'function') {
        if (typeof screen.flush === 'function') await screen.flush();
        return screen.serializeSync(options);
      }
      // A lightweight screen double may only expose the structured snapshot
      // contract. Reconstruct plain ANSI text so reconnect still works for it.
      if (typeof screen.snapshot === 'function') {
        const snapshot = await screen.snapshot();
        const lines = Array.isArray(snapshot?.lines) ? snapshot.lines : [];
        const cursor = snapshot?.cursor !== null && typeof snapshot?.cursor === 'object' ? snapshot.cursor : null;
        let text = '\x1b[2J\x1b[H';
        text += lines.join('\r\n');
        if (cursor !== null && Number.isInteger(cursor.x) && Number.isInteger(cursor.y)) {
          text += `\x1b[${cursor.y + 1};${cursor.x + 1}H`;
        }
        return text;
      }
    } catch (error) {
      throw new SshTerminalError(
        typeof error?.code === 'string' && error.code.startsWith('ssh/') ? error.code : 'ssh/screen-unavailable',
        `Cannot serialize SSH terminal screen: ${errorMessage(error)}`,
      );
    }
    throw new SshTerminalError('ssh/screen-unavailable', `SSH terminal session ${this.id} has no serializable screen`);
  }

  /**
   * Serialize the current headless screen to ANSI text for reconnecting a
   * client xterm.js view. The returned payload restores visible rows,
   * scrollback, styles and the cursor when written to a reset terminal.
   *
   * @param {{scrollback?: number}} [options]
   * @returns {Promise<{snapshot: string, cols: number, rows: number, cursor: {x: number, y: number}, altScreen: boolean, title: string}>}
   */
  async getSerializedScreen(options = {}) {
    const info = this.getScreenInfo();
    const snapshot = await this.#serializeScreen({
      scrollback: this.#reconnectScrollback,
      ...options,
    });
    return {
      snapshot,
      cols: Number.isInteger(info.cols) ? info.cols : this.cols,
      rows: Number.isInteger(info.rows) ? info.rows : this.rows,
      cursor: info.cursor ?? { x: 0, y: 0 },
      altScreen: info.altScreen === true,
      title: typeof info.title === 'string' ? info.title : '',
    };
  }

  /** Alias that matches the screen-oriented name used by snapshot callers. */
  async serializeScreen(options = {}) {
    return this.getSerializedScreen(options);
  }

  /** Direct ANSI serialization alias for reconnect callers. */
  async serialize(options = {}) {
    const result = await this.getSerializedScreen(options);
    return result.snapshot;
  }

  getSnapshot() {
    return this.#snapshotFrame();
  }

  getRawReplay() {
    return this.#rawBuffer.replay();
  }

  /**
   * Read a bounded snapshot of the current headless terminal screen.
   *
   * This is the AI-facing view of the SAME PTY the human xterm.js terminal is
   * attached to. ANSI/OSC sequences are consumed by the headless terminal, so
   * `lines` contains visible text only.
   *
   * @param {{maxRows?: number, maxChars?: number}} [options]
   * @returns {Promise<object>}
   */
  async getScreenSnapshot(options = {}) {
    if (this.#screenError !== null) {
      throw new SshTerminalError(
        'ssh/screen-unavailable',
        `SSH terminal screen is unavailable: ${errorMessage(this.#screenError)}`,
      );
    }
    try {
      return await this.#screen.snapshot(options);
    } catch (error) {
      if (error instanceof SshTerminalError) throw error;
      throw new SshTerminalError(
        typeof error?.code === 'string' && error.code.startsWith('ssh/') ? error.code : 'ssh/screen-unavailable',
        `Cannot read SSH terminal screen: ${errorMessage(error)}`,
      );
    }
  }

  /** Alias used by callers that name the operation after the session API. */
  async getTerminalSnapshot(options = {}) {
    return this.getScreenSnapshot(options);
  }

  /** Alias for direct terminal-screen callers. */
  async snapshot(options = {}) {
    return this.getScreenSnapshot(options);
  }

  /**
   * Wait for a screen regex, prompt, or output idle on this session.
   * The actual implementation lives in `terminal-wait.js` so it can be tested
   * with a fake PTY independently from the tool schema.
   *
   * @param {object} [options]
   * @returns {Promise<{reason: string, screen: object, elapsedMs: number}>}
   */
  async waitForScreen(options = {}) {
    return waitForTerminal({ session: this, ...options });
  }

  /** Synchronous terminal metadata for ready frames and session listings. */
  getScreenInfo() {
    try {
      return this.#screen.getInfo();
    } catch (error) {
      return {
        cols: this.cols,
        rows: this.rows,
        cursor: { x: 0, y: 0 },
        altScreen: false,
        title: '',
        error: errorMessage(error),
      };
    }
  }

  /**
   * Write raw input bytes to the remote PTY. No local marker line is added to
   * the terminal screen; the remote shell echo is the only on-screen
   * representation of typing.
   *
   * When `source` is `agent`, an auditable transcript event is appended before
   * the bytes are written. The event carries the session id, actor, timestamp
   * and either the command text or the stable key names. Callers can pass
   * `sensitive: true` to replace the text with a redaction marker; the plain
   * secret is still written to the PTY but never to the transcript.
   *
   * All producers pass through one `TerminalInputArbiter`: human bytes mark
   * human activity and immediately win ownership; agent bytes acquire a lease
   * (or use one supplied for a multi-step `exec`) and may receive
   * `terminal/busy` while the human is typing. `control: true` is reserved for
   * urgent agent Ctrl+C-style writes that must be able to cancel the agent's
   * own in-flight operation without waiting behind its lease.
   *
   * @param {string | Buffer | Uint8Array | ArrayBuffer} data
   * @param {{
   *   source?: string,
   *   actor?: string,
   *   kind?: string,
   *   transcriptText?: string,
   *   keys?: string[],
   *   sensitive?: boolean,
   *   operation?: string,
   *   queue?: boolean | 'auto',
   *   lease?: object | null,
   *   control?: boolean,
   *   signal?: AbortSignal | null,
   * }} [options]
   * @returns {Promise<{bytesWritten: number}>}
   */
  async write(data, {
    source = 'human',
    actor = source,
    kind = 'input',
    transcriptText = undefined,
    keys = undefined,
    sensitive = false,
    operation = kind,
    queue = 'auto',
    lease = null,
    control = false,
    signal = null,
  } = {}) {
    if (this.#state !== 'connected') {
      throw new SshTerminalError('session/not-connected', `SSH terminal session ${this.id} is not connected`);
    }
    const transport = this.#transport;
    if (transport === null || typeof transport.write !== 'function') {
      throw new SshTerminalError('session/write-unavailable', `SSH terminal session ${this.id} has no transport`);
    }
    const buffer = normalizeBytes(data);
    if (buffer.length === 0) return { bytesWritten: 0 };

    if (source !== 'agent') {
      this.#agentCommandLine = '';
      return this.#inputArbiter.writeHuman(() => {
        this.#recordHumanInput(buffer);
        this.#emitInputEvent(buffer, { actor: 'human', kind, keys });
        return this.#writeToTransport(buffer, source);
      });
    }

    if (sensitive !== true && control !== true) {
      const decision = this.#inspectAgentInput(buffer, { kind, keys });
      if (decision !== null && decision.action === 'block') {
        try {
          await this.#writeToTransport(Buffer.from([0x03]), source);
        } catch {
          // The line was never sent; failing to clear a half-typed line must
          // not replace the block error.
        }
        this.#recordBlockedInput(decision.command, decision.rule);
        this.#commandGuard.record(decision.rule.id);
        throw new SshTerminalError(
          'terminal/command-blocked',
          `Blocked by ${decision.rule.id}: ${decision.rule.title}`,
          { rule: decision.rule, command: decision.command, hint: 'The human can run this command in the same terminal.' },
        );
      }
    }

    const record = () => {
      this.#recordAgentInput(buffer, { actor, kind, transcriptText, keys, sensitive });
    };

    if (control === true) {
      return this.#inputArbiter.writeControl(async () => {
        record();
        return this.#writeToTransport(buffer, source);
      });
    }

    if (lease !== null && lease !== undefined) {
      if (typeof lease.write !== 'function') {
        throw new SshTerminalError('ssh/validation-failed', 'agent input lease must expose write(fn)');
      }
      return lease.write(async () => {
        record();
        return this.#writeToTransport(buffer, source);
      });
    }

    const acquired = await this.#inputArbiter.acquireAgent({
      operation: typeof operation === 'string' && operation.length > 0 ? operation : kind,
      kind,
      label: typeof transcriptText === 'string' && transcriptText.length > 0
        ? boundAgentEventText(transcriptText)
        : defaultAgentInputText(buffer),
      queue,
      signal,
    });
    try {
      return await acquired.write(async () => {
        record();
        return this.#writeToTransport(buffer, source);
      });
    } finally {
      acquired.release('completed');
    }
  }

  /** Write one raw buffer under the current arbitration decision. */
  async #writeToTransport(buffer, source) {
    if (this.#state !== 'connected') {
      throw new SshTerminalError('session/not-connected', `SSH terminal session ${this.id} is not connected`);
    }
    const transport = this.#transport;
    if (transport === null || typeof transport.write !== 'function') {
      throw new SshTerminalError('session/write-unavailable', `SSH terminal session ${this.id} has no transport`);
    }
    let result;
    try {
      result = await transport.write(buffer);
    } catch (error) {
      const code = typeof error?.code === 'string' && error.code.startsWith('ssh/')
        ? error.code
        : 'ssh/terminal-write-failed';
      throw new SshTerminalError(code, `Cannot write to SSH terminal: ${errorMessage(error)}`, {
        cause: error instanceof Error ? error.name : undefined,
      });
    }
    // Interrupts are observable by in-flight `exec` calls. Ctrl+C may come from
    // an AI `interrupt` action, `keys`, or the human terminal — all share the
    // same PTY and therefore the same cancellation signal.
    if (buffer.includes(0x03)) {
      this.#emitOutput({ type: 'interrupt', source, at: this.#now() });
    }
    return {
      bytesWritten: Number.isInteger(result?.bytesWritten) ? result.bytesWritten : buffer.length,
    };
  }

  /** Alias for callers that name the operation after the terminal input channel. */
  async writeInput(data, options = {}) {
    return this.write(data, options);
  }

  /**
   * Append one bounded audit event to the line transcript without sending
   * anything to the PTY. `exec` uses this for its result event so humans can
   * see what the AI ran and how it ended even when remote echo is disabled.
   *
   * @param {string} text
   * @param {{kind?: string, source?: string, actor?: string, direction?: string, keys?: string[]}} [options]
   * @returns {boolean}
   */
  appendTranscriptEvent(text, {
    kind = 'event',
    source = 'agent',
    actor = 'agent',
    direction = 'rx',
    keys = undefined,
  } = {}) {
    const value = typeof text === 'string' ? text : String(text ?? '');
    if (value.length === 0) return false;
    const at = this.#now();
    const event = {
      text: boundAgentEventText(value),
      hostTime: at,
      source,
      kind: typeof kind === 'string' && kind.length > 0 ? kind : 'event',
      direction: typeof direction === 'string' && direction.length > 0 ? direction : 'rx',
      sessionId: this.id,
      actor: typeof actor === 'string' && actor.length > 0 ? actor : 'agent',
      at,
    };
    if (Array.isArray(keys) && keys.length > 0) {
      event.keys = keys.filter((key) => typeof key === 'string');
    }
    this.#appendTranscript([event]);
    return true;
  }

  /**
   * Resize the remote PTY.
   *
   * @param {number} cols
   * @param {number} rows
   */
  resize(cols, rows) {
    if (this.#state !== 'connected') {
      throw new SshTerminalError('session/not-connected', `SSH terminal session ${this.id} is not connected`);
    }
    const nextCols = normalizeDimension(cols, 'cols');
    const nextRows = normalizeDimension(rows, 'rows');
    if (nextCols === this.cols && nextRows === this.rows) {
      return { cols: this.cols, rows: this.rows, changed: false };
    }
    try {
      this.#screen.resize(nextCols, nextRows);
      if (this.#transport !== null && typeof this.#transport.resize === 'function') {
        this.#transport.resize(nextCols, nextRows);
      }
    } catch (error) {
      // Keep the local screen and PTY size consistent after a failed resize.
      try {
        this.#screen.resize(this.cols, this.rows);
      } catch {
        // The original resize failure below carries the actionable error.
      }
      throw new SshTerminalError('ssh/resize-failed', `Cannot resize SSH terminal: ${errorMessage(error)}`);
    }
    this.cols = nextCols;
    this.rows = nextRows;
    this.#emitOutput({
      type: 'resize',
      cols: this.cols,
      rows: this.rows,
    });
    return { cols: this.cols, rows: this.rows, changed: true };
  }

  /** Close the SSH shell and connection. Safe to call more than once. */
  async close() {
    if (this.#closing) return;
    this.#manualClose = true;
    this.#closing = true;
    this.#flushTranscript();
    this.#password = null;
    this.#privateKey?.fill(0);
    this.#privateKey = null;

    const transport = this.#transport;
    this.#transport = null;
    if (transport !== null && typeof transport.close === 'function') {
      await new Promise((resolve) => {
        let settled = false;
        let timer = null;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (timer !== null) clearTimeout(timer);
          resolve();
        };
        timer = setTimeout(finish, this.#closeTimeoutMs);
        timer.unref?.();
        Promise.resolve()
          .then(() => transport.close())
          .then(() => finish(), () => finish());
      });
    }

    this.#closing = false;
    this.#setState('disconnected');
    this.#inputArbiter.cancelAll?.('closed');
    if (!this.#exitEmitted) {
      this.#exitEmitted = true;
      this.#emitOutput({ type: 'exit', code: 0, signal: null, reason: 'closed', at: this.#now() });
    }
    // Raw bytes are only a replay optimization. Release them (and every
    // subscriber reference) on close so a long-lived Host does not retain the
    // last megabyte for every closed tab. The headless screen and transcript
    // stay readable for the final snapshot; cumulative stats remain visible.
    this.#rawBuffer.clear();
    this.#outputListeners.clear();
    this.#transcriptListeners.clear();
  }

  /**
   * Close the SSH connection and release the headless screen.
   *
   * `close()` intentionally keeps the screen readable for a final snapshot;
   * `dispose()` is the teardown hook used when the session is dropped.
   */
  async dispose() {
    try {
      await this.close();
    } finally {
      try {
        this.#unsubscribeInputState?.();
      } catch {
        // Input-state subscription cleanup is best effort.
      }
      this.#unsubscribeInputState = null;
      this.#inputArbiter.dispose?.();
      this.#screenError = null;
      this.#screen.dispose?.();
      this.#rawBuffer.reset();
      this.#transcriptBuffer.clear();
      this.#outputListeners.clear();
      this.#transcriptListeners.clear();
    }
  }

  #disposeTransport() {
    const transport = this.#transport;
    this.#transport = null;
    try {
      const result = transport?.close?.();
      if (result !== null && typeof result === 'object' && typeof result.then === 'function') {
        result.catch(() => {
          // Transport cleanup is best effort during a failed open/exit.
        });
      }
    } catch {
      // Transport cleanup is best effort during a failed open.
    }
  }

  #handleOutput(chunk) {
    if (this.#state === 'disconnected' || this.#state === 'error') return;
    let buffer;
    try {
      buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    } catch {
      return;
    }
    if (buffer.length === 0) return;

    this.#totalOutputBytes += buffer.length;
    this.#totalOutputChunks += 1;
    this.#rawBuffer.append(buffer);
    // The headless screen mirrors the exact bytes the human xterm.js view gets.
    // A screen failure must not stop the SSH reader or the transcript tap.
    try {
      this.#screen.write(buffer);
    } catch (error) {
      this.#screenError = error;
    }
    this.#emitOutput({ type: 'output', chunk: buffer });
    // Shell integration markers live in the raw stream; parse them after the
    // raw output frame so a wait/exec listener sees both in a deterministic
    // order (output first, then the marker event for the same chunk).
    const shellEvents = this.#shellIntegration.feed(buffer);
    for (const event of shellEvents) {
      this.#emitOutput({ ...event, at: this.#now() });
    }

    const lines = this.#assembler.push(buffer, this.#now());
    if (lines.length > 0) {
      this.#appendTranscript(lines.map((line) => ({ ...line, source: 'device' })));
    }
  }

  #handleExit(event) {
    if (this.#exitEmitted) return;
    this.#exitEmitted = true;
    this.#flushTranscript();
    this.#password = null;
    this.#privateKey?.fill(0);
    this.#privateKey = null;
    // The process is gone; release the replay ring and any transport/child
    // handle immediately. The final screen and transcript remain readable.
    this.#rawBuffer.clear();
    this.#disposeTransport();
    const code = Number.isInteger(event?.code) ? event.code : null;
    const signal = typeof event?.signal === 'string' ? event.signal : null;
    const error = event?.error;
    const failed = error !== undefined || (code !== null && code !== 0);

    if (failed && !this.#manualClose) {
      const message = error !== undefined
        ? `SSH terminal failed: ${errorMessage(error)}`
        : `SSH terminal exited with code ${String(code)}${signal ? ` (${signal})` : ''}`;
      this.#lastError = { code: 'ssh/terminal-exit', message };
      this.#setState('error', message, 'ssh/terminal-exit');
    } else if (!this.#manualClose) {
      this.#setState('disconnected');
    }
    this.#inputArbiter.cancelAll?.(failed ? 'error' : 'closed');

    this.#emitOutput({
      type: 'exit',
      code,
      signal,
      at: this.#now(),
      ...error === undefined ? {} : { message: errorMessage(error) },
    });
  }

  #flushTranscript() {
    const lines = this.#assembler.flush(this.#now());
    if (lines.length > 0) {
      this.#appendTranscript(lines.map((line) => ({ ...line, source: 'device' })));
    }
  }

  /**
   * Broadcast one bounded input-attribution event to terminal viewers. Human
   * text is intentionally omitted (it may contain a password); only the byte
   * count is exposed. Agent commands carry the same redacted audit text that
   * is written to the transcript.
   */
  #emitInputEvent(buffer, { actor = 'human', kind = 'input', keys = undefined, text = '', sensitive = false } = {}) {
    const event = {
      type: 'input-event',
      sessionId: this.id,
      actor: actor === 'agent' ? 'agent' : 'human',
      kind: typeof kind === 'string' && kind.length > 0 ? kind : 'input',
      bytes: buffer.length,
      text: typeof text === 'string' ? boundAgentEventText(text) : '',
      at: this.#now(),
    };
    if (actor === 'agent' && sensitive !== true) {
      const inputText = buffer.toString('utf8').replace(/[\r\n]+$/u, '');
      if (inputText.length > 0 && !/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(inputText)) {
        event.inputText = boundAgentEventText(inputText);
      }
    }
    if (Array.isArray(keys) && keys.length > 0) {
      event.keys = keys.filter((key) => typeof key === 'string');
    }
    this.#emitOutput(event);
  }

  #recordHumanInput(buffer) {
    // xterm sends bracketed paste as ESC[200~ ... ESC[201~; arrows and other
    // editing keys also arrive as CSI sequences. They are terminal protocol
    // metadata, not part of the command, so keep them out of the archive.
    const text = buffer.toString('utf8')
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
      .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '')
      .replace(/\x1b./g, '');
    for (const character of text) {
      if (character === '\r' || character === '\n') {
        this.#flushHumanInputLine();
        continue;
      }
      if (character === '\x7f' || character === '\b') {
        this.#humanInputBuffer = this.#humanInputBuffer.slice(0, -1);
        continue;
      }
      if (character >= ' ') {
        this.#humanInputBuffer += character;
        if (this.#humanInputBuffer.length > 2000) {
          this.#humanInputBuffer = this.#humanInputBuffer.slice(-2000);
        }
      }
    }
  }

  #flushHumanInputLine() {
    const line = this.#humanInputBuffer.trimEnd();
    this.#humanInputBuffer = '';
    if (line.length === 0) return;
    const at = this.#now();
    this.#appendTranscript([{
      text: `[Human] ${boundAgentEventText(maskControlCharacters(line))}`,
      hostTime: at,
      source: 'human',
      kind: 'input',
      direction: 'tx',
      sessionId: this.id,
      actor: 'human',
      at,
    }]);
    this.#inputEvents.push({ actor: 'human', text: boundAgentEventText(maskControlCharacters(line)), at });
  }

  /**
   * Inspect one agent chunk against the command guard. Completed lines are
   * evaluated as they arrive; a partial line waits for its newline so typing a
   * blocked command character by character cannot slip through.
   */
  #inspectAgentInput(buffer, { kind, keys } = {}) {
    if (this.#commandGuard === null) return null;
    if ((kind === 'key' || kind === 'keys') && Array.isArray(keys) && keys.includes('Enter')) {
      const line = this.#agentCommandLine;
      this.#agentCommandLine = '';
      return this.#guardDecision(line);
    }
    this.#agentCommandLine += buffer.toString('utf8');
    const parts = this.#agentCommandLine.split(/\r\n|\r|\n/u);
    this.#agentCommandLine = parts.pop() ?? '';
    for (const line of parts) {
      const decision = this.#guardDecision(line);
      if (decision === null) continue;
      if (decision.action === 'block') {
        this.#agentCommandLine = '';
        return decision;
      }
      this.#commandGuard.record(decision.rule.id);
    }
    return null;
  }

  #guardDecision(line) {
    const command = typeof line === 'string' ? line.trim() : '';
    if (command === '') return null;
    const decision = this.#commandGuard.inspect(command);
    return decision === null ? null : { ...decision, command };
  }

  #recordBlockedInput(command, rule) {
    const at = this.#now();
    const text = `[blocked] ${boundAgentEventText(command)} — ${rule.title}`;
    this.#blockedNotices.push({
      text: boundAgentEventText(command),
      rule: { id: rule.id, class: rule.class, title: rule.title, usage: rule.usage },
      at,
    });
    if (this.#blockedNotices.length > 20) this.#blockedNotices.splice(0, this.#blockedNotices.length - 20);
    this.#appendTranscript([{
      text,
      hostTime: at,
      source: 'agent',
      kind: 'blocked',
      direction: 'tx',
      sessionId: this.id,
      actor: 'agent',
      at,
    }]);
    this.#inputEvents.push({ actor: 'agent', text: boundAgentEventText(command), at, blocked: true, rule: rule.id });
    this.#emitInputEvent(Buffer.from(command, 'utf8'), { actor: 'agent', kind: 'blocked', text });
  }

  #recordAgentInput(buffer, { actor, kind, transcriptText, keys, sensitive } = {}) {
    const at = this.#now();
    let text;
    if (sensitive === true) {
      text = `[AI] [redacted ${buffer.length} bytes]`;
    } else if (typeof transcriptText === 'string' && transcriptText.length > 0) {
      text = transcriptText.startsWith('[AI]') ? transcriptText : `[AI] ${transcriptText}`;
      text = boundAgentEventText(text);
    } else {
      text = defaultAgentInputText(buffer);
    }
    const event = {
      text,
      hostTime: at,
      source: 'agent',
      kind: typeof kind === 'string' && kind.length > 0 ? kind : 'input',
      direction: 'tx',
      sessionId: this.id,
      actor: typeof actor === 'string' && actor.length > 0 ? actor : 'agent',
      at,
    };
    if (Array.isArray(keys) && keys.length > 0) {
      event.keys = keys.filter((key) => typeof key === 'string');
    }
    this.#appendTranscript([event]);
    if (sensitive !== true) {
      const inputText = buffer.toString('utf8').replace(/[\r\n]+$/u, '');
      if (inputText.length > 0 && !/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(inputText)) {
        this.#inputEvents.push({ actor: 'agent', text: boundAgentEventText(inputText), at });
      }
    }
    this.#emitInputEvent(buffer, {
      actor: 'agent',
      kind: event.kind,
      keys: event.keys,
      text,
      sensitive,
    });
  }

  /** Forward input ownership changes to both the raw terminal and transcript taps. */
  #handleInputState(frame) {
    if (frame === null || typeof frame !== 'object') return;
    this.#emitOutput(frame);
    this.#emitTranscript(frame);
  }

  #appendTranscript(lines) {
    if (!Array.isArray(lines) || lines.length === 0) return;
    this.#totalTranscriptLines += lines.length;
    const dropped = this.#transcriptBuffer.append(lines);
    this.#emitTranscript({ type: 'data', lines });
    if (dropped > 0) {
      this.#emitTranscript({
        type: 'dropped',
        count: dropped,
        total: this.#transcriptBuffer.getStats().droppedLines,
      });
    }
  }

  #snapshotFrame() {
    const snapshot = this.#transcriptBuffer.snapshot();
    return {
      type: 'snapshot',
      session: this.getInfo(),
      lines: snapshot.lines,
      droppedLines: snapshot.droppedLines,
      stats: this.getStats(),
    };
  }

  #setState(state, message, code) {
    if (this.#state === state && message === undefined) return;
    this.#state = state;
    if (state === 'error') {
      if (message !== undefined || this.#lastError === null) {
        this.#lastError = {
          code: typeof code === 'string' && code.length > 0 ? code : 'ssh/terminal-failed',
          message: typeof message === 'string' ? message : '',
        };
      }
    } else {
      this.#lastError = null;
    }
    const frame = { type: 'state', state };
    if (message !== undefined) frame.message = message;
    if (code !== undefined) frame.code = code;
    this.#emitTranscript(frame);
    this.#emitOutput(frame);
  }

  #emitTranscript(frame) {
    for (const listener of [...this.#transcriptListeners]) {
      try {
        listener(frame);
      } catch {
        // One bad transcript subscriber must not stop the SSH reader.
      }
    }
  }

  #emitOutput(frame) {
    for (const listener of [...this.#outputListeners]) {
      try {
        listener(frame);
      } catch {
        // One bad terminal subscriber must not stop the SSH reader.
      }
    }
  }
}

export { DEFAULT_COLS, DEFAULT_ROWS, DEFAULT_TERM };

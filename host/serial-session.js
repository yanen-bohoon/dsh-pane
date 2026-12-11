import { LineAssembler } from './line-assembler.js';
import { LogRingBuffer } from './log-ring-buffer.js';

const OPEN_FAILED = 'port/open-failed';
const CLOSE_FAILED = 'session/close-failed';
const STREAM_FAILED = 'session/stream-failed';
const WRITE_FAILED = 'session/write-failed';
const DEVICE_OFFLINE = 'device/offline';
const DEVICE_TIMEOUT = 'device/timeout';
const DEVICE_AMBIGUOUS = 'device/ambiguous';
const DEFAULT_RECONNECT_DELAYS = [250, 500, 1000, 2000, 5000, 10000];
const PRESENCE_POLICIES = ['strict', 'intermittent'];
const OPEN_STATES = ['connecting', 'connected', 'reconnecting', 'flashing', 'resuming', 'waiting-device', 'ambiguous'];
const TRANSIENT_OPEN_CODES = ['port/not-found', 'port/open-failed', 'device/offline'];
const DEVICE_REAPPEAR_EVENT_KIND = 'presence';
const DEVICE_OFFLINE_EVENT = '设备离线，等待重新出现';
const DEFAULT_STATS_INTERVAL_MS = 1000;
// 33 ms keeps typing latency imperceptible while capping a flood at ~30 frames
// per second instead of one frame per USB packet.
const DEFAULT_DATA_FLUSH_INTERVAL_MS = 33;
const MAX_PENDING_DATA_LINES = 2000;
const MAX_PENDING_DATA_BYTES = 256 * 1024;
const DEFAULT_PANEL_SNAPSHOT_MAX_LINES = 2000;
const DEFAULT_PANEL_SNAPSHOT_MAX_BYTES = 4 * 1024 * 1024;
const DEFAULT_DATA_BITS = 8;
const DEFAULT_PARITY = 'none';
const DEFAULT_STOP_BITS = 1;
const DEFAULT_FLOW = 'none';

const DATA_BITS_VALUES = [5, 6, 7, 8];
const PARITY_VALUES = ['none', 'even', 'odd'];
const FLOW_VALUES = ['none', 'rtscts'];

function normalizeDataBits(value) {
  return DATA_BITS_VALUES.includes(value) ? value : DEFAULT_DATA_BITS;
}

function normalizeParity(value) {
  return PARITY_VALUES.includes(value) ? value : DEFAULT_PARITY;
}

function normalizeStopBits(value) {
  return value === 2 ? 2 : DEFAULT_STOP_BITS;
}

function normalizeFlow(value) {
  return FLOW_VALUES.includes(value) ? value : DEFAULT_FLOW;
}

const OPEN_ERROR_PATTERNS = [
  { code: 'port/busy', pattern: /access (?:is )?denied|\bebusy\b|\bbusy\b|被占用/i },
  { code: 'port/driver-missing', pattern: /driver|驱动/i },
  { code: 'port/not-found', pattern: /not found|cannot find|\benoent\b|no such file/i },
  { code: 'port/unsupported', pattern: /unsupported|not a serial|not a com/i },
];

/** Error with a stable Serial Log error code. */
export class SerialSessionError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SerialSessionError';
    this.code = code;
    this.details = details;
  }
}

function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message;
  return String(error);
}

function normalizeError(error, fallbackCode) {
  const message = errorMessage(error);
  const code = error !== null && typeof error === 'object' && typeof error.code === 'string' && error.code.startsWith('session/')
    ? error.code
    : fallbackCode;
  return new SerialSessionError(code, message, {
    cause: error instanceof Error ? error.name : undefined,
  });
}

function mapOpenErrorCode(error, message) {
  if (error !== null && typeof error === 'object' && typeof error.code === 'string' && error.code.startsWith('port/')) {
    return error.code;
  }

  const text = `${message} ${error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : ''}`;
  for (const rule of OPEN_ERROR_PATTERNS) {
    if (rule.pattern.test(text)) return rule.code;
  }
  return OPEN_FAILED;
}

function normalizeOpenError(error) {
  const message = errorMessage(error);
  return new SerialSessionError(mapOpenErrorCode(error, message), message, {
    cause: error instanceof Error ? error.name : undefined,
  });
}

function normalizeWriteData(data) {
  if (Buffer.isBuffer(data)) return data;
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  if (data instanceof Uint8Array) return Buffer.from(data);
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  if (data !== null && typeof data === 'object' && data.type === 'Buffer' && Array.isArray(data.data)) {
    return Buffer.from(data.data);
  }
  throw new TypeError('SerialSession.write requires a string, Buffer, or Uint8Array');
}

function splitWriteLines(buffer) {
  if (buffer.length === 0) return [];
  const text = buffer.toString('utf8');
  const parts = text.split(/\r\n|\n|\r/);
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts;
}

function normalizeReconnectDelays(value) {
  if (!Array.isArray(value)) return [...DEFAULT_RECONNECT_DELAYS];
  const delays = value.filter((delay) => typeof delay === 'number' && Number.isFinite(delay) && delay >= 0);
  return delays.length > 0 ? delays : [...DEFAULT_RECONNECT_DELAYS];
}

/**
 * Keep the newest panel-facing snapshot small. The panel renders at most 2000
 * rows and a burst stream can retain thousands of 64 KiB fragments; sending
 * the whole ring buffer on connect would block the Host in JSON.stringify and
 * the renderer in JSON.parse before the line cap could help.
 */
function tailLinesByBudget(lines, maxLines, maxBytes) {
  let start = Number.isInteger(maxLines) && maxLines > 0
    ? Math.max(0, lines.length - maxLines)
    : 0;
  if (Number.isFinite(maxBytes) && maxBytes > 0) {
    let bytes = 0;
    let first = lines.length;
    for (let index = lines.length - 1; index >= start; index -= 1) {
      const lineBytes = Buffer.byteLength(typeof lines[index]?.text === 'string' ? lines[index].text : '', 'utf8');
      if (bytes + lineBytes > maxBytes && bytes > 0) break;
      bytes += lineBytes;
      first = index;
    }
    start = first;
  }
  return lines.slice(start);
}

/**
 * One active serial session. The session owns the line assembler, the
 * transport lifecycle, and the frame stream consumed by subscribers.
 *
 * When `autoReconnect` is enabled, a transport close or error starts a
 * reconnect loop. Every attempt resolves the stable port identity again, so a
 * native USB device that returns under a different COM port can be reopened.
 */
export class SerialSession {
  #transport = null;
  #fixedTransport = null;
  #transportFactory = null;
  #transportRelease = null;
  #transportUnsubscribers = [];
  #listeners = new Set();
  #state = 'disconnected';
  #assembler;
  #flashAssembler;
  #buffer;
  #totalBytes = 0;
  #totalLines = 0;
  #statsTimer = null;
  #statsIntervalMs = DEFAULT_STATS_INTERVAL_MS;
  // Receive lines are coalesced before they reach a subscriber. A USB CDC
  // device reports one `data` event per 64-byte packet, so emitting one frame
  // per read turns a burst into tens of thousands of WebSocket messages per
  // second and stalls every viewer. The timer bounds the frame rate; the line
  // and byte caps bound one frame's size.
  #pendingData = [];
  #pendingDataBytes = 0;
  #pendingDataDropped = 0;
  #dataFlushTimer = null;
  #statsLastAt = 0;
  #statsLastBytes = 0;
  #statsLastLines = 0;
  #autoReconnect = false;
  #stableId = null;
  #resolvePort = null;
  #reconnectDelaysMs = [...DEFAULT_RECONNECT_DELAYS];
  #writeTimeoutMs = 5000;
  #reconnectTimer = null;
  #reconnectGeneration = 0;
  #manualClose = false;
  #closing = false;
  #suspendedForFlash = false;
  #presencePolicy = 'strict';
  #presencePolicyExplicit = false;
  #absenceTimeoutMs = 0;
  #absenceTimer = null;
  #waitForDeviceMs = 0;
  #lastSeen = null;
  #offlineSince = null;
  #reconnectAttempt = 0;
  #lossAnnounced = false;
  #onlineAnnounced = false;
  #lastErrorCode = null;
  #onlineWaiters = new Set();

  constructor({
    id,
    path,
    baudRate = 115200,
    kind = 'unknown',
    chip = null,
    vendorId = null,
    productId = null,
    dataBits = DEFAULT_DATA_BITS,
    parity = DEFAULT_PARITY,
    stopBits = DEFAULT_STOP_BITS,
    flow = DEFAULT_FLOW,
    rts = false,
    dtr = false,
    transport,
    transportFactory,
    autoReconnect = false,
    stableId,
    resolvePort,
    reconnectDelaysMs = DEFAULT_RECONNECT_DELAYS,
    writeTimeoutMs = 5000,
    presencePolicy,
    absenceTimeoutMs = 0,
    waitForDeviceMs = 0,
    maxLines = 100000,
    maxBytes = 32 * 1024 * 1024,
    maxLineChars = 64 * 1024,
    statsIntervalMs = DEFAULT_STATS_INTERVAL_MS,
  } = {}) {
    if (typeof id !== 'string' || id.length === 0) {
      throw new TypeError('SerialSession requires a non-empty id');
    }
    if (presencePolicy !== undefined && !PRESENCE_POLICIES.includes(presencePolicy)) {
      throw new SerialSessionError('session/validation-failed', `presencePolicy must be one of ${PRESENCE_POLICIES.join(', ')}`);
    }

    const hasPath = typeof path === 'string' && path.length > 0;
    this.#presencePolicy = presencePolicy === 'intermittent' ? 'intermittent' : 'strict';
    this.#presencePolicyExplicit = presencePolicy !== undefined;
    if (!hasPath && this.#presencePolicy !== 'intermittent') {
      throw new TypeError('SerialSession requires a non-empty path');
    }
    this.#stableId = typeof stableId === 'string' && stableId.length > 0 ? stableId : null;
    if (this.#presencePolicy === 'intermittent' && this.#stableId === null) {
      throw new SerialSessionError(
        'session/validation-failed',
        'intermittent presencePolicy requires a stableId',
      );
    }

    this.id = id;
    this.path = hasPath ? path : '';
    this.baudRate = baudRate;
    this.kind = kind;
    this.chip = typeof chip === 'string' && chip !== '' ? chip : null;
    this.vendorId = typeof vendorId === 'string' && vendorId !== '' ? vendorId : null;
    this.productId = typeof productId === 'string' && productId !== '' ? productId : null;
    this.dataBits = normalizeDataBits(dataBits);
    this.parity = normalizeParity(parity);
    this.stopBits = normalizeStopBits(stopBits);
    this.flow = normalizeFlow(flow);
    this.rts = rts === true;
    this.dtr = dtr === true;
    this.#buffer = new LogRingBuffer({ maxLines, maxBytes });
    this.#assembler = new LineAssembler({ maxLineChars });
    this.#flashAssembler = new LineAssembler({ maxLineChars });
    this.#statsIntervalMs = typeof statsIntervalMs === 'number' && Number.isFinite(statsIntervalMs) && statsIntervalMs > 0
      ? statsIntervalMs
      : DEFAULT_STATS_INTERVAL_MS;
    this.#fixedTransport = transport ?? null;
    this.#transportFactory = transportFactory ?? null;
    this.#autoReconnect = autoReconnect === true || this.#presencePolicy === 'intermittent';
    this.#resolvePort = typeof resolvePort === 'function' ? resolvePort : null;
    this.#reconnectDelaysMs = normalizeReconnectDelays(reconnectDelaysMs);
    this.#writeTimeoutMs = Number.isFinite(writeTimeoutMs) && writeTimeoutMs > 0 ? Math.floor(writeTimeoutMs) : 5000;
    this.#absenceTimeoutMs = Number.isFinite(absenceTimeoutMs) && absenceTimeoutMs > 0
      ? Math.floor(absenceTimeoutMs)
      : 0;
    this.#waitForDeviceMs = Number.isFinite(waitForDeviceMs) && waitForDeviceMs > 0
      ? Math.floor(waitForDeviceMs)
      : 0;
  }

  getInfo() {
    const info = {
      id: this.id,
      path: this.path,
      baudRate: this.baudRate,
      dataBits: this.dataBits,
      parity: this.parity,
      stopBits: this.stopBits,
      flow: this.flow,
      rts: this.rts,
      dtr: this.dtr,
    };
    if (this.#stableId !== null) info.stableId = this.#stableId;
    if (typeof this.kind === 'string' && this.kind !== '' && this.kind !== 'unknown') info.kind = this.kind;
    if (this.chip !== null) info.chip = this.chip;
    if (this.vendorId !== null) info.vendorId = this.vendorId;
    if (this.productId !== null) info.productId = this.productId;
    if (this.#presencePolicy === 'intermittent' || this.#presencePolicyExplicit) {
      info.presencePolicy = this.#presencePolicy;
    }
    if (this.#presencePolicy === 'intermittent') {
      info.state = this.#state;
      info.lastSeen = this.#lastSeen;
      info.offlineSince = this.#offlineSince;
      info.reconnectAttempt = this.#reconnectAttempt;
      info.absenceTimeoutMs = this.#absenceTimeoutMs;
    }
    return info;
  }

  getPresencePolicy() {
    return this.#presencePolicy;
  }

  getState() {
    return this.#state;
  }

  getSnapshot() {
    return this.#snapshotFrame();
  }

  getStats() {
    const buffer = this.#buffer.getStats();
    return {
      totalBytes: this.#totalBytes,
      totalLines: this.#totalLines,
      currentBufferLines: buffer.lines,
      currentBufferBytes: buffer.bytes,
      droppedLines: buffer.droppedLines,
    };
  }

  /**
   * Release the physical serial transport for an esptool operation without
   * destroying the session, its retained log buffer, subscribers, or
   * WebSocket. The session id and subscriber set stay intact.
   */
  async suspendForFlash() {
    if (this.#state === 'waiting-device') {
      throw new SerialSessionError(DEVICE_OFFLINE, `Session ${this.id} is waiting for the device; flashing is unavailable`);
    }
    if (this.#state === 'ambiguous') {
      throw new SerialSessionError(DEVICE_AMBIGUOUS, `Session ${this.id} matches multiple devices; choose one explicitly`);
    }
    if (this.#suspendedForFlash) return this;

    this.#suspendedForFlash = true;
    this.#reconnectGeneration += 1;
    this.#cancelReconnect();
    this.#flush();

    try {
      await this.#releaseTransport();
    } catch (error) {
      this.#suspendedForFlash = false;
      const normalized = normalizeError(error, CLOSE_FAILED);
      this.#setState('error', normalized.message);
      throw normalized;
    }

    this.#setState('flashing');
    return this;
  }

  /**
   * Append esptool output into the same bounded buffer as serial lines. The
   * resulting data frames carry `source: 'flash'`.
   */
  appendFlashOutput(text) {
    const source = typeof text === 'string' ? text : String(text ?? '');
    const lines = this.#flashAssembler.push(source, Date.now())
      .map((line) => ({ ...line, source: 'flash' }));
    if (lines.length > 0) this.#appendLines(lines);
  }

  /**
   * Append an AI workflow timeline event into the same shared log buffer.
   * These lines are visible to the human panel and to `serial_log`.
   */
  appendWorkflowEvent(text, kind = 'event') {
    const raw = typeof text === 'string' ? text : String(text ?? '');
    const parts = raw.split(/\r\n|\n|\r/);
    if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
    const lines = (parts.length > 0 ? parts : ['']).map((part) => ({
      text: part,
      hostTime: Date.now(),
      source: 'agent',
      kind,
    }));
    this.#appendLines(lines);
  }

  /**
   * Reopen the original serial path after a flash operation. This always
   * restores the session to connected on success or error on failure while
   * preserving the existing listeners and buffered lines.
   */
  async resumeAfterFlash() {
    this.#flushFlashOutput();
    this.#suspendedForFlash = false;
    this.#setState('resuming');

    const transport = this.#createTransport();
    if (transport === null || typeof transport.open !== 'function') {
      const error = new SerialSessionError(OPEN_FAILED, 'No serial transport is available');
      if (this.#presencePolicy === 'intermittent') {
        this.#enterWaitingDevice(error.message);
        throw new SerialSessionError(DEVICE_OFFLINE, error.message);
      }
      this.#setState('error', error.message);
      throw error;
    }

    this.#transport = transport;
    this.#attachTransport(transport);

    try {
      await transport.open();
      if (typeof transport.setSignals === 'function') {
        await transport.setSignals({ dtr: this.dtr, rts: this.rts });
      }
      this.#markSeen();
      this.#offlineSince = null;
      this.#cancelAbsenceTimer();
      this.#setState('connected');
      this.#startStats();
      return this;
    } catch (error) {
      this.#detachTransport();
      this.#transport = null;
      try {
        if (typeof transport.close === 'function') await transport.close();
      } catch {
        // Preserve the original resume failure.
      }
      const normalized = normalizeOpenError(error);
      if (this.#presencePolicy === 'intermittent') {
        this.#enterWaitingDevice(normalized.message);
        throw new SerialSessionError(DEVICE_OFFLINE, normalized.message);
      }
      this.#setState('error', normalized.message);
      throw normalized;
    }
  }

  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('subscribe requires a function');
    // Flush first: the snapshot below already contains the unflushed lines, so
    // replaying them as a `data` frame would duplicate them in the new viewer.
    this.#flushDataFrame();
    this.#listeners.add(listener);
    listener(this.#snapshotFrame({
      maxLines: DEFAULT_PANEL_SNAPSHOT_MAX_LINES,
      maxBytes: DEFAULT_PANEL_SNAPSHOT_MAX_BYTES,
    }));
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Emit the coalesced receive frame now instead of waiting for the tick.
   *
   * Tests use it to keep their assertions synchronous; production code calls
   * it through `#setState`/`#emitStats`, which must not overtake unflushed
   * lines.
   */
  flushPendingData() {
    this.#flushDataFrame();
  }

  /**
   * Write bytes to the open transport, then append the written text to the
   * shared log buffer as TX lines. TX lines are emitted through the normal
   * `data` frame but are never fed back into the RX line assembler.
   *
   * @param {string | Buffer | Uint8Array} data
   * @param {{source?: string}} [options]
   * @returns {Promise<{bytesWritten: number}>}
   */
  async write(data, { source = 'human' } = {}) {
    if (this.#state === 'waiting-device') {
      throw new SerialSessionError(DEVICE_OFFLINE, `Session ${this.id} is waiting for the device to come back`);
    }
    if (this.#state === 'ambiguous') {
      throw new SerialSessionError(DEVICE_AMBIGUOUS, `Session ${this.id} matches multiple devices; choose one explicitly`);
    }
    if (this.#state !== 'connected') {
      throw new SerialSessionError('session/not-connected', `Session ${this.id} is not connected`);
    }
    const transport = this.#transport;
    if (transport === null || typeof transport.write !== 'function') {
      throw new SerialSessionError('session/write-unavailable', `Session ${this.id} has no writable transport`);
    }

    const buffer = normalizeWriteData(data);
    let writeTimer = null;
    try {
      const timeout = new Promise((resolve, reject) => {
        writeTimer = setTimeout(() => {
          reject(new SerialSessionError('session/write-timeout', `Serial write timed out after ${this.#writeTimeoutMs}ms`));
        }, this.#writeTimeoutMs);
        if (writeTimer !== null && typeof writeTimer.unref === 'function') writeTimer.unref();
      });
      await Promise.race([transport.write(buffer), timeout]);
    } catch (error) {
      const message = errorMessage(error);
      const code = error !== null && typeof error === 'object'
        && typeof error.code === 'string'
        && (error.code.startsWith('session/') || error.code.startsWith('port/'))
        ? error.code
        : WRITE_FAILED;
      if (code === 'session/write-timeout') {
        // The worker stopped answering. Release it so the COM port is not held
        // by a zombie process, and move the session to a recoverable state.
        try {
          await this.#releaseTransport();
        } catch {
          // The transport is already gone; keep the original write error.
        }
        if (this.#presencePolicy === 'intermittent') this.#enterWaitingDevice(message);
        else this.#setState('error', message, code);
      }
      throw new SerialSessionError(code, message, {
        cause: error instanceof Error ? error.name : undefined,
      });
    } finally {
      if (writeTimer !== null) clearTimeout(writeTimer);
    }

    const sourceName = typeof source === 'string' && source.length > 0 ? source : 'human';
    this.#appendWriteLines(buffer, sourceName);
    return { bytesWritten: buffer.length };
  }

  async open() {
    if (OPEN_STATES.includes(this.#state)) {
      throw new SerialSessionError('session/already-open', `Session ${this.id} is already open`);
    }

    this.#manualClose = false;
    this.#closing = false;
    this.#suspendedForFlash = false;
    this.#cancelReconnect();
    this.#cancelAbsenceTimer();
    this.#reconnectGeneration += 1;
    this.#reconnectAttempt = 0;
    this.#lossAnnounced = false;
    this.#onlineAnnounced = false;
    this.#lastErrorCode = null;
    this.#setState('connecting');

    if (this.#presencePolicy === 'intermittent') {
      return this.#openIntermittent();
    }
    return this.#openStrict();
  }

  async #openStrict() {
    const transport = this.#createTransport();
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
        await transport.setSignals({ dtr: this.dtr, rts: this.rts });
      }
      this.#setState('connected');
      this.#startStats();
      return this;
    } catch (error) {
      this.#detachTransport();
      this.#transport = null;
      try {
        if (typeof transport.close === 'function') await transport.close();
      } catch {
        // Preserve the original open failure.
      }
      const normalized = normalizeOpenError(error);
      this.#setState('error', normalized.message);
      throw normalized;
    }
  }

  /**
   * Intermittent open. With `waitForDeviceMs` = 0 the request returns a
   * pending `waiting-device` session even when the device is asleep; with a
   * positive budget it waits for the stable id to appear or rejects with
   * `device/timeout`. Multiple matches are never guessed.
   */
  async #openIntermittent() {
    const waitMs = this.#waitForDeviceMs;
    const deadline = waitMs > 0 ? Date.now() + waitMs : 0;
    let attempt = 0;
    let lastError = null;

    for (;;) {
      if (this.#manualClose || this.#closing) {
        throw new SerialSessionError('session/closed', `Session ${this.id} was closed while opening`);
      }

      let resolved = null;
      if (this.#resolvePort !== null) {
        try {
          resolved = await this.#resolvePort();
        } catch {
          resolved = null;
        }
      } else if (this.path.length > 0) {
        resolved = { path: this.path };
      }

      if (this.#manualClose || this.#closing) {
        throw new SerialSessionError('session/closed', `Session ${this.id} was closed while opening`);
      }
      if (resolved !== null && resolved !== undefined && resolved.ambiguous === true) {
        this.#enterAmbiguous(resolved);
        throw new SerialSessionError(DEVICE_AMBIGUOUS, this.#ambiguousMessage(resolved));
      }

      const targetPath = resolved !== null && resolved !== undefined && typeof resolved.path === 'string' && resolved.path.length > 0
        ? resolved.path
        : (this.#resolvePort === null && this.path.length > 0 ? this.path : null);

      if (targetPath !== null) {
        this.path = targetPath;
        const transport = this.#createTransport();
        if (transport === null || typeof transport.open !== 'function') {
          lastError = new SerialSessionError(OPEN_FAILED, 'No serial transport is available');
        } else {
          this.#transport = transport;
          this.#attachTransport(transport);
          try {
            await transport.open();
            if (typeof transport.setSignals === 'function') {
              await transport.setSignals({ dtr: this.dtr, rts: this.rts });
            }
            this.#markSeen();
            this.#offlineSince = null;
            this.#reconnectAttempt = 0;
            this.#setState('connected');
            this.#startStats();
            return this;
          } catch (error) {
            await this.#discardTransport(transport);
            lastError = normalizeOpenError(error);
          }
        }
      }

      if (waitMs === 0) {
        if (lastError !== null && !TRANSIENT_OPEN_CODES.includes(lastError.code)) {
          this.#lastErrorCode = lastError.code;
          this.#setState('error', lastError.message);
          throw lastError;
        }
        this.#beginPending(lastError === null ? undefined : lastError.message);
        return this;
      }

      if (Date.now() >= deadline) break;
      const delay = this.#reconnectDelaysMs[Math.min(attempt, this.#reconnectDelaysMs.length - 1)];
      attempt += 1;
      await delayOf(delay);
    }

    const error = new SerialSessionError(
      DEVICE_TIMEOUT,
      `No device matched stableId ${this.#stableId ?? ''} within ${waitMs}ms`,
    );
    this.#lastErrorCode = DEVICE_TIMEOUT;
    this.#setState('error', error.message, DEVICE_TIMEOUT);
    throw error;
  }

  /** Enter the pending `waiting-device` state for an initially absent device. */
  #beginPending(message) {
    this.#reconnectGeneration += 1;
    const generation = this.#reconnectGeneration;
    this.#reconnectAttempt = 0;
    this.#offlineSince = Date.now();
    this.#lossAnnounced = true;
    this.#onlineAnnounced = false;
    this.#setState('waiting-device', message ?? DEVICE_OFFLINE_EVENT, DEVICE_OFFLINE);
    this.#armAbsenceTimeout(generation);
    this.#schedulePresenceAttempt(generation, 0);
  }

  async close() {
    this.#manualClose = true;
    this.#closing = true;
    this.#suspendedForFlash = false;
    this.#reconnectGeneration += 1;
    this.#cancelReconnect();
    this.#cancelAbsenceTimer();
    this.#stopStats();

    if (this.#state === 'disconnected' && this.#transport === null) {
      this.#closing = false;
      this.#setState('disconnected');
      return;
    }

    this.#flush();
    try {
      await this.#releaseTransport();
    } catch (error) {
      const normalized = normalizeError(error, CLOSE_FAILED);
      this.#closing = false;
      this.#setState('error', normalized.message);
      throw normalized;
    }

    this.#closing = false;
    this.#setState('disconnected');
  }

  /**
   * Report that the physical device disappeared during a flash or probe
   * operation. An intermittent session becomes a preserved `waiting-device`
   * session; a strict session reports an error.
   *
   * @param {string} [reason]
   * @returns {Promise<string>} the resulting session state
   */
  async noteDeviceLost(reason = '烧录期间设备离线') {
    const message = typeof reason === 'string' && reason.length > 0 ? reason : '烧录期间设备离线';
    if (this.#presencePolicy === 'intermittent') {
      if (this.#suspendedForFlash) {
        this.#suspendedForFlash = false;
        this.#flushFlashOutput();
        this.#flush();
        this.#reconnectAttempt = 0;
        this.#lossAnnounced = false;
        this.#onlineAnnounced = false;
        this.#enterWaitingDevice(message);
        return this.#state;
      }
      if (this.#state === 'connected' || this.#state === 'connecting') {
        this.#handleTransportLoss(message, true);
        return this.#state;
      }
      return this.#state;
    }

    if (this.#suspendedForFlash) {
      this.#suspendedForFlash = false;
      this.#flushFlashOutput();
      this.#flush();
      this.#lastErrorCode = DEVICE_OFFLINE;
      this.#setState('error', message, DEVICE_OFFLINE);
      return this.#state;
    }
    if (this.#state === 'connected') {
      this.#lastErrorCode = DEVICE_OFFLINE;
      this.#setState('error', message, DEVICE_OFFLINE);
    }
    return this.#state;
  }

  /**
   * Resolve once the session reaches `connected`, or with `online:false` and
   * `timeout:true` when the bounded wait expires. Ambiguous matches reject
   * with `device/ambiguous`; a closed or timed-out session rejects with
   * `session/closed` / `device/timeout`.
   *
   * @param {{timeoutMs?: number, signal?: AbortSignal}} [options]
   * @returns {Promise<{online: boolean, state: string, timeout?: boolean, lastSeen?: number | null}>}
   */
  async waitForOnline({ timeoutMs = 60000, signal } = {}) {
    if (this.#state === 'connected') {
      return { online: true, state: 'connected', lastSeen: this.#lastSeen };
    }
    if (this.#state === 'ambiguous') {
      throw new SerialSessionError(DEVICE_AMBIGUOUS, `Session ${this.id} matches multiple devices; choose one explicitly`);
    }
    if (this.#state === 'disconnected') {
      throw new SerialSessionError('session/closed', `Session ${this.id} is not open`);
    }
    if (this.#state === 'error') {
      const code = this.#lastErrorCode === DEVICE_TIMEOUT ? DEVICE_TIMEOUT : DEVICE_OFFLINE;
      throw new SerialSessionError(code, `Session ${this.id} is offline`);
    }
    if (signal?.aborted === true) {
      throw new SerialSessionError('session/aborted', 'The device wait was aborted');
    }

    const duration = typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? Math.floor(timeoutMs)
      : 0;

    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;
      const waiter = {};

      const settle = (handler, value) => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        this.#onlineWaiters.delete(waiter);
        signal?.removeEventListener?.('abort', onAbort);
        handler(value);
      };
      const onAbort = () => settle(reject, new SerialSessionError('session/aborted', 'The device wait was aborted'));
      waiter.resolve = (value) => settle(resolve, value);
      waiter.reject = (error) => settle(reject, error);

      this.#onlineWaiters.add(waiter);

      if (signal?.aborted === true) {
        settle(reject, new SerialSessionError('session/aborted', 'The device wait was aborted'));
        return;
      }
      if (typeof signal?.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      if (duration > 0) {
        timer = setTimeout(() => {
          settle(resolve, { online: false, timeout: true, state: this.#state, lastSeen: this.#lastSeen });
        }, duration);
        timer.unref?.();
      }
    });
  }

  async #releaseTransport() {
    if (this.#transportRelease !== null) return this.#transportRelease;
    const transport = this.#transport;
    if (transport === null) return;
    this.#detachTransport();

    this.#transportRelease = Promise.resolve().then(async () => {
      await transport.close?.();
      if (this.#transport === transport) this.#transport = null;
    });
    try {
      await this.#transportRelease;
    } finally {
      this.#transportRelease = null;
    }
  }

  #createTransport() {
    if (this.#transportFactory !== null) {
      return this.#transportFactory({
        id: this.id,
        path: this.path,
        baudRate: this.baudRate,
        kind: this.kind,
        dataBits: this.dataBits,
        parity: this.parity,
        stopBits: this.stopBits,
        flow: this.flow,
        rts: this.rts,
        dtr: this.dtr,
      });
    }
    return this.#fixedTransport;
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
    this.#markSeen();
    const lines = this.#assembler.push(chunk, Date.now());
    if (lines.length > 0) this.#appendLines(lines, { coalesce: true });
  }

  #handleError(error) {
    if (this.#suspendedForFlash || this.#state === 'reconnecting' || this.#manualClose || this.#closing) return;

    const normalized = normalizeError(error, STREAM_FAILED);
    if (this.#presencePolicy === 'intermittent') {
      if (this.#state === 'connected' || this.#state === 'connecting') {
        this.#handleTransportLoss(normalized.message, true);
        return;
      }
      if (this.#state === 'waiting-device' || this.#state === 'ambiguous') return;
      this.#lastErrorCode = normalized.message;
      this.#setState('error', normalized.message);
      return;
    }
    if (this.#autoReconnect && this.#state === 'connected') {
      this.#beginReconnect(normalized.message, true);
      return;
    }
    this.#setState('error', normalized.message);
  }

  #handleClose() {
    if (this.#suspendedForFlash || this.#state === 'reconnecting' || this.#manualClose || this.#closing) return;

    if (this.#presencePolicy === 'intermittent') {
      if (this.#state === 'connected' || this.#state === 'connecting') {
        this.#handleTransportLoss(DEVICE_OFFLINE_EVENT);
        return;
      }
      if (this.#state === 'waiting-device' || this.#state === 'ambiguous') return;
      if (this.#state === 'disconnected' || this.#state === 'error') return;
      this.#flush();
      this.#stopStats();
      this.#setState('disconnected');
      return;
    }

    if (this.#autoReconnect && (this.#state === 'connecting' || this.#state === 'connected')) {
      this.#beginReconnect();
      return;
    }
    if (this.#state === 'disconnected' || this.#state === 'error') return;
    this.#flush();
    this.#stopStats();
    this.#setState('disconnected');
  }

  #markSeen() {
    if (this.#presencePolicy !== 'intermittent') return;
    this.#lastSeen = Date.now();
  }

  /**
   * Handle the loss of an intermittent transport: keep the session, its
   * subscribers and its buffer; enter `waiting-device`; and start a bounded
   * backoff discovery loop keyed by the stable id.
   */
  #handleTransportLoss(message, releaseTransport = false) {
    if (this.#presencePolicy !== 'intermittent' || this.#manualClose || this.#closing || this.#suspendedForFlash) return;

    this.#reconnectGeneration += 1;
    const generation = this.#reconnectGeneration;
    this.#cancelReconnect();
    this.#cancelAbsenceTimer();
    this.#stopStats();
    this.#flush();

    const transport = this.#transport;
    this.#transport = null;
    this.#detachTransport();
    if (releaseTransport && transport !== null && typeof transport.close === 'function') {
      try {
        const closing = transport.close();
        if (closing !== null && closing !== undefined && typeof closing.then === 'function') {
          closing.catch(() => {});
        }
      } catch {
        // Releasing the failed transport is best effort.
      }
    }

    this.#reconnectAttempt = 0;
    this.#lossAnnounced = false;
    this.#onlineAnnounced = false;
    this.#offlineSince = this.#offlineSince ?? Date.now();
    this.#lastErrorCode = DEVICE_OFFLINE;
    this.#enterWaitingDevice(message, { generation, announceLoss: true });
  }

  #enterWaitingDevice(message, { generation = null, announceLoss = true } = {}) {
    if (this.#presencePolicy !== 'intermittent') return;
    let current = generation;
    if (current === null) {
      this.#reconnectGeneration += 1;
      this.#cancelReconnect();
      this.#cancelAbsenceTimer();
      this.#stopStats();
      this.#flush();
      this.#offlineSince = this.#offlineSince ?? Date.now();
      this.#lastErrorCode = DEVICE_OFFLINE;
      current = this.#reconnectGeneration;
    }
    if (announceLoss && !this.#lossAnnounced) {
      this.#lossAnnounced = true;
      this.appendWorkflowEvent(DEVICE_OFFLINE_EVENT, 'offline');
    }
    this.#setState('waiting-device', message ?? DEVICE_OFFLINE_EVENT, DEVICE_OFFLINE);
    this.#armAbsenceTimeout(current);
    this.#schedulePresenceAttempt(current, 0);
  }

  #armAbsenceTimeout(generation) {
    this.#cancelAbsenceTimer();
    if (this.#absenceTimeoutMs <= 0) return;
    const timer = setTimeout(() => {
      this.#absenceTimer = null;
      if (generation !== this.#reconnectGeneration || this.#manualClose || this.#closing || this.#suspendedForFlash) return;
      this.#cancelReconnect();
      this.#lastErrorCode = DEVICE_TIMEOUT;
      this.#setState(
        'error',
        `设备离线超时（${this.#absenceTimeoutMs}ms），会话与日志仍保留`,
        DEVICE_TIMEOUT,
      );
    }, this.#absenceTimeoutMs);
    timer.unref?.();
    this.#absenceTimer = timer;
  }

  #cancelAbsenceTimer() {
    if (this.#absenceTimer !== null) {
      clearTimeout(this.#absenceTimer);
      this.#absenceTimer = null;
    }
  }

  #isPresenceCurrent(generation) {
    return this.#presencePolicy === 'intermittent'
      && generation === this.#reconnectGeneration
      && !this.#manualClose
      && !this.#closing
      && !this.#suspendedForFlash
      && (this.#state === 'waiting-device' || this.#state === 'connecting');
  }

  #schedulePresenceAttempt(generation, attempt) {
    if (!this.#isPresenceCurrent(generation)) return;
    // While the device is absent, keep discovery fast: the default backoff
    // climbs to 10s, which misses the boot banner once the device enumerates.
    const delays = this.#reconnectDelaysMs;
    const configured = attempt < delays.length ? delays[attempt] : delays[delays.length - 1];
    const delay = Math.min(configured, 250);
    this.#reconnectTimer = setTimeout(() => {
      this.#reconnectTimer = null;
      void this.#attemptPresence(generation, attempt);
    }, delay);
    this.#reconnectTimer.unref?.();
  }

  async #attemptPresence(generation, attempt) {
    if (!this.#isPresenceCurrent(generation)) return;

    let resolved = null;
    try {
      resolved = this.#resolvePort !== null
        ? await this.#resolvePort()
        : (this.path.length > 0 ? { path: this.path } : null);
    } catch {
      resolved = null;
    }
    if (!this.#isPresenceCurrent(generation)) return;

    if (resolved !== null && resolved !== undefined && resolved.ambiguous === true) {
      this.#enterAmbiguous(resolved, generation);
      return;
    }
    if (resolved === null || resolved === undefined || typeof resolved.path !== 'string' || resolved.path.length === 0) {
      this.#schedulePresenceAttempt(generation, attempt + 1);
      return;
    }

    // Count only real connection attempts, not the 250ms discovery scans.
    this.#reconnectAttempt += 1;
    const previousPath = this.path;
    this.path = resolved.path;
    if (Number.isInteger(resolved.baudRate) && resolved.baudRate > 0) {
      this.baudRate = resolved.baudRate;
    }
    if (!this.#onlineAnnounced) {
      this.#onlineAnnounced = true;
      this.appendWorkflowEvent(
        `设备重新上线，路径 ${previousPath.length > 0 ? previousPath : '（未知）'} → ${resolved.path}`,
        DEVICE_REAPPEAR_EVENT_KIND,
      );
    }

    const transport = this.#createTransport();
    if (transport === null || typeof transport.open !== 'function') {
      this.#schedulePresenceAttempt(generation, attempt + 1);
      return;
    }

    this.#transport = transport;
    this.#attachTransport(transport);
    try {
      await transport.open();
      if (!this.#isPresenceCurrent(generation)) {
        await this.#discardTransport(transport);
        return;
      }
      if (typeof transport.setSignals === 'function') {
        await transport.setSignals({ dtr: this.dtr, rts: this.rts });
      }
      if (!this.#isPresenceCurrent(generation)) {
        await this.#discardTransport(transport);
        return;
      }
      this.#markSeen();
      this.#offlineSince = null;
      this.#lossAnnounced = false;
      this.#lastErrorCode = null;
      this.#cancelAbsenceTimer();
      this.#setState('connected');
      this.#startStats();
    } catch (error) {
      if (!this.#isPresenceCurrent(generation)) {
        await this.#discardTransport(transport);
        return;
      }
      await this.#discardTransport(transport);
      this.#lastErrorCode = normalizeOpenError(error).code;
      this.#schedulePresenceAttempt(generation, attempt + 1);
    }
  }

  #ambiguousMessage(resolved) {
    const paths = Array.isArray(resolved?.matches)
      ? resolved.matches
        .map((match) => match?.path)
        .filter((path) => typeof path === 'string' && path.length > 0)
      : [];
    const suffix = paths.length > 0 ? `：${paths.join(', ')}` : '';
    return `多个串口匹配稳定标识 ${this.#stableId ?? ''}${suffix}，请人工选择端口`;
  }

  #enterAmbiguous(resolved, generation = null) {
    if (generation !== null && !this.#isPresenceCurrent(generation)) return;
    this.#reconnectGeneration += 1;
    this.#cancelReconnect();
    this.#cancelAbsenceTimer();
    this.#stopStats();
    this.#lastErrorCode = DEVICE_AMBIGUOUS;
    const message = this.#ambiguousMessage(resolved);
    this.#setState('ambiguous', message, DEVICE_AMBIGUOUS);
    this.appendWorkflowEvent(message, DEVICE_REAPPEAR_EVENT_KIND);
  }

  #settleOnlineWaiters() {
    if (this.#onlineWaiters.size === 0) return;
    if (this.#state === 'connected') {
      for (const waiter of [...this.#onlineWaiters]) {
        waiter.resolve({ online: true, state: 'connected', lastSeen: this.#lastSeen });
      }
      return;
    }
    if (this.#state === 'ambiguous') {
      for (const waiter of [...this.#onlineWaiters]) {
        waiter.reject(new SerialSessionError(DEVICE_AMBIGUOUS, `Session ${this.id} matches multiple devices`));
      }
      return;
    }
    if (this.#state === 'disconnected') {
      for (const waiter of [...this.#onlineWaiters]) {
        waiter.reject(new SerialSessionError('session/closed', `Session ${this.id} is not open`));
      }
      return;
    }
    if (this.#state === 'error') {
      const code = this.#lastErrorCode === DEVICE_TIMEOUT ? DEVICE_TIMEOUT : DEVICE_OFFLINE;
      for (const waiter of [...this.#onlineWaiters]) {
        waiter.reject(new SerialSessionError(code, `Session ${this.id} is offline`));
      }
    }
  }

  #beginReconnect(message, releaseTransport = false) {
    if (this.#suspendedForFlash || !this.#autoReconnect || this.#manualClose || this.#closing) return;

    this.#reconnectGeneration += 1;
    const generation = this.#reconnectGeneration;
    this.#cancelReconnect();
    this.#flush();

    const transport = this.#transport;
    this.#transport = null;
    this.#detachTransport();
    if (releaseTransport && transport !== null && typeof transport.close === 'function') {
      try {
        const closing = transport.close();
        if (closing !== null && closing !== undefined && typeof closing.then === 'function') {
          closing.catch(() => {});
        }
      } catch {
        // Releasing the failed transport is best effort.
      }
    }

    this.#setState('reconnecting', message);
    this.#scheduleReconnect(generation, 0);
  }

  #isReconnectCurrent(generation) {
    return generation === this.#reconnectGeneration && !this.#manualClose && !this.#closing && !this.#suspendedForFlash;
  }

  #scheduleReconnect(generation, attempt) {
    if (!this.#isReconnectCurrent(generation)) return;
    const delays = this.#reconnectDelaysMs;
    const delay = attempt < delays.length ? delays[attempt] : delays[delays.length - 1];
    this.#reconnectTimer = setTimeout(() => {
      this.#reconnectTimer = null;
      void this.#attemptReconnect(generation, attempt);
    }, delay);
  }

  #cancelReconnect() {
    if (this.#reconnectTimer !== null) {
      clearTimeout(this.#reconnectTimer);
      this.#reconnectTimer = null;
    }
  }

  async #attemptReconnect(generation, attempt) {
    if (!this.#isReconnectCurrent(generation)) return;

    let resolved = null;
    try {
      if (this.#resolvePort !== null) resolved = await this.#resolvePort();
    } catch {
      resolved = null;
    }
    if (!this.#isReconnectCurrent(generation)) return;

    if (resolved !== null && resolved !== undefined && resolved.ambiguous === true) {
      const message = this.#ambiguousMessage(resolved);
      this.#reconnectGeneration += 1;
      this.#cancelReconnect();
      this.#setState('ambiguous', message, DEVICE_AMBIGUOUS);
      return;
    }

    if (
      resolved === null
      || typeof resolved !== 'object'
      || typeof resolved.path !== 'string'
      || resolved.path.length === 0
    ) {
      this.#scheduleReconnect(generation, attempt + 1);
      return;
    }

    this.path = resolved.path;
    if (Number.isInteger(resolved.baudRate) && resolved.baudRate > 0) {
      this.baudRate = resolved.baudRate;
    }

    const transport = this.#createTransport();
    if (transport === null || typeof transport.open !== 'function') {
      this.#scheduleReconnect(generation, attempt + 1);
      return;
    }

    this.#transport = transport;
    this.#attachTransport(transport);

    try {
      await transport.open();
      if (!this.#isReconnectCurrent(generation)) {
        await this.#discardTransport(transport);
        return;
      }
      if (typeof transport.setSignals === 'function') {
        await transport.setSignals({ dtr: this.dtr, rts: this.rts });
      }
      if (!this.#isReconnectCurrent(generation)) {
        await this.#discardTransport(transport);
        return;
      }
      this.#setState('connected');
    } catch {
      if (!this.#isReconnectCurrent(generation)) {
        await this.#discardTransport(transport);
        return;
      }
      await this.#discardTransport(transport);
      this.#scheduleReconnect(generation, attempt + 1);
    }
  }

  async #discardTransport(transport) {
    if (this.#transport === transport) {
      this.#transport = null;
      this.#detachTransport();
    }
    try {
      if (typeof transport.close === 'function') await transport.close();
    } catch {
      // A failed reconnect attempt has no useful close error.
    }
  }

  #flush() {
    const lines = this.#assembler.flush(Date.now());
    if (lines.length > 0) this.#appendLines(lines, { coalesce: true });
  }

  #flushFlashOutput() {
    const lines = this.#flashAssembler.flush(Date.now())
      .map((line) => ({ ...line, source: 'flash' }));
    if (lines.length > 0) this.#appendLines(lines);
  }

  #appendWriteLines(buffer, source) {
    const parts = splitWriteLines(buffer);
    if (parts.length === 0) return;
    const hostTime = Date.now();
    this.#appendLines(parts.map((text) => ({
      text,
      hostTime,
      source,
      kind: 'tx',
      direction: 'tx',
    })));
  }

  #appendLines(lines, { coalesce = false } = {}) {
    let bytes = 0;
    for (const line of lines) {
      bytes += Buffer.byteLength(line.text, 'utf8');
    }
    this.#totalLines += lines.length;
    this.#totalBytes += bytes;

    const dropped = this.#buffer.append(lines);
    if (coalesce) {
      this.#queueDataFrame(lines, dropped);
      return;
    }
    // Transmit and flash lines skip the batch, so anything received earlier
    // must reach viewers first; otherwise a TX line lands above the RX lines it
    // followed in the device stream.
    this.#flushDataFrame();
    this.#emit({ type: 'data', lines });
    if (dropped > 0) {
      this.#emit({
        type: 'dropped',
        count: dropped,
        total: this.#buffer.getStats().droppedLines,
      });
    }
  }

  /**
   * Hold received lines until the next flush tick. The ring buffer already has
   * them, so a snapshot is never stale; only the incremental `data` frames are
   * batched. A large burst flushes at once instead of waiting, so latency and
   * frame size stay bounded in both directions.
   */
  #queueDataFrame(lines, dropped) {
    for (const line of lines) {
      this.#pendingData.push(line);
      this.#pendingDataBytes += Buffer.byteLength(line.text, 'utf8');
    }
    this.#pendingDataDropped += dropped;

    if (this.#pendingData.length >= MAX_PENDING_DATA_LINES
      || this.#pendingDataBytes >= MAX_PENDING_DATA_BYTES) {
      this.#flushDataFrame();
      return;
    }
    if (this.#dataFlushTimer !== null) return;
    this.#dataFlushTimer = setTimeout(() => {
      this.#dataFlushTimer = null;
      this.#flushDataFrame();
    }, DEFAULT_DATA_FLUSH_INTERVAL_MS);
    this.#dataFlushTimer.unref?.();
  }

  #flushDataFrame() {
    if (this.#dataFlushTimer !== null) {
      clearTimeout(this.#dataFlushTimer);
      this.#dataFlushTimer = null;
    }
    const lines = this.#pendingData;
    const dropped = this.#pendingDataDropped;
    if (lines.length === 0 && dropped === 0) return;
    this.#pendingData = [];
    this.#pendingDataBytes = 0;
    this.#pendingDataDropped = 0;

    if (lines.length > 0) this.#emit({ type: 'data', lines });
    if (dropped > 0) {
      this.#emit({
        type: 'dropped',
        count: dropped,
        total: this.#buffer.getStats().droppedLines,
      });
    }
  }

  #snapshotFrame({ maxLines = null, maxBytes = null } = {}) {
    const snapshot = this.#buffer.snapshot();
    const lines = maxLines !== null || maxBytes !== null
      ? tailLinesByBudget(snapshot.lines, maxLines, maxBytes)
      : snapshot.lines;
    const frame = {
      type: 'snapshot',
      session: {
        id: this.id,
        path: this.path,
        baudRate: this.baudRate,
      },
      lines,
      droppedLines: snapshot.droppedLines,
    };
    return frame;
  }

  #startStats() {
    this.#stopStats();
    this.#statsLastAt = Date.now();
    this.#statsLastBytes = this.#totalBytes;
    this.#statsLastLines = this.#totalLines;
    this.#statsTimer = setInterval(() => this.#emitStats(), this.#statsIntervalMs);
    this.#statsTimer.unref?.();
  }

  #stopStats() {
    if (this.#statsTimer !== null) {
      clearInterval(this.#statsTimer);
      this.#statsTimer = null;
    }
  }

  #emitStats() {
    // Keep frames ordered: a viewer must not see "1 line/s" before the lines.
    this.#flushDataFrame();
    const now = Date.now();
    const elapsed = Math.max(0, now - this.#statsLastAt) / 1000;
    const bytesPerSecond = elapsed > 0
      ? Math.round((this.#totalBytes - this.#statsLastBytes) / elapsed)
      : 0;
    const linesPerSecond = elapsed > 0
      ? Math.round((this.#totalLines - this.#statsLastLines) / elapsed)
      : 0;

    this.#statsLastAt = now;
    this.#statsLastBytes = this.#totalBytes;
    this.#statsLastLines = this.#totalLines;

    this.#emit({
      type: 'stats',
      bytesPerSecond,
      linesPerSecond,
      totalBytes: this.#totalBytes,
      totalLines: this.#totalLines,
      droppedLines: this.#buffer.getStats().droppedLines,
    });
  }

  #setState(state, message, code) {
    if (this.#state === state && message === undefined) {
      this.#settleOnlineWaiters();
      return;
    }
    // A viewer must see the last received lines before the state frame that
    // ends the session, otherwise the pane looks empty right after a burst.
    this.#flushDataFrame();
    this.#state = state;
    const frame = { type: 'state', state };
    if (message !== undefined) frame.message = message;
    if (code !== undefined) frame.code = code;
    if (this.#presencePolicy === 'intermittent') {
      // Additive presence metadata so the panel can show the migrated path,
      // offline duration, and reconnect attempts without another RPC.
      frame.path = this.path;
      frame.lastSeen = this.#lastSeen;
      frame.offlineSince = this.#offlineSince;
      frame.reconnectAttempt = this.#reconnectAttempt;
    }
    this.#emit(frame);
    this.#settleOnlineWaiters();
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

function delayOf(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

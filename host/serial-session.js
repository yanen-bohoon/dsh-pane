import { LineAssembler } from './line-assembler.js';
import { LogRingBuffer } from './log-ring-buffer.js';

const OPEN_FAILED = 'port/open-failed';
const CLOSE_FAILED = 'session/close-failed';
const STREAM_FAILED = 'session/stream-failed';
const WRITE_FAILED = 'session/write-failed';
const DEFAULT_RECONNECT_DELAYS = [500, 1000, 2000];
const DEFAULT_STATS_INTERVAL_MS = 1000;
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
  #assembler = new LineAssembler();
  #flashAssembler = new LineAssembler();
  #buffer;
  #totalBytes = 0;
  #totalLines = 0;
  #statsTimer = null;
  #statsIntervalMs = DEFAULT_STATS_INTERVAL_MS;
  #statsLastAt = 0;
  #statsLastBytes = 0;
  #statsLastLines = 0;
  #autoReconnect = false;
  #stableId = null;
  #resolvePort = null;
  #reconnectDelaysMs = [...DEFAULT_RECONNECT_DELAYS];
  #reconnectTimer = null;
  #reconnectGeneration = 0;
  #manualClose = false;
  #closing = false;
  #suspendedForFlash = false;
  #pendingApproval = null;

  constructor({
    id,
    path,
    baudRate = 115200,
    kind = 'unknown',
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
    maxLines = 100000,
    maxBytes = 32 * 1024 * 1024,
    statsIntervalMs = DEFAULT_STATS_INTERVAL_MS,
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
    this.dataBits = normalizeDataBits(dataBits);
    this.parity = normalizeParity(parity);
    this.stopBits = normalizeStopBits(stopBits);
    this.flow = normalizeFlow(flow);
    this.rts = rts === true;
    this.dtr = dtr === true;
    this.#buffer = new LogRingBuffer({ maxLines, maxBytes });
    this.#statsIntervalMs = typeof statsIntervalMs === 'number' && Number.isFinite(statsIntervalMs) && statsIntervalMs > 0
      ? statsIntervalMs
      : DEFAULT_STATS_INTERVAL_MS;
    this.#fixedTransport = transport ?? null;
    this.#transportFactory = transportFactory ?? null;
    this.#autoReconnect = autoReconnect === true;
    this.#stableId = typeof stableId === 'string' && stableId.length > 0 ? stableId : null;
    this.#resolvePort = typeof resolvePort === 'function' ? resolvePort : null;
    this.#reconnectDelaysMs = normalizeReconnectDelays(reconnectDelaysMs);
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
    return info;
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
   * Publish a panel-visible approval request. The snapshot includes the
   * pending approval so a newly attached Client can render it too.
   */
  setPendingApproval({ token, action, reason, expiresAt } = {}) {
    if (typeof token !== 'string' || token.length === 0) {
      throw new TypeError('setPendingApproval requires a non-empty token');
    }
    if (typeof action !== 'string' || action.length === 0) {
      throw new TypeError('setPendingApproval requires a non-empty action');
    }
    const pending = {
      token,
      action,
      reason: typeof reason === 'string' ? reason : '',
      expiresAt: typeof expiresAt === 'number' && Number.isFinite(expiresAt) ? expiresAt : null,
    };
    this.#pendingApproval = pending;
    this.#emit({ type: 'approval', ...pending });
    return this.getPendingApproval();
  }

  /** Clear the pending approval, optionally only when its token matches. */
  clearPendingApproval(token, decision = 'cancelled') {
    const pending = this.#pendingApproval;
    if (pending === null) return false;
    if (token !== undefined && token !== pending.token) return false;
    this.#pendingApproval = null;
    this.#emit({
      type: 'approval-resolved',
      token: pending.token,
      decision,
    });
    return true;
  }

  getPendingApproval() {
    return this.#pendingApproval === null ? null : { ...this.#pendingApproval };
  }

  /**
   * Release the physical serial transport for an esptool operation without
   * destroying the session, its retained log buffer, subscribers, or
   * WebSocket. The session id and subscriber set stay intact.
   */
  async suspendForFlash() {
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
        // Preserve the original resume failure.
      }
      const normalized = normalizeOpenError(error);
      this.#setState('error', normalized.message);
      throw normalized;
    }
  }

  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('subscribe requires a function');
    this.#listeners.add(listener);
    listener(this.#snapshotFrame());
    return () => {
      this.#listeners.delete(listener);
    };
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
    if (this.#state !== 'connected') {
      throw new SerialSessionError('session/not-connected', `Session ${this.id} is not connected`);
    }
    const transport = this.#transport;
    if (transport === null || typeof transport.write !== 'function') {
      throw new SerialSessionError('session/write-unavailable', `Session ${this.id} has no writable transport`);
    }

    const buffer = normalizeWriteData(data);
    try {
      await transport.write(buffer);
    } catch (error) {
      const message = errorMessage(error);
      const code = error !== null && typeof error === 'object'
        && typeof error.code === 'string'
        && (error.code.startsWith('session/') || error.code.startsWith('port/'))
        ? error.code
        : WRITE_FAILED;
      throw new SerialSessionError(code, message, {
        cause: error instanceof Error ? error.name : undefined,
      });
    }

    const sourceName = typeof source === 'string' && source.length > 0 ? source : 'human';
    this.#appendWriteLines(buffer, sourceName);
    return { bytesWritten: buffer.length };
  }

  async open() {
    if (this.#state === 'connecting' || this.#state === 'connected' || this.#state === 'reconnecting' || this.#state === 'flashing' || this.#state === 'resuming') {
      throw new SerialSessionError('session/already-open', `Session ${this.id} is already open`);
    }

    this.#manualClose = false;
    this.#closing = false;
    this.#suspendedForFlash = false;
    this.#cancelReconnect();
    this.#reconnectGeneration += 1;
    this.#setState('connecting');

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

  async close() {
    this.clearPendingApproval(undefined, 'cancelled');
    this.#manualClose = true;
    this.#closing = true;
    this.#suspendedForFlash = false;
    this.#reconnectGeneration += 1;
    this.#cancelReconnect();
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
    const lines = this.#assembler.push(chunk, Date.now());
    if (lines.length > 0) this.#appendLines(lines);
  }

  #handleError(error) {
    if (this.#suspendedForFlash || this.#state === 'reconnecting' || this.#manualClose || this.#closing) return;

    const normalized = normalizeError(error, STREAM_FAILED);
    if (this.#autoReconnect && this.#state === 'connected') {
      this.#beginReconnect(normalized.message, true);
      return;
    }
    this.#setState('error', normalized.message);
  }

  #handleClose() {
    if (this.#suspendedForFlash || this.#state === 'reconnecting' || this.#manualClose || this.#closing) return;

    if (this.#autoReconnect && (this.#state === 'connecting' || this.#state === 'connected')) {
      this.#beginReconnect();
      return;
    }
    if (this.#state === 'disconnected' || this.#state === 'error') return;
    this.#flush();
    this.#stopStats();
    this.#setState('disconnected');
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
    if (lines.length > 0) this.#appendLines(lines);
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

  #appendLines(lines) {
    let bytes = 0;
    for (const line of lines) {
      bytes += Buffer.byteLength(line.text, 'utf8');
    }
    this.#totalLines += lines.length;
    this.#totalBytes += bytes;

    const dropped = this.#buffer.append(lines);
    this.#emit({ type: 'data', lines });
    if (dropped > 0) {
      this.#emit({
        type: 'dropped',
        count: dropped,
        total: this.#buffer.getStats().droppedLines,
      });
    }
  }

  #snapshotFrame() {
    const snapshot = this.#buffer.snapshot();
    const frame = {
      type: 'snapshot',
      session: {
        id: this.id,
        path: this.path,
        baudRate: this.baudRate,
      },
      lines: snapshot.lines,
      droppedLines: snapshot.droppedLines,
      pendingApproval: this.getPendingApproval(),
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

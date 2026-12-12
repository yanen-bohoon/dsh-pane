import { LineAssembler } from './line-assembler.js';
import { LogRingBuffer } from './log-ring-buffer.js';
import { ReadBackpressureGate, PAUSED_READ_CAPACITY_BYTES, readBytesPerSecond, safeReadPauseMs } from './read-backpressure.js';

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
// 一帧的硬上限，不随后面的缓冲容量变化：33 ms × 2000 行 ≈ 60 000 行/s，已经
// 高于任何串口的实际码率，再放大只会让单帧传输成本（JSON + 解析 + 渲染预算）
// 线性变差。这是「一帧最多多少行」的唯一裁决处，见 splitDataFrame()。
const MAX_PENDING_DATA_LINES = 2000;
const MAX_PENDING_DATA_BYTES = 256 * 1024;
const DEFAULT_PANEL_SNAPSHOT_MAX_LINES = 2000;
const DEFAULT_PANEL_SNAPSHOT_MAX_BYTES = 4 * 1024 * 1024;
const DEFAULT_DATA_BITS = 8;
const DEFAULT_PARITY = 'none';
const DEFAULT_STOP_BITS = 1;
const DEFAULT_FLOW = 'none';

// 暂停中被丢掉驱动尾巴的三条路径。三条都记账，cause 各自可分辨。
const PAUSED_DISCARD_LABELS = Object.freeze({
  'close-while-paused': '关闭会话',
  'suspend-while-paused': '烧录挂起',
  'lost-while-paused': '端口丢失',
});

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

function causeOf(error) {
  const explicit = error !== null && typeof error === 'object'
    && error.details !== null && typeof error.details === 'object'
    ? error.details.cause
    : undefined;
  if (typeof explicit === 'string' && explicit !== '') return explicit;
  // 名字就是 Error 的话，它对「为什么」一个字也没说，宁可不写。
  const name = error instanceof Error ? error.name : undefined;
  return name === 'Error' ? undefined : name;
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
  return new SerialSessionError(code, message, { cause: causeOf(error) });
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
  return new SerialSessionError(mapOpenErrorCode(error, message), message, { cause: causeOf(error) });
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
  // 与 #pendingData 一一对应的字节数：分帧时按硬上限切，不必重算一遍长度。
  #pendingDataLineBytes = [];
  #pendingDataBytes = 0;
  #pendingDataDropped = 0;
  // 源头回压：消费者按住读取时，串口的读停在驱动缓冲里。
  #readBackpressure;
  // 从传输层读进来的**原始字节**（含还没成行的半行）。`#totalBytes` 只数已装配
  // 成行的字节，用它判「暂停期间有没有读到东西」会把半行漏掉。
  #receivedBytes = 0;
  // 暂停太久、驱动缓冲吃不下之后「估计」丢掉的字节换来的行数。真实字节数操作
  // 系统不会透出来，所以这笔账只能按码率推算，并如实标成估算。
  #readOverflowLines = 0;
  // 暂停中关闭会话：close 会 purge 驱动里已收到、还没交出的字节（既有
  // close-rx-abort 语义），这笔同样只能估算，单独记账。
  #readPurgedLines = 0;
  // 最近一段已经记过账的暂停段号（同一段暂停不重复记账）。
  #accountedEpisodeId = 0;
  // 估算「暂停期间到达了多少字节」的基准：优先用暂停前的实测吞吐（USB CDC 的
  // 标称码率往往只是名义值），没有历史就退回标称码率。
  #statsLastReceivedBytes = 0;
  #observedBytesPerSecond = 0;
  #bytesPerSecondAtPause = 0;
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
  // 落盘写入器（由 SerialLogService 注入）。收数据从此只依赖磁盘：每装配出一行
  // 就同步入队，界面订不订阅、消费快不快都不影响它。
  #linePersister = null;
  #enqueuedLines = 0;
  // 落盘失败的行数：它们最终只活在内存环形缓冲里，重载就没了，所以照实算进
  // dropped 总账，不许看起来像「都记下来了」。
  #persistRejectedLines = 0;
  #persistFailure = null;
  #persistFailureAnnounced = false;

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
    this.#readBackpressure = new ReadBackpressureGate({
      pause: () => this.#pauseTransportReading(),
      resume: () => this.#resumeTransportReading(),
      safePauseMs: () => safeReadPauseMs(this.baudRate),
      bytesRead: () => this.#receivedBytes,
      onOverflow: (info) => this.#reportReadOverflow(info),
    });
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
      droppedLines: this.#droppedLinesTotal(buffer.droppedLines),
    };
  }

  /**
   * 挂上落盘写入器。
   *
   * 写入器是同步入队的：`#appendLines` 调它不会把串口读取路径变成异步，也不等
   * 界面消费。队列满时写入器通过 `holdReading` 按住串口读（回压），而不是丢行。
   *
   * @param {{
   *   appendLines: (lines: Array<object>) => { accepted?: number, rejected?: number },
   *   stats?: () => { linesAccepted?: number, linesPersisted?: number, linesDurable?: number, queuedBytes?: number },
   * } | null} persister
   */
  setLinePersister(persister) {
    if (persister === null || persister === undefined) {
      this.#linePersister = null;
      return;
    }
    if (typeof persister.appendLines !== 'function') {
      throw new TypeError('line persister must provide appendLines()');
    }
    this.#linePersister = persister;
  }

  /**
   * 落盘诊断（三个口径 + 崩溃窗口）：
   * - `acceptedLines`：已交给写队列（同步入队成功）；
   * - `persistedLines`：已写进文件（还没 fsync，断电可能丢）；
   * - `durableLines`：已 fsync 过（断电后能读回的那部分）；
   * - `crashWindowMs`：**崩溃最多丢最近这么多毫秒**（= fsync 间隔，默认 1000）。
   *
   * 只有 `durableLines` 能叫「已经持久化」。
   */
  getPersistenceStats() {
    const writer = typeof this.#linePersister?.stats === 'function' ? this.#linePersister.stats() : null;
    return {
      attached: this.#linePersister !== null,
      acceptedLines: Number.isInteger(writer?.linesAccepted) ? writer.linesAccepted : this.#enqueuedLines,
      persistedLines: Number.isInteger(writer?.linesPersisted) ? writer.linesPersisted : 0,
      durableLines: Number.isInteger(writer?.linesDurable) ? writer.linesDurable : 0,
      rejectedLines: this.#persistRejectedLines,
      queuedBytes: Number.isInteger(writer?.queuedBytes) ? writer.queuedBytes : 0,
      maxQueuedBytes: Number.isInteger(writer?.maxQueuedBytes) ? writer.maxQueuedBytes : 0,
      fsyncIntervalMs: Number.isInteger(writer?.fsyncIntervalMs) ? writer.fsyncIntervalMs : 0,
      crashWindowMs: Number.isInteger(writer?.crashWindowMs) ? writer.crashWindowMs : 0,
      drainTimedOut: writer?.drainTimedOut === true,
      failure: this.#persistFailure === null ? null : { ...this.#persistFailure },
    };
  }

  /**
   * 落盘失败的上报口。
   *
   * 复用既有 `dropped` 帧口径，只新增 `cause: 'persist-failed'`：面板的「已丢弃
   * N 行」提示会亮，不会静默降级成「只在内存里跑」。只报第一下，之后的行数持续
   * 累进 `droppedLines` 总账，避免磁盘满时每 33ms 刷一帧。
   *
   * 行为选择：上报后**继续读**，不为此暂停串口。理由在自测记录里：磁盘满/权限
   * 是外部状态，暂停读取只会让设备端堆到溢出、把「没落盘」变成「连界面也看不到」，
   * 与本卡要解决的问题相反。
   *
   * @param {{ code?: string, message?: string }} failure
   * @param {number} [lines] 这一下确认没能落盘的行数
   */
  notePersistFailure(failure, lines = 0) {
    const code = typeof failure?.code === 'string' && failure.code !== '' ? failure.code : 'logs/write-failed';
    const message = typeof failure?.message === 'string' && failure.message !== ''
      ? failure.message
      : '日志落盘失败';
    if (this.#persistFailure === null) this.#persistFailure = { code, message };
    const count = Number.isInteger(lines) && lines > 0 ? lines : 0;
    // 写入器报来的 `lostLines` 是「到目前为止一共丢了多少」的权威值（累加计数），
    // 所以这里取较大值而不是相加：相加会把同一批行算两遍（评审的 4001 vs 4000）。
    if (count > this.#persistRejectedLines) this.#persistRejectedLines = count;
    if (this.#persistFailureAnnounced) return;
    this.#persistFailureAnnounced = true;
    // 先送掉已攒的界面帧，保证 dropped 帧排在它讲的那些行之后。
    this.#flushDataFrame();
    this.#emit({
      type: 'dropped',
      cause: 'persist-failed',
      code,
      count,
      total: this.#droppedLinesTotal(),
      message: `日志落盘失败，已停止写盘：${message}`,
    });
  }

  /**
   * 源头回压的入口：某个消费者（一条 WebSocket）收不动时按住这条会话的读取。
   *
   * 按 token 记名，所以同一会话的多个消费者互不干扰、不同会话也互不干扰：
   * 全部放开才恢复读取。返回 true 表示这一下真的停住了串口。
   *
   * @param {string} token
   * @returns {boolean}
   */
  holdReading(token) {
    return this.#readBackpressure.hold(token);
  }

  /** 某个消费者恢复消费（或断开），放开它按住的读取。 */
  releaseReading(token) {
    const released = this.#readBackpressure.release(token);
    // 最后一个消费者也走了：暂停期间攒下的行必须立刻送给新订阅者/重连的客户端，
    // 不能等下一次 33ms 心跳。
    if (released) this.#flushDataFrame();
    return released;
  }

  /** 读取回压的当前状态与最近一次暂停/恢复的事实（自测与排障用）。 */
  getReadBackpressure() {
    return this.#readBackpressure.snapshot();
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
    // 烧录挂起要交出端口：暂停中这样做同样会丢掉驱动里的尾巴，先记账。
    this.#accountPausedDiscard('suspend-while-paused');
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
    // 暂停中关闭会把驱动里的尾巴 purge 掉：先把这笔账记上，再放开读取/释放端口。
    this.#accountPausedDiscard('close-while-paused');
    // 关闭必须放开读取：留下「永远暂停」的会话，下次打开就是读不到数据。
    this.#readBackpressure.reset();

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
      // 帧里必须带 code：同一条「断开失败」，驱动握句柄和读端进程没退出，处置不是一回事。
      this.#setState('error', normalized.message, normalized.code);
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
    // 端口要走了：暂停状态跟着作废（没有端口就没有「暂停」），但消费者按住的
    // 意向保留——重连后 #setState('connected') 会重新按住。
    this.#readBackpressure.detach();
    for (const unsubscribe of this.#transportUnsubscribers.splice(0)) {
      try {
        unsubscribe?.();
      } catch {
        // Cleanup must not mask the session error.
      }
    }
  }

  /** 按住串口读取。返回 false 表示眼下没有可暂停的端口。 */
  #pauseTransportReading() {
    const transport = this.#transport;
    if (transport === null || typeof transport.pauseReading !== 'function') return false;
    // 先把「暂停前这一刻的吞吐」记下来：暂停期间没有新字节，每秒的 stats 只会
    // 把实测吞吐刷成 0，之后估算就没基准了。
    this.#bytesPerSecondAtPause = this.#observedBytesPerSecond > 0
      ? this.#observedBytesPerSecond
      : readBytesPerSecond(this.baudRate);
    try {
      return transport.pauseReading() !== false;
    } catch {
      return false;
    }
  }

  #resumeTransportReading() {
    const transport = this.#transport;
    if (transport === null || typeof transport.resumeReading !== 'function') return;
    try {
      transport.resumeReading();
    } catch {
      // 端口可能已经拔了：恢复只是尽力而为，不能让收尾流程报错。
    }
  }

  /**
   * 暂停到达安全窗口上限：读取闸门已经**先放行**，这里负责把这件事说清楚。
   *
   * 丢字节怎么算：不是「暂停比安全窗口晚了几毫秒」（那只是迟到量），而是
   * **这一段的到达量 − 真正读走的字节 − 起点还空着的容量**。闸门给的区间起点有两种：
   * - 上一段是自动放行：起点就是放行那一刻，那时驱动是满的（余量 0），所以
   *   `intervalReadBytes` 里包含了放行窗口里真正交货的字节。驱动**排不空**时
   *   （resume 之后一个字节都没交货）放行窗口里丢的那批也会被算进来。
   * - 否则：区间就是这段暂停，起点按「驱动已排空」给整个吸收容量。
   *
   * 为什么 0 就报 0：正常放行时公式是 `到达 ≈ 容量 + 放行窗口的新字节`、
   * `读走 = 容量 + 放行窗口的新字节`，差出来只剩迟到那几毫秒，通常算成 0 字节。
   * 这时如实报 0，不许凑成 1 行——凑出来的数会让「已丢弃 N 行」在放行之后还一直
   * 涨，把「晚一点到、能补上」冤枉成「丢了、补不回」，这正好是这张卡要消灭的误判。
   * 反过来，排不空时这个公式算出来的就是真丢，不会重新少报。
   *
   * 告警仍然要发：上限确实被按到了（`pausedMs >= safePauseMs`），这一个事实本身
   * 就该留痕；只是文案必须写明「已先放行、此后分批放行」，不能只说一句「溢出」。
   */
  #reportReadOverflow({
    pausedMs,
    safePauseMs: safeMs,
    releasedMs,
    intervalMs = pausedMs,
    intervalReadBytes = 0,
    freeCapacityBytes = PAUSED_READ_CAPACITY_BYTES,
  }) {
    const bytesPerSecond = this.#estimateBytesPerSecond();
    const arrivedBytes = Math.max(0, Math.round((bytesPerSecond * Math.max(0, intervalMs)) / 1000));
    const readBytes = Math.max(0, Math.round(intervalReadBytes));
    const freeBytes = Math.max(0, Math.round(freeCapacityBytes));
    const lostBytes = Math.max(0, arrivedBytes - readBytes - freeBytes);
    const estimatedLines = lostBytes > 0 ? this.#linesForBytes(lostBytes) : 0;
    this.#readOverflowLines += estimatedLines;
    const estimateNote = `（估算基准 ${Math.round(bytesPerSecond)} B/s、实测平均行长 ${this.#averageLineBytes().toFixed(1)} B）`;
    this.#emit({
      type: 'dropped',
      count: estimatedLines,
      total: this.#droppedLinesTotal(),
      cause: 'read-paused-overflow',
      estimated: true,
      // 到点先放行是这个事件的语义本身：看到这条的人要知道「已经救回来了」，
      // 而不是照着老文案以为口子还按着、字节还在丢。
      released: true,
      releasedMs,
      pausedMs,
      safePauseMs: safeMs,
      // 记账的三个原始量都带上，便于复核这条估算是不是站得住。
      intervalMs: Math.round(intervalMs),
      arrivedBytes,
      readBytes,
      freeCapacityBytes: freeBytes,
      estimatedBytes: lostBytes,
      bytesPerSecond,
      averageLineBytes: this.#averageLineBytes(),
      message: `读取已暂停 ${Math.round(pausedMs)}ms，达到驱动缓冲能吸收的安全窗口上限 ${Math.round(safeMs)}ms；`
        + `已先放行读取 ${releasedMs}ms 再发本条告警，此后按「安全窗口 + ${releasedMs}ms 放行」分批放行、不再无限期按住读取；`
        + `自上次放行起 ${Math.round(intervalMs)}ms 内到达约 ${arrivedBytes} B、读走 ${readBytes} B、起点余量 ${freeBytes} B，`
        + (estimatedLines > 0
          ? `约 ${estimatedLines} 行已在设备/驱动侧丢弃${estimateNote}`
          : `没有可算的驱动侧丢字节${estimateNote}`),
    });
  }

  /**
   * 暂停中丢掉驱动里的尾巴：close / 烧录挂起 / 端口丢失，三条路径都要记账。
   *
   * close 会 purge 是既有 `U-serial-close-rx-abort` 卡的明确语义（断开就是立刻放手，
   * 尾巴故意丢掉），本卡不改它；但**不许静默**——「断开即冻结」那张卡的重拉对账靠
   * `snapshot.droppedLines` 的增量判「缺了多少」，不记账它就只能落到 `unknown`
   * （用户看到「断开期间可能有未显示的数据」，而我们其实能给出量级）。
   *
   * 估算式：`吞吐 × 暂停时长 − 暂停期间已读原始字节`，再按链路吸收容量封顶
   * （驱动里最多存得下这么多；超出部分在暂停期间已按溢出告警记过账）。
   *
   * 估算为 0 时**照样发帧**，并把 `quantity` 标成 `unknown`：
   * - 这个算式 ≤ 0 只说明「暂停期间的在途读取已经把估算吃掉了」，**不等于驱动里
   *   真的没有剩余字节**（操作系统不透出驱动队列长度）；
   * - 所以既不许静默跳过（以前那条 `return` 就是「真的清了字节却一条帧都不发」），
   *   也不许报一个精确的 0 或编一个数——如实标「数量未知」，`estimatedBytes` 为
   *   `null`，行数按至少 1 行（客户端提示与丢行总账需要的最小下限）。
   *
   * @param {'close-while-paused' | 'suspend-while-paused' | 'lost-while-paused'} cause
   */
  #accountPausedDiscard(cause) {
    const episode = this.#readBackpressure.currentEpisode();
    if (episode === null) return;
    // 同一段暂停只记一次账：close / 烧录挂起 / 端口丢失三条路径可能前后脚都被
    // 触发（例如端口先自己断了，随后用户又点了断开）。
    if (episode.id === this.#accountedEpisodeId) return;
    this.#accountedEpisodeId = episode.id;
    const bytesPerSecond = this.#estimateBytesPerSecond();
    const arrivedBytes = Math.round((bytesPerSecond * episode.pausedMs) / 1000);
    const estimatedBytes = Math.min(
      PAUSED_READ_CAPACITY_BYTES,
      Math.max(0, arrivedBytes - episode.bytesRead),
    );
    const quantity = estimatedBytes > 0 ? 'estimated' : 'unknown';
    const lines = quantity === 'estimated' ? this.#linesForBytes(estimatedBytes) : 1;
    this.#readPurgedLines += lines;
    const label = PAUSED_DISCARD_LABELS[cause] ?? '丢弃';
    const frame = {
      type: 'dropped',
      count: lines,
      total: this.#droppedLinesTotal(),
      cause,
      estimated: true,
      // `estimated` 只说「这不是实测值」；能不能给出数看 `quantity`：
      // estimated → 有正数估算；unknown → 数量未知（estimatedBytes 为 null）。
      quantity,
      pausedMs: episode.pausedMs,
      estimatedBytes: quantity === 'estimated' ? estimatedBytes : null,
      bytesPerSecond,
      averageLineBytes: this.#averageLineBytes(),
    };
    frame.message = quantity === 'estimated'
      ? `暂停中${label}：驱动里约 ${estimatedBytes} 字节（约 ${lines} 行）未读出即被丢弃`
        + `（估算基准 ${Math.round(bytesPerSecond)} B/s、实测平均行长 ${this.#averageLineBytes().toFixed(1)} B）`
      : `暂停中${label}：驱动/流缓冲里可能还有未读出的字节，但数量未知`
        + `（估算到达量 ${arrivedBytes} B ≤ 暂停期间已读 ${episode.bytesRead} B，操作系统的驱动队列长度不透出），`
        + `按至少 ${lines} 行记账`;
    this.#emit(frame);
  }

  /**
   * 估算用的字节率：优先「暂停前实测吞吐」，没有历史才退回标称码率。
   *
   * 为什么不能只用码率：USB CDC 设备（ESP32 原生 USB 就是一例）的 baudRate 只是
   * 名义值，实际吞吐可以差一个量级；用实测值才不会把「丢了 40 KB」说成「丢了 4 KB」。
   */
  #estimateBytesPerSecond() {
    if (this.#bytesPerSecondAtPause > 0) return this.#bytesPerSecondAtPause;
    return readBytesPerSecond(this.baudRate);
  }

  /** 本会话实测的平均行长（字节），用于把估算字节折成行数。 */
  #averageLineBytes() {
    return this.#totalLines > 0 ? Math.max(1, this.#totalBytes / this.#totalLines) : 80;
  }

  /** 估算字节对应的行数：至少 1 行，因为「有字节没读出」本身就是事实。 */
  #linesForBytes(bytes) {
    return Math.max(1, Math.ceil(Math.max(0, bytes) / this.#averageLineBytes()));
  }

  /** 丢行总账：环形缓冲挤出 + 读取暂停溢出 + 暂停中关闭 purge + 落盘失败，都「重载也补不回」。 */
  #droppedLinesTotal(bufferDroppedLines = this.#buffer.getStats().droppedLines) {
    return bufferDroppedLines + this.#readOverflowLines + this.#readPurgedLines + this.#persistRejectedLines;
  }

  /**
   * 把这一批行交给写入器。
   *
   * 位置在 `#queueDataFrame` **之前**、并且与界面消费完全无关：这就是「存和推」
   * 解耦的落点。
   *
   * 计数只有一个来源：写入器的 `linesLost` 通过 `onFailure` 报过来（作为基数），
   * 之后**没有被写入器计入**的拒绝才由这里补加（`reported: false`）。
   * 第一批被拒的行在两种来源里都出现，所以必须只算一次——否则会话总账会比
   * 写入器多出正好「首批被拒行数」（评审实测 4001 vs 4000、3 vs 2）。
   */
  #persistLines(lines) {
    const persister = this.#linePersister;
    if (persister === null || lines.length === 0) return;
    let rejected = 0;
    let accepted = 0;
    let reported = false;
    try {
      const result = persister.appendLines(lines);
      rejected = Number.isInteger(result?.rejected) ? result.rejected : 0;
      accepted = Number.isInteger(result?.accepted) ? result.accepted : (rejected > 0 ? 0 : lines.length);
      reported = result?.reported === true;
    } catch (error) {
      rejected = lines.length;
      // 走到这里说明写入器连「拒绝」都抛了：它没记过这一批，会话侧自己记。
      if (this.#persistFailureAnnounced) this.#persistRejectedLines += rejected;
      else this.notePersistFailure({ code: 'logs/write-failed', message: errorMessage(error) }, rejected);
      return;
    }
    this.#enqueuedLines += accepted;
    if (rejected <= 0) return;
    // 写入器已经把这一批算进 `linesLost` 并通过 onFailure 报过来了：不许再加一次。
    if (reported) return;
    if (this.#persistFailureAnnounced) this.#persistRejectedLines += rejected;
    else this.notePersistFailure(this.#persistFailure ?? { code: 'logs/write-failed', message: '日志落盘失败' }, rejected);
  }

  #handleData(chunk) {
    this.#markSeen();
    this.#receivedBytes += Buffer.isBuffer(chunk) ? chunk.length : (chunk?.length ?? 0);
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
    // 端口自己没了：暂停中寄存的尾巴跟着句柄一起消失，记账后再收尾。
    this.#accountPausedDiscard('lost-while-paused');
    this.#readBackpressure.detach();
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
    // 设备丢了：暂停中寄存的尾巴也跟着没了，记账后再交还端口。
    this.#accountPausedDiscard('lost-while-paused');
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
    // 重连同样要先把端口交出去：暂停中寄存的尾巴跟着旧句柄消失，记账后再放。
    this.#accountPausedDiscard('lost-while-paused');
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
    // 落盘先行：这一行能不能留下，只取决于磁盘，不取决于后面有没有人订阅。
    this.#persistLines(lines);
    const bytes = [];
    for (const line of lines) bytes.push(Buffer.byteLength(line.text, 'utf8'));
    let total = 0;
    for (const value of bytes) total += value;
    this.#totalLines += lines.length;
    this.#totalBytes += total;

    const dropped = this.#buffer.append(lines);
    if (coalesce) {
      this.#queueDataFrame(lines, bytes, dropped);
      return;
    }
    // Transmit and flash lines skip the batch, so anything received earlier
    // must reach viewers first; otherwise a TX line lands above the RX lines it
    // followed in the device stream.
    this.#flushDataFrame();
    for (const frame of splitDataFrame(lines, MAX_PENDING_DATA_LINES, bytes, MAX_PENDING_DATA_BYTES)) {
      this.#emit(frame);
    }
    if (dropped > 0) {
      this.#emit({
        type: 'dropped',
        count: dropped,
        total: this.#droppedLinesTotal(),
      });
    }
  }

  /**
   * Hold received lines until the next flush tick. The ring buffer already has
   * them, so a snapshot is never stale; only the incremental `data` frames are
   * batched. A large burst flushes at once instead of waiting, so latency and
   * frame size stay bounded in both directions.
   */
  #queueDataFrame(lines, lineBytes, dropped) {
    for (const [index, line] of lines.entries()) {
      this.#pendingData.push(line);
      this.#pendingDataLineBytes.push(lineBytes[index]);
      this.#pendingDataBytes += lineBytes[index];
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
    const lineBytes = this.#pendingDataLineBytes;
    const dropped = this.#pendingDataDropped;
    if (lines.length === 0 && dropped === 0) return;
    this.#pendingData = [];
    this.#pendingDataLineBytes = [];
    this.#pendingDataBytes = 0;
    this.#pendingDataDropped = 0;

    // 一个 chunk 一次读出几千行时，整段当一帧会打破「一帧最多 2000 行 /
    // 256 KiB」——渲染侧是按帧做预算的，所以这里按硬上限切开发。
    for (const frame of splitDataFrame(lines, MAX_PENDING_DATA_LINES, lineBytes, MAX_PENDING_DATA_BYTES)) {
      this.#emit(frame);
    }
    if (dropped > 0) {
      this.#emit({
        type: 'dropped',
        count: dropped,
        total: this.#droppedLinesTotal(),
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
      droppedLines: this.#droppedLinesTotal(snapshot.droppedLines),
    };
    return frame;
  }

  #startStats() {
    this.#stopStats();
    this.#statsLastAt = Date.now();
    this.#statsLastBytes = this.#totalBytes;
    this.#statsLastLines = this.#totalLines;
    this.#statsLastReceivedBytes = this.#receivedBytes;
    this.#observedBytesPerSecond = 0;
    this.#bytesPerSecondAtPause = 0;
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
    // 原始字节口径的实测吞吐：暂停/关闭时按它估算「期间到达了多少字节」。
    const receivedBytes = this.#receivedBytes - this.#statsLastReceivedBytes;
    this.#statsLastReceivedBytes = this.#receivedBytes;
    if (elapsed > 0) this.#observedBytesPerSecond = Math.round(receivedBytes / elapsed);

    this.#emit({
      type: 'stats',
      bytesPerSecond,
      linesPerSecond,
      totalBytes: this.#totalBytes,
      totalLines: this.#totalLines,
      droppedLines: this.#droppedLinesTotal(),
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
    // 新端口刚连上：还有消费者按着就立刻把读取停住，别先灌一批再停。
    if (state === 'connected') this.#readBackpressure.reapply();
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

/**
 * 把一批行按「一帧最多多少行 / 多少字节」切开。
 *
 * 合帧上限（MAX_PENDING_DATA_LINES / MAX_PENDING_DATA_BYTES）只保证「攒到上限
 * 就立刻发」，并没有保证「一次 push 进来的几千行不会被整段发成一帧」。渲染侧
 * 是按帧做预算的，所以这里补上硬上限：环形缓冲再大、一次读进几万行，任何一帧
 * 也不会超过上限。
 */
function splitDataFrame(lines, maxLines, lineBytes, maxBytes = 0) {
  if (!Array.isArray(lines) || lines.length === 0) return [];
  const lineLimit = Number.isInteger(maxLines) && maxLines > 0 ? maxLines : lines.length;
  const byteLimit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : Number.POSITIVE_INFINITY;
  // 缺参时按行文本现算，而不是当成 0——当成 0 会静默绕过字节上限，将来新增调用点
  // 忘了传就再也守不住「一帧最多 256 KiB」。
  const bytesOf = (index) => {
    const given = lineBytes?.[index];
    if (Number.isFinite(given)) return given;
    const text = lines[index]?.text;
    return typeof text === 'string' ? Buffer.byteLength(text, 'utf8') : 0;
  };
  const frames = [];
  let start = 0;
  while (start < lines.length) {
    let end = Math.min(lines.length, start + lineLimit);
    let bytes = 0;
    for (let index = start; index < end; index += 1) bytes += bytesOf(index);
    // 字节超了就从尾巴上退，但至少留一行：单行本身就可能比一个小上限还长。
    while (end > start + 1 && bytes > byteLimit) {
      end -= 1;
      bytes -= bytesOf(end);
    }
    frames.push({ type: 'data', lines: lines.slice(start, end) });
    start = end;
  }
  return frames;
}

function delayOf(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

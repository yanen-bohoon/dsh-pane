// 源头回压实测：消费者停摆 → 串口读取暂停 → 恢复。
//
// 走的都是真代码：真 `SerialSession`、真 `SerialLogService`、真 `host/stream.js`
// 的水位闸门与 8 MiB 兜底。只有两件是替身——串口传输层（模拟一个带容量的驱动
// 缓冲，绝不碰真实设备）与消费者（用 `bufferedAmount` 的涨落表示浏览器读得动
// 读不动）。
//
//   node scripts/bench-serial-read-backpressure.mjs
import { SerialSession } from '../host/serial-session.js';
import { SerialLogService } from '../host/serial-service.js';
import { registerSerialLogStream } from '../host/stream.js';
import {
  READ_BACKPRESSURE_HIGH_WATERMARK_BYTES,
  READ_BACKPRESSURE_LOW_WATERMARK_BYTES,
  safeReadPauseMs,
} from '../host/read-backpressure.js';

const BAUD_RATE = Number(process.argv[2] ?? 115200);
const DRIVER_CAPACITY_BYTES = Number(process.argv[3] ?? 4 * 1024 * 1024);
const LINES_PER_TICK = 500;
const TICK_MS = 20;
const LINE_CHARS = 80;
const STALL_MS = 800;
const DRAIN_BYTES_PER_TICK = 1024 * 1024;

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const lineText = (index) => {
  const prefix = `L${index}`;
  return `${prefix}${'.'.repeat(Math.max(0, LINE_CHARS - prefix.length))}`;
};
const chunkOf = (firstIndex, count) => Buffer.from(
  `${Array.from({ length: count }, (_, offset) => lineText(firstIndex + offset)).join('\r\n')}\r\n`,
  'utf8',
);

/** FNV-1a：整段行序列的校验和。 */
function sequenceDigest(lines) {
  let hash = 0x811c9dc5;
  for (const line of lines) {
    for (let index = 0; index < line.length; index += 1) {
      hash ^= line.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    hash ^= 10;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** 第一处不一致的位置；完全一致返回 null。 */
function firstMismatch(actual, expected) {
  const shared = Math.min(actual.length, expected.length);
  for (let index = 0; index < shared; index += 1) {
    if (actual[index] !== expected[index]) {
      return { index, actual: actual[index], expected: expected[index] };
    }
  }
  if (actual.length === expected.length) return null;
  return { index: shared, actual: actual[shared] ?? '<missing>', expected: expected[shared] ?? '<extra>' };
}

/** 假串口：暂停后读真的停下，字节堆在模拟的驱动 RX 缓冲里，满了就是真的丢。 */
class DriverBufferedTransport {
  constructor({ driverCapacityBytes }) {
    this.driverCapacityBytes = driverCapacityBytes;
    this.opened = false;
    this.paused = false;
    this.pauseCount = 0;
    this.resumeCount = 0;
    this.pausedAt = null;
    this.resumedAt = null;
    this.pending = [];
    this.pendingBytes = 0;
    this.overflowBytes = 0;
    // 原始字节层读数：onData 触发几次、交出多少字节（暂停期间必须是 0）。
    this.deliveredCalls = 0;
    this.deliveredBytes = 0;
    this.deliveredWhilePaused = 0;
    this.deliveredCallsWhilePaused = 0;
    this.dataListener = null;
    this.errorListener = null;
    this.closeListener = null;
  }

  async open() { this.opened = true; }

  async close() { this.opened = false; this.closeListener?.(); }

  onData(listener) { this.dataListener = listener; return () => { this.dataListener = null; }; }

  onError(listener) { this.errorListener = listener; return () => { this.errorListener = null; }; }

  onClose(listener) { this.closeListener = listener; return () => { this.closeListener = null; }; }

  async setSignals() {}

  async write(buffer) { return { bytesWritten: buffer.length }; }

  pauseReading() {
    if (!this.opened || this.paused) return false;
    this.paused = true;
    this.pauseCount += 1;
    this.pausedAt = Date.now();
    return true;
  }

  resumeReading() {
    if (!this.paused) return;
    this.paused = false;
    this.resumeCount += 1;
    this.resumedAt = Date.now();
    // 恢复读取：驱动缓冲里攒下的字节按原顺序交出来，一个都不丢。
    if (this.pending.length === 0) {
      this.pendingBytes = 0;
      return;
    }
    const all = Buffer.concat(this.pending, this.pendingBytes);
    this.pending = [];
    this.pendingBytes = 0;
    this.#deliver(all);
  }

  deviceWrite(chunk) {
    if (!this.paused) {
      this.#deliver(chunk);
      return;
    }
    const room = Math.max(0, this.driverCapacityBytes - this.pendingBytes);
    const accepted = chunk.subarray(0, Math.min(room, chunk.length));
    if (accepted.length > 0) {
      this.pending.push(accepted);
      this.pendingBytes += accepted.length;
    }
    const lost = chunk.length - accepted.length;
    if (lost > 0) this.overflowBytes += lost;
  }

  #deliver(chunk) {
    this.deliveredCalls += 1;
    this.deliveredBytes += chunk.length;
    if (this.paused) {
      this.deliveredCallsWhilePaused += 1;
      this.deliveredWhilePaused += chunk.length;
    }
    this.dataListener?.(chunk);
  }
}

class FakeWebSocket {
  constructor() {
    this.sent = [];
    this.bytes = 0;
    this.bufferedAmount = 0;
    this.handlers = new Map();
  }

  on(event, handler) { this.handlers.set(event, [...this.handlers.get(event) ?? [], handler]); }

  send(payload) {
    this.sent.push(payload);
    this.bytes += Buffer.byteLength(payload, 'utf8');
    this.bufferedAmount += Buffer.byteLength(payload, 'utf8');
  }

  close() { for (const handler of this.handlers.get('close') ?? []) handler(); }
}

const routes = [];
const sockets = [];
class FakeWebSocketServer {
  constructor() { sockets.length = 0; }

  handleUpgrade(request, socket, head, callback) {
    const ws = new FakeWebSocket();
    sockets.push(ws);
    callback(ws);
  }

  close() {}
}

const transport = new DriverBufferedTransport({ driverCapacityBytes: DRIVER_CAPACITY_BYTES });
const service = new SerialLogService({
  catalog: { list: async () => [] },
  createSession: (options) => new SerialSession({ ...options, transport }),
});
const session = await service.open({ path: 'COM3', baudRate: BAUD_RATE });
registerSerialLogStream({
  webServer: { registerUpgrade: (route) => { routes.push(route); return () => {}; } },
  connection: { admitConnection: () => ({ peer: { id: 'bench' }, release: () => {} }) },
  service,
  WebSocketServer: FakeWebSocketServer,
  watermarkPollMs: 20,
});
await routes[0].handler(
  { url: `/serialLog/stream?sessionId=${session.id}` },
  { write() {}, once() {}, destroy() {} },
  Buffer.alloc(0),
);
const ws = sockets[0];

const t0 = Date.now();
const events = [];
const at = (label) => events.push({ ms: Date.now() - t0, label });
const samples = [];
let written = 0;
let stallEndsAt = Date.now() + STALL_MS;
let pausedSince = null;
let pauseSnapshot = null;
let resumeSnapshot = null;

at('start: consumer drains, device pours');
let ticking = true;
const ticker = (async () => {
  while (ticking) {
    // 三个阶段：设备不停灌（消费者停摆）→ 设备继续灌、字节堆在驱动缓冲 →
    // 消费者恢复把积压读走、驱动缓冲里的字节被读完。
    if (Date.now() < stallEndsAt) {
      const chunk = chunkOf(written, LINES_PER_TICK);
      transport.deviceWrite(chunk);
      written += LINES_PER_TICK;
      session.flushPendingData();
    } else {
      ws.bufferedAmount = Math.max(0, ws.bufferedAmount - DRAIN_BYTES_PER_TICK);
    }

    const snapshot = {
      ms: Date.now() - t0,
      bufferedKiB: +(ws.bufferedAmount / 1024).toFixed(1),
      readPaused: transport.paused,
      driverPendingBytes: transport.pendingBytes,
      sessionTotalBytes: session.getStats().totalBytes,
      framesSent: ws.sent.length,
    };
    samples.push(snapshot);

    if (transport.paused && pausedSince === null) {
      pausedSince = Date.now();
      pauseSnapshot = { ...snapshot, pausedAt: transport.pausedAt };
      at(`paused at buffered=${snapshot.bufferedKiB} KiB (high watermark ${(READ_BACKPRESSURE_HIGH_WATERMARK_BYTES / 1024).toFixed(0)} KiB)`);
    }
    if (transport.resumedAt !== null && resumeSnapshot === null) {
      resumeSnapshot = { ...snapshot, episode: session.getReadBackpressure().lastEpisode };
      at(`resumed at buffered=${snapshot.bufferedKiB} KiB (low watermark ${(READ_BACKPRESSURE_LOW_WATERMARK_BYTES / 1024).toFixed(0)} KiB)`);
    }

    if (resumeSnapshot !== null && !transport.paused && ws.bufferedAmount === 0) break;
    await sleep(TICK_MS);
  }
  ticking = false;
})();
await ticker;

// 让恢复后把驱动缓冲里的字节读完再收尾。
session.flushPendingData();

// 逐行比对序列（不是只比总数）：设备写下的每一行按顺序 vs 客户端 data 帧里
// 按顺序收到的每一行。快照是重发，单独数，不进这条等式。
const expectedLines = Array.from({ length: written }, (_, index) => lineText(index));
const receivedLines = [];
let snapshotLines = 0;
let droppedLines = 0;
let droppedFrames = 0;
for (const payload of ws.sent) {
  const frame = JSON.parse(payload);
  if (frame.type === 'snapshot' && Array.isArray(frame.lines)) {
    snapshotLines += frame.lines.length;
  }
  if (frame.type === 'data' && Array.isArray(frame.lines)) {
    for (const line of frame.lines) receivedLines.push(line.text);
  }
  if (typeof frame.streamDroppedLines === 'number') {
    droppedLines = frame.streamDroppedLines;
    droppedFrames = frame.streamDroppedFrames;
  }
}

const mismatch = firstMismatch(receivedLines, expectedLines);
const digestReceived = sequenceDigest(receivedLines);
const digestExpected = sequenceDigest(expectedLines);
const continuous = mismatch === null && digestReceived === digestExpected;

const report = {
  inputs: {
    baudRate: BAUD_RATE,
    driverCapacityBytes: DRIVER_CAPACITY_BYTES,
    highWatermarkBytes: READ_BACKPRESSURE_HIGH_WATERMARK_BYTES,
    lowWatermarkBytes: READ_BACKPRESSURE_LOW_WATERMARK_BYTES,
    safePauseMs: safeReadPauseMs(BAUD_RATE),
  },
  events,
  pauseSequence: samples
    .filter((sample, index) => sample.readPaused || samples[index - 1]?.readPaused === true || index % 10 === 0)
    .map((sample) => ({
      ms: sample.ms,
      bufferedKiB: sample.bufferedKiB,
      readPaused: sample.readPaused,
      driverPendingKiB: +(sample.driverPendingBytes / 1024).toFixed(1),
      sessionTotalKiB: +(sample.sessionTotalBytes / 1024).toFixed(1),
      framesSent: sample.framesSent,
    })),
  paused: pauseSnapshot,
  resumed: resumeSnapshot,
  sequence: {
    written: expectedLines.length,
    received: receivedLines.length,
    snapshotLines,
    digestExpected,
    digestReceived,
    firstMismatch: mismatch,
    identical: continuous,
  },
  rawBytes: {
    deliveredCalls: transport.deliveredCalls,
    deliveredBytes: transport.deliveredBytes,
    deliveredWhilePaused: transport.deliveredWhilePaused,
    deliveredCallsWhilePaused: transport.deliveredCallsWhilePaused,
  },
  totals: {
    linesWritten: written,
    linesReceived: receivedLines.length,
    continuous,
    droppedLines,
    droppedFrames,
    driverOverflowBytes: transport.overflowBytes,
    pauseCount: transport.pauseCount,
    resumeCount: transport.resumeCount,
    holdCountAfter: session.getReadBackpressure().holdCount,
  },
};

console.log(JSON.stringify(report, null, 2));

let failed = false;
if (transport.pauseCount !== 1 || transport.resumeCount !== 1) {
  console.error('FAIL: 一次停摆应当只按一次、只放一次');
  failed = true;
}
if (droppedLines !== 0 || droppedFrames !== 0) {
  console.error('FAIL: 停摆期间出现了帧级丢数据');
  failed = true;
}
if (!continuous) {
  console.error(`FAIL: 行序列不连续（写 ${expectedLines.length} / 收 ${receivedLines.length}，首个差异 ${JSON.stringify(mismatch)}）`);
  failed = true;
}
if (transport.deliveredCallsWhilePaused !== 0 || transport.deliveredWhilePaused !== 0) {
  console.error('FAIL: 暂停期间传输层还交了字节（说明没有真的停住）');
  failed = true;
}
if (resumeSnapshot?.episode === null || resumeSnapshot?.episode === undefined) {
  console.error('FAIL: 没有留下暂停/恢复的实测记录');
  failed = true;
}
if (resumeSnapshot?.episode?.bytesRead !== 0) {
  console.error('FAIL: 暂停期间读到了字节，说明没有真的停住');
  failed = true;
}
if (transport.overflowBytes !== 0) {
  console.error('FAIL: 驱动缓冲够大时不该溢出');
  failed = true;
}
if (failed) process.exitCode = 1;

await session.close();

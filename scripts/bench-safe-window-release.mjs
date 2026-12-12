// 安全窗口到点「只告警」vs「先放行」两档驱动侧丢字节实测。
//
// 驱动的是真代码：真 `ReadBackpressureGate`（本卡的改动都在里面），真
// `SerialSession`（只用来抓真实告警帧的文案）。只有两件是替身——设备（按码率
// 匀速发字节）与驱动 RX 缓冲（容量取自 `PAUSED_READ_CAPACITY_BYTES`，暂停期间
// 收下的字节停在里，超出容量的当场丢掉且补不回）。
//
// 用法（改后 = 当前工作区；改前 = 70933b5 基线副本）：
//   node scripts/bench-safe-window-release.mjs --baud 921600 --stall-ms 3000
//   node scripts/bench-safe-window-release.mjs --baud 115200 --stall-ms 10000
//   node scripts/bench-safe-window-release.mjs --baud 921600 --tree .p2verify/base70933b5/tree
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const argv = process.argv.slice(2);
const argOf = (name, fallback) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 && argv[index + 1] !== undefined ? argv[index + 1] : fallback;
};

const tree = path.resolve(fileURLToPath(new URL('..', import.meta.url)), argOf('tree', '.'));
const baudRate = Number(argOf('baud', 921600));
const stallMs = Number(argOf('stall-ms', baudRate >= 900000 ? 3000 : 10000));
const TICK_MS = 10;

const load = async (relative) => import(pathToFileURL(path.join(tree, relative)).href);
const {
  PAUSED_READ_CAPACITY_BYTES,
  ReadBackpressureGate,
  safeReadPauseMs,
} = await load('host/read-backpressure.js');
const { SerialSession } = await load('host/serial-session.js');

const rate = baudRate / 10;
const bytesPerTick = Math.round((rate * TICK_MS) / 1000);
const safeMs = safeReadPauseMs(baudRate);
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** 驱动缓冲：暂停期间收不下就是真丢（设备侧缓冲溢出的等价模型）。 */
const driver = { paused: false, pending: 0, lost: 0, delivered: 0, pauseCount: 0, resumeCount: 0 };
const t0 = Date.now();
const events = [];
const at = (label) => events.push({
  ms: Date.now() - t0,
  label,
  pendingBytes: driver.pending,
  lostBytes: driver.lost,
});

const gate = new ReadBackpressureGate({
  pause: () => {
    if (driver.paused) return false;
    driver.paused = true;
    driver.pauseCount += 1;
    at('pause');
    return true;
  },
  resume: () => {
    if (!driver.paused) return;
    driver.paused = false;
    driver.resumeCount += 1;
    at(`resume drained=${driver.pending}`);
    // 恢复读取：驱动里攒下的字节被读走，一个不丢。
    driver.delivered += driver.pending;
    driver.pending = 0;
  },
  safePauseMs: () => safeMs,
  bytesRead: () => driver.delivered,
  onOverflow: (info) => at(
    `overflow pausedMs=${Math.round(info.pausedMs)} excessMs=${info.excessMs} releasedMs=${info.releasedMs} readingNow=${!driver.paused}`,
  ),
});

gate.hold('consumer');
at('hold');
// 设备按「真实经过的时间 × 码率」发字节：Windows 的定时器粒度会把 10 ms 拉长到
// 15 ms 左右，按 tick 数发会让实际码率比标称低三成，估出来的丢字节就不可信了。
const deviceStartedAt = Date.now();
let deviceSent = 0;
const stallUntil = deviceStartedAt + stallMs;
while (Date.now() < stallUntil) {
  const ideal = Math.floor((rate * (Date.now() - deviceStartedAt)) / 1000);
  let due = ideal - deviceSent;
  while (due > 0) {
    const chunk = Math.min(due, bytesPerTick);
    if (driver.paused) {
      const room = Math.max(0, PAUSED_READ_CAPACITY_BYTES - driver.pending);
      const accepted = Math.min(room, chunk);
      driver.pending += accepted;
      driver.lost += chunk - accepted;
    } else {
      driver.delivered += chunk;
    }
    deviceSent += chunk;
    due -= chunk;
  }
  await sleep(TICK_MS);
}
gate.release('consumer');
at('release');
const snapshot = gate.snapshot();

// 真实告警帧（含文案）：用真 SerialSession + 一个假传输，按同一档码率按住读取。
const frames = [];
const fakeTransport = {
  opened: false,
  async open() { this.opened = true; },
  async close() { this.opened = false; },
  onData() { return () => {}; },
  onError() { return () => {}; },
  onClose() { return () => {}; },
  pauseReading() { return this.opened; },
  resumeReading() {},
  async write() { return { bytesWritten: 0 }; },
  async setSignals() {},
};
const session = new SerialSession({
  id: 'bench-safe-window',
  path: 'COM9',
  baudRate,
  transport: fakeTransport,
});
await session.open();
session.subscribe((frame) => {
  if (frame?.cause === 'read-paused-overflow') frames.push(frame);
});
// 造一点「实测平均行长」的底：标称码率下 80 B/行。
session.holdReading('bench');
await sleep(safeMs + 200);
session.releaseReading('bench');
await session.close();

const alerts = frames.map((frame) => ({
  count: frame.count,
  total: frame.total,
  estimatedBytes: frame.estimatedBytes,
  pausedMs: Math.round(frame.pausedMs),
  safePauseMs: frame.safePauseMs,
  released: frame.released === true,
  releasedMs: frame.releasedMs ?? null,
  message: frame.message,
}));

const report = {
  tree,
  inputs: {
    baudRate,
    bytesPerSecond: rate,
    driverCapacityBytes: PAUSED_READ_CAPACITY_BYTES,
    safePauseMs: safeMs,
    stallMs,
    tickMs: TICK_MS,
    bytesPerTick,
  },
  totals: {
    driverOverflowBytes: driver.lost,
    deliveredBytes: driver.delivered,
    pauseCount: driver.pauseCount,
    resumeCount: driver.resumeCount,
    overflows: snapshot.overflows,
    releaseBeforeAlert: events.some((event) => event.label.startsWith('overflow') && event.label.endsWith('readingNow=true')),
  },
  events,
  alerts,
};

console.log(JSON.stringify(report, null, 2));

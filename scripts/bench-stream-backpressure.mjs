// 背压丢帧的可观测性实测：消费者停摆 → 触顶丢帧 → 消费者恢复。
//
// 走的都是真代码：Host 侧是 `host/stream.js` 的发送闸门与记账，Client 侧是
// `client.js` 里的真实模型与面板渲染。只有“消费者”是模拟的（用 bufferedAmount
// 的涨落代表浏览器读取积压），因为这里不接真机、也不动桌面端。
//
//   node scripts/bench-stream-backpressure.mjs
import { registerSerialLogStream } from '../host/stream.js';
import { boot, byClass, flattenText, makeRouter, prepare, renderPanel, sessionList } from '../test/client-harness.mjs';

// 0.65 MB/s 这一档（见 README 表：约 12.9 s 触顶）：帧小一点，客户端解析不成为
// 瓶颈，触顶时间与真实链路同一量级。
const STALL_EXTRA_MS = 2000;
const HARD_TIMEOUT_MS = 60000;
const DRAIN_BYTES_PER_TICK = 1.6 * 1024 * 1024;
const TICK_MS = 50;
const FRAME_MS = 33;
const LINE_CHARS = 80;

const lineText = (frameIndex, lineIndex) => `F${frameIndex}-${lineIndex} ${'x'.repeat(LINE_CHARS)}`.slice(0, LINE_CHARS);
const linesFor = (frameIndex, count) => Array.from({ length: count }, (_, index) => ({
  text: lineText(frameIndex, index),
  hostTime: Date.now(),
}));

class HostWebSocket {
  constructor() {
    this.sent = [];
    this.bufferedAmount = 0;
    this.onSend = () => {};
  }

  on() {}

  send(payload) {
    this.sent.push(payload);
    // 真实 WebSocket 的 send 会先把字节排进发送缓冲；这里用同一份字节数记账。
    this.bufferedAmount += Buffer.byteLength(payload, 'utf8');
    this.onSend(payload);
  }
}

function createHostStream(onSend = null) {
  const routes = [];
  const subscriptions = [];
  let ws = null;
  class FakeWebSocketServer {
    handleUpgrade(request, socket, head, callback) {
      ws = new HostWebSocket();
      // 订阅快照在 handleUpgrade 回调里立刻发出（快照不受闸门限制），所以
      // 转发钩子必须在构造时就接好，否则客户端看不到基线快照。
      if (typeof onSend === 'function') ws.onSend = onSend;
      callback(ws);
    }

    close() {}
  }
  registerSerialLogStream({
    webServer: { registerUpgrade: route => routes.push(route) },
    connection: { admitConnection: () => ({ peer: { id: 'bench' }, release: () => {} }) },
    service: {
      subscribe(sessionId, listener) {
        subscriptions.push({ sessionId, listener });
        listener({
          type: 'snapshot',
          session: { id: sessionId, path: 'COM3', baudRate: 115200 },
          lines: [],
        });
        return () => {};
      },
    },
    WebSocketServer: FakeWebSocketServer,
  });
  return { routes, subscriptions, socket: () => ws };
}

const sleep = ms => new Promise(resolve => { setTimeout(resolve, ms); });

async function openClientStream() {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
  });
  const booted = await prepare(boot({ router }));
  // 真实面板通过 useSyncExternalStore 订阅；静默判据挂在 1 s ticker 上，
  // 所以这里也要有订阅者，否则 ticker 不跑（与产品行为一致）。
  booted.logModel.subscribe(() => {});
  const socket = booted.sockets.filter(item => item.path.includes('sessionId=s1')).at(-1);
  if (!socket) throw new Error('client stream socket missing');
  return { booted, socket };
}

const streamSession = booted => booted.logModel.getSnapshot().sessions.find(session => session.id === 's1');

/** 日志区三条流提示（断流 / 丢行 / 永久丢失）各自的数量与文案。 */
function noticesOf(booted) {
  const { tree } = renderPanel(booted);
  const pane = byClass(tree, 'dsl-pane').find(node => node.props['data-dsl-pane'] === 's1');
  const pick = className => {
    const nodes = byClass(pane, className);
    return { count: nodes.length, text: nodes.length === 0 ? '' : flattenText(nodes[0]) };
  };
  return {
    gap: pick('dsl-presence-stream-gap'),
    silent: pick('dsl-presence-stream-silent'),
    lost: pick('dsl-presence-stream-lost'),
  };
}

async function main() {
  const client = await openClientStream();
  const host = createHostStream(payload => client.socket.message(payload));
  const route = host.routes[0];
  await route.handler({ url: '/serialLog/stream?sessionId=s1' }, { write() {}, once() {}, destroy() {} }, Buffer.alloc(0));
  const ws = host.socket();
  const subscription = host.subscriptions[0];

  const t0 = Date.now();
  const events = [];
  const at = label => events.push({ ms: Date.now() - t0, label });
  let offeredFrames = 0;
  let droppedFrames = 0;
  let offeredLines = 0;
  let offeredBytes = 0;
  let deliveredLines = 0;
  let lastDeliveredBeforeStall = null;
  let recoveryFrame = null;
  let draining = false;

  const drainTimer = setInterval(() => {
    // 停摆阶段消费者一个字节都不读；恢复后才按固定速率读积压。
    if (!draining) return;
    ws.bufferedAmount = Math.max(0, ws.bufferedAmount - DRAIN_BYTES_PER_TICK);
  }, TICK_MS);

  // 0.65 MB/s 这一档（见 README 表：约 12.9 s 触顶）。实测定时器节奏约 24 fps，
  // 一帧 242 行 × 80 字符 ≈ 27 KB，正好落在 0.65 MB/s 量级。
  const linesPerFrame = 242;
  const beforeCount = () => ws.sent.length;
  at('start 0.65MB/s, consumer stalled');
  let frameIndex = 0;
  let firstDropAt = null;
  await new Promise((resolve) => {
    const timeout = setTimeout(() => {
      at('hard timeout: the gate never recovered');
      clearInterval(produce);
      resolve();
    }, HARD_TIMEOUT_MS);
    const produce = setInterval(() => {
      const lines = linesFor(frameIndex, linesPerFrame);
      frameIndex += 1;
      offeredFrames += 1;
      offeredLines += lines.length;
      offeredBytes += Buffer.byteLength(JSON.stringify(lines), 'utf8');
      const sentBefore = beforeCount();
      subscription.listener({ type: 'data', lines });
      if (ws.sent.length > sentBefore) {
        deliveredLines += lines.length;
        if (droppedFrames === 0) lastDeliveredBeforeStall = JSON.parse(ws.sent.at(-1));
        if (droppedFrames > 0 && recoveryFrame === null) {
          recoveryFrame = JSON.parse(ws.sent.at(-1));
          at(`first frame delivered after recovery (buffered ${(ws.bufferedAmount / 1024).toFixed(0)} KiB)`);
        }
      } else {
        if (firstDropAt === null) {
          firstDropAt = Date.now();
          at(`bufferedAmount crossed 8MiB → first drop (${(ws.bufferedAmount / 1024 / 1024).toFixed(1)} MiB)`);
        }
        droppedFrames += 1;
      }
      if (!draining && firstDropAt !== null && Date.now() - firstDropAt >= STALL_EXTRA_MS) {
        draining = true;
        at('consumer recovers: drain 1.6MiB every 50ms');
      }
      if (recoveryFrame !== null) {
        clearInterval(produce);
        clearTimeout(timeout);
        resolve();
      }
    }, FRAME_MS);
  });
  clearInterval(drainTimer);
  at('stop producing');

  // 每秒一次 stats 心跳同样带计数；这里补一帧，确认恢复后即使没有数据也有账。
  subscription.listener({ type: 'stats', bytesPerSecond: 0, linesPerSecond: 0, totalBytes: 0, totalLines: 0, droppedLines: 0 });
  const heartbeat = JSON.parse(ws.sent.at(-1));

  const notice = noticesOf(client.booted);
  const clientSession = streamSession(client.booted);
  const expectedGap = deliveredLines === 0 ? offeredLines : lastDeliveredBeforeStall === null
    ? 0
    : recoveryFrame.streamLines - lastDeliveredBeforeStall.streamLines - (recoveryFrame.lines?.length ?? 0);

  const report = {
    phase: 'stall → drop → recover',
    events,
    offeredFrames,
    droppedFrames,
    offeredLines,
    deliveredLines,
    measuredLinesPerSecond: firstDropAt === null ? 0 : Math.round(offeredLines / ((firstDropAt - t0) / 1000)),
    measuredMBPerSecond: firstDropAt === null
      ? 0
      : +(offeredBytes / (firstDropAt - t0) / 1000).toFixed(2),
    hostReported: {
      streamSeq: recoveryFrame.streamSeq,
      streamLines: recoveryFrame.streamLines,
      streamDroppedFrames: recoveryFrame.streamDroppedFrames,
      streamDroppedLines: recoveryFrame.streamDroppedLines,
    },
    previousDelivered: lastDeliveredBeforeStall === null ? null : {
      streamSeq: lastDeliveredBeforeStall.streamSeq,
      streamLines: lastDeliveredBeforeStall.streamLines,
      lines: lastDeliveredBeforeStall.lines?.length ?? 0,
    },
    clientComputedGap: expectedGap,
    clientNotice: { notices: notice.gap.count, text: notice.gap.text, streamGapLines: clientSession.streamGapLines },
    heartbeatAfterRecovery: {
      streamSeq: heartbeat.streamSeq,
      streamDroppedFrames: heartbeat.streamDroppedFrames,
      streamDroppedLines: heartbeat.streamDroppedLines,
    },
  };

  // 正常速率对照：150 行/秒 × 80 字符，消费者随到随读。定时器每帧 ~21 fps 的
  // 实测节奏下，7 行/帧 才是 150 行/秒。
  const NORMAL_LINES_PER_FRAME = 7;
  const clientNormal = await openClientStream();
  const normal = createHostStream(payload => clientNormal.socket.message(payload));
  await normal.routes[0].handler(
    { url: '/serialLog/stream?sessionId=s1' },
    { write() {}, once() {}, destroy() {} },
    Buffer.alloc(0),
  );
  const normalWs = normal.socket();
  const normalSubscription = normal.subscriptions[0];
  const normalT0 = Date.now();
  let normalFrames = 0;
  await new Promise((resolve) => {
    const produce = setInterval(() => {
      normalSubscription.listener({ type: 'data', lines: linesFor(normalFrames, NORMAL_LINES_PER_FRAME) });
      normalFrames += 1;
      if (Date.now() - normalT0 >= 3000) {
        clearInterval(produce);
        resolve();
      }
    }, FRAME_MS);
  });
  const normalMs = Date.now() - normalT0;
  const normalLines = normalFrames * NORMAL_LINES_PER_FRAME;
  normalSubscription.listener({ type: 'stats', bytesPerSecond: 1200, linesPerSecond: 150, totalBytes: 0, totalLines: normalLines, droppedLines: 0 });
  const normalNotice = noticesOf(clientNormal.booted);
  const normalSession = streamSession(clientNormal.booted);
  report.normalRate = {
    ms: normalMs,
    frames: normalFrames,
    lines: normalLines,
    measuredLinesPerSecond: Math.round(normalLines / (normalMs / 1000)),
    sent: normalWs.sent.length,
    bufferedMiB: +(normalWs.bufferedAmount / 1024 / 1024).toFixed(3),
    notices: normalNotice.gap.count,
    silentNotices: normalNotice.silent.count,
    streamGapLines: normalSession.streamGapLines,
    streamSilentMs: normalSession.streamSilentMs,
    lastFrame: JSON.parse(normalWs.sent.at(-1)),
  };

  // 永久静默（评审 B1）：闸门钉死在 8 MiB 之上，Host 一帧都不再送——这是
  // 「提示帧自己也会被丢」的极端，只能靠客户端自己的超时判据发现。
  const clientSilent = await openClientStream();
  const silent = createHostStream(payload => clientSilent.socket.message(payload));
  await silent.routes[0].handler(
    { url: '/serialLog/stream?sessionId=s1' },
    { write() {}, once() {}, destroy() {} },
    Buffer.alloc(0),
  );
  const silentWs = silent.socket();
  const silentSubscription = silent.subscriptions[0];
  // 先送一帧 stats（闸门未顶，能过），把 RX 速率留在界面上；之后不再有帧，
  // 这块「还显示 1.2 MB/s 的旧值」正是评审说的误导。
  silentSubscription.listener({
    type: 'stats', bytesPerSecond: 1200, linesPerSecond: 150, totalBytes: 0, totalLines: 0, droppedLines: 0,
  });
  // 快照已经穿透闸门送达（它是唯一被豁免的帧型）；从这里开始把缓冲钉死，
  // 之后的每一帧都被丢掉，客户端再也收不到任何东西。
  silentWs.bufferedAmount = 8 * 1024 * 1024 + 1;
  const sentAtPin = silentWs.sent.length;
  const silenceEvents = [];
  const silenceT0 = Date.now();
  const silenceAt = label => silenceEvents.push({ ms: Date.now() - silenceT0, label });
  const silentBaseline = JSON.parse(silentWs.sent.at(-1));
  silenceAt(`pinned at 8MiB+1 after the subscription snapshot (streamSeq ${silentBaseline.streamSeq})`);
  let silentNoticeAt = null;
  let silentProduce = null;
  const silenceDeadline = 7000;
  await new Promise((resolve) => {
    silentProduce = setInterval(() => {
      silentSubscription.listener({ type: 'data', lines: linesFor(9, 50) });
      silentSubscription.listener({
        type: 'stats', bytesPerSecond: 1, linesPerSecond: 1, totalBytes: 0, totalLines: 0, droppedLines: 0,
      });
      const session = streamSession(clientSilent.booted);
      if (silentNoticeAt === null && session.streamSilentMs > 0) {
        silentNoticeAt = Date.now() - silenceT0;
        silenceAt(`client flags the silence (streamSilentMs ${session.streamSilentMs})`);
      }
      if (silentNoticeAt !== null || Date.now() - silenceT0 >= silenceDeadline) {
        resolve();
      }
    }, FRAME_MS);
  });
  const silentDuring = {
    reportedSilenceLatencyMs: silentNoticeAt,
    hostSentDuringSilence: silentWs.sent.length - sentAtPin,
    bufferedMiB: +(silentWs.bufferedAmount / 1024 / 1024).toFixed(1),
    session: {
      state: streamSession(clientSilent.booted).state,
      bytesPerSecond: streamSession(clientSilent.booted).bytesPerSecond,
      streamGapLines: streamSession(clientSilent.booted).streamGapLines,
      streamSilentMs: streamSession(clientSilent.booted).streamSilentMs,
    },
    notices: noticesOf(clientSilent.booted),
  };

  // 恢复：消费者把积压读空，恢复后第一帧把整段账带回来。生产继续跑，
  // 否则闸门后面根本没有帧可送。
  silentWs.bufferedAmount = 0;
  silenceAt('consumer drains; next frame should carry the accounting');
  let recoveredGap = null;
  let recoveredFrame = null;
  for (let attempt = 0; attempt < 40 && recoveredGap === null; attempt += 1) {
    await sleep(50);
    const session = streamSession(clientSilent.booted);
    if (session.streamGapLines > 0) {
      recoveredGap = session.streamGapLines;
      recoveredFrame = JSON.parse(silentWs.sent.at(-1));
    }
  }
  clearInterval(silentProduce);
  silenceAt(`gap notice after recovery (${recoveredGap} lines)`);
  report.permanentSilence = {
    events: silenceEvents,
    during: silentDuring,
    afterRecovery: {
      hostReportedDroppedLines: recoveredFrame.streamDroppedLines,
      clientGapLines: recoveredGap,
      notices: noticesOf(clientSilent.booted),
    },
  };

  console.log(JSON.stringify(report, null, 2));
  if (expectedGap <= 0 || notice.gap.count !== 1 || clientSession.streamGapLines !== expectedGap) {
    console.error('FAIL: 缺口没有被客户端算出来');
    process.exitCode = 1;
  }
  if (normalNotice.gap.count !== 0 || normalNotice.silent.count !== 0 || normalSession.streamGapLines !== 0) {
    console.error('FAIL: 正常速率下出现了断流提示');
    process.exitCode = 1;
  }
  if (silentDuring.notices.silent.count !== 1 || silentDuring.notices.gap.count !== 0) {
    console.error('FAIL: 永久静默时没有出现「中断 N 秒」提示（或误报了丢行）');
    process.exitCode = 1;
  }
  if (recoveredGap === null || recoveredGap !== recoveredFrame.streamDroppedLines) {
    console.error('FAIL: 静默恢复后客户端算出的缺口与 Host 记账不相等');
    process.exitCode = 1;
  }
  if (noticesOf(clientSilent.booted).silent.count !== 0) {
    console.error('FAIL: 恢复后「中断 N 秒」提示没有消失');
    process.exitCode = 1;
  }
}

await main();

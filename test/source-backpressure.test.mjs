import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialSession } from '../host/serial-session.js';
import { SerialLogService } from '../host/serial-service.js';
import { registerSerialLogStream } from '../host/stream.js';
import {
  PAUSED_READ_CAPACITY_BYTES,
  READ_BACKPRESSURE_HIGH_WATERMARK_BYTES,
  READ_BACKPRESSURE_LOW_WATERMARK_BYTES,
  READ_SAFE_WINDOW_RELEASE_MS,
  ReadBackpressureGate,
  readBackpressureTransition,
  readBytesPerSecond,
  safeReadPauseMs,
} from '../host/read-backpressure.js';

/**
 * 源头回压（消费者停摆 → 暂停串口读取 → 恢复）的端到端用例。
 *
 * 这里驱动的是真链路：真 `SerialSession`、真 `SerialLogService`、真
 * `host/stream.js` 闸门；只有两件东西是替身——串口传输层（用一个模拟驱动缓冲
 * 的假传输，绝不碰真实设备）和「消费者」（用 `bufferedAmount` 的涨落表示浏览器
 * 读得动读不动）。
 */

const LINE_CHARS = 80;

function linesOf(prefix, count) {
  return Array.from({ length: count }, (_, index) => {
    const text = `${prefix}-${index}`;
    return `${text}${'.'.repeat(Math.max(0, LINE_CHARS - text.length))}`;
  });
}

/** 把行连成一次「设备读到的字节」。 */
function chunkOf(prefix, count) {
  return Buffer.from(`${linesOf(prefix, count).join('\r\n')}\r\n`, 'utf8');
}

/**
 * 假串口传输：**驱动队列 + 泵**。
 *
 * `deviceWrite()` 永远先把字节收进驱动队列（容量内），能不能交给会话由
 * `#pump()` 决定——被暂停时泵不干活，字节就留在 `driver` 里。这样「暂停期间
 * 读到多少」是按真实模型（驱动队列）量出来的，而不是靠一句 `if (paused) return`
 * 在写入侧作弊。
 *
 * `deliveredCalls` / `deliveredBytes` 是**原始字节层**的读数：`onData` 触发了几
 * 次、交出去多少字节（含半行）。会话的 `totalBytes` 只数已装配成行的字节，用它
 * 判「暂停期间一个字节都没读」会把半行漏掉。
 */
class DriverBufferedTransport {
  constructor({ driverCapacityBytes = 4 * 1024 * 1024, resumeHoldMs = 0 } = {}) {
    this.driverCapacityBytes = driverCapacityBytes;
    // 模拟「resume 了但驱动排不空」：恢复之后这么久之内一个字节都不交货。
    this.resumeHoldMs = resumeHoldMs;
    this.deliveryHeldUntil = 0;
    this.opened = false;
    this.paused = false;
    this.pauseCount = 0;
    this.resumeCount = 0;
    this.pausedAt = null;
    this.resumedAt = null;
    this.driver = [];
    this.pendingBytes = 0;
    this.overflowBytes = 0;
    this.deliveredCalls = 0;
    this.deliveredBytes = 0;
    this.signals = [];
    this.dataListener = null;
    this.errorListener = null;
    this.closeListener = null;
  }

  async open() {
    this.opened = true;
  }

  async close() {
    this.opened = false;
    // 真传输层的 close 会先 resumeReading：端口都交出去了，就没有「暂停中」这回事。
    this.paused = false;
    this.closeListener?.();
  }

  onData(listener) {
    this.dataListener = listener;
    return () => {
      this.dataListener = null;
    };
  }

  onError(listener) {
    this.errorListener = listener;
    return () => {
      this.errorListener = null;
    };
  }

  onClose(listener) {
    this.closeListener = listener;
    return () => {
      this.closeListener = null;
    };
  }

  async setSignals(signals) {
    this.signals.push(signals);
  }

  async write(buffer) {
    return { bytesWritten: buffer.length };
  }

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
    // 排不空：读口子放开了，但传输层在 `resumeHoldMs` 之内一个字节都交不出来。
    this.deliveryHeldUntil = this.resumeHoldMs > 0 ? Date.now() + this.resumeHoldMs : 0;
    this.#pump();
  }

  /** 设备侧继续发字节：先入驱动队列，再由泵决定交不交。缓冲满了就是真的丢。 */
  deviceWrite(chunk) {
    const room = Math.max(0, this.driverCapacityBytes - this.pendingBytes);
    const accepted = chunk.subarray(0, Math.min(room, chunk.length));
    if (accepted.length > 0) {
      this.driver.push(accepted);
      this.pendingBytes += accepted.length;
    }
    this.overflowBytes += chunk.length - accepted.length;
    this.#pump();
  }

  /**
   * 暂停前已经发出、暂停之后才返回的那一次读：字节确实进了会话，但可能只是半行。
   * 用来验证「暂停期间读到的字节」是按原始字节量的。
   */
  deliverInFlight(chunk) {
    this.deliveredCalls += 1;
    this.deliveredBytes += chunk.length;
    this.dataListener?.(chunk);
  }

  /** 端口自己没了（USB 被拔掉）：只有 close 事件，没有走 close() 调用。 */
  emitClose() {
    this.opened = false;
    this.closeListener?.();
  }

  #pump() {
    if (this.paused || this.pendingBytes === 0) return;
    if (Date.now() < this.deliveryHeldUntil) return;
    const all = Buffer.concat(this.driver, this.pendingBytes);
    this.driver = [];
    this.pendingBytes = 0;
    this.deliveredCalls += 1;
    this.deliveredBytes += all.length;
    this.dataListener?.(all);
  }
}

class FakeSocket {
  constructor() {
    this.writes = [];
    this.destroyed = false;
    this.closeHandlers = [];
  }

  write(text) {
    this.writes.push(text);
  }

  once(event, handler) {
    if (event === 'close') this.closeHandlers.push(handler);
  }

  destroy() {
    this.destroyed = true;
    for (const handler of this.closeHandlers.splice(0)) handler();
  }
}

class FakeWebSocket {
  constructor() {
    this.sent = [];
    this.payloads = [];
    this.handlers = new Map();
    this.bufferedAmount = 0;
    this.closed = false;
  }

  on(event, handler) {
    const list = this.handlers.get(event) ?? [];
    list.push(handler);
    this.handlers.set(event, list);
  }

  send(payload) {
    if (this.closed) throw new Error('socket closed');
    this.sent.push(payload);
    this.payloads.push(JSON.parse(payload));
    // 真实 WebSocket 的 send 先把字节排进发送缓冲；这里用同一份字节数记账。
    this.bufferedAmount += Buffer.byteLength(payload, 'utf8');
  }

  /** 模拟客户端主动断开（关面板/连接断都会走到 close）。 */
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const handler of this.handlers.get('close') ?? []) handler();
    this.handlers.delete('close');
  }

  /** 客户端把积压读掉一部分。 */
  drain(bytes) {
    this.bufferedAmount = Math.max(0, this.bufferedAmount - bytes);
  }
}

class FakeWebSocketServer {
  static instances = [];

  constructor(options) {
    this.options = options;
    this.lastSocket = null;
    FakeWebSocketServer.instances.push(this);
  }

  handleUpgrade(request, socket, head, callback) {
    const ws = new FakeWebSocket();
    this.lastSocket = ws;
    callback(ws);
  }

  close() {}
}

/** 一条完整的假链路：传输 → 会话 → 服务 → WebSocket 闸门。 */
async function createLink({
  baudRate = 115200,
  driverCapacityBytes = 4 * 1024 * 1024,
  resumeHoldMs = 0,
  paths = ['COM3'],
  statsIntervalMs = null,
  autoReconnect = false,
} = {}) {
  const transports = new Map(paths.map((path) => [path, new DriverBufferedTransport({ driverCapacityBytes, resumeHoldMs })]));
  const service = new SerialLogService({
    catalog: { list: async () => [] },
    createSession: (options) => new SerialSession({
      ...options,
      ...statsIntervalMs === null ? {} : { statsIntervalMs },
      transport: transports.get(options.path),
    }),
  });
  const sessions = [];
  for (const path of paths) sessions.push(await service.open({ path, baudRate, autoReconnect }));

  const routes = [];
  FakeWebSocketServer.instances.length = 0;
  registerSerialLogStream({
    webServer: {
      registerUpgrade(route) {
        routes.push(route);
        return () => {};
      },
    },
    connection: { admitConnection: () => ({ peer: { id: 'test' }, release: () => {} }) },
    service,
    WebSocketServer: FakeWebSocketServer,
    watermarkPollMs: 5,
  });

  const openStream = async (sessionId) => {
    const socket = new FakeSocket();
    await routes[0].handler({ url: `/serialLog/stream?sessionId=${sessionId}` }, socket, Buffer.alloc(0));
    return FakeWebSocketServer.instances.at(-1).lastSocket;
  };

  return {
    service,
    sessions,
    transports,
    transportOf: (path) => transports.get(path),
    sessionOf: (path) => sessions.find((session) => session.getInfo().path === path),
    openStream,
    cleanup: async () => {
      for (const session of sessions) {
        await session.close().catch(() => {});
      }
    },
  };
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function waitFor(predicate, { timeoutMs = 3000, stepMs = 5 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await sleep(stepMs);
  }
  return false;
}

/** 客户端在 `data` 帧里按顺序收到的行文本（快照是重发，单独算）。 */
function receivedSequence(ws) {
  const texts = [];
  for (const frame of ws.payloads) {
    if (frame.type !== 'data' || !Array.isArray(frame.lines)) continue;
    for (const line of frame.lines) texts.push(line.text);
  }
  return texts;
}

/** 订阅快照里的行数（重新定基，不进「增量是否连续」的等式）。 */
function snapshotLines(ws) {
  return ws.payloads
    .filter((frame) => frame.type === 'snapshot' && Array.isArray(frame.lines))
    .reduce((total, frame) => total + frame.lines.length, 0);
}

/** FNV-1a：整段序列的校验和，用来一句话断言「一字不差、顺序不变」。 */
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
  return {
    index: shared,
    actual: actual[shared] ?? '<missing>',
    expected: expected[shared] ?? '<extra>',
  };
}

/** 停摆期间被闸门丢掉的帧/行（`streamDroppedLines` 的最终值）。 */
function droppedAccounting(ws) {
  const last = [...ws.payloads].reverse().find((frame) => typeof frame.streamDroppedLines === 'number');
  return last === undefined
    ? { frames: 0, lines: 0 }
    : { frames: last.streamDroppedFrames, lines: last.streamDroppedLines };
}

/**
 * 往会话里灌一批行，并立刻让合帧发出，避免 33 ms 定时器带来不确定性。
 * 传了 `expected` 就把这批行按顺序记进去，最后拿它和客户端收到的序列逐行比。
 */
function pump(session, transport, prefix, count, expected = null) {
  const lines = linesOf(prefix, count);
  if (expected !== null) expected.push(...lines);
  transport.deviceWrite(Buffer.from(`${lines.join('\r\n')}\r\n`, 'utf8'));
  session.flushPendingData();
}

/**
 * 按「经过时间 × 码率」给假设备补字节，返回累计已发字节数。
 *
 * 为什么不能按 tick 数发：Windows 的定时器粒度会把 `sleep(10)` 睡成 15 ms 左右，
 * 按 tick 数灌字节的真实码率只有标称的六成；而告警的估算基准就是「码率 × 时间」，
 * 于是会把「到达量」估高 1.5 倍、把没丢的算成丢了。按时间补量才是真的在这档码率。
 */
function paceDevice(transport, rate, startedAt, sentBytes, prefix) {
  const ideal = Math.floor((rate * (Date.now() - startedAt)) / 1000);
  const lines = Math.floor((ideal - sentBytes) / 82);
  if (lines <= 0) return sentBytes;
  transport.deviceWrite(chunkOf(`${prefix}-${sentBytes}`, lines));
  return sentBytes + lines * 82;
}

test('源头回压: 消费者停摆时暂停串口读取，停摆期间一行都没丢，恢复后行序列一字不差', async () => {
  const link = await createLink();
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);
  assert.equal(snapshotLines(ws), 0, '订阅快照是空缓冲，增量等式不掺快照行');

  const expected = [];
  // 消费者开始停摆：每发一帧就把它排进发送缓冲，谁也不读。
  let batch = 0;
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(session, transport, `stall-${batch}`, 1000, expected);
    batch += 1;
    assert.ok(batch < 40, '38 帧之内必须触到高水位，否则水位定得太高');
  }

  assert.equal(transport.paused, true, '到高水位必须真的暂停读取');
  assert.equal(session.getReadBackpressure().paused, true);
  const sentAtPause = ws.sent.length;

  // 设备继续发：字节全部停在驱动队列里，一帧都不该再出门。
  const bufferedBefore = transport.pendingBytes;
  const rawBefore = { calls: transport.deliveredCalls, bytes: transport.deliveredBytes };
  for (let index = 0; index < 5; index += 1) pump(session, transport, `paused-${index}`, 1000, expected);
  assert.equal(transport.pendingBytes > bufferedBefore, true, '暂停期间的字节进了驱动缓冲');
  assert.equal(transport.overflowBytes, 0, '缓冲够大时一个字节都不许丢');
  assert.equal(transport.deliveredCalls, rawBefore.calls, '暂停期间 onData 一次都没触发（原始字节层）');
  assert.equal(transport.deliveredBytes, rawBefore.bytes, '暂停期间一个原始字节都没进会话');
  assert.equal(ws.sent.length, sentAtPause, '暂停后没有新帧出去（也就没有可丢的帧）');
  assert.deepEqual(droppedAccounting(ws), { frames: 0, lines: 0 }, '停摆期间 streamDroppedLines 增量必须为 0');

  // 消费者恢复：把积压读空，等水位轮询放开读取。
  const resumed = await waitFor(() => {
    ws.drain(READ_BACKPRESSURE_HIGH_WATERMARK_BYTES);
    return transport.resumedAt !== null;
  });
  assert.equal(resumed, true, '回到低水位必须恢复读取');
  session.flushPendingData();

  assert.equal(transport.pendingBytes, 0, '恢复后驱动缓冲里的字节全部被读走');
  const received = receivedSequence(ws);
  assert.equal(received.length, expected.length, `客户端收到 ${received.length} 行，设备写入 ${expected.length} 行`);
  const mismatch = firstMismatch(received, expected);
  assert.equal(
    mismatch,
    null,
    mismatch === null
      ? ''
      : `第 ${mismatch.index} 行不一致：收到 ${JSON.stringify(mismatch.actual)}，应为 ${JSON.stringify(mismatch.expected)}`,
  );
  assert.equal(sequenceDigest(received), sequenceDigest(expected), '整段序列校验和一致：一字不差、顺序不变');
  assert.deepEqual(droppedAccounting(ws), { frames: 0, lines: 0 }, '整个过程 8 MiB 闸门一帧都没丢');
  await link.cleanup();
});

test('源头回压: 暂停/恢复的实测序列——停摆期间读取字节为 0，字节停在驱动缓冲里', async () => {
  const link = await createLink();
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);

  let batch = 0;
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(session, transport, `seq-${batch}`, 1000);
    batch += 1;
  }
  const pausedAt = transport.pausedAt;
  assert.notEqual(pausedAt, null, '暂停时刻必须被记录下来');
  const rawAtPause = transport.deliveredBytes;
  const assembledAtPause = session.getStats().totalBytes;
  const samples = [];

  // 暂停期间设备继续发三批，每批都只进驱动缓冲。
  for (let index = 0; index < 3; index += 1) {
    pump(session, transport, `held-${index}`, 1000);
    samples.push({
      driverPendingBytes: transport.pendingBytes,
      deliveredBytes: transport.deliveredBytes,
      sessionTotalBytes: session.getStats().totalBytes,
      framesSent: ws.sent.length,
    });
  }

  assert.equal(session.getReadBackpressure().lastEpisode, null, '还没恢复，没有「上一次暂停」');
  assert.deepEqual(
    samples.map((sample) => sample.deliveredBytes === rawAtPause),
    [true, true, true],
    '暂停期间传输层一个原始字节都没交出来',
  );
  assert.deepEqual(
    samples.map((sample) => sample.sessionTotalBytes === assembledAtPause),
    [true, true, true],
    '暂停期间会话累计字节数一个都没增加',
  );
  assert.deepEqual(
    samples.map((sample) => sample.driverPendingBytes > 0),
    [true, true, true],
    '字节堆在驱动缓冲里，而不是被丢或被收下',
  );

  ws.drain(READ_BACKPRESSURE_HIGH_WATERMARK_BYTES);
  assert.equal(await waitFor(() => transport.resumedAt !== null), true);

  const recovered = session.getReadBackpressure().lastEpisode;
  assert.notEqual(recovered, null, '恢复后要留下这一段暂停的事实');
  assert.equal(recovered.pausedMs >= 0, true);
  assert.equal(recovered.bytesRead, 0, '暂停期间读取字节数为 0（原始字节口径）：数据是真的停在缓冲里');
  assert.equal(recovered.reason, 'released');
  assert.equal(transport.pauseCount, 1, '一次停摆只按一次，不抖动');
  assert.equal(transport.resumeCount, 1);
  await link.cleanup();
});

test('源头回压: 暂停期间的「已读字节」按原始字节算，半行也看得见', async () => {
  const link = await createLink();
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);

  let batch = 0;
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(session, transport, `raw-${batch}`, 1000);
    batch += 1;
  }
  assert.equal(transport.paused, true);

  const halfLine = Buffer.from('half-line-without-newline');
  const rawBefore = transport.deliveredBytes;
  const assembledBefore = session.getStats().totalBytes;
  // 暂停前已经发出、暂停之后才返回的那一次读：只回来半行，没有换行符。
  transport.deliverInFlight(halfLine);

  assert.equal(transport.deliveredBytes - rawBefore, halfLine.length, '传输层确实交出了这半行');
  assert.equal(session.getStats().totalBytes, assembledBefore, '半行不进 totalBytes（这正是不能用它当判据的原因）');

  ws.drain(READ_BACKPRESSURE_HIGH_WATERMARK_BYTES);
  assert.equal(await waitFor(() => transport.resumedAt !== null), true);

  const episode = session.getReadBackpressure().lastEpisode;
  assert.equal(episode.bytesRead, halfLine.length, '暂停期间读到的原始字节被如实记下（半行也算）');
  await link.cleanup();
});

test('源头回压: 按会话隔离——一个会话停摆不会暂停另一个会话的读取', async () => {
  const link = await createLink({ paths: ['COM7', 'COM8'] });
  const stalledSession = link.sessionOf('COM7');
  const healthySession = link.sessionOf('COM8');
  const stalledTransport = link.transportOf('COM7');
  const healthyTransport = link.transportOf('COM8');
  const stalledWs = await link.openStream(stalledSession.id);
  const healthyWs = await link.openStream(healthySession.id);

  let batch = 0;
  while (stalledWs.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(stalledSession, stalledTransport, `a-${batch}`, 1000);
    batch += 1;
  }
  assert.equal(stalledTransport.paused, true);
  assert.equal(healthyTransport.paused, false, '另一个会话的读取不许被牵连');

  // 健康会话照常收数据：消费者随到随读，行数持续增长。
  const healthyBefore = receivedSequence(healthyWs).length;
  let healthyWritten = 0;
  for (let index = 0; index < 3; index += 1) {
    pump(healthySession, healthyTransport, `b-${index}`, 200);
    healthyWritten += 200;
    healthyWs.drain(healthyWs.bufferedAmount);
  }
  assert.equal(receivedSequence(healthyWs).length - healthyBefore, healthyWritten);
  assert.equal(healthyTransport.pauseCount, 0, '健康会话一次都没暂停');
  assert.equal(healthyTransport.overflowBytes, 0);

  // 停摆那个会话仍然按着，量到的还是它自己的 hold。
  assert.deepEqual(stalledSession.getReadBackpressure().holds.length, 1);
  assert.deepEqual(healthySession.getReadBackpressure().holds.length, 0);
  await link.cleanup();
});

test('源头回压: 断开/关闭会话都会放开读取，重连后还能正常读（不留永远暂停）', async () => {
  const link = await createLink();
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);

  let batch = 0;
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(session, transport, `close-${batch}`, 1000);
    batch += 1;
  }
  assert.equal(transport.paused, true);

  // 1) 关面板/连接断：WebSocket 关掉，暂停状态必须清掉。
  ws.close();
  assert.equal(transport.paused, false, '断开后必须恢复读取');
  assert.equal(session.getReadBackpressure().paused, false);
  assert.equal(session.getReadBackpressure().holdCount, 0, '按名要撤干净');
  assert.equal(transport.pendingBytes, 0, '断开时驱动缓冲里的字节会被读出来，不是丢');

  // 2) 重新连上：新连接要能正常收数据。
  const reconnected = await link.openStream(session.id);
  const before = receivedSequence(reconnected).length;
  pump(session, transport, 'after-reconnect', 300);
  assert.equal(receivedSequence(reconnected).length - before >= 300, true, '重连后照常读');
  assert.equal(transport.paused, false);

  // 3) 会话关闭：同样不许留暂停状态；重开后还能读。
  let more = 0;
  while (reconnected.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(session, transport, `close2-${more}`, 1000);
    more += 1;
  }
  assert.equal(transport.paused, true);
  await session.close();
  assert.equal(transport.paused, false, '关闭会话必须放开读取');
  assert.equal(session.getReadBackpressure().paused, false);
  assert.equal(session.getReadBackpressure().holdCount, 0);

  // 旧连接还是「消费者停摆」状态，先把它的积压读空——否则重开的会话会被它
  // 合法地重新按住（这正是回压该做的事，不是 bug）。
  reconnected.drain(reconnected.bufferedAmount);
  await session.open();
  assert.equal(transport.paused, false, '消费者恢复后重开会话不该被按住');
  const reopened = await link.openStream(session.id);
  const reopenedBefore = receivedSequence(reopened).length;
  pump(session, transport, 'after-reopen', 250);
  assert.equal(receivedSequence(reopened).length - reopenedBefore >= 250, true, '重开会话后照常读');
  await link.cleanup();
});

test('源头回压: 暂停中关闭会话，驱动里被 purge 的尾巴必须记账（不许静默）', async () => {
  const link = await createLink();
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);

  let batch = 0;
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(session, transport, `purge-${batch}`, 1000);
    batch += 1;
  }
  assert.equal(transport.paused, true);
  // 暂停期间设备继续发：这些字节停在驱动里，close 会把它们 purge 掉。
  for (let index = 0; index < 3; index += 1) pump(session, transport, `stuck-${index}`, 1000);
  assert.equal(transport.pendingBytes > 0, true, '驱动里确实寄存着没读出的字节');
  // 让暂停时长确定地大于 0，估算才是「有正数」的那一档（不是 unknown）。
  await sleep(10);

  const droppedBefore = session.getStats().droppedLines;
  const framesBefore = ws.payloads.length;
  await session.close();

  const newFrames = ws.payloads.slice(framesBefore);
  const purge = newFrames.find((frame) => frame.cause === 'close-while-paused');
  assert.notEqual(purge, undefined, '暂停中关闭必须留下一条 dropped 记账，不许静默');
  assert.equal(purge.type, 'dropped', '复用既有 dropped 帧口径');
  assert.equal(purge.estimated, true, '驱动队列长度 OS 不透出，行数只能估算');
  assert.equal(purge.quantity, 'estimated', '有正数估算时 quantity 必须是 estimated');
  assert.equal(purge.estimatedBytes > 0, true, 'estimated 档必须给出正数字节数');
  assert.equal(purge.count > 0, true, '至少 1 行');
  assert.equal(purge.total >= droppedBefore + purge.count, true, '进同一本丢行总账');
  assert.equal(typeof purge.message, 'string');
  assert.equal(session.getStats().droppedLines, droppedBefore + purge.count, '会话的丢行总账确实增加了这一笔');
  // 记账帧必须在「断开」状态帧之前，客户端先看到数字再看到状态。
  const purgeIndex = newFrames.findIndex((frame) => frame.cause === 'close-while-paused');
  const stateIndex = newFrames.findIndex((frame) => frame.type === 'state' && frame.state === 'disconnected');
  assert.equal(purgeIndex >= 0 && stateIndex > purgeIndex, true, '先记账、后断开');
  await link.cleanup();
});

test('源头回压: 暂停期间有 32 KiB 在途字节时，关闭仍然必须记账（数量未知，不许报 0）', async () => {
  const link = await createLink();
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);

  let batch = 0;
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(session, transport, `inflight-${batch}`, 1000);
    batch += 1;
  }
  assert.equal(transport.paused, true);

  // 评审复现的场景：暂停前已经发出、暂停之后才返回的一次读，32 KiB 原始字节
  // （无换行，半行）。它把「暂停期间已读字节」直接顶到远超估算到达量——
  // 以前 `max(0, …)` 会因此把估算压成 0 然后 `return`，一条记账帧都不发。
  const inFlight = Buffer.alloc(32 * 1024, 0x41);
  transport.deliverInFlight(inFlight);
  assert.equal(session.getReadBackpressure().paused, true);

  const droppedBefore = session.getStats().droppedLines;
  const framesBefore = ws.payloads.length;
  await session.close();

  const purge = ws.payloads.slice(framesBefore).find((frame) => frame.cause === 'close-while-paused');
  assert.notEqual(purge, undefined, '估算被在途字节吃掉时也必须发一条记账帧（以前这里一条都不发）');
  assert.equal(purge.count >= 1, true, '不许报 0');
  assert.equal(purge.quantity, 'unknown', '数量未知必须能分辨，不许冒充精确值');
  assert.equal(purge.estimatedBytes, null, '未知就是 null，不编一个数');
  assert.equal(/数量未知/.test(purge.message), true, '文案要写明数量未知');
  assert.equal(purge.estimated, true, '仍然不是实测值');
  assert.equal(purge.total >= droppedBefore + purge.count, true, '照样进同一本丢行总账');
  assert.equal(session.getStats().droppedLines, droppedBefore + purge.count);
  await link.cleanup();
});

test('源头回压: 烧录挂起也会把暂停中丢弃的尾巴记账（cause=suspend-while-paused）', async () => {
  const link = await createLink();
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);

  let batch = 0;
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(session, transport, `suspend-${batch}`, 1000);
    batch += 1;
  }
  assert.equal(transport.paused, true);
  // 和 32 KiB 那条同源：让「暂停期间已读原始字节」把估算吃成 0，这条路径也必须发帧。
  transport.deliverInFlight(Buffer.alloc(32 * 1024, 0x42));

  const droppedBefore = session.getStats().droppedLines;
  const framesBefore = ws.payloads.length;
  await session.suspendForFlash();

  const purge = ws.payloads.slice(framesBefore).find((frame) => frame.cause === 'suspend-while-paused');
  assert.notEqual(purge, undefined, '烧录挂起交出端口时也必须记账');
  assert.equal(purge.count >= 1, true, '不许报 0');
  assert.equal(purge.quantity, 'unknown', '估算被在途字节吃掉时要如实标数量未知');
  assert.equal(purge.estimatedBytes, null);
  assert.equal(session.getStats().droppedLines, droppedBefore + purge.count);
  await session.resumeAfterFlash();
  await link.cleanup();
});

test('源头回压: 端口丢失/重连也记账（cause=lost-while-paused），同一段暂停不重复记账', async () => {
  const link = await createLink({ autoReconnect: true });
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);

  try {
    let batch = 0;
    while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
      pump(session, transport, `lost-${batch}`, 1000);
      batch += 1;
    }
    assert.equal(transport.paused, true);
    // 同上：把估算吃成 0，确认这条路径也一定会发帧。
    transport.deliverInFlight(Buffer.alloc(32 * 1024, 0x43));

    const droppedBefore = session.getStats().droppedLines;
    const framesBefore = ws.payloads.length;
    transport.emitClose(); // USB 被拔掉：端口自己没了

    const purge = ws.payloads.slice(framesBefore).find((frame) => frame.cause === 'lost-while-paused');
    assert.notEqual(purge, undefined, '端口丢失时寄存的尾巴也必须记账');
    assert.equal(purge.count >= 1, true, '不许报 0');
    assert.equal(purge.quantity, 'unknown', '估算被在途字节吃掉时要如实标数量未知');
    assert.equal(purge.estimatedBytes, null);
    const afterLoss = session.getStats().droppedLines;
    assert.equal(afterLoss, droppedBefore + purge.count);

    // 随后用户又点断开：同一段暂停已经记过账，不许再记一次。
    await session.close();
    const repeats = ws.payloads
      .slice(framesBefore)
      .filter((frame) => frame.cause === 'lost-while-paused' || frame.cause === 'close-while-paused');
    assert.equal(repeats.length, 1, '同一段暂停只记一次账');
    assert.equal(session.getStats().droppedLines, afterLoss);
  } finally {
    // autoReconnect 的会话会一直排重连定时器：断言失败也必须收尾，否则测试进程不退出。
    await session.close().catch(() => {});
    await link.cleanup();
  }
});

test('源头回压: 暂停中关闭的估算基准优先用实测吞吐（USB CDC 的标称码率不可信）', async () => {
  // stats 间隔压到 20 ms，让会话真的量出「这个设备实际有多快」——替身远快于
  // 115200 的标称码率，正如 ESP32 原生 USB 上 baudRate 只是个名义值。
  const link = await createLink({ statsIntervalMs: 20 });
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);

  let batch = 0;
  const startedAt = Date.now();
  while (Date.now() - startedAt < 250) {
    pump(session, transport, `rate-${batch}`, 1000);
    batch += 1;
    await sleep(5);
  }
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(session, transport, `rate-hi-${batch}`, 1000);
    batch += 1;
  }
  assert.equal(transport.paused, true);

  const droppedBefore = session.getStats().droppedLines;
  await session.close();
  const purge = [...ws.payloads].reverse().find((frame) => frame.cause === 'close-while-paused');
  assert.notEqual(purge, undefined, '暂停中关闭仍要记账');

  const nominalBytesPerSecond = Math.round((115200 / 10));
  assert.equal(
    purge.bytesPerSecond > nominalBytesPerSecond * 2,
    true,
    `估算基准应当用暂停前实测吞吐（${purge.bytesPerSecond} B/s），而不是标称码率 ${nominalBytesPerSecond} B/s`,
  );
  const nominalEstimate = Math.round((nominalBytesPerSecond * purge.pausedMs) / 1000);
  assert.equal(
    purge.estimatedBytes > nominalEstimate,
    true,
    `按实测吞吐估的 ${purge.estimatedBytes} B 应当明显大于按标称码率算的 ${nominalEstimate} B`,
  );
  assert.equal(purge.count > 1, true, '行数也随之上来，不是一个凑数的 1');
  assert.equal(purge.averageLineBytes > 0, true, '分母（平均行长）要随帧带出来，便于复核');
  assert.equal(session.getStats().droppedLines, droppedBefore + purge.count);
  await link.cleanup();
});

test('源头回压: 烧录挂起/恢复后仍然按着（reapply 有据）', async () => {
  const link = await createLink();
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);

  let batch = 0;
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(session, transport, `flash-${batch}`, 1000);
    batch += 1;
  }
  assert.equal(transport.paused, true);

  // 烧录窗口把端口交出去：没有端口就没有「暂停」，但消费者的按名要留着。
  await session.suspendForFlash();
  assert.equal(session.getReadBackpressure().paused, false, '端口交出去之后没有暂停状态');
  assert.equal(session.getReadBackpressure().holdCount, 1, '消费者的按名保留，等端口回来');

  // 端口回来（#setState('connected') → reapply）：消费者还停摆，就该立刻重新按住。
  await session.resumeAfterFlash();
  assert.equal(session.getReadBackpressure().paused, true, '端口回来立刻重新按住');
  assert.equal(transport.paused, true, '传输层也真的停住了');
  await link.cleanup();
});

test('源头回压: 同一条 ws 跨「会话关闭→重开」还能重新按住（不留状态错位）', async () => {
  const link = await createLink();
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);

  let batch = 0;
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    pump(session, transport, `reopen-${batch}`, 1000);
    batch += 1;
  }
  assert.equal(transport.paused, true);

  // 会话收尾会把读取闸门 reset（按名全清），stream 侧也必须跟着把「我在暂停态」
  // 的本地判断归零，否则同一条 ws 之后再也不去按住新端口的源头。
  await session.close();
  assert.equal(session.getReadBackpressure().paused, false);

  await session.open();
  assert.equal(transport.paused, true, '重开后同一连接仍能按住源头');
  assert.equal(session.getReadBackpressure().holdCount, 1);
  await link.cleanup();
});

test('源头回压: 暂停到安全窗口上限时先放行再告警，驱动侧不再无限期丢字节（分批放行）', async () => {
  // 5 Mbaud ⇒ 500 KB/s ⇒ 68 KiB 的链路容量只能吸收 ≈139 ms。这样用例里能真的
  // 走到「安全窗口上限」，而不必等真实码率下的好几秒。
  // 驱动缓冲按真实容量给：给 1 KiB 的话任何暂停都溢出，就分不出「旧行为在丢」
  // 和「新行为没丢」了，用例也就证不了这张卡。
  const link = await createLink({ baudRate: 5000000, driverCapacityBytes: PAUSED_READ_CAPACITY_BYTES });
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);

  const rate = readBytesPerSecond(5000000);
  // 按真实码率把发送缓冲灌到高水位：瞬时灌 1 MiB 会让「实测吞吐」高出码率两三倍，
  // 而告警的到达量估算用的就是这个实测值——真实设备不可能瞬吐 1 MiB，用例也不能。
  const fillStartedAt = Date.now();
  let sentBytes = 0;
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    sentBytes = paceDevice(transport, rate, fillStartedAt, sentBytes, 'overflow');
    session.flushPendingData();
    assert.equal(Date.now() - fillStartedAt < 8000, true, '8 s 内必须触到高水位，否则水位定得太高');
    await sleep(5);
  }
  assert.equal(transport.overflowBytes, 0, '暂停之前一个字节都不该丢');
  assert.equal(transport.paused, true);
  const safeMs = safeReadPauseMs(5000000);
  assert.equal(
    ws.payloads.filter((frame) => frame.cause === 'read-paused-overflow').length,
    0,
    '还没到安全窗口上限，不许提前告警',
  );

  // 告警送达的那一刻必须「读取已经放开」：这是本卡唯一的行为改动，也是
  // 「只告警不放开」变异一定会撞上的断言。
  const atWarning = [];
  const unsubscribe = session.subscribe((frame) => {
    if (frame?.cause !== 'read-paused-overflow') return;
    atWarning.push({ paused: transport.paused, resumeCount: transport.resumeCount, released: frame.released });
  });

  // 停摆不结束，设备按 5 Mbaud 的真实码率继续发（按经过时间补量，别被定时器粒度拖慢）。
  const stallMs = 1200;
  const stallStartedAt = Date.now();
  const deadline = stallStartedAt + stallMs;
  sentBytes = 0;
  while (Date.now() < deadline) {
    sentBytes = paceDevice(transport, rate, stallStartedAt, sentBytes, 'held');
    await sleep(5);
  }

  const warnings = ws.payloads.filter((frame) => frame.cause === 'read-paused-overflow');
  // 顺序先看「到点做了什么」，再看「做了几次」：两张变异的红点才会分开。
  assert.equal(warnings.length >= 1, true, '到点必须告警，放行不是闭嘴的理由');
  assert.equal(atWarning.length, warnings.length, '每次到点都要发告警：放行不是闭嘴的理由');
  assert.equal(atWarning[0].paused, false, '告警发出时读取必须已经放开（先放行、后告警）');
  assert.equal(atWarning[0].released, true, '告警要标明「已先放行」这个语义');
  assert.equal(atWarning[0].resumeCount >= 1, true, '到点那一下确实调了 resume');

  const warning = warnings[0];
  assert.equal(warning.type, 'dropped', '复用背压卡已有的 dropped 帧口径');
  assert.equal(warning.estimated, true, '行数是按码率估算的，要如实标出来');
  assert.equal(warning.released, true);
  assert.equal(warning.releasedMs, READ_SAFE_WINDOW_RELEASE_MS, '文案里的放行窗口要和实际放行一致');
  assert.equal(warning.safePauseMs, safeMs);
  assert.equal(warning.pausedMs >= safeMs - 1, true, '放行发生在安全窗口到点之后，不是提前');
  assert.equal(typeof warning.message, 'string', '要有能读的说明');
  assert.equal(/已先放行/.test(warning.message), true, '文案要说清「已放行」');
  assert.equal(/分批放行/.test(warning.message), true, '文案要说清后续按窗口分批放行，而不是只放这一次');
  assert.equal(/平均行长/.test(warning.message), true, '文案要公布估算用的分母，便于复核');
  assert.equal(warning.total >= warning.count, true, '累计账要和既有 dropped 口径一致');

  // 分批放行：放行 → 消费者还按着就按回去 → 下一个安全窗口再放。
  assert.equal(warnings.length >= 2, true, `停摆 ${stallMs}ms 里应当发生多次「到点放行」，实际 ${warnings.length} 次`);
  assert.equal(transport.pauseCount >= 2, true, '放行之后必须重新按住，否则等于一次全放开');
  assert.equal(transport.resumeCount >= 2, true);

  // 改前（只告警不放开）在同样 1.2 s 停摆里会丢 ≈520 KB；改后只丢计时器迟到
  // 的那几毫秒。两个量级必须分开，否则用例证明不了这张卡。
  const wouldHaveLost = Math.round((readBytesPerSecond(5000000) * (stallMs - safeMs)) / 1000);
  assert.equal(wouldHaveLost > 400 * 1024, true, '用例本身要造出「旧行为一定大丢」的量级');
  // 上限取「一整个安全窗口的容量」：真丢只该是迟到那几毫秒（实测 10~30 KB），
  // 旧行为是 520 KB，差一个数量级。定时器在忙机器上会迟一点，留出一个窗口的余量。
  assert.equal(
    transport.overflowBytes < PAUSED_READ_CAPACITY_BYTES,
    true,
    `驱动侧实际丢 ${transport.overflowBytes} B，旧行为会丢 ≈${wouldHaveLost} B（应低一个数量级）`,
  );

  // 放行窗口里放出来的字节也不能记成「丢」：真丢只剩迟到那几毫秒，累计也不该
  // 到一个安全窗口的量（整窗全算丢的话，5 批就是 300 KB 以上）。
  const accountedBytes = warnings.reduce((sum, frame) => sum + (frame.estimatedBytes ?? 0), 0);
  assert.equal(
    accountedBytes < 2 * PAUSED_READ_CAPACITY_BYTES,
    true,
    `溢出口径累计记了 ${accountedBytes} B，不许把整个安全窗口算成丢弃`,
  );

  // 消费者恢复：分批剩下的字节全部读出，驱动缓冲不留尾巴。
  unsubscribe();
  const drained = await waitFor(() => {
    ws.drain(ws.bufferedAmount);
    return transport.pendingBytes === 0
      && transport.paused === false
      && session.getReadBackpressure().holdCount === 0;
  });
  assert.equal(drained, true, '消费者恢复后驱动缓冲必须被读空');
  assert.equal(session.getReadBackpressure().paused, false);
  assert.equal(session.getReadBackpressure().holdCount, 0, '放开之后不许留「永远暂停」');
  await link.cleanup();
});

test('源头回压: 921600 与 115200 两档都在安全窗口到点先放行（真实窗口、真实分批节奏）', async () => {
  // 直接驱动读取闸门（不经串口/WebSocket）：这条用例只问一件事——两档的真实安全
  // 窗口（756 ms / 6044 ms）到点时，是不是也是「先 resume 再 onOverflow」。
  function makeGate(baudRate) {
    const state = {
      baudRate,
      paused: false,
      pauseCount: 0,
      resumeCount: 0,
      alerts: [],
      gate: null,
    };
    state.gate = new ReadBackpressureGate({
      pause: () => {
        if (state.paused) return false;
        state.paused = true;
        state.pauseCount += 1;
        return true;
      },
      resume: () => {
        state.paused = false;
        state.resumeCount += 1;
      },
      safePauseMs: () => safeReadPauseMs(baudRate),
      bytesRead: () => 0,
      onOverflow: (info) => state.alerts.push({
        ...info,
        atMs: Date.now(),
        pausedAtAlert: state.paused,
        resumeCountAtAlert: state.resumeCount,
        pauseCountAtAlert: state.pauseCount,
      }),
    });
    return state;
  }

  const tiers = [makeGate(921600), makeGate(115200)];
  for (const state of tiers) assert.equal(state.gate.hold('consumer'), true, `${state.baudRate} 必须真的按住`);

  // 两档同时按住，各自等自己的安全窗口：921600 约 0.76 s，115200 约 6.04 s。
  const alerted = await waitFor(
    () => tiers.every((state) => state.alerts.length >= 1),
    { timeoutMs: 12000, stepMs: 10 },
  );
  assert.equal(alerted, true, '两档都必须在安全窗口到点时告警（到点不许沉默）');

  for (const state of tiers) {
    const safeMs = safeReadPauseMs(state.baudRate);
    const [first] = state.alerts;
    assert.equal(first.safePauseMs, safeMs, `${state.baudRate} 档的安全窗口必须是算出来的那个`);
    assert.equal(first.releasedMs, READ_SAFE_WINDOW_RELEASE_MS);
    // 「只告警不放开」的变异红在这里：告警回调里口子还按着。
    assert.equal(first.pausedAtAlert, false, `${state.baudRate}：告警发出时读取必须已经放开（先放行、后告警）`);
    assert.equal(first.resumeCountAtAlert, 1, `${state.baudRate}：到点那一下确实调了 resume`);
    assert.equal(first.pausedMs >= safeMs - 1, true, `${state.baudRate}：放行在安全窗口到点之后，不是提前`);
    assert.equal(first.pausedMs <= safeMs + 2000, true, `${state.baudRate}：放行不许比安全窗口晚 2 s 以上`);
    // 一批放出来的新字节 = 码率 × 放行窗口，必须小于链路吸收容量：批不会越放越大。
    assert.equal(
      (readBytesPerSecond(state.baudRate) * READ_SAFE_WINDOW_RELEASE_MS) / 1000 < PAUSED_READ_CAPACITY_BYTES,
      true,
      `${state.baudRate}：一个放行窗口的新字节必须小于吸收容量`,
    );
    assert.equal(state.gate.snapshot().overflows, state.alerts.length, `${state.baudRate}：每次到点都留一条告警`);
  }

  // 「一次全放开」的变异红在这里：放行窗口结束后没有按回去。
  const rePaused = await waitFor(
    () => tiers.every((state) => state.paused === true && state.pauseCount >= 2),
    { timeoutMs: 2000, stepMs: 10 },
  );
  assert.equal(rePaused, true, '放行窗口结束后必须重新按住（分批放行，不是一次全放开）');

  assert.equal(tiers[0].alerts.length >= 2, true, '921600 档在同一个停摆里应当看到多批（分批，而不是一次全放开）');
  for (const state of tiers) {
    const safeMs = safeReadPauseMs(state.baudRate);
    if (state.alerts.length >= 2) {
      assert.equal(
        state.alerts[1].atMs - state.alerts[0].atMs >= safeMs - 50,
        true,
        `${state.baudRate}：两批之间要隔一个安全窗口，不许连着放`,
      );
    }
  }

  // 消费者放手：读取保持放开，且不许再被自动按回去。
  for (const state of tiers) {
    state.gate.release('consumer');
    assert.equal(state.gate.holdCount, 0);
  }
  await sleep(READ_SAFE_WINDOW_RELEASE_MS + 150);
  for (const state of tiers) {
    assert.equal(state.paused, false, `${state.baudRate}：没人按着之后不许再暂停`);
  }
});

test('源头回压: 放行窗口里驱动排不空时，下一段暂停的告警仍然如实（不重新少报）', async () => {
  // 评审指出的未覆盖假设：100 ms 放行之所以能「只记迟到量」，前提是 resume 之后
  // 驱动真的排空了。这里让传输层在 resume 之后 150 ms 内一个字节都不交货
  // （> 100 ms 放行窗口），模拟「排不空」：下一段暂停开始时驱动还是满的。
  const link = await createLink({
    baudRate: 5000000,
    driverCapacityBytes: PAUSED_READ_CAPACITY_BYTES,
    resumeHoldMs: 150,
  });
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const ws = await link.openStream(session.id);
  const rate = readBytesPerSecond(5000000);
  const safeMs = safeReadPauseMs(5000000);

  let batch = 0;
  // 同样按真实码率灌：实测吞吐要是被瞬时灌包抬高，估算的到达量会凭空多报。
  const fillStartedAt = Date.now();
  let sentBytes = 0;
  while (ws.bufferedAmount < READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) {
    sentBytes = paceDevice(transport, rate, fillStartedAt, sentBytes, 'nodrain');
    session.flushPendingData();
    assert.equal(Date.now() - fillStartedAt < 8000, true, '8 s 内必须触到高水位');
    await sleep(5);
  }
  assert.equal(transport.paused, true);
  assert.equal(transport.overflowBytes, 0, '暂停之前一个字节都不该丢');

  // 每个告警到达那一刻，假驱动自己记的真实丢字节（不依赖被测代码的估算）。
  const alerts = [];
  const unsubscribe = session.subscribe((frame) => {
    if (frame?.cause !== 'read-paused-overflow') return;
    alerts.push({
      realLostBytes: transport.overflowBytes,
      estimatedBytes: frame.estimatedBytes,
      freeCapacityBytes: frame.freeCapacityBytes,
      intervalMs: frame.intervalMs,
      pausedMs: frame.pausedMs,
      message: frame.message,
    });
  });

  // 设备按 5 Mbaud 的真实码率发字节（按经过时间补量，见 `paceDevice`）。
  const startedAt = Date.now();
  sentBytes = 0;
  const deadline = startedAt + 1500;
  while (Date.now() < deadline && alerts.length < 2) {
    sentBytes = paceDevice(transport, rate, startedAt, sentBytes, 'nd');
    await sleep(5);
  }
  unsubscribe();
  assert.equal(alerts.length >= 2, true, `要跑出至少两段暂停（放行 + 下一段），实际告警 ${alerts.length} 条`);

  // 第一段暂停：驱动是空的，只该记迟到量。
  assert.equal(
    alerts[0].realLostBytes <= 4096,
    true,
    `第一段暂停真实丢 ${alerts[0].realLostBytes} B，应当只有迟到量`,
  );
  assert.equal(alerts[0].freeCapacityBytes, PAUSED_READ_CAPACITY_BYTES, '第一段暂停的起点余量是整个吸收容量');

  // 第二段：放行窗口里一个字节都没交货 ⇒ 起点余量 0，窗口 + 暂停里的到达量全丢。
  const realLost = alerts[1].realLostBytes - alerts[0].realLostBytes;
  assert.equal(transport.resumeCount >= 1, true, '中间确实放行过');
  assert.equal(alerts[1].freeCapacityBytes, 0, '驱动没排空 ⇒ 下一段暂停的起点余量必须是 0');
  assert.equal(realLost > 64 * 1024, true, `放行窗口 + 下一段暂停真实丢了 ${realLost} B，用例本身要造出大头`);
  const tolerance = Math.max(8 * 1024, realLost * 0.25);
  assert.equal(
    Math.abs(alerts[1].estimatedBytes - realLost) <= tolerance,
    true,
    `告警估 ${alerts[1].estimatedBytes} B，假驱动真实丢 ${realLost} B（容差 ${Math.round(tolerance)} B）：必须如实，不许只按迟到算`,
  );
  // 「只在到点那一刻按迟到算」的世界：只有 (pausedMs − 安全窗口) × 码率，量级差 10 倍以上。
  const latenessOnlyUpperBound = Math.round((rate * Math.max(0, alerts[1].pausedMs - safeMs)) / 1000);
  assert.equal(
    alerts[1].estimatedBytes > Math.max(latenessOnlyUpperBound * 4, 16 * 1024),
    true,
    `估 ${alerts[1].estimatedBytes} B 必须显著大于「只按迟到算」的 ${latenessOnlyUpperBound} B`,
  );
  // 文案要把三个原始量摊开：这一段确实一个字节都没读走。
  assert.match(alerts[1].message, /起点余量 0 B/);
  assert.match(alerts[1].message, /读走 0 B/);
  assert.equal(typeof alerts[1].intervalMs === 'number' && alerts[1].intervalMs >= 200, true, '区间要覆盖放行窗口 + 下一段暂停');
  await link.cleanup();
});

test('源头回压: 一帧最多 2000 行 / 256 KiB，单个 chunk 一次一万行也一样', async () => {
  const link = await createLink();
  const session = link.sessionOf('COM3');
  const transport = link.transportOf('COM3');
  const frames = [];
  session.subscribe((frame) => {
    if (frame.type === 'data') frames.push(frame);
  });

  // 一个 chunk 里塞一万行：合帧上限只保证「攒满就发」，硬上限由分帧保证。
  transport.deviceWrite(chunkOf('burst', 10000));
  session.flushPendingData();

  assert.equal(frames.length >= 5, true, '一万行必须切成多帧');
  for (const frame of frames) {
    assert.equal(frame.lines.length <= 2000, true, `一帧 ${frame.lines.length} 行，超过 2000 行硬上限`);
    const bytes = frame.lines.reduce((sum, line) => sum + Buffer.byteLength(line.text, 'utf8'), 0);
    assert.equal(bytes <= 256 * 1024, true, `一帧 ${bytes} 字节，超过 256 KiB 硬上限`);
  }
  assert.equal(frames.reduce((sum, frame) => sum + frame.lines.length, 0), 10000, '切帧不能丢行');
  await link.cleanup();
});

test('源头回压: 水位决策是纯函数，且安全窗口按码率算', () => {
  const HIGH = READ_BACKPRESSURE_HIGH_WATERMARK_BYTES;
  const LOW = READ_BACKPRESSURE_LOW_WATERMARK_BYTES;

  assert.equal(HIGH < 8 * 1024 * 1024, true, '高水位必须明显低于 8 MiB 兜底闸门');
  assert.equal(LOW < HIGH, true, '低水位必须低于高水位才有回滞');
  assert.equal(HIGH / LOW >= 3, true, '回滞至少 3 倍，否则会按帧率抖动');

  assert.equal(readBackpressureTransition({ paused: false, bufferedBytes: HIGH - 1 }), null);
  assert.equal(readBackpressureTransition({ paused: false, bufferedBytes: HIGH }), 'pause');
  assert.equal(readBackpressureTransition({ paused: true, bufferedBytes: HIGH }), null);
  assert.equal(readBackpressureTransition({ paused: true, bufferedBytes: LOW + 1 }), null);
  assert.equal(readBackpressureTransition({ paused: true, bufferedBytes: LOW }), 'resume');
  assert.equal(readBackpressureTransition({ paused: false, bufferedBytes: 8 * 1024 * 1024 }), 'pause');

  // 安全窗口 = 链路容量 ÷ 码率，所以「暂停多久算太久」随码率变。
  assert.equal(safeReadPauseMs(115200) > 5000, true, '115200 下能按住 5 s 以上');
  assert.equal(safeReadPauseMs(921600) < 1000, true, '921600 下不到 1 s');
  assert.equal(safeReadPauseMs(5000000) < safeReadPauseMs(921600), true, '码率越高，安全窗口越短');
  assert.equal(safeReadPauseMs(115200) >= Math.round((PAUSED_READ_CAPACITY_BYTES / 11520) * 1000) - 1, true);
});

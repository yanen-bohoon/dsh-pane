import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerSerialLogStream } from '../host/stream.js';

/**
 * 背压记账：消费者停摆时 Host 丢帧，但丢了多少行必须能被客户端算出来。
 *
 * 这一组用例只驱动 `host/stream.js` 的发送闸门：把 `bufferedAmount` 抬到阈值
 * 以上表示消费者停摆，回落到 0 表示它把积压读完了。
 */

const LIMIT = 8 * 1024 * 1024;
const STALLED = LIMIT + 1;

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
    this.handlers = new Map();
    this.bufferedAmount = 0;
  }

  on(event, handler) {
    const list = this.handlers.get(event) ?? [];
    list.push(handler);
    this.handlers.set(event, list);
  }

  send(payload) {
    this.sent.push(payload);
  }

  close() {}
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

function createHarness() {
  const routes = [];
  const subscriptions = [];
  const webServer = {
    registerUpgrade(route) {
      routes.push(route);
      return () => {};
    },
  };
  const connection = {
    admitConnection() {
      return { peer: { id: 'peer-1' }, release: () => {} };
    },
  };
  const service = {
    subscribe(sessionId, listener) {
      subscriptions.push({ sessionId, listener });
      listener({ type: 'snapshot', session: { id: sessionId, path: 'COM3', baudRate: 115200 }, lines: [] });
      return () => {};
    },
  };
  registerSerialLogStream({ webServer, connection, service, WebSocketServer: FakeWebSocketServer });
  return { routes, subscriptions, wss: FakeWebSocketServer.instances.at(-1) };
}

async function connect(sessionId = 'session-1') {
  FakeWebSocketServer.instances.length = 0;
  const harness = createHarness();
  const socket = new FakeSocket();
  await harness.routes[0].handler({ url: `/serialLog/stream?sessionId=${sessionId}` }, socket, Buffer.alloc(0));
  return { harness, ws: harness.wss.lastSocket, listener: harness.subscriptions[0].listener };
}

const linesOf = count => Array.from({ length: count }, (_, index) => ({ text: `line-${index}`, hostTime: index }));
const statsFrame = (totalLines = 0) => ({
  type: 'stats',
  bytesPerSecond: 0,
  linesPerSecond: 0,
  totalBytes: totalLines,
  totalLines,
  droppedLines: 0,
});

/** 客户端侧的缺口算式：两帧之间丢了多少行。 */
function gapBetween(previous, next) {
  const nextLines = Array.isArray(next.lines) ? next.lines.length : 0;
  return next.streamLines - previous.streamLines - nextLines;
}

test('stream 背压: 停摆时丢掉的每一行都记进账，行数不是只数帧', async () => {
  const { ws, listener } = await connect();
  assert.equal(ws.sent.length, 1, '订阅时先送出一帧快照');

  ws.bufferedAmount = STALLED;
  listener({ type: 'data', lines: linesOf(2000) });
  listener({ type: 'data', lines: linesOf(10) });
  listener(statsFrame(2010));
  listener({ type: 'state', state: 'connected' });
  assert.equal(ws.sent.length, 1, '停摆期间除快照外的帧全部丢弃');

  ws.bufferedAmount = 0;
  listener({ type: 'data', lines: linesOf(5) });
  const recovered = JSON.parse(ws.sent.at(-1));
  assert.deepEqual(
    {
      type: recovered.type,
      streamSeq: recovered.streamSeq,
      streamLines: recovered.streamLines,
      streamDroppedFrames: recovered.streamDroppedFrames,
      streamDroppedLines: recovered.streamDroppedLines,
    },
    // 快照占 seq 1；两帧数据 + 一帧 stats 占 seq 2..4；state 帧不计序号，
    // 但它确实被丢了，所以 droppedFrames 是 4 而序号缺口只有 3。
    { type: 'data', streamSeq: 5, streamLines: 2015, streamDroppedFrames: 4, streamDroppedLines: 2010 },
  );
  assert.equal(recovered.lines.length, 5, '既有字段 data.lines 原样保留');
  assert.equal(gapBetween(JSON.parse(ws.sent[0]), recovered), 2010, '客户端用两帧就能算出被丢的 2010 行');
});

test('stream 背压: 恢复后送达的第一帧一定带最新计数（stats 也带）', async () => {
  const { ws, listener } = await connect();
  ws.bufferedAmount = STALLED;
  listener({ type: 'data', lines: linesOf(2000) });
  listener({ type: 'data', lines: linesOf(2000) });
  assert.equal(ws.sent.length, 1, '停摆期间一帧都没出去');

  ws.bufferedAmount = 0;
  // stats 是每秒一次的心跳：它本身不带行，却是恢复后最可能先到的那一帧。
  listener(statsFrame(4000));
  assert.equal(ws.sent.length, 2, '恢复后心跳帧立即送出');
  const delivered = JSON.parse(ws.sent.at(-1));
  assert.equal(delivered.type, 'stats');
  assert.equal(delivered.streamDroppedLines, 4000);
  assert.equal(delivered.streamDroppedFrames, 2);
  assert.equal(delivered.streamSeq, 4, '快照 1 → 两帧数据 2、3 → stats 4');
  assert.equal(gapBetween(JSON.parse(ws.sent[0]), delivered), 4000, '没有行的心跳帧也能把缺口带出来');
});

test('stream 背压: 快照始终尝试，且计数复位到新连接的基线', async () => {
  const { ws, listener } = await connect();
  ws.bufferedAmount = STALLED;
  listener({ type: 'data', lines: linesOf(2000) });
  listener({
    type: 'snapshot',
    session: { id: 'session-1', path: 'COM3', baudRate: 115200 },
    lines: linesOf(3),
    droppedLines: 0,
  });
  assert.equal(ws.sent.length, 2, '停摆也照样尝试快照');
  const snapshot = JSON.parse(ws.sent.at(-1));
  assert.deepEqual(
    {
      streamSeq: snapshot.streamSeq,
      streamLines: snapshot.streamLines,
      streamDroppedFrames: snapshot.streamDroppedFrames,
      streamDroppedLines: snapshot.streamDroppedLines,
    },
    // 快照是重新定基：它带的行是重发（不是新增行），所以 streamLines 只有丢掉的那 2000。
    { streamSeq: 3, streamLines: 2000, streamDroppedFrames: 1, streamDroppedLines: 2000 },
  );

  // 新连接（重连）从 seq 1 / 0 行重新开始，客户端据此不会把重连报成断流。
  const second = await connect();
  const fresh = JSON.parse(second.ws.sent[0]);
  assert.deepEqual(
    [fresh.streamSeq, fresh.streamLines, fresh.streamDroppedFrames, fresh.streamDroppedLines],
    [1, 0, 0, 0],
  );
});

test('stream 背压: 正常速率下只多字段，不多发帧', async () => {
  const { ws, listener } = await connect();
  const sentBefore = ws.sent.length;
  for (let index = 0; index < 20; index += 1) {
    listener({ type: 'data', lines: linesOf(3) });
  }
  listener(statsFrame(60));
  assert.equal(ws.sent.length - sentBefore, 21, '21 帧进 = 21 帧出，没有额外补发');
  const frames = ws.sent.slice(sentBefore).map(payload => JSON.parse(payload));
  frames.forEach((frame, index) => {
    assert.equal(frame.streamSeq, index + 2, '序号连续递增');
    assert.equal(frame.streamDroppedFrames, 0);
    assert.equal(frame.streamDroppedLines, 0);
  });
  const lastData = frames.at(-2);
  assert.equal(lastData.streamLines, 60, '累计行数按行计数');
  assert.equal(gapBetween(JSON.parse(ws.sent[0]), frames[0]), 0, '正常速率下客户端算出的缺口是 0');
});

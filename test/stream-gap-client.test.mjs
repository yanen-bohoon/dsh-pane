import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  actionButton,
  boot,
  byClass,
  flattenText,
  makeRouter,
  mixedSessionList,
  prepare,
  renderPanel,
  sessionById,
  sessionList,
} from './client-harness.mjs';

/**
 * 客户端断流提示：Host 丢帧时连“我丢了 N 行”这帧自己也会被丢，所以提示必须由
 * 客户端自己从帧上的累计计数算出来，并且常驻、不刷屏。
 */

const line = (text, hostTime = 1) => ({ text, hostTime });

function socketOf(booted, id = 's1') {
  // 重载会换一条新 socket：永远投给该会话最新的一条流。
  return booted.sockets.filter(item => item.path.includes(`sessionId=${id}`)).at(-1);
}

function emit(booted, frame, id = 's1') {
  const socket = socketOf(booted, id);
  assert.ok(socket, `missing stream for ${id}`);
  socket.message(frame);
}

const snapshotFrame = (id = 's1', lines = []) => ({
  type: 'snapshot',
  session: { id, path: 'COM18', baudRate: 115200 },
  lines,
  droppedLines: 0,
  streamSeq: 1,
  streamLines: 0,
  streamDroppedFrames: 0,
  streamDroppedLines: 0,
});

const dataFrame = ({ seq, totalLines, lines, droppedLines = 0 }) => ({
  type: 'data',
  lines,
  streamSeq: seq,
  streamLines: totalLines,
  streamDroppedFrames: droppedLines === 0 ? 0 : 1,
  streamDroppedLines: droppedLines,
});

function paneOf(tree, id = 's1') {
  return byClass(tree, 'dsl-pane').find(node => node.props['data-dsl-pane'] === id);
}

test('断流提示: 两帧之间的缺口算出准确行数，并显示一条常驻提示', async () => {
  const router = makeRouter({ 'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } } });
  const booted = await prepare(boot({ router }));
  emit(booted, snapshotFrame());
  emit(booted, dataFrame({ seq: 2, totalLines: 3, lines: [line('a'), line('b'), line('c')] }));
  // 停摆期间 Host 丢了两帧各 2000 行；恢复后这一帧带 3 行。
  emit(booted, dataFrame({ seq: 5, totalLines: 4006, lines: [line('d'), line('e'), line('f')], droppedLines: 4000 }));

  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.streamGapLines, 4000, '4006 - 3 - 3 = 4000');

  const { tree } = renderPanel(booted);
  const pane = paneOf(tree);
  const notices = byClass(pane, 'dsl-presence-stream-gap');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].props['data-dsl-stream-gap'], 's1');
  assert.equal(notices[0].props['data-dsl-stream-gap-lines'], 4000);
  assert.match(flattenText(notices[0]), /已丢弃 4000 行/);
  // 明确动作：重载会话（新快照）而不是一条看完就没的 toast。
  const action = actionButton(pane, 'reload-stream', 's1');
  assert.match(flattenText(action), /重新加载会话/);
});

test('断流提示: 持续丢帧只更新同一条提示的计数，日志区不刷屏', async () => {
  const router = makeRouter({ 'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } } });
  const booted = await prepare(boot({ router }));
  emit(booted, snapshotFrame());
  emit(booted, dataFrame({ seq: 2, totalLines: 2, lines: [line('a'), line('b')] }));
  emit(booted, dataFrame({ seq: 3, totalLines: 1003, lines: [line('c')], droppedLines: 1000 }));
  emit(booted, dataFrame({ seq: 4, totalLines: 3004, lines: [line('d')], droppedLines: 2000 }));

  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.streamGapLines, 3000, '两次缺口累加');
  assert.equal(session.lines.length, 4, '提示不往日志里追加行');

  const first = renderPanel(booted).tree;
  const second = renderPanel(booted).tree;
  for (const tree of [first, second]) {
    const notices = byClass(paneOf(tree), 'dsl-presence-stream-gap');
    assert.equal(notices.length, 1, '同一时刻日志区最多一条该提示');
    assert.match(flattenText(notices[0]), /已丢弃 3000 行/);
  }
  assert.equal(byClass(paneOf(first), 'dsl-log-row').length, 4, '日志行数等于真实收到的行');
});

test('断流提示: 正常速率下不出现提示', async () => {
  const router = makeRouter({ 'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } } });
  const booted = await prepare(boot({ router }));
  emit(booted, snapshotFrame());
  for (let index = 0; index < 30; index += 1) {
    emit(booted, dataFrame({
      seq: index + 2,
      totalLines: index + 1,
      lines: [line(`rate-${index}`)],
    }));
  }
  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.streamGapLines, 0);
  const tree = renderPanel(booted).tree;
  assert.equal(byClass(paneOf(tree), 'dsl-presence-stream-gap').length, 0);
});

test('断流提示: 重连 / 重订阅的快照清掉提示，不把重连报成断流', async () => {
  const router = makeRouter({ 'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } } });
  const booted = await prepare(boot({ router }));
  emit(booted, snapshotFrame());
  emit(booted, dataFrame({ seq: 2, totalLines: 2, lines: [line('a'), line('b')] }));
  emit(booted, dataFrame({ seq: 3, totalLines: 5003, lines: [line('c')], droppedLines: 5000 }));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamGapLines, 5000);

  // 新连接的快照：计数从 1 重新开始，并整段带回 Host 缓冲里仍然保留的行。
  emit(booted, snapshotFrame('s1', [line('kept-1'), line('kept-2')]));
  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.streamGapLines, 0, '重连不是断流');
  assert.equal(session.lines.length, 2, '快照是权威的重新基线');
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-stream-gap').length, 0);
});

test('断流提示: 重载先保证据再换流，新快照到达才重新定基（失败时提示不消失）', async () => {
  const router = makeRouter({ 'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } } });
  const booted = await prepare(boot({ router }));
  emit(booted, snapshotFrame());
  emit(booted, dataFrame({ seq: 2, totalLines: 1, lines: [line('a')] }));
  emit(booted, dataFrame({ seq: 3, totalLines: 2002, lines: [line('b')], droppedLines: 2000 }));
  const socketsBefore = booted.sockets.length;

  assert.equal(booted.logModel.reloadStream('s1'), true);
  assert.equal(booted.sockets.length, socketsBefore + 1, '重载会新开一条流');
  // 评审 S3：新连接还没确认可用（新快照没到）时，旧缺口必须原地保留。
  const pending = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(pending.streamGapLines, 2000, '开流成功但快照未到时不清账');
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-stream-gap').length, 1);

  // 新快照到达 → 重新定基，提示消失。
  emit(booted, snapshotFrame('s1', [line('kept')]));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamGapLines, 0);
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-stream-gap').length, 0);
  assert.equal(booted.logModel.reloadStream('missing'), false);

  // 开流失败（Host 不可达/握手失败）：返回 false，缺口与提示都不许被抹掉。
  emit(booted, dataFrame({ seq: 2, totalLines: 1001, lines: [line('c')], droppedLines: 1000 }));
  const gapBefore = sessionById(booted.logModel.getSnapshot(), 's1').streamGapLines;
  assert.equal(gapBefore, 1000);
  const openWebSocket = booted.ctx.connection.openWebSocket;
  booted.ctx.connection.openWebSocket = () => { throw new Error('handshake failed'); };
  try {
    assert.equal(booted.logModel.reloadStream('s1'), false, '开流失败要如实返回 false');
  } finally {
    booted.ctx.connection.openWebSocket = openWebSocket;
  }
  const failed = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(failed.streamGapLines, 1000, '失败的重载不能抹掉唯一的证据');
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-stream-gap').length, 1);
});

const statsFrame = (seq, totalLines) => ({
  type: 'stats',
  bytesPerSecond: 0,
  linesPerSecond: 0,
  totalBytes: 0,
  totalLines,
  droppedLines: 0,
  streamSeq: seq,
  streamLines: totalLines,
  streamDroppedFrames: 0,
  streamDroppedLines: 0,
});

const sleep = ms => new Promise((resolve) => { setTimeout(resolve, ms); });

test('断流判据: 3 秒收不到任何帧就报「中断 N 秒」，与丢行提示同时存在，来帧即消失', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: mixedSessionList() } },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.subscribe(() => {});
  emit(booted, snapshotFrame());
  emit(booted, dataFrame({ seq: 2, totalLines: 1, lines: [line('a')] }));
  emit(booted, dataFrame({ seq: 3, totalLines: 1002, lines: [line('b')], droppedLines: 1000 }));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamGapLines, 1000);

  // 此后再没有任何帧：链路或消费者永久静默（评审 B1 / R6 场景）。
  await sleep(3400);
  const silent = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.ok(silent.streamSilentMs >= 3000, `silentMs=${silent.streamSilentMs}`);
  // SSH transcript 流没有每秒心跳，空闲是正常的：不许把空闲的 SSH 面板报成中断。
  assert.equal(sessionById(booted.logModel.getSnapshot(), 'ssh-1').streamSilentMs, 0);
  const pane = paneOf(renderPanel(booted).tree);
  const silentNotices = byClass(pane, 'dsl-presence-stream-silent');
  assert.equal(silentNotices.length, 1, '静默提示出现');
  assert.ok(Number(silentNotices[0].props['data-dsl-stream-silent-seconds']) >= 3);
  assert.match(flattenText(silentNotices[0]), /数据流已中断 \d+ 秒/);
  // 两条提示语义不同，必须能同时存在，不能互相覆盖。
  assert.equal(byClass(pane, 'dsl-presence-stream-gap').length, 1, '丢行提示仍在');
  assert.notEqual(
    silentNotices[0].props.className,
    byClass(pane, 'dsl-presence-stream-gap')[0].props.className,
  );

  // 恢复：任何一帧（这里是没有行的 stats 心跳）都应立刻收掉静默提示。
  emit(booted, statsFrame(4, 1002));
  const recovered = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(recovered.streamSilentMs, 0);
  assert.equal(recovered.streamGapLines, 1000, '丢行的账不受影响');
  const after = paneOf(renderPanel(booted).tree);
  assert.equal(byClass(after, 'dsl-presence-stream-silent').length, 0);
  assert.equal(byClass(after, 'dsl-presence-stream-gap').length, 1);
});

test('断流判据: 150 行/秒（Host 每秒心跳）连续 3.6 秒不误报', async () => {
  const router = makeRouter({ 'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } } });
  const booted = await prepare(boot({ router }));
  booted.logModel.subscribe(() => {});
  emit(booted, snapshotFrame());
  let seq = 1;
  let total = 0;
  for (let tick = 0; tick < 36; tick += 1) {
    seq += 1;
    total += 15;
    emit(booted, dataFrame({
      seq,
      totalLines: total,
      lines: Array.from({ length: 15 }, (_, index) => line(`rate-${tick}-${index}`)),
    }));
    if (tick % 10 === 0) {
      seq += 1;
      emit(booted, statsFrame(seq, total));
    }
    await sleep(100);
  }
  // 小于判据的空档（2 s < 3 s）：一次长 GC / 后台标签节流不该被当成断流。
  const quietStart = Date.now();
  while (Date.now() - quietStart < 2000) await sleep(50);
  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.streamSilentMs, 0, '低频但持续有帧、空档也低于判据，不许误报中断');
  assert.equal(session.streamGapLines, 0);
  const pane = paneOf(renderPanel(booted).tree);
  assert.equal(byClass(pane, 'dsl-presence-stream-silent').length, 0);
  assert.equal(byClass(pane, 'dsl-presence-stream-gap').length, 0);
});


test('缓冲溢出: droppedLines 在日志区可见，重载也不会假装补齐', async () => {
  const router = makeRouter({ 'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } } });
  const booted = await prepare(boot({ router }));
  emit(booted, snapshotFrame());
  emit(booted, dataFrame({ seq: 2, totalLines: 2, lines: [line('a'), line('b')] }));
  emit(booted, dataFrame({ seq: 3, totalLines: 1003, lines: [line('c')], droppedLines: 1000 }));
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-stream-lost').length, 0);

  // 重载时环形缓冲已经溢出：快照自己带 droppedLines = 500 —— 那 500 行永久丢了。
  emit(booted, { ...snapshotFrame('s1', [line('kept')]), droppedLines: 500 });
  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.streamGapLines, 0, '快照覆盖了当前连接缺口');
  assert.equal(session.droppedLines, 500);
  const pane = paneOf(renderPanel(booted).tree);
  const lostNotices = byClass(pane, 'dsl-presence-stream-lost');
  assert.equal(lostNotices.length, 1, '永久丢失必须在日志区可见');
  assert.equal(lostNotices[0].props['data-dsl-stream-lost-lines'], 500);
  assert.match(flattenText(lostNotices[0]), /500 行不可恢复/);

  // 再重载一次（droppedLines 不变）：累计丢弃数继续显示，不会因为“重载过”而消失。
  emit(booted, { ...snapshotFrame('s1', [line('kept')]), droppedLines: 500 });
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-stream-lost').length, 1);
});

test('状态帧被丢: 用 Host 丢帧总数识别「状态可能不同步」，state 帧到达后清除', async () => {
  const router = makeRouter({ 'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } } });
  const booted = await prepare(boot({ router }));
  emit(booted, snapshotFrame());
  emit(booted, dataFrame({ seq: 2, totalLines: 2, lines: [line('a'), line('b')] }));
  // 停摆期间：丢 2 个 data（seq 3、4）+ 1 个 state（不占序号），恢复后这一帧是 seq 5。
  emit(booted, {
    type: 'data',
    lines: [line('c'), line('d'), line('e')],
    streamSeq: 5,
    streamLines: 1505,
    streamDroppedFrames: 3,
    streamDroppedLines: 1500,
  });
  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.streamGapLines, 1500);
  assert.equal(session.streamStateStale, true, '丢帧总数大于序号缺口 → 有非计数帧被丢');
  const pane = paneOf(renderPanel(booted).tree);
  assert.equal(byClass(pane, 'dsl-presence-stream-stale').length, 1);
  assert.match(flattenText(pane), /状态与错误原因可能不同步/);

  // 一帧完整的 state 把 state/message/code 一起带来，怀疑解除。
  emit(booted, { type: 'state', state: 'connected' });
  const cleared = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(cleared.streamStateStale, false);
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-stream-stale').length, 0);
});

test('清空日志: 丢行提示与计数复位，但流基线保留，之后的缺口照常检出', async () => {
  const router = makeRouter({ 'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } } });
  const booted = await prepare(boot({ router }));
  emit(booted, snapshotFrame());
  emit(booted, dataFrame({ seq: 2, totalLines: 1, lines: [line('a')] }));
  emit(booted, dataFrame({ seq: 3, totalLines: 502, lines: [line('b')], droppedLines: 500 }));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamGapLines, 500);

  booted.logModel.clear('s1');
  const cleared = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(cleared.streamGapLines, 0, '清空即对已发生的丢失做一个了结');
  assert.equal(cleared.lines.length, 0);
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-stream-gap').length, 0);

  // 基线留着：清空后紧接的一帧不会被当成新基线，之后的缺口仍然算得出来。
  emit(booted, dataFrame({ seq: 4, totalLines: 502, lines: [line('c')] }));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamGapLines, 0);
  emit(booted, dataFrame({ seq: 6, totalLines: 903, lines: [line('d')], droppedLines: 400 }));
  const again = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(again.streamGapLines, 400);
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-stream-gap').length, 1);
});

test('重复或回退的 streamSeq 不重复计账，也不清掉已有缺口', async () => {
  const router = makeRouter({ 'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } } });
  const booted = await prepare(boot({ router }));
  emit(booted, snapshotFrame());
  emit(booted, dataFrame({ seq: 2, totalLines: 2, lines: [line('a'), line('b')] }));
  emit(booted, dataFrame({ seq: 3, totalLines: 1003, lines: [line('c')], droppedLines: 1000 }));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamGapLines, 1000);

  // 同一帧重放：不能把同一段行再算一次缺口。
  emit(booted, dataFrame({ seq: 3, totalLines: 1003, lines: [line('c')] }));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamGapLines, 1000);
  // 协议外的“相等 seq + 虚高累计行数”：按新基线处理，不能凭空造出缺口。
  emit(booted, dataFrame({ seq: 3, totalLines: 5002, lines: [line('d'), line('e')] }));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamGapLines, 1000, '相等 seq 不产生缺口');
  // 回退 seq：同样按新基线，已有缺口保留。
  emit(booted, dataFrame({ seq: 2, totalLines: 2, lines: [line('f')] }));
  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.streamGapLines, 1000, '回退 seq 既不缺口也不清账');
});


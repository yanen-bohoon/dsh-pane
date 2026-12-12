import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boot,
  byClass,
  findAll,
  flattenText,
  makeRouter,
  prepare,
  renderPanel,
  sessionById,
  sessionList,
} from './client-harness.mjs';

/**
 * 点「断开」后立即本地冻结：用户看到「正在断开」和日志继续滚动同时发生，
 * 就会以为「没断掉」。冻结只停本会话的进站数据与重绘，关闭请求照发、state
 * 帧照收。
 *
 * 冻结窗口里的行**不折成缺口**：重拉快照本来就是 Host 整段环形缓冲，那些行
 * 会被补回面板；快照补不回时，丢行数字只认 Host 自己的账（`droppedLines`），
 * 客户端决断不了时只说「可能有」，绝不自创一个「已丢弃 N 行」。
 */

const line = (text, hostTime = 1) => ({ text, hostTime });
const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });
const sleep = ms => new Promise((resolve) => { setTimeout(resolve, ms); });

function socketOf(booted, id = 's1') {
  // 恢复会换一条新 socket：永远投给该会话最新的一条流。
  return booted.sockets.filter(item => item.path.includes(`sessionId=${id}`)).at(-1);
}

function emit(booted, frame, id = 's1') {
  const socket = socketOf(booted, id);
  assert.ok(socket, `missing stream for ${id}`);
  socket.message(frame);
}

function paneOf(tree, id = 's1') {
  return byClass(tree, 'dsl-pane').find(node => node.props['data-dsl-pane'] === id);
}

/** 关闭请求一直挂起：这就是「宿主还没回话」的那段时间。 */
function pendingCloseRouter(names = ['s1']) {
  return makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(names) } },
    'serialLog/session/close': () => new Promise(() => {}),
  });
}

function closeTimeoutRouter() {
  return makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
    'serialLog/session/close': () => ({
      ok: false,
      error: { code: 'session/close-timeout', message: 'driver still owns the port' },
    }),
  });
}

const snapshotFrame = (lines = [], extra = {}) => ({
  type: 'snapshot',
  session: { id: 's1', path: 'COM18', baudRate: 115200 },
  lines,
  droppedLines: 0,
  streamSeq: 1,
  streamLines: 0,
  streamDroppedFrames: 0,
  ...extra,
});

/** 旧 Host：快照上没有 `streamSeq/streamLines/streamDroppedFrames`。 */
const legacySnapshotFrame = (lines = [], extra = {}) => ({
  type: 'snapshot',
  session: { id: 's1', path: 'COM18', baudRate: 115200 },
  lines,
  droppedLines: 0,
  ...extra,
});

const dataFrame = (texts, extra = {}) => ({
  type: 'data',
  lines: texts.map(text => line(text)),
  ...extra,
});

/**
 * 用例里会故意留下挂起的关闭请求与轮询/静默定时器；不清理的话它们会飘到
 * 别的用例（尤其是渲染预算那条计时用例）里偷 CPU。t.after 统一收尾。
 */
function track(t, booted) {
  t.after(() => booted.logModel.dispose());
  return booted;
}

/** 与 `client-src/lib/model-constants.js` 的 FREEZE_TIMEOUT_MS 对齐（用例只观测它）。 */
const FREEZE_TIMEOUT_MS = 5000;

/**
 * 只拦「冻结兜底超时」这一个定时器：用例要证明「一共起了几个、有没有被 clear」，
 * 靠 5 s 墙钟赌时序既慢又会 flaky。其它定时器原样透传。
 */
function instrumentFreezeTimer() {
  const armed = [];
  const cleared = new Set();
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  globalThis.setTimeout = (callback, ms, ...args) => {
    if (ms !== FREEZE_TIMEOUT_MS) return realSetTimeout(callback, ms, ...args);
    const handle = { freezeTimer: true, unref() { return this; } };
    armed.push({ handle, callback });
    return handle;
  };
  globalThis.clearTimeout = (handle) => {
    if (handle !== null && typeof handle === 'object' && handle.freezeTimer === true) {
      cleared.add(handle);
      return;
    }
    realClearTimeout(handle);
  };
  return {
    armed,
    cleared,
    pending() { return armed.filter(entry => !cleared.has(entry.handle)); },
    fire(entry = this.pending()[0]) { entry.callback(); return entry; },
    restore() {
      globalThis.setTimeout = realSetTimeout;
      globalThis.clearTimeout = realClearTimeout;
    },
  };
}

async function withFreezeClock(t, router, run) {
  const clock = instrumentFreezeTimer();
  try {
    const booted = track(t, await prepare(boot({ router })));
    return await run(booted, clock);
  } finally {
    clock.restore();
  }
}

async function bootWithCounter(t, router) {
  const booted = track(t, await prepare(boot({ router })));
  let notifies = 0;
  booted.logModel.subscribe(() => { notifies += 1; });
  // subscribe 的首次挂载会拉一次会话列表：让它落地，再开始数重绘。
  await tick();
  await tick();
  notifies = 0;
  return {
    booted,
    reset() { notifies = 0; },
    get notifies() { return notifies; },
  };
}

test('冻结时序: 点「断开」当场冻结，data 帧不再追加也不再重绘，关闭请求照发', async (t) => {
  const counter = await bootWithCounter(t, pendingCloseRouter());
  const { booted } = counter;
  emit(booted, snapshotFrame());
  emit(booted, dataFrame(['a', 'b']));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').lines.length, 2);
  counter.reset();

  const startedAt = performance.now();
  void booted.logModel.closeSession('s1');
  const freezeMs = performance.now() - startedAt;

  // 冻结发生在点击这一帧：同一 tick 里再到达的帧也必须只进不出。
  emit(booted, dataFrame(['c']));
  for (let index = 0; index < 50; index += 1) emit(booted, dataFrame([`flood-${index}`]));

  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.state, 'disconnecting');
  assert.equal(session.streamFrozen, true, '点下去就冻结');
  assert.equal(session.lines.length, 2, '冻结期间日志行不再增长');
  assert.equal(counter.notifies, 1, '冻结之后没有任何一次额外重绘');

  // 计账只在读快照时可见，而冻结期间不重建快照：一帧 state 会照常刷新，
  // 这时才能读到「冻结期间到底跳过了多少帧」——数据帧自己一次都不发布。
  emit(booted, { type: 'state', state: 'disconnecting' });
  const frozen = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(frozen.frozenSkippedFrames, 51, '冻结期间到达的帧被计数而不是被悄悄丢掉');
  assert.equal(frozen.lines.length, 2, 'state 帧不追加日志');
  assert.equal(counter.notifies, 2, '只有 state 帧带来这一次重绘');

  // 关闭请求必须真的发出去，而且冻结不影响它。
  await tick();
  assert.equal(
    booted.calls.filter(call => call.endpoint === 'serialLog/session/close').length,
    1,
    '关闭请求照常发出',
  );

  const pane = paneOf(renderPanel(booted).tree);
  assert.equal(byClass(pane, 'dsl-log-row').length, 2, '日志区停在最后一帧');
  const frozenNotice = byClass(pane, 'dsl-presence-frozen');
  assert.equal(frozenNotice.length, 1);
  const frozenText = flattenText(frozenNotice[0]);
  assert.match(frozenText, /正在断开…（已停止刷新）/);
  assert.match(frozenText, /已跳过 51 帧（到达但未显示）/, '帧数是「到达但没显示」，不是「丢了」');
  assert.ok(freezeMs < 50, `点击到冻结耗时 ${freezeMs.toFixed(3)} ms`);
  t.diagnostic(`点击到冻结实测 ${freezeMs.toFixed(3)} ms；冻结期间只进不出的帧数 51`);
});

test('状态帧仍被处理: 冻结期间能收到「已断开」与失败结果，状态机不乱', async (t) => {
  const counter = await bootWithCounter(t, pendingCloseRouter());
  const { booted } = counter;
  emit(booted, snapshotFrame([line('before')]));
  void booted.logModel.closeSession('s1');
  emit(booted, dataFrame(['frozen-1']));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').state, 'disconnecting');
  counter.reset();

  // 宿主回「已断开」：冻结不能把这条帧也挡掉，否则状态机永远停在断开中。
  emit(booted, { type: 'state', state: 'disconnected', message: '' });
  const closed = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(closed.state, 'disconnected');
  assert.equal(closed.lines.length, 1, '状态帧不追加日志');
  assert.equal(counter.notifies, 1, '状态帧带来一次重绘');

  // 断开完成后迟到的 data 帧同样不得追加。
  counter.reset();
  emit(booted, dataFrame(['late-1', 'late-2']));
  const after = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(after.lines.length, 1);
  assert.equal(counter.notifies, 0);
  t.diagnostic('冻结期间 state 帧被处理，data 帧被忽略');
});

test('失败回退·路径一（快照补齐）: 不报缺口，冻结窗口的行由快照补回', async (t) => {
  const counter = await bootWithCounter(t, closeTimeoutRouter());
  const { booted } = counter;
  emit(booted, snapshotFrame([line('before')]));
  const socketsBefore = booted.sockets.length;
  const closing = booted.logModel.closeSession('s1');
  const window = ['w-1', 'w-2', 'w-3', 'w-4', 'w-5', 'w-6'];
  emit(booted, dataFrame(window.slice(0, 3)));
  emit(booted, dataFrame(window.slice(3)));

  const result = await closing;
  assert.equal(result.ok, false);
  const failed = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(failed.streamFrozen, false, '失败必须当场解冻');
  assert.equal(failed.frozenSkippedFrames, 2, '冻结窗口收到的帧数留痕');
  assert.equal(failed.closeFailure.code, 'session/close-timeout', '失败原因留给界面');
  assert.equal(failed.closeFailure.recovery, 'resumed');
  // 关闭失败 = 会话还在：状态回到 connected，主按钮是「断开」（重试关闭），
  // 不需要等宿主再推一帧 state。
  assert.equal(failed.state, 'connected');
  assert.equal(failed.streamGapLines, 0, '冻结窗口不许自创缺口');
  assert.equal(failed.frozenReconcile, 'pending', '等新快照对账');
  assert.equal(booted.sockets.length, socketsBefore + 1, '重拉一次快照（新开一条流）');
  // 主按钮回到「断开」= 再点一次是重试关闭，而不是把用户引去「连接」再发一次关闭。
  const cardButton = findAll(renderPanel(booted).tree, node => node.type === 'button'
    && node.props?.['data-dsl-action'] === 'session-connect'
    && node.props?.['data-dsl-session-card'] === 's1')[0];
  assert.ok(cardButton, 'missing session connect button');
  assert.match(flattenText(cardButton), /断开/);

  // 真实 Host 的快照就是整段环形缓冲：冻结窗口那两帧的行就在里面。
  emit(booted, snapshotFrame([line('before'), ...window.map(text => line(text))], { streamLines: 7 }));
  const rebased = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(rebased.lines.length, 7, '快照把这 6 行原样补回日志区');
  assert.equal(rebased.streamGapLines, 0, '快照补齐了就不报缺口');
  assert.equal(rebased.frozenReconcile, 'recovered');

  const pane = paneOf(renderPanel(booted).tree);
  assert.equal(byClass(pane, 'dsl-presence-frozen-unshown').length, 0, '补齐了连「可能有」都不用说');
  assert.equal(byClass(pane, 'dsl-presence-stream-gap').length, 0);
  const notice = byClass(pane, 'dsl-presence-close-failed');
  assert.equal(notice.length, 1);
  assert.match(flattenText(notice[0]), /串口关闭超时/);
  assert.match(flattenText(notice[0]), /驱动仍握有串口句柄/);
  assert.equal(notice[0].props['data-dsl-close-failed'], 'resumed');

  // 接收真的恢复了：新流上的 data 帧照常追加，并重新参与重绘。
  counter.reset();
  emit(booted, dataFrame(['resumed-1'], { streamSeq: 2, streamLines: 8 }));
  const resumed = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(resumed.lines.length, 8);
  assert.equal(counter.notifies, 1);
});

test('失败回退·路径二（快照也缺）: 缺口只认 Host 的 droppedLines，不叠加自己那份', async (t) => {
  const booted = track(t, await prepare(boot({ router: closeTimeoutRouter() })));
  emit(booted, snapshotFrame([line('base')]));
  const closing = booted.logModel.closeSession('s1');
  for (let frame = 0; frame < 3; frame += 1) {
    emit(booted, dataFrame([`f-${frame}-0`, `f-${frame}-1`], {
      streamSeq: frame + 2,
      streamLines: (frame + 1) * 2,
    }));
  }
  await closing;
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamGapLines, 0, '解冻时不自创缺口');

  // 环形缓冲在这段时间溢出了：Host 自己把这 30 行记成了永久丢失，快照只剩 2 行。
  emit(booted, snapshotFrame([line('kept-1'), line('kept-2')], { droppedLines: 30, streamLines: 2 }));
  const missing = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(missing.frozenReconcile, 'missing', 'Host 报了永久丢失');
  assert.equal(missing.droppedLines, 30, '数字以 Host 的账为准');
  assert.equal(missing.streamGapLines, 0, '不在这份数字上再叠一份客户端的估算');
  assert.equal(missing.lines.length, 2);

  const pane = paneOf(renderPanel(booted).tree);
  const lost = byClass(pane, 'dsl-presence-stream-lost');
  assert.equal(lost.length, 1, 'Host 的丢行卡是唯一带数字的提示');
  assert.equal(lost[0].props['data-dsl-stream-lost-lines'], 30);
  assert.match(flattenText(lost[0]), /30 行不可恢复/);
  assert.equal(byClass(pane, 'dsl-presence-stream-gap').length, 0, '没有「已丢弃 N 行」这种双报');
  assert.equal(byClass(pane, 'dsl-presence-frozen-unshown').length, 0);
});

test('失败回退·路径三（决断不了）: 只说不含数字的「可能有未显示的数据」', async (t) => {
  const booted = track(t, await prepare(boot({ router: closeTimeoutRouter() })));
  emit(booted, snapshotFrame([line('base')]));
  const closing = booted.logModel.closeSession('s1');
  for (let frame = 0; frame < 10; frame += 1) {
    const texts = Array.from({ length: 10 }, (_, index) => `f-${frame}-${index}`);
    emit(booted, dataFrame(texts, { streamSeq: frame + 2, streamLines: (frame + 1) * 10 }));
  }
  await closing;
  // 快照只有 10 行（比冻结窗口的 100 行还短），Host 又没报丢：谁也说不出少了多少。
  emit(booted, snapshotFrame(Array.from({ length: 10 }, (_, index) => line(`snap-${index}`)), {
    streamLines: 10,
  }));
  const unknown = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(unknown.frozenReconcile, 'unknown');
  assert.equal(unknown.streamGapLines, 0, '不许报一个说不清的数字');
  assert.equal(unknown.droppedLines, 0);

  const pane = paneOf(renderPanel(booted).tree);
  const hint = byClass(pane, 'dsl-presence-frozen-unshown');
  assert.equal(hint.length, 1, '要有一句提示，不许沉默');
  const hintText = flattenText(hint[0]);
  assert.match(hintText, /断开期间可能有未显示的数据/);
  assert.doesNotMatch(hintText, /\d/, `提示里不许出现数字：${hintText}`);
  assert.equal(byClass(pane, 'dsl-presence-stream-gap').length, 0);
  assert.equal(byClass(pane, 'dsl-presence-stream-lost').length, 0);
});

test('旧 Host（快照没有 streamSeq）: 对账照常，缺口不翻倍', async (t) => {
  const booted = track(t, await prepare(boot({ router: closeTimeoutRouter() })));
  emit(booted, legacySnapshotFrame([]));
  const closing = booted.logModel.closeSession('s1');
  for (const text of ['y-1', 'y-2', 'y-3']) {
    emit(booted, dataFrame([text]));
  }
  await closing;
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamGapLines, 0);

  // 旧 Host 的快照没有计数、也没有丢行账：只能按行数对账。
  emit(booted, legacySnapshotFrame([line('old-1'), line('old-2'), line('old-3')]));
  const after = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(after.lines.length, 3, '窗口里的 3 行被快照补回');
  assert.equal(after.streamGapLines, 0, '不翻倍、不虚报（曾经是 3 → 6）');
  assert.equal(after.frozenReconcile, 'recovered');
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-stream-gap').length, 0);
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-frozen-unshown').length, 0);
});

test('成功断开后迟到的 data 帧被直接忽略，不追加也不重绘', async (t) => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
    'serialLog/session/close': { ok: true, value: { closed: true } },
  });
  const counter = await bootWithCounter(t, router);
  const { booted } = counter;
  emit(booted, snapshotFrame());
  emit(booted, dataFrame(['last-line']));
  const socket = socketOf(booted, 's1');

  await booted.logModel.closeSession('s1');
  await tick();
  await tick();
  assert.equal(booted.logModel.getSnapshot().sessions.length, 0, '会话已移除');
  counter.reset();

  for (let index = 0; index < 10; index += 1) socket.message(dataFrame([`late-${index}`]));
  assert.equal(counter.notifies, 0, '迟到帧不触发重绘');
  assert.equal(booted.logModel.getSnapshot().sessions.length, 0);
  const history = booted.logModel.getSnapshot().recentHistory.find(entry => entry.key === 'serial:s1');
  assert.ok(history, '会话进了历史');
  assert.equal(history.lines.length, 1, '迟到帧没有追加到任何地方');
});

test('只有该会话冻结: 另一个会话在同一次测试里仍正常刷新', async (t) => {
  const counter = await bootWithCounter(t, pendingCloseRouter(['s1', 's2']));
  const { booted } = counter;
  emit(booted, snapshotFrame());
  emit(booted, snapshotFrame([], { session: { id: 's2', path: 'COM15', baudRate: 115200 } }));
  void booted.logModel.closeSession('s1');
  counter.reset();

  for (let index = 0; index < 5; index += 1) emit(booted, dataFrame([`s1-${index}`]));
  for (let index = 0; index < 5; index += 1) emit(booted, dataFrame([`s2-${index}`]), 's2');

  const snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').lines.length, 0, '被冻结的会话一行都不收');
  assert.equal(sessionById(snapshot, 's2').lines.length, 5, '另一个会话不受影响');
  assert.equal(sessionById(snapshot, 's2').streamFrozen, false);
  assert.ok(counter.notifies >= 1, '另一个会话的帧照常产生重绘');

  emit(booted, { type: 'state', state: 'disconnecting' });
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').frozenSkippedFrames, 5, '只冻结了 s1');

  // s2 不是活动面板时根本不渲染：切过去再断言，否则 byClass(undefined) 恒为空数组。
  booted.logModel.activateSession('s2');
  const tree = renderPanel(booted).tree;
  assert.ok(paneOf(tree, 's2'), 's2 面板真的在渲染');
  assert.equal(byClass(paneOf(tree, 's2'), 'dsl-presence-frozen').length, 0);
  booted.logModel.activateSession('s1');
  assert.equal(byClass(paneOf(renderPanel(booted).tree, 's1'), 'dsl-presence-frozen').length, 1);
});

test('冻结提示叠加而不是替换：冻结期间的歧义状态与刷新端口入口仍在', async (t) => {
  const booted = track(t, await prepare(boot({ router: pendingCloseRouter() })));
  emit(booted, snapshotFrame());
  void booted.logModel.closeSession('s1');
  emit(booted, { type: 'error', code: 'device/ambiguous', message: 'two devices match this stable id' });
  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.state, 'ambiguous', 'error 帧在冻结期间照收');
  assert.equal(session.streamFrozen, true);

  const pane = paneOf(renderPanel(booted).tree);
  assert.equal(byClass(pane, 'dsl-presence-ambiguous').length, 1, '需要用户处置的状态不能被冻结提示顶掉');
  assert.equal(byClass(pane, 'dsl-presence-frozen').length, 1, '冻结提示同时在场');
  assert.equal(findAll(pane, node => node.type === 'button'
    && node.props?.['data-dsl-action'] === 'refresh-ports').length, 1, '歧义的「刷新端口」入口还在');
});

test('重开流失败：保留旧流并如实说「刷新未恢复」，不谎报已恢复', async (t) => {
  const booted = track(t, await prepare(boot({ router: closeTimeoutRouter() })));
  emit(booted, snapshotFrame());
  const oldSocket = socketOf(booted, 's1');
  const openWebSocket = booted.ctx.connection.openWebSocket;
  booted.ctx.connection.openWebSocket = () => { throw new Error('handshake refused'); };
  let closing;
  try {
    closing = booted.logModel.closeSession('s1');
    emit(booted, dataFrame(['w-1', 'w-2'], { streamSeq: 2, streamLines: 2 }));
    await closing;
  } finally {
    booted.ctx.connection.openWebSocket = openWebSocket;
  }

  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.closeFailure.recovery, 'recovery-failed');
  assert.equal(oldSocket.closed, false, '旧流没有被掐死');
  assert.equal(session.socketOpen, true, '面板仍有流在收数据');
  assert.equal(session.streamFrozen, false, '失败后必须解冻');
  assert.equal(session.frozenReconcile, 'unknown', '没重拉成功，就不假装核对过');

  const pane = paneOf(renderPanel(booted).tree);
  const notice = byClass(pane, 'dsl-presence-close-failed');
  assert.equal(notice.length, 1);
  assert.match(flattenText(notice[0]), /断开失败，刷新未恢复/);
  assert.doesNotMatch(flattenText(notice[0]), /已恢复刷新/);
  assert.equal(notice[0].props['data-dsl-close-failed'], 'recovery-failed');
  assert.equal(byClass(pane, 'dsl-presence-frozen-unshown').length, 1, '核对不了就说可能有');

  // 旧流还在：下一帧照常追加；这段丢行由 Host 计数算出来，不是客户端编的。
  emit(booted, dataFrame(['after-1'], { streamSeq: 3, streamLines: 3 }));
  const after = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(after.lines.length, 1, '旧流继续收数据');
  assert.equal(after.streamGapLines, 2, '冻结窗口被跳过的行由 streamLines 差额报出');

  // 换上的新流后来又倒了：提示要跟着改口，不能留着「已恢复刷新」。
  const resumedBoot = track(t, await prepare(boot({ router: closeTimeoutRouter() })));
  emit(resumedBoot, snapshotFrame());
  await resumedBoot.logModel.closeSession('s1');
  assert.equal(sessionById(resumedBoot.logModel.getSnapshot(), 's1').closeFailure.recovery, 'resumed');
  socketOf(resumedBoot, 's1').emit('error', {});
  const downgraded = sessionById(resumedBoot.logModel.getSnapshot(), 's1');
  assert.equal(downgraded.closeFailure.recovery, 'recovery-failed', '恢复后新流倒掉，结论必须改口');
  assert.match(
    flattenText(byClass(paneOf(renderPanel(resumedBoot).tree), 'dsl-presence-close-failed')[0]),
    /刷新未恢复/,
  );
});

test('冻结中重载不生效：不换流、不解冻、不刷新', async (t) => {
  const booted = track(t, await prepare(boot({ router: pendingCloseRouter() })));
  emit(booted, snapshotFrame([line('a'), line('b')]));
  const socketsBefore = booted.sockets.length;
  void booted.logModel.closeSession('s1');

  assert.equal(booted.logModel.reloadStream('s1'), false, '冻结期间重载被拒绝');
  assert.equal(booted.sockets.length, socketsBefore, '没有新开流');
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamFrozen, true);

  const pane = paneOf(renderPanel(booted).tree);
  const reloadButton = findAll(pane, node => node.type === 'button'
    && node.props?.['data-dsl-action'] === 'reload-stream');
  for (const button of reloadButton) assert.equal(button.props.disabled, true, '冻结期间按钮禁用');
  assert.equal(byClass(pane, 'dsl-log-row').length, 2, '画面停在最后一帧');
});

test('清空日志后再来迟到的快照：缺口与「可能有」的账都不复活', async (t) => {
  const booted = track(t, await prepare(boot({ router: closeTimeoutRouter() })));
  emit(booted, snapshotFrame([]));
  const closing = booted.logModel.closeSession('s1');
  for (const text of ['x-1', 'x-2', 'x-3']) emit(booted, dataFrame([text]));
  await closing;
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').frozenReconcile, 'pending');

  booted.logModel.clear('s1');
  const cleared = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(cleared.streamGapLines, 0);
  assert.equal(cleared.frozenReconcile, null, '清空即作废冻结窗口的账本');

  emit(booted, snapshotFrame([line('h-1')], { streamLines: 1 }));
  const after = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(after.streamGapLines, 0, '迟到的快照不许把已确认清掉的缺口加回来');
  assert.equal(after.frozenReconcile, null);
  assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-frozen-unshown').length, 0);
});

test('静默豁免: 冻结 + 宿主推 connected + 3.4 s 不报「数据流已中断」，同场未冻结会话照报', async (t) => {
  const booted = track(t, await prepare(boot({ router: pendingCloseRouter(['s1', 's2']) })));
  emit(booted, snapshotFrame());
  emit(booted, snapshotFrame([], { session: { id: 's2', path: 'COM15', baudRate: 115200 } }));
  booted.logModel.subscribe(() => {});
  await tick();
  void booted.logModel.closeSession('s1');
  // 宿主还没处理关闭，回了一帧 connected：静默判据的前置条件成立了，
  // 只剩「冻结会话不吃静默计时」这一道防线。
  emit(booted, { type: 'state', state: 'connected' });
  await sleep(3400);

  const snapshot = booted.logModel.getSnapshot();
  const frozen = sessionById(snapshot, 's1');
  assert.equal(frozen.state, 'connected');
  assert.equal(frozen.streamFrozen, true);
  assert.equal(frozen.streamSilentMs, 0, '冻结期间不许涨静默秒数');
  assert.ok(sessionById(snapshot, 's2').streamSilentMs >= 3000, '判据没有被整体关掉');

  booted.logModel.activateSession('s1');
  assert.equal(byClass(paneOf(renderPanel(booted).tree, 's1'), 'dsl-presence-stream-silent').length, 0);
  booted.logModel.activateSession('s2');
  assert.equal(byClass(paneOf(renderPanel(booted).tree, 's2'), 'dsl-presence-stream-silent').length, 1);
  t.diagnostic('冻结 3.4 s 零误报；同场未冻结会话照常报中断');
});

test('冻结超时不被「日志流自己出错」挡掉：socket error 后 5 s 照样解冻并提示', async (t) => {
  await withFreezeClock(t, pendingCloseRouter(), async (booted, clock) => {
    emit(booted, snapshotFrame([line('base')]));
    void booted.logModel.closeSession('s1');
    const timer = clock.pending()[0];
    assert.ok(timer, '冻结后有一个兜底定时器');

    // 冻结期间链路自己断了：state 会被写成 error，但这不是「宿主给了关闭结局」。
    socketOf(booted, 's1').emit('error', {});
    const broken = sessionById(booted.logModel.getSnapshot(), 's1');
    assert.equal(broken.state, 'error');
    assert.equal(broken.streamFrozen, true);
    assert.equal(broken.error.code, 'serialLog/stream-error');
    assert.equal(clock.cleared.has(timer.handle), false, '流错误不是结局，定时器不许被当成结局清掉');

    // 5 s 兜底必须照样生效，否则界面永久停在「已停止刷新」，用户无路可走。
    clock.fire(timer);
    const thawed = sessionById(booted.logModel.getSnapshot(), 's1');
    assert.equal(thawed.streamFrozen, false, '流自身出错不许把兜底超时挡掉');
    assert.equal(thawed.closeFailure.recovery, 'timeout');
    assert.equal(thawed.state, 'error', '流已经没了，状态留在 error');
    assert.equal(thawed.error.code, 'serialLog/stream-error', '错误原因不许在解冻时被清空');

    const pane = paneOf(renderPanel(booted).tree);
    assert.equal(byClass(pane, 'dsl-presence-frozen').length, 0, '冻结提示必须撤掉');
    const notice = byClass(pane, 'dsl-presence-close-failed');
    assert.equal(notice.length, 1);
    assert.match(flattenText(notice[0]), /断开未响应，已恢复刷新/);
    assert.equal(byClass(pane, 'dsl-pane-error').length, 1, '错误横幅与原因都要在，不能「报错了却说不出为什么」');
    t.diagnostic('冻结中 socket error：5 s 兜底仍然解冻并给出原因');
  });
});

test('超时之后迟到的 disconnected：撤掉「未响应」提示，只留真实结局', async (t) => {
  await withFreezeClock(t, pendingCloseRouter(), async (booted, clock) => {
    emit(booted, snapshotFrame([line('base')]));
    void booted.logModel.closeSession('s1');
    clock.fire(clock.pending()[0]);
    const timedOut = sessionById(booted.logModel.getSnapshot(), 's1');
    assert.equal(timedOut.closeFailure.recovery, 'timeout');
    assert.equal(timedOut.state, 'connected');
    assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-close-failed').length, 1);

    // 结局迟到 1 ms 的消息：状态机已经是「已断开」，提示必须跟着改口。
    emit(booted, { type: 'state', state: 'disconnected' });
    const closed = sessionById(booted.logModel.getSnapshot(), 's1');
    assert.equal(closed.state, 'disconnected');
    assert.equal(closed.closeFailure, null, '真实结局到了，不许再挂「断开未响应」');
    const pane = paneOf(renderPanel(booted).tree);
    assert.equal(byClass(pane, 'dsl-presence-close-failed').length, 0, '同一块面板不许同时说「未响应」和「已断开」');
    t.diagnostic('超时后迟到 disconnected：未响应提示被撤掉');
  });
});

test('文案进 i18n: 中英都覆盖冻结、恢复结果与「可能有」提示', async (t) => {
  const frozen = await bootWithCounter(t, pendingCloseRouter());
  emit(frozen.booted, snapshotFrame([line('before')]));
  void frozen.booted.logModel.closeSession('s1');
  const zhFrozen = flattenText(paneOf(renderPanel(frozen.booted, 'zh').tree));
  const enFrozen = flattenText(paneOf(renderPanel(frozen.booted, 'en').tree));
  assert.match(zhFrozen, /正在断开…（已停止刷新）/);
  assert.match(enFrozen, /Disconnecting… \(refresh paused\)/);
  assert.notEqual(zhFrozen, enFrozen, '两套文案都必须来自字典');

  const failed = track(t, await prepare(boot({ router: closeTimeoutRouter() })));
  emit(failed, snapshotFrame([line('before')]));
  await failed.logModel.closeSession('s1');
  const zhFailed = flattenText(paneOf(renderPanel(failed, 'zh').tree));
  const enFailed = flattenText(paneOf(renderPanel(failed, 'en').tree));
  assert.match(zhFailed, /串口关闭超时/);
  assert.match(zhFailed, /驱动仍握有串口句柄/);
  assert.match(enFailed, /Serial port close timed out/);
  assert.doesNotMatch(enFailed, /[\u3400-\u9fff]/, '英文面板里不许出现中文 message');
  t.diagnostic('冻结、恢复结果与「可能有」提示均来自 i18n 字典（zh/en）');
});

test('冻结超时: 宿主永不回话 → 5 s 后自动解冻、提示「断开未响应，已恢复刷新」、不重发关闭', async (t) => {
  const counter = await bootWithCounter(t, pendingCloseRouter());
  const { booted } = counter;
  emit(booted, snapshotFrame([line('base')]));
  const closeCallsBefore = booted.calls.filter(call => call.endpoint === 'serialLog/session/close').length;
  counter.reset();

  const startedAt = Date.now();
  void booted.logModel.closeSession('s1');
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamFrozen, true);
  assert.equal(counter.notifies, 1);

  // 宿主一帧都不回：只能等客户端兜底超时。
  let thawedAt = null;
  while (Date.now() - startedAt < FREEZE_TIMEOUT_MS + 1500) {
    await sleep(100);
    if (sessionById(booted.logModel.getSnapshot(), 's1').streamFrozen === false) {
      thawedAt = Date.now() - startedAt;
      break;
    }
  }
  assert.ok(thawedAt !== null, '超时后必须自动解冻，不许永久停在「已停止刷新」');
  assert.ok(thawedAt >= FREEZE_TIMEOUT_MS - 100, `解冻不能早于超时：${thawedAt}ms`);
  assert.ok(thawedAt <= FREEZE_TIMEOUT_MS + 600, `解冻太迟：${thawedAt}ms`);

  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.closeFailure.recovery, 'timeout');
  assert.equal(session.state, 'connected', '回到可操作状态，按钮仍是「断开」');
  assert.equal(session.frozenReconcile, null, '没有重拉快照就不假装核对过');

  await tick();
  assert.equal(
    booted.calls.filter(call => call.endpoint === 'serialLog/session/close').length,
    closeCallsBefore + 1,
    '超时后不许自动重发关闭请求',
  );

  // 接收真的恢复了：来一帧就照常追加并重绘。
  counter.reset();
  emit(booted, dataFrame(['after-timeout'], { streamSeq: 2, streamLines: 1 }));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').lines.length, 2);
  assert.equal(counter.notifies, 1);

  const pane = paneOf(renderPanel(booted).tree);
  const notice = byClass(pane, 'dsl-presence-close-failed');
  assert.equal(notice.length, 1);
  assert.match(flattenText(notice[0]), /断开未响应，已恢复刷新/);
  assert.equal(notice[0].props['data-dsl-close-failed'], 'timeout');
  assert.equal(byClass(pane, 'dsl-presence-frozen').length, 0);
  t.diagnostic(`点击到自动解冻实测 ${thawedAt} ms（阈值 ${FREEZE_TIMEOUT_MS} ms）`);
});

test('冻结超时: 3 s 内收到 disconnected 就正常收尾，定时器被清、超时不触发', async (t) => {
  await withFreezeClock(t, pendingCloseRouter(), async (booted, clock) => {
    emit(booted, snapshotFrame([line('base')]));
    void booted.logModel.closeSession('s1');
    assert.equal(clock.pending().length, 1, '冻结后有一个兜底定时器');
    const freezeTimer = clock.pending()[0];

    await sleep(3000);
    assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').streamFrozen, true, '3 s 时还在冻结');

    emit(booted, { type: 'state', state: 'disconnected' });
    const closed = sessionById(booted.logModel.getSnapshot(), 's1');
    assert.equal(closed.state, 'disconnected', '宿主已给出结局：状态机正常收尾');
    // 会话收尾由关闭 RPC 的结果（或 2 s 会话轮询）完成；这里要证明的是兜底
    // 定时器不再挂着——否则 5 s 后它会来改写一个已经结束的面板。
    assert.equal(closed.closeFailure, null, '正常收尾不该有超时提示');
    assert.equal(clock.cleared.has(freezeTimer.handle), true, '定时器必须被清掉（不许泄漏）');
    assert.equal(clock.pending().length, 0);

    // 就算这个定时器将来还是被叫醒（防御性），也不许把一个已断开的面板改回「已恢复刷新」。
    clock.fire(freezeTimer);
    const after = sessionById(booted.logModel.getSnapshot(), 's1');
    assert.equal(after.state, 'disconnected');
    assert.equal(after.closeFailure, null);
    assert.equal(byClass(paneOf(renderPanel(booted).tree), 'dsl-presence-close-failed').length, 0);
    // 冻结期间照旧不收 data 帧：收尾靠 RPC 结果移除记录，不靠解冻。
    emit(booted, dataFrame(['late-1']));
    assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').lines.length, 1);
    t.diagnostic('3 s 收到 disconnected：定时器被清，超时回调无害');
  });
});

test('冻结超时: 连续两次点「断开」只有一个定时器在跑（重置而不是叠加），也不重发关闭', async (t) => {
  await withFreezeClock(t, pendingCloseRouter(), async (booted, clock) => {
    emit(booted, snapshotFrame([line('base')]));
    void booted.logModel.closeSession('s1');
    const first = clock.pending()[0];
    assert.ok(first, '第一次点击起了定时器');

    void booted.logModel.closeSession('s1');
    assert.equal(clock.armed.length, 2, '第二次点击重新起了一个');
    assert.equal(clock.pending().length, 1, '同时只能有一个在跑（旧的已重置）');
    assert.equal(clock.cleared.has(first.handle), true);
    assert.notEqual(clock.pending()[0].handle, first.handle);

    // 关闭请求只发一次：再点只是重新计时。
    await tick();
    assert.equal(
      booted.calls.filter(call => call.endpoint === 'serialLog/session/close').length,
      1,
      '再点一次不许重发关闭请求',
    );

    // 让重置后的那个超时：只解冻一次，提示只有一条。
    clock.fire(clock.pending()[0]);
    const session = sessionById(booted.logModel.getSnapshot(), 's1');
    assert.equal(session.streamFrozen, false);
    assert.equal(session.closeFailure.recovery, 'timeout');
    const pane = paneOf(renderPanel(booted).tree);
    assert.equal(byClass(pane, 'dsl-presence-close-failed').length, 1);
    assert.equal(byClass(pane, 'dsl-presence-frozen').length, 0);
    // 再叫醒一次（模拟重复定时器）：状态不许被改第二次。
    clock.fire(clock.pending()[0] ?? clock.armed[1]);
    assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').closeFailure.recovery, 'timeout');
  });
});

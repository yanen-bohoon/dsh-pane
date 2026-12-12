import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import {
  actionButton, boot, byClass, createElement, emitData, findAll, flattenText, makeRouter, prepare,
  renderPanel, sessionList, textOf,
} from './client-harness.mjs';
import {
  LOG_OVERSCAN_ROWS, LOG_ROW_HEIGHT, LOG_FALLBACK_VIEWPORT_ROWS, computeLogViewport, trimmedScrollTop,
} from '../client-src/lib/log-viewport.js';
import { buildLogCopyText, copyRangeFromSelection, logSelectionText } from '../client-src/lib/log-copy.js';
import { buildSessionView, visibleLines } from '../client-src/model/session-view.js';
import { parseAnsiSegments } from '../client-src/lib/model-helpers.js';

/**
 * 视口渲染的承诺，以及它不许换走的东西。
 *
 * 承诺一：同一可视高度下，200 行与 2 万行的单次重绘**与整帧**（含可见行投影）都
 *        与缓冲无关——不只是「画多少行」那一半（review B3）。
 * 承诺二：窗口永远跟着真实滚动位置走；「自动滚动」只决定贴不贴尾，关掉它不许空白
 *        （review B1）。
 * 承诺三：拖选 / Ctrl+A 复制的是模型全文，不是画出来的那几十行（review B2）。
 * 承诺四：锚定、计数、跳到底部、clear、搜索/过滤/暂停、长行全文，一条都不许退化。
 *
 * 2 万行今天还进不了模型（MAX_LOG_LINES = 2000，缓冲上限在另一张卡），所以规模
 * 用例拿「合成会话 / 合成记录」直接喂渲染函数与 buildSessionView：那正是成本发生
 * 的地方。
 */

/** 一帧的预算（60 Hz，和聊天 UI 共用主线程）。 */
const FRAME_BUDGET_MS = 8;

// ui/log-view.js 在 bundle 里从 loader 边界拿 h；单独 import 它时由测试把 h 放进
// 全局，这样才能对合成会话调渲染函数（client-src-isolation 也是这么单独 import 的）。
globalThis.h = createElement;
const { renderLogViewport, applyLogScrollWriteBack, observeLogResize, syncLogScrollWriteBacks } = await import('../client-src/ui/log-view.js');

const syntheticBooted = boot({ router: makeRouter() });
syntheticBooted.locales.setActive('zh');
const syntheticT = syntheticBooted.locales.service.bind('serialLog');

const lineOf = (index, chars = 1000) => `T: #${index} ${'A'.repeat(Math.max(0, chars - 8 - String(index).length))}`;

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)];
}

/** 合成行的下标直接写进文本，缩放/抽样都靠它对齐。 */
function syntheticLine(index) {
  const text = index % 500 === 0 ? `L${index} needle` : `L${index} ${'x'.repeat(24)}`;
  return { id: 900000 + index, text, hostTime: index, source: 'device' };
}

function syntheticSession(lineCount, overrides = {}) {
  const visibleLines = Array.from({ length: lineCount }, (_, index) => syntheticLine(index));
  return {
    id: 'syn',
    path: 'COM18',
    visibleLines,
    lineCount,
    logScrollTop: 0,
    logViewportHeight: 0,
    logRowHeight: LOG_ROW_HEIGHT,
    logTrimToken: 0,
    logFollow: true,
    logFollowing: true,
    selectedLineIds: [],
    search: '',
    // 单元里单独 import 的 log-view 拿不到 bundle 的 ESP 解析器；rawMode 让它走
    // 纯文本路径，高亮/裁剪这些和 ESP 前缀无关的逻辑照旧被覆盖。
    rawMode: true,
    hexView: false,
    ...overrides,
  };
}

function renderSynthetic(session) {
  return renderLogViewport({
    t: syntheticT,
    logModel: syntheticBooted.logModel,
    session,
    emptyNode: null,
    children: null,
    logRefs: new Map(),
  });
}

function paintedRows(tree) {
  return byClass(tree, 'dsl-log-row').filter(node => node.props['data-dsl-line'] !== undefined);
}

function paintedIndexes(tree) {
  return paintedRows(tree)
    .map(row => Number(row.props['data-dsl-index']))
    .filter(index => Number.isInteger(index) && index >= 0);
}

function hintAbove(tree) {
  return byClass(tree, 'dsl-log-hint-top')[0];
}

function hintBelow(tree) {
  return byClass(tree, 'dsl-log-hint-bottom')[0];
}

/**
 * 视口里出现的每一行都必须真的在 DOM 里。
 *
 * 这是「不许空白」的判据：按滚动位置算出应该看得见的行号区间，逐个核对是否被画
 * 出来。B1（关掉自动滚动整屏白）就是这里 missing 17/18。
 */
function viewportCoverage(session) {
  const lineCount = session.visibleLines.length;
  const rowHeight = session.logRowHeight || LOG_ROW_HEIGHT;
  const height = session.logViewportHeight > 0 ? session.logViewportHeight : LOG_FALLBACK_VIEWPORT_ROWS * rowHeight;
  const scrollTop = session.logScrollTop > 0 ? session.logScrollTop : 0;
  const visibleStart = Math.min(Math.max(0, lineCount - 1), Math.floor(scrollTop / rowHeight));
  const visibleEnd = Math.min(lineCount, Math.max(visibleStart + 1, Math.ceil((scrollTop + height) / rowHeight)));
  return { visibleStart, visibleEnd, expected: Math.max(0, visibleEnd - visibleStart) };
}

function assertViewportFilled(session, tree, label) {
  const { visibleStart, visibleEnd, expected } = viewportCoverage(session);
  const painted = new Set(paintedIndexes(tree));
  const missing = [];
  for (let index = visibleStart; index < visibleEnd; index += 1) {
    if (!painted.has(index)) missing.push(index);
  }
  assert.deepEqual(
    missing,
    [],
    `${label}: ${missing.length}/${expected} 行视口里没有节点（空白）`,
  );
}

async function floodedSession(lines) {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
  });
  const booted = await prepare(boot({ router }));
  const socket = booted.sockets.find(item => item.path.includes('sessionId=s1'));
  assert.ok(socket, 'the panel opened a stream for s1');
  // A snapshot frame carries the buffer the Host already assembled; it is the
  // same path a reconnect replays, and it keeps the model under its 2000-line
  // cap so "what the buffer holds" and "what was fed" are the same number.
  socket.message({
    type: 'snapshot',
    session: { id: 's1', path: 'COM18', baudRate: 921600 },
    lines: lines.map((text, index) => ({ text, hostTime: index })),
    droppedLines: 0,
  });
  return booted;
}

function paneOf(tree) {
  return byClass(tree, 'dsl-pane').find(node => node.props['data-dsl-pane'] === 's1');
}

function logElement(tree) {
  return byClass(paneOf(tree), 'dsl-log')[0];
}

/** 把浏览器的滚动状态交给 `onScroll`，和真实 DOM 交出来的是同一份字段。 */
function scrollTo(booted, { top, height = 6000, client = 400, rowHeight = undefined }) {
  const element = logElement(renderPanel(booted).tree);
  assert.ok(element, 'the log viewport is mounted');
  const target = {
    scrollHeight: height,
    scrollTop: top,
    clientHeight: client,
    dataset: {},
  };
  element.props.onScroll({ currentTarget: target });
  if (rowHeight !== undefined) {
    // 真实 DOM 里行高是量出来的；这里模拟「CSS 把行高改成了别的值」。
    booted.logModel.setLogViewport('s1', { scrollTop: top, height: client, rowHeight });
  }
  return target;
}

function sessionById(booted) {
  return booted.logModel.getSnapshot().sessions.find(item => item.id === 's1');
}

/** 合成记录：buildSessionView 的入参形状（只填它真会读的字段）。 */
function syntheticRecord(lineCount) {
  const lines = Array.from({ length: lineCount }, (_, index) => syntheticLine(index));
  return {
    id: 'syn',
    transport: 'serial',
    path: 'COM18',
    label: '',
    baudRate: 115200,
    kind: 'native',
    stableId: 'COM18',
    maxLines: 2000,
    lines,
    selected: new Set(),
    paused: false,
    pendingLineCount: 0,
    autoScroll: true,
    hexView: false,
    logScrollTop: 0,
    logViewportHeight: 600,
    logRowHeight: LOG_ROW_HEIGHT,
    logTrimToken: 0,
    logFollow: true,
    rawMode: true,
    levelFilter: new Set(),
    tagFilter: '',
    tagMode: 'prefix',
    includeFilter: '',
    excludeFilter: '',
    search: '',
    filtersOpen: false,
    searchOpen: false,
  };
}

const viewOptions = { portFor: () => null, offlineDurationMs: () => 0 };

test('视口只画尾部一屏 + overscan；提示条在滚动容器外面，不遮行也不占版面', async () => {
  const fed = Array.from({ length: 900 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);

  const { tree } = renderPanel(booted);
  const pane = paneOf(tree);
  const rows = paintedRows(pane);
  const expectedRows = LOG_FALLBACK_VIEWPORT_ROWS + LOG_OVERSCAN_ROWS;

  assert.equal(rows.length, expectedRows, `painted ${rows.length} rows, not one screen + overscan`);
  assert.ok(rows.length < 200, 'the viewport paints far less than the old 200-row window');
  assert.match(textOf(rows.at(-1)), /#899 /, 'the newest line is painted');
  assert.equal(hintAbove(pane).props['data-dsl-folded-lines'], 900 - LOG_FALLBACK_VIEWPORT_ROWS);
  assert.equal(hintBelow(pane), undefined, 'following the tail leaves nothing below');

  // 提示条是 frame 的直接子元素、滚动容器的兄弟：不覆盖行文字、也不参与滚动几何。
  const frame = byClass(pane, 'dsl-log-frame')[0];
  assert.ok(frame, 'the log is wrapped in a frame');
  const hint = hintAbove(pane);
  assert.equal(hint.type, 'div', 'the top hint is informational, not a click target');
  assert.equal(byClass(hint, 'dsl-log-folded-chip').length, 0, 'no floating chip over the rows');
  assert.equal(byClass(frame, 'dsl-log-hint').length, 1, 'the hint sits in the frame');
  // 关键：提示**不在**滚动容器里——在容器里就只能浮在行上（压字、吞点击）。
  assert.equal(byClass(byClass(pane, 'dsl-log')[0], 'dsl-log-hint').length, 0, 'the hint is outside the scroller');
  assert.equal(byClass(byClass(pane, 'dsl-log')[0], 'dsl-log-folded-chip').length, 0);
  assert.equal(byClass(pane, 'dsl-log')[0].props.children === undefined, false);

  // 占位块把「整条缓冲多长」交给滚动条：上面 860 行 × 27px，下面 0。
  const spacers = byClass(pane, 'dsl-log-spacer');
  assert.deepEqual(
    spacers.map(node => node.props.style.height),
    [`${(900 - LOG_FALLBACK_VIEWPORT_ROWS - LOG_OVERSCAN_ROWS) * LOG_ROW_HEIGHT}px`],
    'only the top spacer is needed while following the tail',
  );
});

test('关掉「自动滚动」后视口不许出现空白：窗口永远跟着 scrollTop', async () => {
  const fed = Array.from({ length: 300 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);
  // 人在底部：先跟上。
  const bottom = 300 * LOG_ROW_HEIGHT - 400;
  scrollTo(booted, { top: bottom, height: 300 * LOG_ROW_HEIGHT, client: 400 });
  assert.equal(sessionById(booted).logFollow, true, 'at the bottom, following');

  booted.logModel.setAutoScroll(false, 's1');
  assert.equal(sessionById(booted).logFollowing, false, 'autoScroll off means "do not pin the scrollbar"');

  // 25 行陆续到达，视口高度 18 行：旧实现（按 logFollow 画尾部）会整屏空白。
  for (let step = 0; step < 5; step += 1) {
    emitData(booted, 's1', Array.from({ length: 5 }, (_, index) => ({
      text: lineOf(300 + step * 5 + index),
      hostTime: 300 + step * 5 + index,
    })));
    const session = sessionById(booted);
    assert.equal(session.lineCount, 305 + step * 5, 'the data is all there');
    assertViewportFilled(session, paneOf(renderPanel(booted).tree), `autoScroll off, step ${step}`);
  }

  // 「下方还有 25 行」必须报出来，并且能一键跳到底部（跳完仍然不贴尾）。
  const pane = paneOf(renderPanel(booted).tree);
  assert.equal(hintBelow(pane).props['data-dsl-follow-lines'], 25, 'the lines below are counted');
  hintBelow(pane).props.onClick();
  const afterJump = sessionById(booted);
  assert.equal(afterJump.logFollow, true, 'jumping to the bottom resumes following');
  assertViewportFilled(afterJump, paneOf(renderPanel(booted).tree), 'after jump to bottom');
  assert.equal(afterJump.logFollowing, false, 'autoScroll stays off: the next line will not yank the view');
});

test('2 万行与 200 行画一样多的行，重绘成本差 ≤ 2 倍', () => {
  const measure = session => {
    renderSynthetic(session); // 预热，别把 JIT 当成本
    const samples = [];
    let tree = null;
    for (let round = 0; round < 15; round += 1) {
      const started = performance.now();
      tree = renderSynthetic(session);
      samples.push(performance.now() - started);
    }
    return { tree, median: median(samples), rows: paintedRows(tree).length };
  };

  const small = measure(syntheticSession(200));
  const large = measure(syntheticSession(20000));

  console.log(`[viewport-bench] 渲染层 200 行 ${small.rows} 行/次 ${small.median.toFixed(3)}ms；`
    + `20000 行 ${large.rows} 行/次 ${large.median.toFixed(3)}ms；`
    + `比值 ${(large.median / small.median).toFixed(2)}`);

  assert.equal(large.rows, small.rows, 'buffer size must not change how many rows are painted');
  assert.equal(small.rows, LOG_FALLBACK_VIEWPORT_ROWS + LOG_OVERSCAN_ROWS);
  assert.ok(
    large.median <= small.median * 2 + 0.05,
    `20000 lines ${large.median.toFixed(3)}ms vs 200 lines ${small.median.toFixed(3)}ms: cost still follows the buffer`,
  );
  assert.match(textOf(paintedRows(large.tree).at(-1)), /L19999 /, 'the tail of a 20000-line buffer is painted');
});

test('可见行投影不再随缓冲重建：2 万行与 200 行的「整帧」成本差 ≤ 2 倍', () => {
  const measure = lineCount => {
    const record = syntheticRecord(lineCount);
    buildSessionView(record, viewOptions); // 预热
    const viewSamples = [];
    const frameSamples = [];
    let view = null;
    for (let round = 0; round < 15; round += 1) {
      const viewStart = performance.now();
      view = buildSessionView(record, viewOptions);
      viewSamples.push(performance.now() - viewStart);
      const frameStart = performance.now();
      renderSynthetic({
        ...view,
        id: 'syn',
        visibleLines: view.visibleLines,
        logFollowing: true,
        logRowHeight: LOG_ROW_HEIGHT,
        rawMode: true,
        hexView: false,
        search: '',
        selectedLineIds: [],
      });
      frameSamples.push(performance.now() - frameStart);
    }
    return {
      lineCount,
      view,
      viewMedian: median(viewSamples),
      frameMedian: median(frameSamples),
    };
  };

  const small = measure(200);
  const large = measure(20000);
  console.log(`[viewport-bench] 整帧 200 行：投影 ${small.viewMedian.toFixed(3)}ms + 渲染 ${small.frameMedian.toFixed(3)}ms = `
    + `${(small.viewMedian + small.frameMedian).toFixed(3)}ms；`
    + `20000 行：投影 ${large.viewMedian.toFixed(3)}ms + 渲染 ${large.frameMedian.toFixed(3)}ms = `
    + `${(large.viewMedian + large.frameMedian).toFixed(3)}ms`);

  // 无过滤时可见行就是缓冲本身：不拷贝、不重建（review B3 的那一半）。
  assert.equal(large.view.visibleLines, large.view.lines, 'no filter: visible lines are the buffer itself');
  assert.equal(small.view.visibleLines, small.view.lines);
  const smallTotal = small.viewMedian + small.frameMedian;
  const largeTotal = large.viewMedian + large.frameMedian;
  assert.ok(
    largeTotal <= smallTotal * 2 + 0.05,
    `20000 行整帧 ${largeTotal.toFixed(3)}ms vs 200 行 ${smallTotal.toFixed(3)}ms：成本仍随缓冲增长`,
  );
  assert.ok(largeTotal < 3, `20000 行整帧 ${largeTotal.toFixed(3)}ms 应在一帧预算内`);
});

test('2 万行的滚动靠占位高度对位：行号、垫块、提示计数都对得上', () => {
  const lineCount = 20000;
  const scrollTop = 500000;
  const viewportHeight = 540;
  const session = syntheticSession(lineCount, {
    logFollowing: false,
    logFollow: false,
    logScrollTop: scrollTop,
    logViewportHeight: viewportHeight,
  });
  const tree = renderSynthetic(session);
  const expectedStart = Math.floor(scrollTop / LOG_ROW_HEIGHT);
  const expectedEnd = Math.min(lineCount, Math.ceil((scrollTop + viewportHeight) / LOG_ROW_HEIGHT));
  const paintedStart = expectedStart - LOG_OVERSCAN_ROWS;
  const paintedEnd = expectedEnd + LOG_OVERSCAN_ROWS;

  const rows = paintedRows(tree);
  assert.equal(rows.length, paintedEnd - paintedStart, 'viewport rows plus overscan on both sides');
  assert.match(textOf(rows[0]), new RegExp(`^L${paintedStart} `), 'the first painted row is the overscan row above the viewport');
  assert.match(textOf(rows.at(-1)), new RegExp(`^L${paintedEnd - 1} `), 'the last painted row is the overscan row below');
  assert.ok(paintedStart < expectedStart, 'rows are painted above the viewport top (overscan)');
  assert.ok(paintedEnd > expectedEnd, 'rows are painted below the viewport bottom (overscan)');

  const spacers = byClass(tree, 'dsl-log-spacer').map(node => node.props.style.height);
  assert.deepEqual(spacers, [`${paintedStart * LOG_ROW_HEIGHT}px`, `${(lineCount - paintedEnd) * LOG_ROW_HEIGHT}px`]);
  const covered = paintedStart * LOG_ROW_HEIGHT + rows.length * LOG_ROW_HEIGHT + (lineCount - paintedEnd) * LOG_ROW_HEIGHT;
  assert.equal(covered, lineCount * LOG_ROW_HEIGHT, 'spacers plus painted rows cover the whole buffer');
  assert.equal(hintAbove(tree).props['data-dsl-folded-lines'], expectedStart, 'the hint counts the rows above the viewport');
  assert.equal(hintBelow(tree).props['data-dsl-follow-lines'], lineCount - expectedEnd, 'the bottom hint counts what is below');
  assertViewportFilled(session, tree, '20000-line mid-buffer');
});

/**
 * 单帧成本的噪声底座（ms）。
 *
 * 中位数本身已经是抗抖动统计量，但计时器在 0.1ms 量级上仍有逐次运行的漂移；体量倍数
 * 判据要留出这条底座，否则「机器忙」三个字就又回来了。0.25ms 是实测中位数（0.088～
 * 0.125ms，24 次运行）的两倍多；真正的线性成本在 2 万行上每行多 20ns 就是 +0.4ms，
 * 一定越得过去，而比这更便宜的线性成本在一帧预算里本来就看不出来。
 */
const TIMING_NOISE_FLOOR_MS = 0.25;

test('2 万行连续滚动 3 秒：单帧成本不随缓冲行数增长，且每帧都有 overscan、视口不缺行', () => {
  const viewportHeight = 600;
  const frames = 180; // 60 Hz × 3 s
  const visibleRows = Math.ceil(viewportHeight / LOG_ROW_HEIGHT);

  /**
   * 同一个滚动场景在指定体量上跑一遍。
   *
   * 判据不再是「单帧 ≤ 8ms」那种绝对阈值：180 帧里只要有一帧撞上 major GC 或别的进程，
   * 8ms 就会红，而中位数只有 0.1ms——那是在报「机器忙」，不是在报回归（item 27/28 两轮
   * 都撞过同一条，工作区与基线副本都能复现，与本卡的 diff 无关）。改成两档：
   *   ① 一帧预算（8ms）只压中位数与 p95：GC 能打中某几帧，打不动中位数；
   *   ② 视口渲染真正的承诺——成本与缓冲行数无关——用本机基准的倍数来判：4000 行与
   *      2 万行各跑一遍同样的滚动，每帧都只画 30 行。常量成本比值≈1，线性成本≈5。
   */
  const measureScroll = lineCount => {
    const session = syntheticSession(lineCount, { logFollowing: false, logFollow: false });
    const maxTop = lineCount * LOG_ROW_HEIGHT - viewportHeight;
    const scrolledTo = frame => {
      const scrollTop = Math.round((maxTop * frame) / (frames - 1));
      return { ...session, logScrollTop: scrollTop, logViewportHeight: viewportHeight };
    };
    renderSynthetic(scrolledTo(0)); // 预热，别把 JIT 当成本
    const times = [];
    const rowCounts = new Set();
    for (let frame = 0; frame < frames; frame += 1) {
      const scrolled = scrolledTo(frame);
      const scrollTop = scrolled.logScrollTop;
      const started = performance.now();
      const tree = renderSynthetic(scrolled);
      times.push(performance.now() - started);
      const rows = paintedRows(tree);
      rowCounts.add(rows.length);
      assertViewportFilled(scrolled, tree, `${lineCount} 行 scroll frame ${frame}`);
      // overscan 不是装饰：屏幕上下都必须多画几行，否则滚动时会先露一帧空白。
      const viewportStart = Math.floor(scrollTop / LOG_ROW_HEIGHT);
      const viewportEnd = Math.min(lineCount, Math.ceil((scrollTop + viewportHeight) / LOG_ROW_HEIGHT));
      assert.ok(
        viewportStart === 0 || Number(rows[0].props['data-dsl-index']) < viewportStart,
        `${lineCount} 行 frame ${frame} starts painting at ${rows[0].props['data-dsl-index']}, the viewport starts at ${viewportStart}: no overscan above`,
      );
      assert.ok(
        viewportEnd >= lineCount || Number(rows.at(-1).props['data-dsl-index']) >= viewportEnd - 1,
        `${lineCount} 行 frame ${frame} stops painting at ${rows.at(-1).props['data-dsl-index']}, the viewport ends at ${viewportEnd}: no overscan below`,
      );
    }
    const sorted = [...times].sort((left, right) => left - right);
    return {
      lineCount,
      rowCounts,
      median: sorted[Math.floor(sorted.length / 2)],
      p95: sorted[Math.ceil(0.95 * sorted.length) - 1],
      worst: sorted.at(-1),
    };
  };

  const small = measureScroll(4000);
  const large = measureScroll(20000);
  const ratio = large.median / small.median;
  console.log(`[viewport-bench] 2 万行滚动 180 帧：median ${large.median.toFixed(3)}ms，`
    + `p95 ${large.p95.toFixed(3)}ms，worst ${large.worst.toFixed(3)}ms；`
    + `4000 行 median ${small.median.toFixed(3)}ms，p95 ${small.p95.toFixed(3)}ms；`
    + `中位数比值 ${ratio.toFixed(2)}`);

  // ① 一帧预算（60 Hz）压在中位数与 p95 上：worst 只打印、不判红——它就是个 GC 探针。
  assert.ok(
    large.median <= FRAME_BUDGET_MS,
    `20000 行滚动中位数 ${large.median.toFixed(2)}ms 超过一帧预算 ${FRAME_BUDGET_MS}ms`,
  );
  assert.ok(
    large.p95 <= FRAME_BUDGET_MS,
    `20000 行滚动 p95 ${large.p95.toFixed(2)}ms 超过一帧预算 ${FRAME_BUDGET_MS}ms`,
  );

  // ② 成本不随行数增长：行数 ×5、每帧画的行数不变，中位数只许留在「1.5 倍 + 噪声底座」内。
  //    「1.5 倍」管相对、「+0.25ms」管计时噪声；线性成本在 2 万行上每行多 20ns 就是 +0.4ms，
  //    两个上界同时越线（变异 M2 实测：0.678ms 对 0.218ms，比值 3.12）。
  assert.ok(
    large.median <= small.median * 1.5 + TIMING_NOISE_FLOOR_MS,
    `20000 行单帧中位数 ${large.median.toFixed(3)}ms、4000 行 ${small.median.toFixed(3)}ms`
    + `（比值 ${ratio.toFixed(2)}，上限 1.5 倍 + ${TIMING_NOISE_FLOOR_MS}ms）：成本随缓冲行数增长`,
  );

  for (const run of [small, large]) {
    for (const count of run.rowCounts) {
      assert.ok(
        count <= visibleRows + 1 + 2 * LOG_OVERSCAN_ROWS && count >= visibleRows,
        `${run.lineCount} 行 painted ${count} rows per frame, expected about ${visibleRows + 2 * LOG_OVERSCAN_ROWS}`,
      );
    }
  }
});

test('上滚锚定：新行只落在下方，提示计数在洪水下不漂移，跳到底部回到尾部', async () => {
  const fed = Array.from({ length: 900 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);

  const target = scrollTo(booted, { top: 3000 });
  assert.equal(target.dataset.dslFollow, 'false', 'the scroll handler reports "not following"');
  const anchored = sessionById(booted);
  assert.equal(anchored.logFollow, false, 'the model stopped following the tail');
  assert.equal(anchored.logFollowing, false);

  let pane = paneOf(renderPanel(booted).tree);
  const visibleStart = Math.floor(3000 / LOG_ROW_HEIGHT);
  const firstText = `#${visibleStart - LOG_OVERSCAN_ROWS} `;
  assert.match(textOf(paintedRows(pane)[0]), new RegExp(firstText.trim()), 'the first painted row is the overscan row above the viewport');
  assert.equal(hintAbove(pane).props['data-dsl-folded-lines'], visibleStart, 'the hint counts the rows above the viewport');

  // 洪水：再进 120 行，读者眼前那一屏不许动。
  emitData(booted, 's1', Array.from({ length: 120 }, (_, index) => ({ text: lineOf(900 + index), hostTime: 900 + index })));
  pane = paneOf(renderPanel(booted).tree);
  assert.match(textOf(paintedRows(pane)[0]), new RegExp(firstText.trim()), 'the viewport did not move');
  assert.equal(hintAbove(pane).props['data-dsl-folded-lines'], visibleStart, 'the count above does not drift under the flood');
  assert.equal(hintBelow(pane).props['data-dsl-follow-lines'], 1020 - Math.ceil((3000 + 400) / LOG_ROW_HEIGHT),
    'only the count below grows');

  // 「跳到底部」回到跟随尾部。
  hintBelow(pane).props.onClick();
  pane = paneOf(renderPanel(booted).tree);
  assert.match(textOf(paintedRows(pane).at(-1)), /#1019 /, 'the viewport moved to the newest line');
  assert.equal(hintBelow(pane), undefined, 'nothing is below once following');
  const following = sessionById(booted);
  assert.equal(following.logFollow, true, 'the model follows again');

  // 手工滚回底部也恢复跟随。
  scrollTo(booted, { top: 3000 });
  assert.equal(sessionById(booted).logFollow, false);
  scrollTo(booted, { top: 27140, height: 27540, client: 400 });
  assert.equal(sessionById(booted).logFollow, true);
});

test('新行到达只追加一个节点：跟随模式下窗口平移一行，不整块重建', async () => {
  const fed = Array.from({ length: 900 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);

  const before = paintedRows(paneOf(renderPanel(booted).tree)).map(row => row.props['data-dsl-line']);
  emitData(booted, 's1', [{ text: lineOf(900), hostTime: 900 }]);
  const after = paintedRows(paneOf(renderPanel(booted).tree)).map(row => row.props['data-dsl-line']);

  assert.equal(after.length, before.length, 'the painted row count does not grow with the buffer');
  // 插在最前面那一行的 key 被卸掉，尾部多出一个；中间那些 key 原样留着，React 只
  // 挂载/卸载这一对节点（这就是「增量追加」在这个声明式树里的含义）。
  assert.deepEqual(after.slice(0, -1), before.slice(1), 'the painted rows are the same line ids, shifted by one');
  assert.equal(before.includes(after.at(-1)), false, 'the only new node is the arriving line');
  assert.match(textOf(paintedRows(paneOf(renderPanel(booted).tree)).at(-1)), /#900 /, 'the new node is line 900');
  assert.notEqual(before[0], after[0], 'the oldest painted row left the window');
});

test('缓冲满 + 上滚 + 洪水：裁行补偿把位置一起往回挪，视口那一行纹丝不动', async () => {
  const fed = Array.from({ length: 2000 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);
  const top = 1000 * LOG_ROW_HEIGHT;
  scrollTo(booted, { top, height: 2000 * LOG_ROW_HEIGHT, client: 400 });
  assert.equal(sessionById(booted).logFollow, false, 'scrolled up first');

  const firstRowText = () => {
    const pane = paneOf(renderPanel(booted).tree);
    const rows = paintedRows(pane);
    assertViewportFilled(sessionById(booted), pane, 'trim under flood');
    return flattenText(rows[0]);
  };
  const before = firstRowText();
  let previousTop = sessionById(booted).logScrollTop;
  let previousToken = sessionById(booted).logTrimToken;

  for (let step = 0; step < 5; step += 1) {
    // 30 行/帧，超过上限 30 行 → 每帧裁掉最老的 30 行。
    emitData(booted, 's1', Array.from({ length: 30 }, (_, index) => ({
      text: lineOf(2000 + step * 30 + index),
      hostTime: 2000 + step * 30 + index,
    })));
    const session = sessionById(booted);
    assert.equal(session.lineCount, 2000, 'the buffer stays at its cap');
    assert.equal(session.logTrimToken, previousToken + 1, 'the trim is reported once per frame');
    assert.equal(session.logScrollTop, previousTop - 30 * LOG_ROW_HEIGHT, 'the scroll position moved back by the trimmed rows');
    assert.equal(session.logScrollTop % LOG_ROW_HEIGHT, 0, 'still row aligned');
    assert.equal(firstRowText(), before, 'the line under the reader did not move');
    previousTop = session.logScrollTop;
    previousToken = session.logTrimToken;
  }
});

test('裁行补偿的写回是纯决策 + 一次 DOM 写入（token 没变就不碰滚动条）', () => {
  const fakeElement = { scrollTop: 1234 };
  const view = { logTrimToken: 7, logScrollTop: 5400, logFollow: false };
  // token 相同 → 不写（用户自己的滚动不能被抢）。
  assert.equal(applyLogScrollWriteBack(fakeElement, 7, view), false);
  assert.equal(fakeElement.scrollTop, 1234);
  // token 变了 → 写到模型算好的位置。
  assert.equal(applyLogScrollWriteBack(fakeElement, 6, view), true);
  assert.equal(fakeElement.scrollTop, 5400);
  // 跟随时窗口本来就贴尾，不做补偿。
  assert.equal(applyLogScrollWriteBack(fakeElement, 6, { ...view, logFollow: true }), false);
  // 没有元素（还没挂载）→ 不写，也不崩。
  assert.equal(applyLogScrollWriteBack(null, 6, view), false);

  assert.equal(trimmedScrollTop(5400, 30, LOG_ROW_HEIGHT), 5400 - 30 * 27);
  assert.equal(trimmedScrollTop(100, 30, LOG_ROW_HEIGHT), 0, 'never goes negative');
  assert.equal(trimmedScrollTop(5400, 0, LOG_ROW_HEIGHT), 5400);
});

test('clear() 复位视口：滚动位置与跟随全部回到初始', async () => {
  const fed = Array.from({ length: 900 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);
  scrollTo(booted, { top: 3000 });
  assert.equal(sessionById(booted).logFollow, false, 'scrolled away first');

  booted.logModel.clear('s1');
  const cleared = sessionById(booted);
  assert.equal(cleared.lineCount, 0, 'cleared');
  assert.equal(cleared.logFollow, true, 'a cleared pane follows the tail');
  assert.equal(cleared.logScrollTop, 0, 'no stale scroll offset');

  emitData(booted, 's1', Array.from({ length: 300 }, (_, index) => ({ text: lineOf(index), hostTime: index })));
  const rows = paintedRows(paneOf(renderPanel(booted).tree));
  // 视口高度是上次滚动报回来的 400px：跟随尾部时画「一屏 15 行 + 上方 8 行
  // overscan」，和缓冲无关。
  assert.equal(rows.length, Math.ceil(400 / LOG_ROW_HEIGHT) + LOG_OVERSCAN_ROWS, 'the fresh pane paints one screen again');
});

test('快照帧把滚动位置夹回新缓冲内，不会被静默弹到底部', async () => {
  const fed = Array.from({ length: 1000 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);
  scrollTo(booted, { top: 500 * LOG_ROW_HEIGHT, height: 1000 * LOG_ROW_HEIGHT, client: 400 });
  assert.equal(sessionById(booted).logFollow, false);

  // 重连/重放：Host 只回 100 行。
  const socket = booted.sockets.find(item => item.path.includes('sessionId=s1'));
  socket.message({
    type: 'snapshot',
    session: { id: 's1', path: 'COM18', baudRate: 921600 },
    lines: Array.from({ length: 100 }, (_, index) => ({ text: lineOf(index), hostTime: index })),
    droppedLines: 0,
  });
  const session = sessionById(booted);
  assert.equal(session.lineCount, 100);
  assert.equal(session.logScrollTop, Math.max(0, 100 * LOG_ROW_HEIGHT - 400), 'clamped into the new buffer');
  assertViewportFilled(session, paneOf(renderPanel(booted).tree), 'after snapshot');
});

test('视口高度靠 ResizeObserver 更新：拖分栏变高后底部不空白', async () => {
  const fed = Array.from({ length: 2000 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);
  scrollTo(booted, { top: 1000 * 27, height: 2000 * 27, client: 400 });
  assertViewportFilled(sessionById(booted), paneOf(renderPanel(booted).tree), 'before resize');

  // 变高（拖分栏/拖窗口）不产生 scroll 事件，只能由观察器报回来。
  booted.logModel.setLogViewport('s1', { scrollTop: 1000 * 27, height: 900 });
  const session = sessionById(booted);
  assert.equal(session.logViewportHeight, 900);
  const pane = paneOf(renderPanel(booted).tree);
  assertViewportFilled(session, pane, 'after growing to 900px');
  assert.equal(paintedRows(pane).length, Math.ceil(900 / 27) + 2 * LOG_OVERSCAN_ROWS, 'the window grew with the viewport');

  // 观察器本身：没有 ResizeObserver 的宿主返回 null（不抛），有的把元素交回来。
  const previousObserver = globalThis.ResizeObserver;
  try {
    delete globalThis.ResizeObserver;
    assert.equal(observeLogResize(() => {}), null, 'no ResizeObserver: no observer, no crash');
    const delivered = [];
    let instance = null;
    globalThis.ResizeObserver = class {
      constructor(callback) { this.callback = callback; instance = this; this.targets = []; }
      observe(element) { this.targets.push(element); }
      disconnect() { this.targets = []; }
    };
    const observer = observeLogResize(element => delivered.push(element));
    assert.ok(observer !== null, 'an observer is created');
    const fakeElement = { clientHeight: 900, scrollTop: 0, dataset: { dslLogSession: 's1' } };
    observer.observe(fakeElement);
    assert.deepEqual(instance.targets, [fakeElement]);
    instance.callback([{ target: fakeElement }]);
    assert.deepEqual(delivered, [fakeElement], 'the observer hands the log element to the panel');
  } finally {
    if (previousObserver === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = previousObserver;
  }
});

test('行高有两条守门：CSS 变量必须等于常量，实测行高改变几何', async () => {
  // ① 源码级：CSS 里的行高变量与 JS 常量必须是同一个数（改一处必须同步另一处）。
  const css = readFileSync(new URL('../client-src/lib/panel-css.js', import.meta.url), 'utf8');
  const match = /--dsl-log-row-h:\s*(\d+(?:\.\d+)?)px/.exec(css);
  assert.ok(match, 'panel-css must declare --dsl-log-row-h');
  assert.equal(Number(match[1]), LOG_ROW_HEIGHT, 'CSS 行高变量与 LOG_ROW_HEIGHT 必须一致');

  // ② 运行期：真实 DOM 量到行高变了（主题/用户样式覆盖），几何按实测值走。
  const fed = Array.from({ length: 900 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);
  scrollTo(booted, { top: 3000, client: 400, rowHeight: 30 });
  const session = sessionById(booted);
  assert.equal(session.logRowHeight, 30, 'the measured row height is used');
  const pane = paneOf(renderPanel(booted).tree);
  const firstIndex = Number(paintedRows(pane)[0].props['data-dsl-index']);
  assert.equal(firstIndex, Math.floor(3000 / 30) - LOG_OVERSCAN_ROWS, 'the window is computed with 30px rows');
  assertViewportFilled(session, pane, 'row height 30');

  // 分数行高（27.4）也必须被采纳，不许取整（评审 R2）。
  booted.logModel.setLogViewport('s1', { scrollTop: 3000, height: 400, rowHeight: 27.4 });
  assert.equal(sessionById(booted).logRowHeight, 27.4, 'a fractional row height is adopted, not floored');
  const fractional = paneOf(renderPanel(booted).tree);
  assert.equal(
    Number(paintedRows(fractional)[0].props['data-dsl-index']),
    Math.floor(3000 / 27.4) - LOG_OVERSCAN_ROWS,
    'the window follows the fractional row height',
  );
  // 同值/浮点噪声不引起重算（0.001px 的死区）。
  booted.logModel.setLogViewport('s1', { scrollTop: 3000, height: 400, rowHeight: 27.401 });
  assert.equal(sessionById(booted).logRowHeight, 27.4, 'sub-0.01px noise is ignored');
});

test('只写不读的字段不再暴露：logAnchorId / logTrimmedLines 已删除', async () => {
  const fed = Array.from({ length: 10 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);
  const session = sessionById(booted);
  assert.equal(Object.prototype.hasOwnProperty.call(session, 'logAnchorId'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(session, 'logTrimmedLines'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(session, 'logTrimToken'), true, 'the trim token is the live one');
});

test('长行在 DOM 里仍是全文；拖选 / Ctrl+A 经 onCopy 复制到模型全文', async () => {
  const long = `T: ${'A'.repeat(4990)}-tail-marker`;
  const booted = await floodedSession([long]);

  const { tree } = renderPanel(booted);
  const pane = paneOf(tree);
  const row = paintedRows(pane)[0];
  assert.ok(row, 'the line is painted');
  assert.equal(textOf(row), long, 'the painted text is the original line, tail marker included');
  const msg = byClass(row, 'dsl-log-msg')[0];
  assert.equal(msg.props.className, 'dsl-log-msg dsl-log-clip', 'the cell is clipped by CSS, not by data');
  assert.deepEqual(msg.props.children, [long], 'the cell holds the whole line as one text node');

  // 模型路径：copyText / selectedText / 工具条 / exportText / Ctrl+S。
  const session = sessionById(booted);
  assert.equal(booted.logModel.copyText('s1'), long, 'copy keeps every character');
  booted.logModel.toggleLine(session.lines[0], 's1');
  assert.equal(booted.logModel.selectedText('s1'), long, 'a selected line copies in full');
  actionButton(tree, 'copy-log', 's1').props.onClick();
  assert.ok(booted.clipboard.at(-1).endsWith(long), 'the toolbar clipboard carries the full line');
  assert.equal(booted.logModel.exportText('s1'), long, 'saving keeps every character');
  const panel = byClass(tree, 'dsl-panel')[0];
  panel.props.onKeyDown({ key: 's', ctrlKey: true, target: { tagName: 'DIV' }, preventDefault() {} });
  assert.equal(booted.downloads.at(-1).download, 'serial-log-COM18.txt', 'Ctrl+S saves the active session');
});

test('选 1000 行、其中 960 行没渲染：复制内容与模型全文逐字相等', async () => {
  const fed = Array.from({ length: 1000 }, (_, index) => lineOf(index, 40));
  const booted = await floodedSession(fed);
  const element = logElement(renderPanel(booted).tree);
  const session = sessionById(booted);
  const middle = 500 * LOG_ROW_HEIGHT;
  // 滚到中段：DOM 里只有一屏，960 行根本没渲染。
  element.props.onScroll({
    currentTarget: { scrollHeight: 1000 * LOG_ROW_HEIGHT, scrollTop: middle, clientHeight: 400, dataset: {} },
  });
  const painted = paintedRows(paneOf(renderPanel(booted).tree));
  const modelLines = sessionById(booted).visibleLines;
  assert.ok(painted.length < 60, `only ${painted.length} rows are in the DOM`);
  assert.equal(modelLines.length, 1000, 'the model still has all 1000');

  // Ctrl+A：选区两端都在行外（容器端点）→ 整个缓冲。
  const outside = { closest: () => null };
  const wholeRange = {
    collapsed: false,
    startContainer: outside,
    startOffset: 0,
    endContainer: outside,
    endOffset: 0,
  };
  const selection = {
    rangeCount: 1,
    isCollapsed: false,
    containsNode: () => true,
    getRangeAt: () => wholeRange,
    toString: () => painted.map(row => textOf(row)).join('\n'),
  };
  const expected = modelLines.map(line => line.text).join('\n');
  const copied = logSelectionText(selection, {}, modelLines);
  console.log(`[copy-bench] 模型 ${expected.length} 字符 / ${expected.split('\n').length} 行；`
    + `DOM 里只有 ${painted.length} 行；复制得到 ${copied === null ? 0 : copied.length} 字符 / `
    + `${copied === null ? 0 : copied.split('\n').length} 行`);
  assert.ok(copied !== null, 'the copy range must resolve');
  assert.equal(copied.length, expected.length, `copied ${copied.length} chars vs model ${expected.length}`);
  assert.equal(copied, expected, 'copying 1000 lines yields the model text, not the 33 painted rows');
  assert.equal(copied.split('\n').length, 1000, 'all 1000 lines are in the clipboard');
  assert.ok(copied.includes('T: #0 '), 'the first line is there');
  assert.ok(copied.includes('T: #999 '), 'the last line is there');

  // 半行：从第 500 行第 4 个字符到第 502 行第 10 个字符。
  const partial = buildLogCopyText(modelLines, {
    startIndex: 500, startOffset: 4, endIndex: 502, endOffset: 10,
  });
  assert.equal(
    partial,
    [modelLines[500].text.slice(4), modelLines[501].text, modelLines[502].text.slice(0, 10)].join('\n'),
    'the first and last lines are cut by character offset',
  );
});

test('onCopy 真的挂在日志容器上，且写的是模型全文（Ctrl+A 那一下）', async () => {
  const fed = Array.from({ length: 1000 }, (_, index) => lineOf(index, 40));
  const booted = await floodedSession(fed);
  const element = logElement(renderPanel(booted).tree);
  assert.equal(typeof element.props.onCopy, 'function', 'the log container must handle copy');

  const modelLines = sessionById(booted).visibleLines;
  const expected = modelLines.map(line => line.text).join('\n');
  let written = null;
  const event = {
    currentTarget: element,
    clipboardData: { setData: (type, value) => { written = { type, value }; } },
    preventDefault: () => {},
  };
  const outside = { closest: () => null };
  booted.sandbox.window.getSelection = () => ({
    rangeCount: 1,
    isCollapsed: false,
    containsNode: () => true,
    getRangeAt: () => ({ collapsed: false, startContainer: outside, startOffset: 0, endContainer: outside, endOffset: 0 }),
    toString: () => 'only the painted rows',
  });
  element.props.onCopy(event);
  assert.ok(written !== null, 'the handler wrote to the clipboard');
  assert.equal(written.type, 'text/plain');
  assert.equal(written.value.length, expected.length, `copied ${written.value.length} chars vs model ${expected.length}`);
  assert.equal(written.value, expected, 'the clipboard carries the model text');

  // 没有选区时交回浏览器默认行为，不写剪贴板。
  written = null;
  booted.sandbox.window.getSelection = () => ({ rangeCount: 0, isCollapsed: true, toString: () => '' });
  element.props.onCopy(event);
  assert.equal(written, null);
});

/** 假 DOM：行 + 消息单元格；`textContent` 是单元格的可见文本，模型文本另给。 */
function fakeCopyDom() {
  let cell = null;
  let end = 0;
  return {
    document: {
      createRange() {
        return {
          setStart(node) { cell = node; },
          setEnd(node, offset) {
            // 端点落在单元格之前（比如时间戳列）时，真实 DOM 会抛 Range 错。
            if (node !== null && node !== undefined && node.precedesCell === true) throw new Error('backwards range');
            end = offset;
          },
          toString() { return cell === null ? '' : String(cell.text).slice(0, end); },
        };
      },
    },
    line(index, cellText, options = {}) {
      const message = {
        textContent: cellText,
        text: cellText,
        getAttribute: name => (name === 'data-dsl-hex' ? (options.hex === true ? 'true' : null) : null),
      };
      const row = {
        getAttribute: name => (name === 'data-dsl-index'
          ? String(index)
          : name === 'data-dsl-line' ? `id-${index}` : null),
        querySelector: selector => (selector === '[data-dsl-msg]' ? message : null),
      };
      const node = (extra = {}) => ({ closest: () => row, text: cellText, precedesCell: extra.before === true });
      return { row, node };
    },
  };
}

function selectionOf(startNode, startOffset, endNode, endOffset) {
  return {
    rangeCount: 1,
    isCollapsed: false,
    containsNode: () => false,
    getRangeAt: () => ({
      collapsed: false,
      startContainer: startNode,
      startOffset,
      endContainer: endNode,
      endOffset,
    }),
  };
}

test('复制范围解析：DOM 只用来定位「第几行、行内第几个字符」，文本一律来自模型', () => {
  const fake = fakeCopyDom();
  const previousDocument = globalThis.document;
  globalThis.document = fake.document;
  try {
    const plainLines = Array.from({ length: 10 }, (_, index) => ({ text: `line-${index}` }));
    const mid = fake.line(5, 'line-5');
    const last = fake.line(9, 'line-9');

    // 同两行之间：DOM 文本 == 模型文本，偏移照抄。
    assert.deepEqual(
      copyRangeFromSelection(selectionOf(mid.node(), 2, last.node(), 4), {}, plainLines),
      { startIndex: 5, startOffset: 2, endIndex: 9, endOffset: 4, whole: false },
    );
    // 起点在行外、终点在行内：起点夹到缓冲开头。
    const clampedStart = copyRangeFromSelection(selectionOf({ closest: () => null }, 0, mid.node(), 3), {}, plainLines);
    assert.equal(clampedStart.startIndex, 0);
    assert.equal(clampedStart.endIndex, 5);
    assert.equal(clampedStart.endOffset, 3);
    // 终点在行外：夹到缓冲末尾（到行尾）。
    const clampedEnd = copyRangeFromSelection(selectionOf(mid.node(), 1, { closest: () => null }, 0), {}, plainLines);
    assert.equal(clampedEnd.endIndex, 9);
    assert.equal(clampedEnd.endOffset, Number.POSITIVE_INFINITY);
    // 两端都在行外、选区也不覆盖容器 → 交回浏览器（聊天区里的选择不抢）。
    const outside = { closest: () => null };
    assert.equal(copyRangeFromSelection(selectionOf(outside, 0, outside, 0), {}, plainLines), null);
    // 折叠选区 → 不接管。
    assert.equal(copyRangeFromSelection({ rangeCount: 1, isCollapsed: true, getRangeAt: () => ({ collapsed: true }) }, {}, plainLines), null);

    // 同一行反向（起始偏移大于结束偏移）：取包住两端，不切出空串。
    const swapped = copyRangeFromSelection(selectionOf(mid.node(), 4, mid.node(), 1), {}, plainLines);
    assert.equal(swapped.startOffset, 1);
    assert.equal(swapped.endOffset, 4);
    assert.equal(buildLogCopyText(plainLines, swapped), 'ine');

    // parsed 模式：模型 `I (1234) TAG: hello world`，单元格 `(1234) TAG:  hello world`
    // （级别字母被移到外面、标签后补了一个空格）。
    const parsedModel = 'I (1234) TAG: hello world';
    const parsedCell = '(1234) TAG:  hello world';
    const parsedLines = [{ text: 'a' }, { text: 'b' }, { text: parsedModel }];
    const parsed = fake.line(2, parsedCell);
    const whole = copyRangeFromSelection(selectionOf(parsed.node(), 0, parsed.node(), parsedCell.length), {}, parsedLines);
    assert.equal(whole.startOffset, 0, '前缀段映射到行首');
    assert.equal(whole.endOffset, parsedModel.length, '单元格末尾映射到模型末尾（不许丢最后 1 个字符）');
    assert.equal(buildLogCopyText(parsedLines, whole), parsedModel, '整行复制 == 模型原文');
    // 消息段内的偏移按「同尾」线性映射：复制结果必须是模型的后缀片段。
    const partial = copyRangeFromSelection(selectionOf(parsed.node(), 18, parsed.node(), parsedCell.length), {}, parsedLines);
    const partialText = buildLogCopyText(parsedLines, partial);
    assert.ok(partialText.length > 0, 'parsed 行的部分选中不许切出空串');
    assert.ok(parsedModel.endsWith(partialText), '部分选中映射到模型尾部，不串位');

    // hex 视图：单元格是字节展开，DOM 偏移和模型字符没有对应 → 整行处理。
    const hexCell = '68 65 6c 6c 6f';
    const hexLines = [{ text: 'x' }, { text: 'y' }, { text: 'z' }, { text: 'hello' }];
    const hex = fake.line(3, hexCell, { hex: true });
    const hexRange = copyRangeFromSelection(selectionOf(hex.node(), 3, hex.node(), 9), {}, hexLines);
    assert.equal(hexRange.startOffset, 0, 'hex 行按行首');
    assert.equal(hexRange.endOffset, Number.POSITIVE_INFINITY, 'hex 行按行尾');
    assert.equal(buildLogCopyText(hexLines, hexRange), 'hello', 'hex 部分选中复制整行原文，不切出空串/错子串');

    // 空结果 → null（绝不拿空串覆盖剪贴板）。
    assert.equal(buildLogCopyText(plainLines, { startIndex: 5, startOffset: 4, endIndex: 5, endOffset: 4 }), null);
  } finally {
    globalThis.document = previousDocument;
  }
});

test('onCopy：parsed 整行不丢字、hex 部分选中不切空串、反向选时间戳列不写空串', async () => {
  const parsedModel = 'I (1234) TAG: hello world';
  const booted = await floodedSession([parsedModel, 'plain line']);
  const tree = renderPanel(booted).tree;
  const element = logElement(tree);
  const row = paintedRows(paneOf(tree))[0];
  const cellText = textOf(byClass(row, 'dsl-log-msg')[0]);
  const modelText = sessionById(booted).visibleLines[0].text;
  // 前提：parsed 模式真的把单元格重排过（级别字母 `I ` 不在单元格里，标签后多一个空格）。
  assert.notEqual(cellText, modelText, 'parsed 模式的单元格确实被重排过');
  assert.equal(cellText.length, modelText.length - 1);

  const fake = fakeCopyDom();
  booted.sandbox.document.createRange = fake.document.createRange;
  const writes = [];
  const event = {
    currentTarget: element,
    clipboardData: { setData: (type, value) => writes.push({ type, value }) },
    preventDefault: () => {},
  };
  const parsedLine = fake.line(0, cellText);

  // ① 整行选中：单元格开头 → 单元格末尾。以前丢末尾 1 字符（24/25）。
  booted.sandbox.window.getSelection = () => selectionOf(parsedLine.node(), 0, parsedLine.node(), cellText.length);
  element.props.onCopy(event);
  assert.equal(writes.length, 1, 'the handler took over the copy');
  assert.equal(writes[0].value, modelText, `整行复制 ${writes[0].value.length} 字 vs 模型 ${modelText.length} 字`);
  assert.equal(writes[0].value.length, modelText.length);
  console.log(`[copy-bench] parsed 整行：模型 ${modelText.length} 字 / 单元格 ${cellText.length} 字 → 复制 ${writes[0].value.length} 字`);

  // ② 反向选到「时间戳列」：终点落在消息单元格之前 → 按行尾补齐，绝不写空串。
  writes.length = 0;
  booted.sandbox.window.getSelection = () => selectionOf(parsedLine.node(), 18, parsedLine.node({ before: true }), 2);
  element.props.onCopy(event);
  assert.equal(writes.length, 1, 'the handler still took over');
  assert.ok(writes[0].value.length > 0, 'empty text must never reach the clipboard');
  assert.equal(writes[0].value, modelText.slice(19), '从选区起点复制到行尾');
  console.log(`[copy-bench] parsed 反向选到时间戳列：复制 ${writes[0].value.length} 字（不是 0）`);

  // ③ 空选区（两端真量到同一位置）：不接管、不写剪贴板。
  writes.length = 0;
  booted.sandbox.window.getSelection = () => selectionOf(parsedLine.node(), 18, parsedLine.node(), 18);
  element.props.onCopy(event);
  assert.equal(writes.length, 0, 'an empty selection must not overwrite the clipboard');

  // ④ hex 视图：渲染器给消息单元格打 data-dsl-hex，复制按整行处理。
  booted.logModel.toggleHexView('s1');
  const hexTree = renderPanel(booted).tree;
  const hexElement = logElement(hexTree);
  const hexRow = paintedRows(paneOf(hexTree))[0];
  const hexMsg = byClass(hexRow, 'dsl-log-msg')[0];
  assert.equal(hexMsg.props['data-dsl-hex'], 'true', 'hex 行的消息单元格标了 data-dsl-hex');
  // harness 里没有 TextEncoder，hex 文本退化成原文；映射逻辑与字节展开无关：用
  // 一段字节展开的假单元格验证「部分选中 → 整行原文」。
  const hexLine = fake.line(0, '49 20 28 31 32 33 34 29', { hex: true });
  writes.length = 0;
  booted.sandbox.window.getSelection = () => selectionOf(hexLine.node(), 3, hexLine.node(), 20);
  const hexEvent = {
    currentTarget: hexElement,
    clipboardData: { setData: (type, value) => writes.push({ type, value }) },
    preventDefault: () => {},
  };
  hexElement.props.onCopy(hexEvent);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].value, parsedModel, 'hex 行部分选中复制的是整行原文（不切字节偏移）');
  console.log(`[copy-bench] hex 部分选中：复制 ${writes[0].value.length} 字（整行原文，不是 0/错子串）`);
});

test('2 千行（今天的上限）下搜索、过滤、暂停仍然正确', async () => {
  const fed = Array.from({ length: 2000 }, (_, index) => (index % 10 === 0 ? `T: #${index} needle` : lineOf(index)));
  const booted = await floodedSession(fed);

  booted.logModel.setSearch('needle', 's1');
  let pane = paneOf(renderPanel(booted).tree);
  const hits = paintedRows(pane).flatMap(row => byClass(row, 'dsl-hit'));
  assert.ok(hits.length > 0, 'the newest matches are highlighted in the viewport');
  assert.equal(flattenText(hits[0]), 'needle', 'the highlight covers the match itself');

  booted.logModel.setIncludeFilter('needle', 's1');
  pane = paneOf(renderPanel(booted).tree);
  const filtered = sessionById(booted).visibleLines;
  assert.equal(filtered.length, 200, 'the filter keeps only the 200 matching lines');
  assert.notEqual(filtered, sessionById(booted).lines, 'a filtered view is its own array');
  assert.equal(paintedRows(pane).length, LOG_FALLBACK_VIEWPORT_ROWS + LOG_OVERSCAN_ROWS);
  for (const row of paintedRows(pane)) assert.match(flattenText(row), /needle/, 'every painted row is a match');
  assert.equal(hintAbove(pane).props['data-dsl-folded-lines'], filtered.length - LOG_FALLBACK_VIEWPORT_ROWS);

  booted.logModel.clearFilters('s1');
  booted.logModel.clearSearch('s1');

  scrollTo(booted, { top: 3000 });
  const beforePause = paintedRows(paneOf(renderPanel(booted).tree)).map(row => row.props['data-dsl-line']);
  booted.logModel.pause('s1');
  emitData(booted, 's1', Array.from({ length: 50 }, (_, index) => ({ text: lineOf(2000 + index), hostTime: 2000 + index })));
  pane = paneOf(renderPanel(booted).tree);
  assert.deepEqual(paintedRows(pane).map(row => row.props['data-dsl-line']), beforePause, 'a paused pane does not move');
  assert.equal(sessionById(booted).pendingLines, 50, 'the held lines are counted');
  booted.logModel.resume('s1');
  pane = paneOf(renderPanel(booted).tree);
  assert.equal(sessionById(booted).lineCount, 2000, 'resume keeps the whole buffer (the cap)');
  assert.equal(
    paintedRows(pane).length,
    Math.ceil(400 / LOG_ROW_HEIGHT) + 2 * LOG_OVERSCAN_ROWS,
    'resume repaints the viewport, still anchored',
  );
});

test('2 万行里搜索高亮仍然只落在画出来的命中上', () => {
  const lineCount = 20000;
  const scrollTop = 19500 * LOG_ROW_HEIGHT;
  const tree = renderSynthetic(syntheticSession(lineCount, {
    logFollowing: false,
    logFollow: false,
    logScrollTop: scrollTop,
    logViewportHeight: 540,
    search: 'needle',
  }));
  const hits = findAll(tree, node => node.props?.className === 'dsl-hit');
  assert.ok(hits.length > 0, 'the visible match is highlighted');
  assert.equal(textOf(hits[0]), 'needle');
});

test('纯函数：computeLogViewport 的跟随与上滚两种口径', () => {
  const followed = computeLogViewport({ lineCount: 100, viewportHeight: 270, following: true });
  assert.equal(followed.end, 100);
  assert.equal(followed.visibleEnd - followed.visibleStart, 10);

  const scrolled = computeLogViewport({ lineCount: 100, viewportHeight: 270, scrollTop: 27 * 40, following: false });
  assert.equal(scrolled.visibleStart, 40);
  assert.equal(scrolled.visibleEnd, 50);
  assert.equal(scrolled.start, 40 - LOG_OVERSCAN_ROWS);
  assert.equal(scrolled.padTop, (40 - LOG_OVERSCAN_ROWS) * LOG_ROW_HEIGHT);
  // 行高换成实测值，几何跟着走。
  const wide = computeLogViewport({ lineCount: 100, viewportHeight: 300, scrollTop: 0, rowHeight: 30 });
  assert.equal(wide.visibleEnd, 10);
});

test('分数行高不被取整：27.4px 下 500000px 处仍是同一行（差 270 行是 bug）', () => {
  const lineCount = 20000;
  const rowHeight = 27.4;
  const scrollTop = 500000;
  const session = syntheticSession(lineCount, {
    logFollowing: false,
    logFollow: false,
    logScrollTop: scrollTop,
    logViewportHeight: 540,
    logRowHeight: rowHeight,
  });
  const tree = renderSynthetic(session);
  const visibleStart = Math.floor(scrollTop / rowHeight);
  const firstIndex = Number(paintedRows(tree)[0].props['data-dsl-index']);
  assert.equal(firstIndex, visibleStart - LOG_OVERSCAN_ROWS, `first painted row is ${firstIndex}, expected ${visibleStart - LOG_OVERSCAN_ROWS}`);

  // 取整成 27 会落到 18518（差 270 行）；这一条把「不许 floor」钉住。
  const flooredStart = Math.floor(scrollTop / LOG_ROW_HEIGHT);
  assert.ok(Math.abs(visibleStart - flooredStart) > 200, `floored start would be ${flooredStart}, real ${visibleStart}`);

  // 垫块按同一个分数行高算，几何恒等式在 1px 容差内成立。
  const spacers = byClass(tree, 'dsl-log-spacer').map(node => Number.parseFloat(node.props.style.height));
  const rows = paintedRows(tree).length;
  const visibleEnd = Math.min(lineCount, Math.ceil((scrollTop + 540) / rowHeight));
  assert.equal(spacers[1], (lineCount - visibleEnd - LOG_OVERSCAN_ROWS) * rowHeight);
  const covered = spacers[0] + rows * rowHeight + spacers[1];
  assert.ok(Math.abs(covered - lineCount * rowHeight) < 1, `covered ${covered} vs buffer ${lineCount * rowHeight}`);
});

test('面板 effect → 写回函数的接线有守门（评审 M10）', () => {
  // ① 纯函数入口：真写、token 记账、元素缺失时留待重试。
  const logRefs = new Map();
  const tokens = new Map();
  const element = { scrollTop: 100 };
  logRefs.set('s1', element);
  const session = { id: 's1', logTrimToken: 3, logScrollTop: 5000, logFollow: false };
  assert.deepEqual(syncLogScrollWriteBacks([session], logRefs, tokens), ['s1']);
  assert.equal(element.scrollTop, 5000, 'the corrected position reached the DOM');
  assert.equal(tokens.get('s1'), 3);
  // 同一 token 再来一次 → 不再写（不抢用户自己的滚动）。
  element.scrollTop = 42;
  assert.deepEqual(syncLogScrollWriteBacks([session], logRefs, tokens), []);
  assert.equal(element.scrollTop, 42);
  // 元素还没挂载（后台 pane）→ 不记账，等挂上来再补。
  logRefs.delete('s1');
  assert.deepEqual(syncLogScrollWriteBacks([{ ...session, logTrimToken: 4 }], logRefs, tokens), []);
  assert.equal(tokens.get('s1'), 3, 'token 没记下，下一帧会重试');
  // ② 面板真的调它：layout effect 里就这一句。
  const panelSource = readFileSync(new URL('../client-src/ui/panel.js', import.meta.url), 'utf8');
  assert.match(
    panelSource,
    /useLayoutEffectSafe\(\(\) => \{[\s\S]{0,200}?syncLogScrollWriteBacks\(/,
    '面板的 layout effect 必须调用 syncLogScrollWriteBacks（M10 变异就是删掉这一句）',
  );
});

test('the plain-line fast path parses exactly like the ANSI/control path', () => {
  assert.deepEqual(parseAnsiSegments('T: AAAA plain'), [{ text: 'T: AAAA plain', color: null }]);
  assert.deepEqual(parseAnsiSegments('tab\tand\nnewline'), [{ text: 'tab\tand\nnewline', color: null }]);
  assert.deepEqual(parseAnsiSegments('\x1b[31mred\x1b[0m'), [{ text: 'red', color: 31 }]);
  assert.deepEqual(parseAnsiSegments('ab\x08c'), [{ text: 'ac', color: null }]);
  assert.deepEqual(parseAnsiSegments(''), []);
});

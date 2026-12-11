// 视口渲染的纯计算：给行数、滚动几何与行高，算出「该画哪几行、上下各垫多高」。
//
// 这段只做算术，不碰 DOM：调用方负责占位块、提示条、滚动监听与写回。把它单独放
// 一处，是因为「画多少行」必须能脱离面板被测——缓冲 2 万行时成本还应该是一屏，
// 这条承诺只能靠在纯函数上量。

/**
 * 一行的固定高度（px）。
 *
 * 视口渲染靠「scrollTop ÷ 行高 = 首行下标」把滚动条对到行上，所以行高必须是
 * 常数，CSS 里用同一个变量把 `.dsl-log-virtual > .dsl-log-row` 钉成这个高度。
 * 27 = 12px × 1.65 行高 + 上下 3px 内边距 + 1px 分隔线。
 */
export const LOG_ROW_HEIGHT = 27;

/**
 * 可视区上下各多画几行。
 *
 * 滚动事件比浏览器的合成帧慢半拍：只画正好一屏，快速滚动时会露出还没画的新行
 * （一帧空白）。8 行约 216px，够盖住一次合成跳变，又不把成本拉回「按整块重建」
 * 的量级。
 */
export const LOG_OVERSCAN_ROWS = 8;

/**
 * 还没量过视口高度时按多少行画。
 *
 * 首帧（面板刚挂载、ResizeObserver 还没回调）没有 clientHeight 可用，只能先按
 * 一个偏大的屏幕估；估小了会先露一帧空白，估大了只多画几行。
 */
export const LOG_FALLBACK_VIEWPORT_ROWS = 32;

const EMPTY_VIEWPORT = Object.freeze({
  start: 0,
  end: 0,
  visibleStart: 0,
  visibleEnd: 0,
  padTop: 0,
  padBottom: 0,
  hiddenAbove: 0,
  hiddenBelow: 0,
});

/**
 * 一帧该画的行区间与占位高度。
 *
 * 窗口永远由**真实滚动位置**决定：`scrollTop` 变了，画的行就跟着变。这一点是硬
 * 约束——「自动滚动」关掉后浏览器不再贴住尾部，如果仍按「跟随」画尾部，视口就会
 * 落在没有节点的垫块上，整屏空白。
 *
 * `following` 只描述「新行到达时视图会不会被钉到底部」：面板在同一个 commit 里
 * 把 `scrollTop` 设成 `scrollHeight`，所以跟随状态下的窗口就是尾部窗口——它与
 * 「按钉住后的 scrollTop 算」是同一个结果，不是第二套定位。
 *
 * 返回的 `start`/`end` 含 overscan，`visibleStart`/`visibleEnd` 不含——提示条的
 * 计数要用后者，否则会多报 overscan 那几行。
 */
export function computeLogViewport(options = {}) {
  const rawCount = Number(options.lineCount);
  const lineCount = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;
  if (lineCount === 0) return EMPTY_VIEWPORT;
  // 行高保留小数：CSS 可能是 27.4px（主题/缩放/字体），DOM 行就按这个值排；
  // 取整会让「scrollTop ÷ 行高」系统性偏移（27.4 → 27 时 500000px 处差 270 行）。
  const rowHeight = Number.isFinite(options.rowHeight) && options.rowHeight > 0
    ? options.rowHeight
    : LOG_ROW_HEIGHT;
  const overscan = Number.isInteger(options.overscan) && options.overscan >= 0
    ? options.overscan
    : LOG_OVERSCAN_ROWS;
  const height = Number.isFinite(options.viewportHeight) && options.viewportHeight > 0
    ? options.viewportHeight
    : 0;
  const visibleRows = height > 0
    ? Math.max(1, Math.ceil(height / rowHeight))
    : LOG_FALLBACK_VIEWPORT_ROWS;

  if (options.following === true) {
    const visibleEnd = lineCount;
    const visibleStart = Math.max(0, lineCount - visibleRows);
    const start = Math.max(0, visibleStart - overscan);
    return {
      start,
      end: lineCount,
      visibleStart,
      visibleEnd,
      padTop: start * rowHeight,
      padBottom: 0,
      hiddenAbove: visibleStart,
      hiddenBelow: 0,
    };
  }

  const scrollTop = Number.isFinite(options.scrollTop) && options.scrollTop > 0
    ? options.scrollTop
    : 0;
  const viewportHeight = height > 0 ? height : visibleRows * rowHeight;
  const visibleStart = Math.min(lineCount - 1, Math.floor(scrollTop / rowHeight));
  const visibleEnd = Math.min(
    lineCount,
    Math.max(visibleStart + 1, Math.ceil((scrollTop + viewportHeight) / rowHeight)),
  );
  const start = Math.max(0, visibleStart - overscan);
  const end = Math.min(lineCount, visibleEnd + overscan);
  return {
    start,
    end,
    visibleStart,
    visibleEnd,
    padTop: start * rowHeight,
    padBottom: (lineCount - end) * rowHeight,
    hiddenAbove: visibleStart,
    hiddenBelow: lineCount - visibleEnd,
  };
}

/**
 * 环形缓冲从前方裁掉 k 行后，滚动位置该落在哪。
 *
 * 视口是按 `scrollTop ÷ 行高` 定位的：前面少掉 k 行而滚动位置不动，读者正在看的
 * 那一屏就会每帧上窜 k 行（900 行/s 时肉眼可见地飞）。旧实现靠「锚点行始终是画
 * 出来的第一行」天然免疫，视口方案必须显式把位置一起往回挪。
 */
export function trimmedScrollTop(scrollTop, dropped, rowHeight = LOG_ROW_HEIGHT) {
  const rows = Number.isFinite(dropped) && dropped > 0 ? Math.floor(dropped) : 0;
  if (rows === 0) return Math.max(0, Number(scrollTop) || 0);
  const step = Number.isFinite(rowHeight) && rowHeight > 0 ? rowHeight : LOG_ROW_HEIGHT;
  return Math.max(0, (Number(scrollTop) || 0) - rows * step);
}

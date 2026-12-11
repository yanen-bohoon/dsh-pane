// 把浏览器的选区翻译成「模型行区间」，再按模型里的完整行文本拼出剪贴板内容。
//
// 视口只把看得见的几十行放进 DOM，浏览器默认复制（拖选 / Ctrl+A）只能拿到那些
// 行——用户以为拿全了，实际静默丢掉 95% 以上。这里把选区的两端映射回模型的行号
// （首尾两行再按字符偏移切分），复制从此不依赖「画出来的行」，也不再是静默的。
//
// 偏移只在「DOM 单元格文本 == 模型文本」时照抄。parsed 模式下单元格被重排过
// （模型 `I (1234) TAG: hello world`、单元格 `(1234) TAG:  hello world`），hex 模式
// 是字节展开——这两种情况下 DOM 偏移不能直接套到模型文本上：只有「与模型同尾的
// 消息段」能线性对齐，其余端点一律按行边界处理（宁可多给，不静默丢字）。

import { plainText } from './model-helpers.js';

/** 取不到字符偏移时的行边界标记。 */
const LINE_END = Number.POSITIVE_INFINITY;
const LINE_START = 0;

function rowIndexOf(row) {
  if (row === null || row === undefined || typeof row.getAttribute !== 'function') return null;
  const raw = row.getAttribute('data-dsl-index');
  if (raw === null || raw === '') return null;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : null;
}

/** 端点所在的日志行（`data-dsl-line` 的外层 div）。 */
function rowOf(node) {
  if (node === null || typeof node !== 'object') return null;
  const element = typeof node.closest === 'function' ? node : node.parentElement;
  if (element === null || element === undefined || typeof element.closest !== 'function') return null;
  try {
    return element.closest('[data-dsl-line]');
  } catch {
    return null;
  }
}

/**
 * 端点 → `{ domOffset, cellText }`（消息单元格内的偏移与它的可见文本）。
 *
 * 量不到就返回 null：没有 Range、没有消息单元格、或者这一行是 hex 视图（DOM 里是
 * 字节展开，与模型字符没有一一对应，只能整行处理）。
 */
function measureInRow(row, node, offset) {
  if (typeof document === 'undefined' || typeof document.createRange !== 'function') return null;
  const cell = typeof row.querySelector === 'function' ? row.querySelector('[data-dsl-msg]') : null;
  if (cell === null) return null;
  if (typeof cell.getAttribute === 'function' && cell.getAttribute('data-dsl-hex') === 'true') return null;
  try {
    const range = document.createRange();
    range.setStart(cell, 0);
    range.setEnd(node, offset);
    const domOffset = range.toString().length;
    const cellText = typeof cell.textContent === 'string' ? cell.textContent : '';
    return { domOffset, cellText };
  } catch {
    return null;
  }
}

/**
 * DOM 偏移 → 模型偏移（同一个字符数口径）。
 *
 * 文本相同就照抄；被重排过就找「与模型同尾」的消息段——`cellText.slice(cut)` 是
 * `modelText` 的后缀时，`cut` 之后的部分线性映射到模型尾部，`cut` 之前是
 * deviceTime / tag 前缀（模型里另有位置），端点落在那里就无法确定，返回 null 让
 * 调用方按行边界处理。
 */
function modelOffset(cellText, modelText, domOffset) {
  if (cellText === modelText) return domOffset;
  if (cellText === '' || modelText === '') return null;
  for (let cut = 0; cut < cellText.length; cut += 1) {
    const rest = cellText.slice(cut);
    if (rest === '' || !modelText.endsWith(rest)) continue;
    if (domOffset < cut) return null;
    const start = modelText.length - rest.length;
    return Math.min(modelText.length, start + (domOffset - cut));
  }
  return null;
}

function lineText(line) {
  if (line === null || line === undefined) return '';
  return plainText(typeof line.text === 'string' ? line.text : String(line.text ?? ''));
}

/**
 * 端点 → `{ offset, exact }`（模型行内偏移，以及这个偏移是否真的从 DOM 量出来）。
 *
 * 量不出来（行外、hex、重排单元格的前缀段）时按行首/行尾处理：多给不丢。
 */
function endpointOffset(row, node, offset, lines, edge) {
  const fallback = edge === 'start' ? LINE_START : LINE_END;
  if (row === null) return { offset: fallback, exact: false };
  const index = rowIndexOf(row);
  if (index === null || lines[index] === undefined) return { offset: fallback, exact: false };
  const measured = measureInRow(row, node, offset);
  if (measured === null) return { offset: fallback, exact: false };
  const mapped = modelOffset(measured.cellText, lineText(lines[index]), measured.domOffset);
  return mapped === null ? { offset: fallback, exact: false } : { offset: mapped, exact: true };
}

/**
 * 选区 → `{ startIndex, startOffset, endIndex, endOffset }`（缓冲里的绝对行号）。
 *
 * 端点落在行外（`Ctrl+A` 的容器端点、拖到垫块上）就夹到缓冲两端；偏移量取不到
 * 就夹到行首/行尾。同一行内偏移前后颠倒（反向选择、重排过的单元格）取两端包住
 * 的区间。
 *
 * 选区整段在日志之外（比如聊天区里的选择）返回 null，交回浏览器默认行为。
 */
export function copyRangeFromSelection(selection, container, lines) {
  if (selection === null || typeof selection !== 'object') return null;
  if (!(selection.rangeCount > 0) || typeof selection.getRangeAt !== 'function') return null;
  if (selection.isCollapsed === true) return null;
  if (!Array.isArray(lines) || lines.length === 0) return null;
  const range = selection.getRangeAt(0);
  if (range === null || typeof range !== 'object' || range.collapsed === true) return null;
  const startRow = rowOf(range.startContainer);
  const endRow = rowOf(range.endContainer);
  const coversContainer = typeof selection.containsNode === 'function'
    && container !== null && container !== undefined
    && selection.containsNode(container, true);
  if (startRow === null && endRow === null && !coversContainer) return null;
  const startIndex = startRow === null ? 0 : rowIndexOf(startRow);
  const endIndex = endRow === null ? lines.length - 1 : rowIndexOf(endRow);
  if (startIndex === null || endIndex === null) return null;
  if (startIndex > endIndex || endIndex >= lines.length) return null;
  let startOffset = endpointOffset(startRow, range.startContainer, range.startOffset, lines, 'start');
  let endOffset = endpointOffset(endRow, range.endContainer, range.endOffset, lines, 'end');
  // 同一行、两端都真量到同一个位置：这是空选区，不接管（绝不拿空串冲掉剪贴板）。
  if (startIndex === endIndex && startOffset.exact && endOffset.exact
    && startOffset.offset === endOffset.offset) return null;
  if (startIndex === endIndex && startOffset.offset > endOffset.offset) {
    // 反向选择 / 重排后的单元格：偏移可能前后颠倒，取包住两端的那段。
    const low = Math.min(startOffset.offset, endOffset.offset);
    endOffset = { offset: Math.max(startOffset.offset, endOffset.offset), exact: false };
    startOffset = { offset: low, exact: false };
  }
  return {
    startIndex,
    startOffset: startOffset.offset,
    endIndex,
    endOffset: endOffset.offset,
    whole: startRow === null && endRow === null,
  };
}

/**
 * 行区间 → 剪贴板文本（模型全文，首尾按偏移切）。行号越界或结果为空返回 null：
 * 交回浏览器默认行为，也绝不用空串覆盖用户原有剪贴板。
 */
export function buildLogCopyText(lines, range) {
  if (!Array.isArray(lines) || range === null || typeof range !== 'object') return null;
  const { startIndex, endIndex } = range;
  if (!Number.isInteger(startIndex) || !Number.isInteger(endIndex)) return null;
  if (startIndex < 0 || endIndex < startIndex || endIndex >= lines.length) return null;
  const endOffset = Number.isFinite(range.endOffset) ? range.endOffset : LINE_END;
  const startOffset = Number.isFinite(range.startOffset) ? range.startOffset : 0;
  let text;
  if (startIndex === endIndex) {
    text = lineText(lines[startIndex]).slice(startOffset, endOffset);
  } else {
    const parts = [lineText(lines[startIndex]).slice(startOffset)];
    for (let index = startIndex + 1; index < endIndex; index += 1) parts.push(lineText(lines[index]));
    parts.push(lineText(lines[endIndex]).slice(0, endOffset));
    text = parts.join('\n');
  }
  return text === '' ? null : text;
}

/** 选区 → 完整文本（一次搞定；拿不到范围或结果为空时返回 null）。 */
export function logSelectionText(selection, container, lines) {
  if (!Array.isArray(lines) || lines.length === 0) return null;
  const range = copyRangeFromSelection(selection, container, lines);
  if (range === null) return null;
  return buildLogCopyText(lines, range);
}

// The per-session view projection.
//
// Pure functions over one session record: no model, no publishing, no state.
// The two pieces of model state a view needs — the port catalogue entry and
// the offline clock — arrive as injected functions.

import { filterLogLines } from '../lib/model-helpers.js';
import { LOG_ROW_HEIGHT } from '../lib/log-viewport.js';
import { DEFAULT_PRESENCE_POLICY, DEFAULT_RECONNECT_DELAYS_MS } from '../lib/model-constants.js';
import { isPresenceState, isWriteBlockedState, sessionFilterCount } from '../lib/model-normalizers.js';

/**
 * 过滤条件是否生效。
 *
 * 绝大多数时候没有任何过滤：可见行就是缓冲本身。那条路径必须零成本——每帧重算
 * 一遍 2 万行的过滤（≈5ms）正是「视口只画 40 行、每帧却还是 6.7ms」的另一半原因
 * （review B3）。
 */
function filtersActive(record) {
  return (record.levelFilter !== null && record.levelFilter !== undefined && record.levelFilter.size > 0)
    || record.tagFilter !== ''
    || record.includeFilter !== ''
    || record.excludeFilter !== '';
}

function filterSignature(record) {
  return [
    record.tagMode,
    record.tagFilter,
    record.includeFilter,
    record.excludeFilter,
    [...record.levelFilter].join(','),
  ].join('\u0000');
}

export function visibleLines(record) {
  const visibleRaw = record.paused
    ? record.lines.slice(0, Math.max(0, record.lines.length - record.pendingLineCount))
    : record.lines;
  // 无过滤：缓冲自己就是可见集合，直接返回（不拷贝、不重建、不 freeze）。
  if (!filtersActive(record)) return visibleRaw;
  // 有过滤：结果按「缓冲引用 + 过滤签名」缓存。滚动/状态变化走缓存，只有新行到达
  // 或过滤条件变化才重算一次。
  const key = filterSignature(record);
  const cache = record.visibleCache;
  if (cache !== undefined && cache !== null && cache.source === visibleRaw && cache.key === key) {
    return cache.value;
  }
  const value = Object.freeze(filterLogLines(visibleRaw, {
    levelFilter: [...record.levelFilter],
    tagFilter: record.tagFilter,
    tagMode: record.tagMode,
    includeFilter: record.includeFilter,
    excludeFilter: record.excludeFilter,
  }));
  record.visibleCache = { source: visibleRaw, key, value };
  return value;
}

export function lineId(record, target) {
  if (typeof target === 'number') {
    const byId = record.lines.find(line => line.id === target);
    if (byId !== undefined) return byId.id;
    const byIndex = record.lines[target];
    return byIndex === undefined ? null : byIndex.id;
  }
  if (target !== null && typeof target === 'object') {
    if (Number.isInteger(target.id) && record.lines.some(line => line.id === target.id)) return target.id;
    const byIndex = record.lines.indexOf(target);
    if (byIndex >= 0) return record.lines[byIndex].id;
    if (typeof target.text === 'string') {
      const byShape = record.lines.find(line => line.text === target.text && line.hostTime === target.hostTime);
      if (byShape !== undefined) return byShape.id;
    }
    return null;
  }
  return null;
}

export function buildSessionView(record, { portFor, offlineDurationMs }) {
  const isSsh = record.transport === 'ssh';
  const visible = visibleLines(record);
  // 选中集合由模型维护有效性（追加时按裁剪逐条删、整条替换时对账），所以这里
  // 只做一次拷贝与排序，不再每帧扫一遍整条缓冲去筛 id（review B3）。
  const selectedLineIds = Object.freeze([...record.selected].sort((left, right) => left - right));
  return Object.freeze({
    id: record.id,
    transport: isSsh ? 'ssh' : 'serial',
    path: isSsh ? record.label : record.path,
    name: isSsh ? '' : (portFor(record)?.name || ''),
    baudRate: isSsh ? 0 : record.baudRate,
    kind: isSsh ? 'ssh' : record.kind,
    stableId: record.stableId,
    presencePolicy: record.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
    absenceTimeoutMs: Number.isInteger(record.absenceTimeoutMs) ? record.absenceTimeoutMs : 0,
    reconnectDelaysMs: Array.isArray(record.reconnectDelaysMs)
      ? Object.freeze([...record.reconnectDelaysMs])
      : DEFAULT_RECONNECT_DELAYS_MS,
    lastSeen: record.lastSeen ?? null,
    offlineSince: record.offlineSince ?? null,
    reconnectAttempt: record.reconnectAttempt ?? null,
    offlineDurationMs: isSsh ? 0 : offlineDurationMs(record),
    restoredAt: record.restoredAt ?? null,
    restoredFromPath: record.restoredFromPath ?? '',
    offlineExpected: isSsh ? false : isPresenceState(record.state),
    sendDisabled: isSsh ? false : isWriteBlockedState(record.state),
    flashDisabled: isSsh ? false : isWriteBlockedState(record.state),
    host: isSsh ? record.host : '',
    user: isSsh ? record.user : '',
    port: isSsh ? record.port : 0,
    label: isSsh ? record.label : '',
    identityFile: isSsh ? record.identityFile : '',
    terminal: isSsh && record.terminal === true,
    cols: isSsh ? record.cols : 0,
    rows: isSsh ? record.rows : 0,
    state: record.state,
    status: record.state,
    statusMessage: record.statusMessage,
    // 点了「断开」即冻结：界面据此把「不再滚动」本身显示成信号；被跳过多少帧
    // 是事实（不是丢了多少行），用于提示里那句「已跳过 N 帧」。
    streamFrozen: record.streamFrozen === true,
    frozenSkippedFrames: record.frozenFrames ?? 0,
    // 恢复后拿快照对账的结论：只有 'unknown' 会让界面说「可能有未显示的数据」，
    // 而且那句话不带数字；丢行数字只来自 Host 自己的账（droppedLines）。
    frozenReconcile: record.frozenReconcile ?? null,
    // 关闭失败但会话还活着：为真时界面显示恢复结果（已恢复刷新 / 刷新未恢复）。
    closeFailure: record.closeFailure ?? null,
    error: record.error,
    external: record.external,
    socketOpen: record.socket !== null,
    lines: record.paused
      ? Object.freeze(record.lines.slice(0, Math.max(0, record.lines.length - record.pendingLineCount)))
      : record.lines,
    visibleLines: visible,
    filteredCount: visible.length,
    lineCount: record.lines.length,
    pendingLines: record.paused ? record.pendingLineCount : 0,
    paused: record.paused,
    autoScroll: record.autoScroll,
    hexView: record.hexView === true,
    // 视口几何：渲染只画这一段，所以面板每次滚动都要把它报上来。
    logScrollTop: Number.isFinite(record.logScrollTop) ? record.logScrollTop : 0,
    logViewportHeight: Number.isFinite(record.logViewportHeight) ? record.logViewportHeight : 0,
    logRowHeight: Number.isFinite(record.logRowHeight) && record.logRowHeight > 0
      ? record.logRowHeight
      : LOG_ROW_HEIGHT,
    // 只在缓冲真的裁掉了最老的行时变；面板据此把修正后的滚动位置写回 DOM。
    logTrimToken: Number.isFinite(record.logTrimToken) ? record.logTrimToken : 0,
    logFollow: record.logFollow !== false,
    // 「贴不贴住尾部」的唯一判据：面板按它同步滚动条，渲染按它决定画尾部还是按
    // scrollTop 画。两处读同一个派生值，不会出现「按跟随画、却没人贴尾」的空白。
    logFollowing: record.autoScroll !== false && record.logFollow !== false && record.paused !== true,
    droppedLines: record.droppedLines,
    // 这条连接因 Host 背压丢掉的行数（见 serial-log-model 的流记账）。
    streamGapLines: record.streamGapLines ?? 0,
    // 是否已经「一段时间没有任何帧」：丢行与断流是两种语义，界面要分开显示。
    streamSilentMs: record.streamSilentMs ?? 0,
    // 被丢的帧里含不带行的 state/event：状态与错误原因可能不同步。
    streamStateStale: record.streamStateStale === true,
    bytesPerSecond: record.bytesPerSecond,
    linesPerSecond: record.linesPerSecond,
    rawMode: record.rawMode,
    parsedMode: !record.rawMode,
    levelFilter: Object.freeze([...record.levelFilter]),
    levels: Object.freeze([...record.levelFilter]),
    tagFilter: record.tagFilter,
    tagMode: record.tagMode,
    includeFilter: record.includeFilter,
    excludeFilter: record.excludeFilter,
    search: record.search,
    selectedLineIds,
    selectedCount: selectedLineIds.length,
    copyStatus: record.copyStatus,
    externalSessionAttached: record.external,
    filterCount: sessionFilterCount(record),
    filtersOpen: record.filtersOpen,
    searchOpen: record.searchOpen,
    sendDraft: Object.freeze({ ...record.sendDraft }),
    sendStatus: record.sendStatus,
    sendError: record.sendError,
    lastBytesWritten: record.lastBytesWritten,
    dataBits: record.dataBits,
    parity: record.parity,
    stopBits: record.stopBits,
    flow: record.flow,
    rts: record.rts,
    dtr: record.dtr,
    autoReconnect: record.autoReconnect,
    maxLines: record.maxLines,
  });
}

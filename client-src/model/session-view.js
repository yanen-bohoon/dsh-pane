// The per-session view projection.
//
// Pure functions over one session record: no model, no publishing, no state.
// The two pieces of model state a view needs — the port catalogue entry and
// the offline clock — arrive as injected functions.

import { filterLogLines } from '../lib/model-helpers.js';
import { DEFAULT_PRESENCE_POLICY, DEFAULT_RECONNECT_DELAYS_MS } from '../lib/model-constants.js';
import { isPresenceState, isWriteBlockedState, sessionFilterCount } from '../lib/model-normalizers.js';

export function visibleLines(record) {
  const visibleRaw = record.paused
    ? record.lines.slice(0, Math.max(0, record.lines.length - record.pendingLineCount))
    : record.lines;
  return Object.freeze(filterLogLines(visibleRaw, {
    levelFilter: [...record.levelFilter],
    tagFilter: record.tagFilter,
    tagMode: record.tagMode,
    includeFilter: record.includeFilter,
    excludeFilter: record.excludeFilter,
  }));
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
  const existingIds = new Set(record.lines.map(line => line.id));
  for (const id of record.selected) {
    if (!existingIds.has(id)) record.selected.delete(id);
  }
  const selectedLineIds = Object.freeze(record.lines
    .filter(line => record.selected.has(line.id))
    .map(line => line.id));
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
    renderAllLines: record.renderAllLines === true,
    logFollow: record.logFollow !== false,
    logAnchorId: Number.isInteger(record.logAnchorId) ? record.logAnchorId : null,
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

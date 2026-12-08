// Null-object models used when the panel renders without a live model.
//
// They keep the views total: every method exists and returns an empty result,
// so a missing model degrades to an empty panel instead of a thrown error.

import { EMPTY_SERIAL_SNAPSHOT, EMPTY_SNAPSHOT } from './snapshots.js';
import { SETTINGS_DEFAULTS } from './settings-constants.js';

export const NO_MODEL_SNAPSHOT = Object.freeze({ ...EMPTY_SNAPSHOT, status: 'ready' });

export const NO_MODEL = Object.freeze({
  subscribe: () => () => {},
  getSnapshot: () => NO_MODEL_SNAPSHOT,
  select: () => {},
  refresh: () => Promise.resolve(),
  dispose: () => {},
});

export const NO_LOG_MODEL = Object.freeze({
  subscribe: () => () => {},
  getSnapshot: () => EMPTY_SERIAL_SNAPSHOT,
  connect: () => Promise.resolve(),
  disconnect: () => Promise.resolve(),
  setBaudRate: () => {},
  pause: () => {},
  resume: () => {},
  clear: () => {},
  setAutoScroll: () => {},
  toggleAutoScroll: () => {},
  toggleHexView: () => {},
  setShowTimestamps: () => {},
  toggleShowTimestamps: () => {},
  setShowLevel: () => {},
  toggleShowLevel: () => {},
  exportText: () => '',
  setRawMode: () => {},
  setParsedMode: () => {},
  setLevels: () => {},
  setLevelFilter: () => {},
  toggleLevel: () => {},
  setTagFilter: () => {},
  setTagMode: () => {},
  setIncludeFilter: () => {},
  setExcludeFilter: () => {},
  setSearch: () => {},
  clearSearch: () => {},
  clearFilters: () => {},
  toggleLine: () => {},
  selectLine: () => {},
  clearSelection: () => {},
  selectedText: () => '',
  copySelectedText: () => '',
  copyText: () => '',
  attachSession: () => false,
  getCurrentSession: () => Promise.resolve(null),
  pollCurrentSession: () => Promise.resolve(null),
  getAiSummary: () => [
    'IO Workbench AI Summary',
    'session: none',
    'noActiveSession: true',
    'message: No active session (无活动会话). 请先在 IO 工作台连接串口或使用 SSH 登录 / Connect a serial port or use SSH login in the IO Workbench first.',
    'visibleLines: 0',
    'storedLines: 0',
    'droppedLines: 0',
    'bytesPerSecond: 0',
    'linesPerSecond: 0',
    'truncated: false',
  ].join('\n'),
  setCopyStatus: () => {},
  getSettings: () => SETTINGS_DEFAULTS,
  updateSettingsDraft: () => {},
  saveSettings: () => ({ ok: false, error: { code: 'serialLog/no-model', message: 'settings model unavailable' } }),
  dispose: () => {},
});

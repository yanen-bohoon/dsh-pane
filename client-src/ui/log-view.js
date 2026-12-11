// Formatting helpers and the log-line renderer.
//
// Everything that turns a log line, a presence state, or a rate into the
// nodes the panel paints. Takes the translator and the model as parameters.
//
// `h` and `KIND_LABEL_KEY` arrive from the `lib/ui-runtime` region and stay
// free variables here: that module is the loader boundary and cannot be
// imported as an ES module, so importing it would make this file unloadable
// on its own.
import { splitSearchText } from '../lib/text.js';
import { CONNECTION_ERROR_INFO, DEFAULT_CONNECTION_ERROR } from '../lib/error-copy.js';
import { computeLogViewport } from '../lib/log-viewport.js';
import { logSelectionText } from '../lib/log-copy.js';
import { formatHostTime, hostTimeDate, normalizeSource, parseAnsiSegments } from '../lib/model-helpers.js';

/**
 * 上面还有多少行。
 *
 * 视口渲染里行没有「折叠」，只是画不到；这条提示仍然要留（review S5）：用户需要
 * 知道屏幕外还有多少。它现在是滚动容器**外面**的一条窄条，不是浮在行上的药丸——
 * 浮动药丸会压住 27px 行上的文字、还吞掉那一行的点击（review N5）。
 */
function renderHiddenAbove(t, hiddenAbove) {
  return h('div', {
    className: 'dsl-log-hint dsl-log-hint-top',
    key: 'hint-above',
    'data-dsl-folded-lines': hiddenAbove,
  }, t('logFoldedEarlier', { hidden: hiddenAbove }));
}

/**
 * 底部提示与「跳到底部」：读者上滚后，新行只会增加这个数字。
 *
 * 同样在滚动容器外面（不遮行）；它是个真按钮，高度非零，键盘焦点看得见。
 */
function renderHiddenBelow(t, logModel, session, hiddenBelow, logRefs) {
  return h('button', {
    type: 'button',
    className: 'dsl-log-hint dsl-log-hint-bottom',
    key: 'hint-below',
    'data-dsl-follow-lines': hiddenBelow,
    'data-dsl-action': 'follow-tail',
    onClick: () => {
      const element = logRefs instanceof Map ? logRefs.get(session.id) : null;
      if (element !== null && element !== undefined && typeof element.scrollTop === 'number') {
        // 先放到尾，再把新位置报回去：等浏览器下一次 scroll 事件的话，中间那一帧
        // 仍按旧位置画（关掉自动滚动时尤其明显）。
        element.scrollTop = element.scrollHeight;
        logModel.setLogViewport(session.id, {
          scrollTop: element.scrollTop,
          height: element.clientHeight,
          following: true,
        });
        return;
      }
      logModel.setLogViewport(session.id, { following: true });
    },
  }, t('logFoldedBelow', { hidden: hiddenBelow }));
}

/**
 * 占位的上下垫块：用它把「整条缓冲有多长」交给滚动条，而不用真把行画出来。
 */
function renderSpacer(height, key) {
  return h('div', {
    className: 'dsl-log-spacer',
    key,
    'aria-hidden': 'true',
    style: { height: `${height}px` },
  });
}

/**
 * 量一次真实行高。
 *
 * 行高是几何的地基（`scrollTop ÷ 行高 = 首行`）：主题覆盖或用户样式一旦改大
 * `.dsl-log-row` 的高度，常量和 CSS 就不一致，滚动位置会按行累积错位。这里量到
 * 偏差就报给模型，让几何跟着实测值走，而不是相信常量。
 */
function measureRowHeight(element) {
  if (element === null || element === undefined || typeof element.querySelector !== 'function') return null;
  let row = null;
  try {
    row = element.querySelector('.dsl-log-row[data-dsl-line]');
  } catch {
    return null;
  }
  if (row === null || typeof row.getBoundingClientRect !== 'function') return null;
  const height = row.getBoundingClientRect().height;
  return Number.isFinite(height) && height > 0 ? height : null;
}

/**
 * 给日志区挂尺寸观察器；没有 ResizeObserver 的宿主返回 null。
 *
 * 拖分栏、拖窗口、收起侧栏都不产生 scroll 事件——视口高度只能靠它更新，不更新的
 * 后果是变高之后底部一截没有节点（空白），变矮则多画几行。
 */
export function observeLogResize(onResize) {
  if (typeof ResizeObserver !== 'function') return null;
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) onResize(entry.target);
  });
  return observer;
}

/**
 * 把「缓冲裁行后修正过的滚动位置」写回 DOM；返回是否写了。
 *
 * 浏览器不会因为内容变短就动滚动条，模型算好的新位置必须显式写回；但只在真裁掉
 * 行时写（trim token 变了），平时一次都不碰，免得和用户自己的滚动抢。
 */
export function applyLogScrollWriteBack(element, previousToken, view) {
  if (view === null || view === undefined || typeof view !== 'object') return false;
  const token = Number.isFinite(view.logTrimToken) ? view.logTrimToken : 0;
  const previous = Number.isFinite(previousToken) ? previousToken : 0;
  if (token === previous) return false;
  // 跟随时窗口由「贴尾」决定，滚动条本来就要到底，不需要裁行补偿。
  if (view.logFollow !== false) return false;
  const target = Number.isFinite(view.logScrollTop) ? Math.max(0, view.logScrollTop) : null;
  if (target === null) return false;
  if (element === null || element === undefined || typeof element.scrollTop !== 'number') return false;
  element.scrollTop = target;
  return true;
}

/**
 * 把裁行补偿写回 DOM——面板 layout effect 的整个接线就是这一句。
 *
 * 抽出来是为了可测：harness 不跑 effect，接线本身没法在渲染里验证。这里给出一个
 * 普通函数入口（session 列表 + 元素表 + token 表），用例直接喂假对象。
 *
 * 返回实际写过的 session id。元素还没挂载（后台 pane）时不记账，等它挂上来再补。
 */
export function syncLogScrollWriteBacks(sessions, logRefs, trimTokens) {
  const written = [];
  if (!Array.isArray(sessions) || !(logRefs instanceof Map) || !(trimTokens instanceof Map)) return written;
  for (const session of sessions) {
    const previous = trimTokens.get(session.id);
    if (previous === session.logTrimToken) continue;
    const element = logRefs.get(session.id);
    if (element === null || element === undefined) continue;
    trimTokens.set(session.id, session.logTrimToken);
    if (applyLogScrollWriteBack(element, previous, session)) written.push(session.id);
  }
  return written;
}


function leafText(node) {
  if (node === null || node === undefined || node === false || node === true) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(leafText).join(' ');
  if (typeof node === 'object') {
    if (node.type === 'style') return '';
    return leafText(node.props?.children ?? []);
  }
  return '';
}

export function sanitizeId(value) {
  return String(value ?? '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'session';
}

export function kindLabel(t, kind) {
  return t(KIND_LABEL_KEY[kind] ?? 'kindUnknown');
}

export function tagClassForState(state) {
  switch (state) {
    case 'connected':
      return 'dsl-tag dsl-tag-green';
    case 'connecting':
    case 'reconnecting':
      return 'dsl-tag dsl-tag-blue';
    case 'waiting-device':
      return 'dsl-tag dsl-tag-orange';
    case 'ambiguous':
      return 'dsl-tag dsl-tag-red';
    case 'flashing':
    case 'resuming':
    case 'disconnecting':
      return 'dsl-tag dsl-tag-orange';
    case 'error':
      return 'dsl-tag dsl-tag-red';
    case 'disconnected':
      return 'dsl-tag dsl-tag-gray';
    default:
      return 'dsl-tag dsl-tag-gray';
  }
}

export function dotClassForState(state) {
  switch (state) {
    case 'connected':
      return 'dsl-dot';
    case 'connecting':
    case 'reconnecting':
    case 'flashing':
    case 'resuming':
    case 'disconnecting':
      return 'dsl-dot dsl-dot-blue';
    case 'ambiguous':
      return 'dsl-dot dsl-dot-red';
    case 'error':
      return 'dsl-dot dsl-dot-red';
    case 'disconnected':
      return 'dsl-dot dsl-dot-gray';
    default:
      return 'dsl-dot dsl-dot-amber';
  }
}

export function formatRate(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return '0 B/s';
  if (number >= 1024 * 1024) return `${(number / (1024 * 1024)).toFixed(1)} MB/s`;
  if (number >= 1024) return `${(number / 1024).toFixed(1)} KB/s`;
  return `${Math.round(number)} B/s`;
}

export function formatCount(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '0';
  const rounded = Math.max(0, Math.round(number));
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatPresenceClock(value, fallback) {
  const date = hostTimeDate(value);
  if (date === null || Number.isNaN(date.getTime())) return fallback;
  const pad = (number, length = 2) => String(number).padStart(length, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatPresenceDuration(value, t) {
  const number = Number(value);
  const totalSeconds = Number.isFinite(number) && number > 0 ? Math.floor(number / 1000) : 0;
  if (totalSeconds < 1) return t('durationUnderSecond');
  if (totalSeconds < 60) return t('durationSeconds', { seconds: totalSeconds });
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return t('durationMinutes', { minutes, seconds });
  const hours = Math.floor(minutes / 60);
  return t('durationHours', { hours, minutes: minutes % 60 });
}

export function presenceStatusBits(t, source) {
  const bits = [];
  if (source === null || source === undefined) return bits;
  if (source.lastSeen === null || source.lastSeen === undefined) {
    bits.push(t('presenceLastSeenUnknown'));
  } else {
    bits.push(t('presenceLastSeen', {
      time: formatPresenceClock(source.lastSeen, t('notAvailable')),
    }));
  }
  if (source.offlineSince !== null && source.offlineSince !== undefined) {
    bits.push(t('presenceOfflineFor', {
      duration: formatPresenceDuration(source.offlineDurationMs, t),
    }));
  }
  if (Number.isInteger(source.reconnectAttempt) && source.reconnectAttempt > 0) {
    bits.push(t('presenceReconnectAttempt', { count: source.reconnectAttempt }));
  }
  return bits;
}

function isPresenceEventLine(line) {
  if (line === null || typeof line !== 'object') return false;
  if (line.direction === 'tx') return false;
  const kind = typeof line.kind === 'string' ? line.kind : '';
  // The Host writes presence/offline workflow events with source 'agent';
  // they still belong to the device transcript, not to the AI output.
  if (kind === 'presence' || kind === 'offline' || kind === 'workflow') return true;
  if (typeof line.event === 'string' && line.event !== '') return true;
  if (kind !== 'event') return false;
  const source = normalizeSource(line.source);
  return source !== 'agent' && source !== 'flash' && source !== 'human';
}

function presenceEventInfo(t, line) {
  if (!isPresenceEventLine(line)) return null;
  const code = typeof line.event === 'string' ? line.event : '';
  const normalized = code.toLowerCase();
  const kind = typeof line.kind === 'string' ? line.kind : '';
  const raw = typeof line.text === 'string' ? line.text : '';
  let from = typeof line.fromPath === 'string' ? line.fromPath : '';
  let to = typeof line.toPath === 'string' ? line.toPath : '';
  if (from === '' && to === '') {
    const parsed = /(?:路径|path)[^0-9A-Za-z]*([^\s→]+)\s*→\s*([^\s]+)/i.exec(raw);
    if (parsed !== null) {
      from = parsed[1];
      to = parsed[2];
    }
  }
  const restoredRaw = /重新上线|已恢复|恢复连接|restored|reconnected|device (?:is )?online|reappear/i.test(raw);
  const offlineRaw = /设备离线|等待重新出现|offline|waiting for .*device/i.test(raw);
  if (/ambiguous/.test(normalized)
    || /歧义|多个串口匹配|多个设备匹配|multiple devices? match/i.test(raw)) {
    return { tag: t('stateAmbiguous'), text: t('presenceAmbiguousHint'), event: 'ambiguous' };
  }
  if (kind === 'offline') {
    return {
      tag: t('presenceOfflineExpected'),
      text: t('deviceOfflineEvent'),
      event: 'offline',
    };
  }
  if (/offline|lost|absent|sleep/.test(normalized) || offlineRaw) {
    return {
      tag: t('presenceOfflineExpected'),
      text: raw === '' || offlineRaw ? t('deviceOfflineEvent') : raw,
      event: code || 'offline',
    };
  }
  if (kind === 'presence' || restoredRaw || /restor|reconnect|online|ready|wake/.test(normalized)) {
    const text = from !== '' && to !== '' && from !== to
      ? t('presenceRestoredPath', { from, to })
      : (raw !== '' ? raw : t('presenceRestoredPlain'));
    return { tag: t('stateRestored'), text, event: code || 'restored' };
  }
  if (kind === 'workflow') {
    return { tag: null, text: raw, event: code || kind };
  }
  if (/waiting/.test(normalized)) {
    return { tag: t('stateWaitingDevice'), text: raw, event: code || 'waiting' };
  }
  if (/ambiguous/.test(normalized)) {
    return { tag: t('stateAmbiguous'), text: raw, event: code || 'ambiguous' };
  }
  return { tag: null, text: raw, event: code };
}

function presenceEventClass(event) {
  if (/restor|reconnect|online|ready|wake/.test(event)) return 'dsl-tag dsl-tag-green';
  if (/ambiguous/.test(event)) return 'dsl-tag dsl-tag-red';
  return 'dsl-tag dsl-tag-orange';
}

function renderPresenceEventLine(t, session, line, index, display = {}) {
  const info = presenceEventInfo(t, line);
  if (info === null) return null;
  const lineKey = Number.isInteger(line.id) ? line.id : index;
  const pieces = [];
  if (info.tag !== null) {
    pieces.push(h('span', { className: presenceEventClass(info.event), key: 'event-tag' }, info.tag));
  }
  if (info.text !== '') pieces.push(info.text);
  const cells = [];
  if (display.showTime === true) cells.push(h('span', { className: 'dsl-log-time' }, formatHostTime(line.hostTime, t('timeUnavailable'))));
  if (display.showDirection === true) cells.push(h('span', { className: 'dsl-log-dir dsl-sys' }, 'SYS'));
  if (display.showLevel === true) cells.push(h('span', { className: 'dsl-log-level' }, '\u00b7'));
  cells.push(h('span', { className: 'dsl-log-msg', 'data-dsl-msg': 'true' }, pieces));
  return h('div', {
    className: 'dsl-log-row dsl-log-event',
    key: lineKey,
    'data-dsl-line': lineKey,
    'data-dsl-index': index,
    'data-dsl-direction': 'sys',
    'data-dsl-source': 'device',
    'data-dsl-event': info.event,
    title: line.text,
    style: display.rowStyle,
    onClick: () => {},
  }, ...cells);
}

export function downloadLogText(text, filename) {
  if (typeof document === 'undefined'
    || typeof Blob === 'undefined'
    || typeof URL === 'undefined'
    || typeof URL.createObjectURL !== 'function'
    || typeof document.createElement !== 'function') return false;
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.click();
  if (typeof URL.revokeObjectURL === 'function') {
    if (typeof setTimeout === 'function') setTimeout(() => URL.revokeObjectURL(url), 0);
    else URL.revokeObjectURL(url);
  }
  return true;
}

export function copyLogText(text) {
  if (typeof navigator === 'undefined'
    || !navigator.clipboard
    || typeof navigator.clipboard.writeText !== 'function') return false;
  try {
    const result = navigator.clipboard.writeText(String(text ?? ''));
    if (result && typeof result.catch === 'function') result.catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export function shortcutTargetIsEditable(target) {
  if (target === null || typeof target !== 'object') return false;
  const tagName = typeof target.tagName === 'string' ? target.tagName.toLowerCase() : '';
  if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') return true;
  if (target.isContentEditable === true) return true;
  return typeof target.getAttribute === 'function' && target.getAttribute('contenteditable') === 'true';
}

/**
 * True when a key event originates from the xterm host or the terminal's
 * own search/copy controls. Panel-wide shortcuts must not steal those keys
 * from the terminal: Ctrl+S/F/K/C etc. have terminal meanings.
 */
export function eventTargetIsTerminal(target) {
  if (target === null || typeof target !== 'object' || typeof target.closest !== 'function') return false;
  try {
    return target.closest('[data-dsl-terminal-host]') !== null
      || target.closest('[data-dsl-terminal-controls]') !== null;
  } catch {
    return false;
  }
}

export function sendErrorLabel(t, session) {
  const value = session.sendError ?? '';
  if (value === '') return '';
  if (value === 'device/offline') return t('presenceOfflineBlocked');
  if (value === 'device/ambiguous') return t('presenceAmbiguousBlocked');
  if (value === 'serialLog/invalid-hex') return t('invalidHex');
  if (value === 'serialLog/non-ascii') return t('nonAsciiPayload');
  if (value === 'serialLog/empty-payload') return t('emptyPayload');
  if (value === 'serialLog/write-unavailable') return t('sessionWriteUnavailable');
  if (value === 'serialLog/write-failed' || value === 'serialLog/invalid-encoding'
    || value === 'serialLog/write-cancelled') {
    return t('sessionWriteFailed');
  }
  if (value.startsWith('serialLog/')) return t('sessionWriteFailed');
  return value;
}

export function copyStatusLabel(t, session) {
  if (session.copyStatus === 'copied') return t('copySucceeded');
  if (session.copyStatus === 'ai-copied') return t('copyAiSummaryCopied');
  if (session.copyStatus === 'saved') return t('savedSession');
  if (session.copyStatus === 'failed') return t('copyFailed');
  return '';
}

export function connectionErrorInfo(t, code) {
  const info = CONNECTION_ERROR_INFO[code] ?? DEFAULT_CONNECTION_ERROR;
  return {
    title: t(info.title),
    body: t(info.body),
    action: info.action,
  };
}

function renderHighlightedText(text, search, keyPrefix = 'h') {
  return splitSearchText(text, search).map((part, index) => (part.hit
    ? h('mark', { className: 'dsl-hit', key: `${keyPrefix}-hit-${index}` }, part.text)
    : part.text));
}

export function renderAnsiText(text, search, keyPrefix = 'ansi') {
  const segments = parseAnsiSegments(text);
  if (segments.length === 0) return [text];
  // The common case (plain output, one uncoloured run) needs no wrapper
  // element: one span of props per row is what a 200-row repaint cannot afford.
  if (segments.length === 1 && segments[0].color === null) {
    return renderHighlightedText(segments[0].text, search, `${keyPrefix}-0`);
  }
  return segments.map((segment, index) => {
    const content = renderHighlightedText(segment.text, search, `${keyPrefix}-${index}`);
    if (segment.color === null) return h('span', { key: `${keyPrefix}-${index}` }, content);
    return h('span', { className: `dsl-ansi-${segment.color}`, key: `${keyPrefix}-${index}` }, content);
  });
}

export function formatHexBytes(text) {
  const bytes = typeof TextEncoder === 'function' ? new TextEncoder().encode(String(text ?? '')) : null;
  if (bytes === null) return String(text ?? '');
  const limit = Math.min(bytes.length, 2048);
  let out = '';
  for (let index = 0; index < limit; index += 1) {
    out += bytes[index].toString(16).padStart(2, '0');
    if (index !== limit - 1) out += ' ';
  }
  return bytes.length > limit ? `${out} …` : out;
}

/**
 * The column layout is a session-level fact, not a row-level one. It used to be
 * rebuilt per row (with a `getSettings()` call and a fresh style object each
 * time), which is 200 redundant rebuilds per repaint of a 200-row viewport.
 */
function logDisplayState(logModel) {
  const display = typeof logModel.getSettings === 'function' ? logModel.getSettings() : {};
  const showTime = display.showTimestamps === true;
  // Direction is carried by colour (RX green, TX by source), so the RX/TX text
  // column is gone.
  const showDirection = false;
  const showLevel = display.showLevel === true;
  const columns = [
    showTime ? '96px' : null,
    showDirection ? '42px' : null,
    showLevel ? '42px' : null,
    'minmax(0, 1fr)',
  ].filter(Boolean).join(' ');
  return { showTime, showDirection, showLevel, rowStyle: { gridTemplateColumns: columns } };
}

function renderLogLine(t, logModel, session, line, index, display) {
  if (isPresenceEventLine(line)) {
    return renderPresenceEventLine(t, session, line, index, display);
  }
  const { showTime, showDirection, showLevel } = display;
  const rawText = typeof line.text === 'string' ? line.text : String(line.text ?? '');
  // Every character stays in the DOM, so the clipboard path can rebuild any range
  // from the model (see lib/log-copy). 视口把每一行钉成固定高度（27px），所以
  // 不折行：视口里的行一律 nowrap + 省略号——「截断」必须看得见（review N7），
  // 以前只有 >320 字符的行才加省略号，窄屏短行是静默截断。
  // hex 视图走另一条路：字节按行内横向滚动读完，行高仍是一行。
  const clip = session.hexView !== true;
  const displayText = rawText;
  const parsed = session.rawMode ? null : parseEspLogLine(displayText);
  const isTx = line.direction === 'tx' || line.kind === 'tx';
  const source = normalizeSource(line.source) || (isTx ? 'human' : null);
  const direction = isTx ? 'tx' : (source === 'agent' || source === 'flash' ? 'sys' : 'rx');
  const level = parsed !== null && parsed.parsed
    ? parsed.level
    : (source === 'agent' || source === 'flash' ? 'V' : (source === 'human' ? 'W' : ''));
  const selected = session.selectedLineIds.includes(line.id);
  let classes = 'dsl-log-row';
  if (selected) classes += ' dsl-selected';
  if (source === 'agent') classes += ' dsl-source-agent';
  if (source === 'flash') classes += ' dsl-source-flash';
  if (source === 'human') classes += ' dsl-source-human dsl-log-line-human';
  const pieces = [];
  if (source === 'flash') pieces.push(h('span', { className: 'dsl-tag dsl-tag-flash', key: 'source' }, t('flashSource')));
  if (session.hexView === true) {
    pieces.push(h('span', { className: 'dsl-log-hex', key: 'hex' }, formatHexBytes(displayText)));
  } else if (parsed !== null && parsed.parsed) {
    pieces.push(h('span', { className: 'dsl-tag', key: 'time-tag' }, `(${parsed.deviceTime})`));
    pieces.push(h('span', { className: 'dsl-log-tag-name', key: 'tag-name' },
      ...renderHighlightedText(`${parsed.tag}: `, session.search, 'tag')));
    pieces.push(...renderAnsiText(parsed.message, session.search, 'msg'));
  } else {
    pieces.push(...renderAnsiText(displayText, session.search, session.rawMode ? 'raw' : 'text'));
  }
  const lineKey = Number.isInteger(line.id) ? line.id : index;
  const cells = [];
  if (showTime) cells.push(h('span', { className: 'dsl-log-time' }, formatHostTime(line.hostTime, t('timeUnavailable'))));
  if (showDirection) cells.push(h('span', { className: `dsl-log-dir dsl-${direction}` }, direction.toUpperCase()));
  if (showLevel) cells.push(h('span', { className: `dsl-log-level${level ? ` dsl-lv-${level.toLowerCase()}` : ''}` }, level || '\u00b7'));
  cells.push(h('span', {
    className: clip ? 'dsl-log-msg dsl-log-clip' : 'dsl-log-msg',
    // 复制映射要用「消息单元格」内的字符偏移来切模型文本（DOM 行还有时间/级别
    // 两列，模型文本没有），所以给它一个稳定的锚点。
    'data-dsl-msg': 'true',
    // hex 视图里单元格是字节展开（`41 42 …`），与模型字符没有一一对应：标出来，
    // 让复制按整行处理，别拿字节偏移去切模型文本。
    'data-dsl-hex': session.hexView === true ? 'true' : undefined,
  }, pieces));
  return h('div', {
    className: classes,
    key: lineKey,
    'data-dsl-line': lineKey,
    // 选区端点 → 缓冲里的绝对行号：行 id 是模型的，行号才是行区间的一端。
    'data-dsl-index': index,
    'data-dsl-direction': direction,
    'data-dsl-source': source ?? 'device',
    style: display.rowStyle,
    onClick: () => {
      const selection = typeof window !== 'undefined' && typeof window.getSelection === 'function'
        ? window.getSelection()
        : null;
      if (selection !== null && typeof selection.toString === 'function' && selection.toString().trim() !== '') return;
      logModel.toggleLine(line, session.id);
    },
  }, ...cells);
}

export function renderLogViewport({ t, logModel, session, emptyNode, children, logRefs }) {
  const visible = Array.isArray(session.visibleLines) ? session.visibleLines : [];
  const lineCount = visible.length;
  const display = logDisplayState(logModel);
  // 窗口只有一个真相：真实滚动位置。`logFollowing` 只表示「新行到达时面板会不会
  // 把滚动条钉到底部」——面板与这里读的是同一个派生值，不会出现「按跟随画、却
  // 没人贴尾」的整屏空白（review B1）。
  const following = session.logFollowing === undefined
    ? session.logFollow !== false && session.autoScroll !== false
    : session.logFollowing === true;
  // 每帧只画「可视区 + overscan」，上下用占位块撑出整条缓冲的高度：重绘成本
  // 因此是屏幕能看见几行，而不是缓冲里有多少行（XCOM/PuTTY 的做法）。
  const viewport = computeLogViewport({
    lineCount,
    viewportHeight: session.logViewportHeight,
    scrollTop: session.logScrollTop,
    rowHeight: session.logRowHeight,
    following,
  });
  const painted = visible.slice(viewport.start, viewport.end);
  const selectionText = (container) => {
    const selection = typeof window !== 'undefined' && typeof window.getSelection === 'function'
      ? window.getSelection()
      : null;
    return logSelectionText(selection, container, visible);
  };
  const handleMouseUp = (event) => {
    // 拖选结束时自动复制：以前写 `selection.toString()`（只有画出来的几十行），
    // 现在同一套映射回模型全文，和 onCopy 一条路径。
    const container = event !== null && typeof event === 'object' ? event.currentTarget : null;
    const text = selectionText(container);
    if (text === null || text.trim() === '') return;
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
    if (clipboard === null || typeof clipboard.writeText !== 'function') return;
    void clipboard.writeText(text)
      .then(() => logModel.setCopyStatus('copied', session.id))
      .catch(() => logModel.setCopyStatus('failed', session.id));
  };
  const handleCopy = (event) => {
    const container = event !== null && typeof event === 'object' ? event.currentTarget : null;
    const text = selectionText(container);
    // 空文本绝不接管：宁可不处理，也不许用空串把用户原有剪贴板冲掉。
    if (text === null || text === '') return;
    if (event !== null && typeof event === 'object'
      && event.clipboardData !== null && event.clipboardData !== undefined
      && typeof event.clipboardData.setData === 'function') {
      event.preventDefault();
      event.clipboardData.setData('text/plain', text);
      return;
    }
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
    if (clipboard === null || clipboard === undefined || typeof clipboard.writeText !== 'function') return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    void clipboard.writeText(text)
      .then(() => logModel.setCopyStatus('copied', session.id))
      .catch(() => logModel.setCopyStatus('failed', session.id));
  };
  const handleContextMenu = (event) => {
    if (event !== null && typeof event.preventDefault === 'function') event.preventDefault();
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
    if (clipboard === null || typeof clipboard.readText !== 'function') return;
    void clipboard.readText()
      .then((text) => {
        if (typeof text === 'string' && text !== '') {
          logModel.updateSendDraft(session.id, { text });
        }
      })
      .catch(() => {});
  };
  const attachLog = element => {
    if (!(logRefs instanceof Map)) return;
    if (element) logRefs.set(session.id, element);
    else logRefs.delete(session.id);
  };
  return h('div', { className: 'dsl-log-frame' },
    lineCount === 0 ? null : (viewport.hiddenAbove > 0 ? renderHiddenAbove(t, viewport.hiddenAbove) : null),
    h('div', {
      // `dsl-log-virtual` 是固定行高的开关：CSS 只在这个类下把行钉成 27px，
      // 历史记录浏览器（`dsl-history-log`）照旧按内容换行。
      className: 'dsl-log dsl-log-virtual',
      role: 'log',
      'aria-label': `${session.path} ${t('logHeading')}`,
      'data-dsl-log-session': session.id,
      ref: attachLog,
      onMouseUp: handleMouseUp,
      onCopy: handleCopy,
      onContextMenu: handleContextMenu,
      onScroll: event => {
        const element = event !== null && typeof event === 'object' ? event.currentTarget : null;
        if (element === null || typeof element !== 'object') return;
        const top = Number.isFinite(element.scrollTop) ? Math.max(0, Math.round(element.scrollTop)) : 0;
        const height = Number.isFinite(element.clientHeight) ? Math.max(0, Math.round(element.clientHeight)) : 0;
        const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
        const followingNow = !(distance > 24);
        if (element.dataset !== undefined) element.dataset.dslFollow = followingNow ? 'true' : 'false';
        // 视口渲染要知道「现在滚到第几行」才画得动：行高是常数，滚顶 ÷ 行高就是
        // 屏幕首行（行高按真实 DOM 复核，CSS 被改大也不会错行）。
        logModel.setLogViewport(session.id, {
          scrollTop: top,
          height,
          rowHeight: measureRowHeight(element),
          following: followingNow,
        });
      },
    },
      lineCount === 0
        ? emptyNode
        : [
          viewport.padTop > 0 ? renderSpacer(viewport.padTop, 'pad-top') : null,
          // 行号用绝对下标：滚动时窗口平移，占位的 key 不能跟着平移，否则整块
          // 行都会被当成新节点重建（增量追加就白做了）。
          ...painted.map((line, index) => renderLogLine(t, logModel, session, line, viewport.start + index, display)),
          viewport.padBottom > 0 ? renderSpacer(viewport.padBottom, 'pad-bottom') : null,
        ],
      children,
    ),
    lineCount === 0 ? null : (viewport.hiddenBelow > 0 ? renderHiddenBelow(t, logModel, session, viewport.hiddenBelow, logRefs) : null),
  );
}

export const SSH_TERMINAL_CSS = `
.dsl-ssh-terminal {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  position: relative;
  background: var(--dsw-alias-bg-layer-1);
}
.dsl-ssh-terminal[data-dsl-terminal-input-owner="human"]::before {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  width: 3px;
  z-index: 3;
  background: #f59e0b;
  pointer-events: none;
}
.dsl-ssh-terminal-controls {
  display: flex;
  flex: none;
  flex-direction: column;
  min-width: 0;
}
.dsl-ssh-terminal-blocked {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 3px 8px;
  border-bottom: var(--dsl-hairline) solid color-mix(in srgb, var(--dsl-danger) 28%, transparent);
  background: var(--dsl-danger-soft);
  color: var(--dsl-danger);
  font-size: 12px;
}
.dsl-ssh-terminal-blocked b { flex: none; font-weight: 500; }
.dsl-ssh-terminal-blocked span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsl-ssh-terminal-bar {
  display: flex;
  align-items: center;
  gap: 3px;
  flex: none;
  min-width: 0;
  min-height: 30px;
  height: 30px;
  padding: 0 6px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  overflow: hidden;
}
.dsl-ssh-terminal-bar .dsl-icon-btn {
  width: 26px;
  height: 26px;
  color: var(--dsw-alias-label-secondary);
}
.dsl-ssh-terminal-bar .dsl-icon-btn:hover {
  background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2));
  color: var(--dsw-alias-label-primary);
}
.dsl-ssh-terminal-bar .dsl-icon-btn[aria-pressed="true"] {
  background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2));
  color: var(--dsw-alias-state-business-primary);
}
.dsl-ssh-terminal-bar .dsl-spacer { flex: 1; min-width: 0; }
.dsl-ssh-terminal-bar-status {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
}
.dsl-ssh-terminal-input-status {
  flex: none;
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--dsw-alias-state-business-primary);
}
.dsl-ssh-terminal-input-status[data-dsl-terminal-input-owner="human"] {
  color: var(--dsw-alias-state-warning-primary, var(--dsw-alias-label-secondary));
}
.dsl-ssh-terminal-events {
  display: flex;
  flex: 0 0 auto;
  gap: 4px;
  min-width: 0;
  min-height: 24px;
  padding: 3px 6px;
  overflow-x: auto;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  scrollbar-width: thin;
}
.dsl-ssh-terminal-events-latest {
  animation: dsl-ssh-terminal-event-dismiss 4s ease forwards;
}
@keyframes dsl-ssh-terminal-event-dismiss {
  0%, 82% { max-height: 32px; opacity: 1; }
  100% { max-height: 0; min-height: 0; opacity: 0; padding-top: 0; padding-bottom: 0; border-bottom-width: 0; overflow: hidden; }
}
.dsl-ssh-terminal-event {
  display: inline-flex;
  flex: none;
  gap: 4px;
  align-items: baseline;
  max-width: 320px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsl-ssh-terminal-event b {
  flex: none;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: .02em;
  text-transform: uppercase;
}
.dsl-ssh-terminal-event-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}
.dsl-ssh-terminal-event-agent {
  background: var(--dsl-ai-soft);
  color: var(--dsl-ai-ink);
}
.dsl-ssh-terminal-event-human {
  background: var(--dsl-warn-soft);
  color: var(--dsl-warn);
}
.dsl-ssh-terminal-bar .dsl-origin-badge {
  flex: none;
  margin-left: 4px;
}
.dsl-ssh-terminal-legend {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex: none;
  margin-left: 4px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10px;
  white-space: nowrap;
}
.dsl-ssh-terminal-legend-swatch {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 2px;
  background: #ede9fe;
  border: 1px solid #5b21b6;
}
.dsl-ssh-terminal-legend-human .dsl-ssh-terminal-legend-swatch {
  background: #f59e0b;
  border-color: #d97706;
}
.dsl-ssh-terminal-search {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
  min-width: 0;
  padding: 4px 6px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.dsl-ssh-terminal-search .dsl-search {
  flex: 1 1 auto;
  min-width: 0;
  max-width: none;
}
.dsl-ssh-terminal-search .dsl-search input {
  height: 26px;
  padding: 0 8px 0 26px;
  border-color: var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-label-primary);
}
.dsl-ssh-terminal-search .dsl-search svg {
  top: 6px;
  left: 7px;
  width: 13px;
  height: 13px;
}
.dsl-ssh-terminal-search .dsl-icon-btn { width: 24px; height: 24px; }
.dsl-ssh-terminal-search .dsl-icon-btn:disabled { opacity: .4; cursor: default; }
.dsl-ssh-terminal-bar .dsl-icon-btn:focus-visible,
.dsl-ssh-terminal-search .dsl-icon-btn:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 1px;
}
.dsl-ssh-terminal-search-count {
  flex: none;
  max-width: 72px;
  overflow: hidden;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsl-ssh-terminal-host {
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  padding: 0;
  overflow: hidden;
  background: var(--dsw-alias-bg-layer-1);
}
body[data-ds-dark-theme] .dsl-ssh-terminal,
body[data-ds-dark-theme] .dsl-ssh-terminal-host {
  background: #0f1115 !important;
}
.dsl-ssh-terminal-host .xterm {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 4px 6px 2px;
}
.dsl-ssh-terminal-host .xterm-viewport {
  background-color: transparent !important;
  scrollbar-width: thin;
}
.dsl-ssh-terminal-host .xterm-viewport::-webkit-scrollbar { width: 8px; height: 8px; }
.dsl-ssh-terminal-host .xterm-viewport::-webkit-scrollbar-track { background: transparent; }
.dsl-ssh-ai-input {
  border-radius: 2px;
}
.dsl-ssh-terminal-banner {
  display: flex;
  gap: 6px;
  align-items: baseline;
  padding: 8px 10px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dsl-ssh-terminal-banner code {
  font-size: 11px;
  opacity: 0.8;
}
.dsl-ssh-raw-input {
  margin: 8px;
  padding: 7px 9px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-label-primary);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
}
.dsl-ssh-raw-input:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 1px;
}
@container dsl-pane (max-width: 340px) {
  .dsl-ssh-terminal-bar { gap: 1px; padding: 0 3px; }
  .dsl-ssh-terminal-bar .dsl-icon-btn { width: 24px; height: 24px; }
  .dsl-ssh-terminal-search { padding: 3px 4px; }
  .dsl-ssh-terminal-search-count { max-width: 54px; }
}
`;

/**
 * Translate one DOM keyboard event to the bytes a terminal would send.
 * Used only by the raw-key fallback when xterm.js cannot load; the normal
 * xterm path forwards `terminal.onData` unchanged and never inspects keys.
 */

// Tag class for a session state, used by the card chrome.

export function tagKeyForState(state) {
  switch (state) {
    case 'connected':
      return 'stateConnected';
    case 'connecting':
      return 'stateConnecting';
    case 'reconnecting':
      return 'stateReconnecting';
    case 'waiting-device':
      return 'stateWaitingDevice';
    case 'ambiguous':
      return 'stateAmbiguous';
    case 'flashing':
      return 'stateFlashing';
    case 'resuming':
      return 'stateResuming';
    case 'disconnecting':
      return 'stateDisconnecting';
    case 'disconnected':
      return 'stateDisconnected';
    case 'error':
      return 'stateError';
    default:
      return 'stateIdle';
  }
}

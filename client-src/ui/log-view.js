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
import { formatHostTime, hostTimeDate, normalizeSource, parseAnsiSegments } from '../lib/model-helpers.js';

/**
 * A line longer than this is painted with the CSS clip (one row, ellipsis)
 * instead of wrapping over several rows.
 *
 * The DOM still carries every character: a drag selection or Ctrl+A copies what
 * the nodes hold, so this has to stay a visual clip. Cutting the string here
 * truncated the clipboard too (review B1). 320 is about a row and a half on a
 * 1fr log column (≈200 chars at 12px mono) — enough to tell two long lines
 * apart; the field `T: AAAA…` lines were 1000+ characters.
 */
const CLIP_LINE_CHARS = 320;

/**
 * Rows painted per repaint.
 *
 * The model keeps MAX_LOG_LINES (2000) lines, and a repaint used to paint all of
 * them: the field flood (900 lines/s of 1000-char lines) measured 70–85 ms
 * average and 166–246 ms worst per repaint on the DSH renderer's shared thread,
 * which is why the chat UI stalled too (reproducible numbers: the self-test
 * record, §2.1). Painting the newest 200 holds a repaint at 1.4–1.6 ms; older
 * rows are deferred, never dropped.
 *
 * 200 is ~7 pane-heights, so a reader can still scroll back through what is on
 * screen; anything older is a click away.
 */
const MAX_RENDER_LINES = 200;

/**
 * The slice of `visibleLines` one repaint paints, and what it hides above and
 * below.
 *
 * Follow mode paints the newest rows. Once the human scrolls away from the
 * bottom the window is anchored to the row they were reading: new lines only
 * grow `hiddenBelow`, so the text under their eyes never moves (review B2).
 */
function lineRenderWindow(session) {
  const visible = Array.isArray(session.visibleLines) ? session.visibleLines : [];
  if (session.renderAllLines === true || visible.length <= MAX_RENDER_LINES) {
    return { lines: visible, hiddenAbove: 0, hiddenBelow: 0 };
  }
  let start = visible.length - MAX_RENDER_LINES;
  if (session.logFollow === false && Number.isInteger(session.logAnchorId)) {
    const anchor = visible.findIndex(line => line.id === session.logAnchorId);
    if (anchor >= 0) start = Math.min(anchor, visible.length - MAX_RENDER_LINES);
  }
  return {
    lines: visible.slice(start, start + MAX_RENDER_LINES),
    hiddenAbove: start,
    hiddenBelow: visible.length - start - MAX_RENDER_LINES,
  };
}

/**
 * The fold rows. They are the only way to reach the rows this repaint defers,
 * so the one above sticks to the top of the viewport: with the paint following
 * the tail it would otherwise sit several screens above the reader (review S5).
 */
function renderFoldedAbove(t, logModel, session, hiddenAbove) {
  return h('button', {
    type: 'button',
    className: 'dsl-log-row dsl-log-folded dsl-log-folded-top',
    'data-dsl-folded-lines': hiddenAbove,
    'data-dsl-action': 'expand-lines',
    onClick: () => logModel.setRenderAllLines(true, session.id),
  }, t('logFoldedEarlier', { hidden: hiddenAbove }));
}

function renderExpandedRow(t, logModel, session) {
  const shown = Array.isArray(session.visibleLines) ? session.visibleLines.length : 0;
  return h('button', {
    type: 'button',
    className: 'dsl-log-row dsl-log-folded dsl-log-folded-top',
    'data-dsl-action': 'fold-lines',
    onClick: () => logModel.setRenderAllLines(false, session.id),
  }, t('logFoldedAll', { shown }));
}

function renderFoldedBelow(t, logModel, session, hiddenBelow, logRefs) {
  return h('button', {
    type: 'button',
    className: 'dsl-log-row dsl-log-folded',
    'data-dsl-follow-lines': hiddenBelow,
    'data-dsl-action': 'follow-tail',
    onClick: () => {
      logModel.setLogFollow(true, session.id);
      // The paint is about to move to the tail, so the scrollbar has to follow
      // it; the panel's auto-scroll effect obeys this flag on the next paint.
      const element = logRefs instanceof Map ? logRefs.get(session.id) : null;
      if (element !== null && element !== undefined && element.dataset !== undefined) {
        element.dataset.dslFollow = 'true';
      }
    },
  }, t('logFoldedBelow', { hidden: hiddenBelow }));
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
  cells.push(h('span', { className: 'dsl-log-msg' }, pieces));
  return h('div', {
    className: 'dsl-log-row dsl-log-event',
    key: lineKey,
    'data-dsl-line': lineKey,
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
  // Every character stays in the DOM; long lines are clipped by CSS only, so a
  // drag selection or Ctrl+A still copies the whole line (review B1). Hex view
  // is for reading raw bytes, so it keeps wrapping instead of clipping (S2).
  const clip = (line.truncated === true || rawText.length > CLIP_LINE_CHARS) && session.hexView !== true;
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
  cells.push(h('span', { className: clip ? 'dsl-log-msg dsl-log-clip' : 'dsl-log-msg' }, pieces));
  return h('div', {
    className: classes,
    key: lineKey,
    'data-dsl-line': lineKey,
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
  const lineCount = session.visibleLines.length;
  const painted = lineRenderWindow(session);
  const display = logDisplayState(logModel);
  const handleMouseUp = () => {
    const selection = typeof window !== 'undefined' && typeof window.getSelection === 'function'
      ? window.getSelection()
      : null;
    const text = selection !== null && typeof selection.toString === 'function' ? selection.toString() : '';
    if (text.trim() === '') return;
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
    if (clipboard === null || typeof clipboard.writeText !== 'function') return;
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
  return h('div', {
    className: 'dsl-log',
    role: 'log',
    'aria-label': `${session.path} ${t('logHeading')}`,
    'data-dsl-log-session': session.id,
    ref: attachLog,
    onMouseUp: handleMouseUp,
    onContextMenu: handleContextMenu,
    onScroll: event => {
      const element = event !== null && typeof event === 'object' ? event.currentTarget : null;
      if (element === null || typeof element !== 'object') return;
      const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
      const following = distance <= 24;
      element.dataset.dslFollow = following ? 'true' : 'false';
      // Leaving the bottom freezes the painted window on the row being read;
      // new lines then only grow the "below" count until the reader returns.
      logModel.setLogFollow(following, session.id, following ? null : painted.lines[0]?.id ?? null);
    },
  },
    lineCount === 0
      ? emptyNode
      : [
        session.renderAllLines === true && lineCount > MAX_RENDER_LINES
          ? renderExpandedRow(t, logModel, session)
          : null,
        painted.hiddenAbove > 0 ? renderFoldedAbove(t, logModel, session, painted.hiddenAbove) : null,
        ...painted.lines.map((line, index) => renderLogLine(t, logModel, session, line, index, display)),
        painted.hiddenBelow > 0 ? renderFoldedBelow(t, logModel, session, painted.hiddenBelow, logRefs) : null,
      ],
    children,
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

import { splitFilterTerms, textValue } from './values.js';
import { normalizeError } from './errors.js';
import { SESSION_STATE_SET } from './model-constants.js';

export const PRESENCE_POLICIES = Object.freeze(['strict', 'intermittent']);

export const PRESENCE_STATES = Object.freeze(['waiting-device', 'ambiguous']);
export const PRESENCE_STATE_SET = new Set(PRESENCE_STATES);

export const ABSENCE_TIMEOUT_CHOICES_MS = Object.freeze([0, 300000, 1800000]);
export const PRESENCE_RESTORED_BADGE_MS = 120000;



export const DEFAULT_CHARSET = 'UTF-8';

/**
 * Absolute expiry in ms for an approval deadline that may arrive as a number,
 * a Date, or an ISO/numeric string. Unusable values normalize to null.
 */
export function approvalExpiryMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && typeof value.getTime === 'function') {
    const time = value.getTime();
    return Number.isFinite(time) ? time : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

export function normalizeSessionState(value) {
  if (typeof value !== 'string') return null;
  const state = value.trim();
  if (state === 'open' || state === 'ready') return 'connected';
  if (state === 'closed') return 'disconnected';
  if (state === 'failed') return 'error';
  return SESSION_STATE_SET.has(state) ? state : null;
}

export function normalizePresencePolicy(value) {
  if (value === 'intermittent') return 'intermittent';
  if (value === 'strict') return 'strict';
  return null;
}

export function presenceTimestamp(value) {
  const date = hostTimeDate(value);
  return date === null ? null : date.getTime();
}

export function presenceAttempt(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.floor(number);
}

export function isPresenceState(state) {
  return PRESENCE_STATE_SET.has(state);
}

export function isWriteBlockedState(state) {
  return isPresenceState(state) || state === 'reconnecting';
}

export function normalizeOrigin(value) {
  return value === 'ai' ? 'ai' : (value === 'human' ? 'human' : 'unknown');
}

/**
 * Normalize the Host terminal input ownership snapshot for the human
 * status bar. `owner` is `human` / `agent` / null; `waiting` lists queued
 * agent operations. Unknown fields are dropped so a newer Host cannot
 * leak arbitrary data into the UI model.
 */
export function normalizeTerminalInputState(value) {
  if (value === null || typeof value !== 'object') return null;
  const owner = value.owner === 'human' || value.owner === 'agent' ? value.owner : null;
  const rawActive = value.active !== null && typeof value.active === 'object' ? value.active : null;
  const active = rawActive !== null && (rawActive.actor === 'human' || rawActive.actor === 'agent')
    ? Object.freeze({
      actor: rawActive.actor,
      operation: textValue(rawActive.operation),
      kind: textValue(rawActive.kind),
      label: textValue(rawActive.label),
      since: Number.isFinite(rawActive.since) ? rawActive.since : null,
    })
    : null;
  const waiting = Array.isArray(value.waiting)
    ? value.waiting
      .filter(item => item !== null && typeof item === 'object')
      .slice(0, 100)
      .map(item => Object.freeze({
        actor: 'agent',
        operation: textValue(item.operation),
        kind: textValue(item.kind),
        label: textValue(item.label),
        since: Number.isFinite(item.since) ? item.since : null,
      }))
    : [];
  return Object.freeze({
    owner,
    humanActive: value.humanActive === true,
    active,
    waiting,
    queueLength: Number.isInteger(value.queueLength) && value.queueLength >= 0
      ? value.queueLength
      : waiting.length,
  });
}

/**
 * Normalize one input-attribution event. Human text is absent by design;
 * agent commands carry the Host-redacted audit text.
 */
export function normalizeTerminalInputEvent(value) {
  if (value === null || typeof value !== 'object') return null;
  const actor = value.actor === 'agent' ? 'agent' : (value.actor === 'human' ? 'human' : null);
  if (actor === null) return null;
  const event = {
    actor,
    kind: textValue(value.kind) || 'input',
    bytes: Number.isInteger(value.bytes) && value.bytes >= 0 ? value.bytes : 0,
    text: textValue(value.text).slice(0, 240),
    at: Number.isFinite(value.at) ? value.at : null,
  };
  if (typeof value.inputText === 'string' && value.inputText.length > 0) {
    event.inputText = textValue(value.inputText).slice(0, 240);
  }
  if (Array.isArray(value.keys)) {
    const keys = value.keys.filter(key => typeof key === 'string').slice(0, 32);
    if (keys.length > 0) event.keys = Object.freeze(keys);
  }
  return Object.freeze(event);
}

export const TERMINAL_SESSION_STATS_FIELDS = Object.freeze([
  'totalBytes',
  'totalChunks',
  'totalLines',
  'currentBufferLines',
  'currentBufferBytes',
  'droppedLines',
  'replayBytes',
  'replayChunks',
  'replayMaxBytes',
  'replayMaxChunks',
  'droppedReplayBytes',
  'droppedReplayChunks',
  'droppedLiveBytes',
  'droppedLiveFrames',
]);
export const TERMINAL_CONNECTION_STATS_FIELDS = Object.freeze([
  'bufferedAmount',
  'droppedOutputFrames',
  'droppedOutputBytes',
  'sentOutputFrames',
  'sentOutputBytes',
]);

/**
 * Normalize bounded-buffer/backpressure counters for the terminal model.
 * `connectionValue` is used for the per-WebSocket counters carried in a
 * `stats` control frame; session counters stay under the same flat object
 * so the UI has one stable read model.
 */
export function normalizeTerminalStats(value, connectionValue) {
  const source = value !== null && typeof value === 'object' ? value : null;
  const connection = connectionValue !== null && typeof connectionValue === 'object'
    ? connectionValue
    : source?.connection !== null && typeof source?.connection === 'object'
      ? source.connection
      : source;
  if (source === null && connection === null) return null;
  const stats = {};
  for (const key of TERMINAL_SESSION_STATS_FIELDS) {
    const number = Number(source?.[key]);
    if (Number.isFinite(number) && number >= 0) stats[key] = Math.trunc(number);
  }
  for (const key of TERMINAL_CONNECTION_STATS_FIELDS) {
    const number = Number(connection?.[key]);
    if (Number.isFinite(number) && number >= 0) stats[key] = Math.trunc(number);
  }
  return Object.keys(stats).length > 0 ? Object.freeze(stats) : null;
}

export const SSH_KEY_STATUS = new Set(['managed', 'external', 'needs-reauthorization']);

/** Normalize one Host profile row; never accepts key material. */
export function normalizeSshProfile(value) {
  if (value === null || typeof value !== 'object') return null;
  const id = textValue(value.id);
  if (id === '') return null;
  const host = textValue(value.host);
  const user = textValue(value.user);
  if (host === '' || user === '') return null;
  const authMode = value.authMode === 'external' ? 'external' : 'managed';
  const keyStatus = SSH_KEY_STATUS.has(value.keyStatus)
    ? value.keyStatus
    : (authMode === 'external' ? 'external' : 'needs-reauthorization');
  return Object.freeze({
    id,
    alias: textValue(value.alias) || `${user}@${host}`,
    host,
    user,
    port: Number.isInteger(value.port) && value.port >= 1 && value.port <= 65535 ? value.port : 22,
    authMode,
    keyId: textValue(value.keyId),
    identityFile: textValue(value.identityFile),
    keyState: value.keyState === 'key-missing' ? 'key-missing' : textValue(value.keyState) || 'ready',
    keyStatus,
    keyFingerprint: textValue(value.keyFingerprint),
    hostKeyFingerprint: textValue(value.hostKeyFingerprint),
    hostKeyPolicy: value.hostKeyPolicy === 'strict' ? 'strict' : 'dev-auto',
    lastConnectedAt: Number.isFinite(value.lastConnectedAt) ? value.lastConnectedAt : null,
  });
}

/** Normalize one non-blocking host-key change event. */
export function normalizeHostKeyChange(value) {
  if (value === null || typeof value !== 'object') return null;
  if (value.type !== 'ssh/host-key-auto-updated') return null;
  if (typeof value.oldFingerprint !== 'string' || typeof value.newFingerprint !== 'string') return null;
  return Object.freeze({
    id: textValue(value.id),
    type: 'ssh/host-key-auto-updated',
    result: 'auto-accepted',
    host: textValue(value.host),
    port: Number.isInteger(value.port) ? value.port : 22,
    oldFingerprint: value.oldFingerprint,
    newFingerprint: value.newFingerprint,
    at: Number.isFinite(value.at) ? value.at : null,
    profileId: textValue(value.profileId),
    projectKey: textValue(value.projectKey),
    sessionId: textValue(value.sessionId),
  });
}

export function sshKeyStatusLabelKey(status) {
  if (status === 'managed') return 'sshManagedKey';
  if (status === 'external') return 'sshExternalKey';
  if (status === 'needs-reauthorization') return 'sshNeedsReauthorization';
  return 'sshNoIdentity';
}

export function normalizeSessionInfo(value) {
  if (value === null || typeof value !== 'object') return null;
  const id = textValue(value.id);
  if (id === '') return null;
  const origin = normalizeOrigin(value.origin);
  const dshSessionId = textValue(value.dshSessionId);
  const projectKey = textValue(value.projectKey);
  const createdAt = Number.isFinite(value.createdAt) ? value.createdAt : null;
  if (value.transport === 'ssh') {
    const host = textValue(value.host);
    const user = textValue(value.user);
    if (host === '' || user === '') return null;
    const port = Number.isInteger(value.port) && value.port >= 1 && value.port <= 65535
      ? value.port
      : 22;
    const error = value.error !== null && typeof value.error === 'object'
      ? normalizeError(value.error, 'ssh/connection-failed')
      : null;
    return Object.freeze({
      transport: 'ssh',
      id,
      name: textValue(value.name),
      host,
      user,
      port,
      label: textValue(value.label) || `${user}@${host}`,
      identityFile: textValue(value.identityFile),
      profileId: textValue(value.profileId),
      terminal: value.terminal === true,
      cols: Number.isInteger(value.cols) && value.cols > 0 ? value.cols : SSH_TERMINAL_DEFAULT_COLS,
      rows: Number.isInteger(value.rows) && value.rows > 0 ? value.rows : SSH_TERMINAL_DEFAULT_ROWS,
      input: normalizeTerminalInputState(value.input),
      origin,
      dshSessionId,
      projectKey,
      createdAt,
      state: normalizeSessionState(value.state),
      error,
    });
  }
  const baudRate = Number.isInteger(value.baudRate) && value.baudRate > 0
    ? value.baudRate
    : DEFAULT_BAUD_RATE;
  return Object.freeze({
    transport: 'serial',
    id,
    path: textValue(value.path),
    baudRate,
    kind: value.kind === 'native' || value.kind === 'bridge' ? value.kind : 'unknown',
    stableId: textValue(value.stableId),
    presencePolicy: normalizePresencePolicy(value.presencePolicy),
    lastSeen: presenceTimestamp(value.lastSeen),
    offlineSince: presenceTimestamp(value.offlineSince),
    reconnectAttempt: presenceAttempt(value.reconnectAttempt),
    state: normalizeSessionState(value.state),
    external: value.external === true,
    origin,
    dshSessionId,
    projectKey,
    createdAt,
  });
}

export function sessionInfoOf(record) {
  if (record === null || record === undefined) return null;
  if (record.transport === 'ssh') {
    return Object.freeze({
      transport: 'ssh',
      id: record.id,
      name: record.name ?? '',
      host: record.host,
      user: record.user,
      port: record.port,
      label: record.label,
      terminal: record.terminal === true,
      cols: record.cols,
      rows: record.rows,
      profileId: record.profileId ?? '',
      input: record.input ?? null,
      origin: record.origin ?? 'unknown',
      state: record.state,
    });
  }
  return Object.freeze({
    transport: 'serial',
    id: record.id,
    path: record.path,
    baudRate: record.baudRate,
    kind: record.kind,
    stableId: record.stableId,
    presencePolicy: record.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
    lastSeen: record.lastSeen ?? null,
    offlineSince: record.offlineSince ?? null,
    reconnectAttempt: record.reconnectAttempt ?? null,
    state: record.state,
  });
}

export function draftSendState() {
  return Object.freeze({
    text: '',
    mode: 'text',
    lineEnding: 'CRLF',
    encoding: DEFAULT_CHARSET,
    charset: DEFAULT_CHARSET,
    status: '',
    error: '',
    bytesWritten: null,
  });
}

export function sessionFilterCount(record) {
  if (record === null || record === undefined) return 0;
  let count = 0;
  if (record.levelFilter.size > 0 && record.levelFilter.size < ESP_LEVELS.length) count += 1;
  if (record.tagFilter !== '') count += 1;
  if (splitFilterTerms(record.includeFilter).length > 0) count += 1;
  if (splitFilterTerms(record.excludeFilter).length > 0) count += 1;
  return count;
}

export function approvalCountdown(value) {
  const expiry = approvalExpiryMs(value);
  if (expiry === null) return { seconds: null, expired: false };
  const remaining = expiry - Date.now();
  return { seconds: Math.max(0, Math.ceil(remaining / 1000)), expired: remaining <= 0 };
}

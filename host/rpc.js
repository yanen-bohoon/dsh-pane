import { normalizeSshOptions } from './ssh-options.js';
import { entryVisible, resolveProjectKey, resolveScope, scopeAllows } from './project-scope.js';
import { errorDetails, errorMessage, failure, operationErrorMessage, serviceErrorCode, sessionInfo } from './operation-result.js';
import { DEFAULT_LOG_READ_MAX_BYTES, MAX_LOG_READ_BYTES, isSafeLogSegment, logSessionBaseName } from './log-archive.js';

const LIST_FAILED = 'port/list-failed';
const OPEN_FAILED = 'session/open-failed';
const SSH_VALIDATION_FAILED = 'ssh/validation-failed';
const CLOSE_FAILED = 'session/close-failed';
const VALIDATION_FAILED = 'session/validation-failed';
const NOT_FOUND = 'session/not-found';
const WRITE_FAILED = 'session/write-failed';
const LIST_SESSIONS_FAILED = 'session/list-failed';
const UNKNOWN_ENDPOINT = 'serialLog/unknown-endpoint';
const INVALID_REQUEST_RPC_ID = 'invalid-request';
const TERMINAL_VALIDATION_FAILED = 'ssh/validation-failed';
const TERMINAL_INPUT_FAILED = 'ssh/terminal-input-failed';
const TERMINAL_RESIZE_FAILED = 'ssh/terminal-resize-failed';
const TERMINAL_OPEN_FAILED = 'ssh/terminal-open-failed';
const MAX_WRITE_BYTES = 1024 * 1024;
const WRITE_ENCODINGS = ['utf8', 'hex', 'base64'];
const DATA_BITS_VALUES = [5, 6, 7, 8];
const PARITY_VALUES = ['none', 'even', 'odd'];
const FLOW_VALUES = ['none', 'rtscts'];
const PRESENCE_POLICIES = ['strict', 'intermittent'];
/** Profile endpoints speak only `ssh/`; anything else becomes a profile failure. */
const SSH_PROFILE_ERROR_PREFIXES = Object.freeze(['ssh/']);

export const SERIAL_LOG_ROUTE_PATH = '/api/serialLog/ports/list';
export const SERIAL_LOG_METHOD = 'serialLog/ports/list';

export const SERIAL_LOG_ROUTES = Object.freeze([
  Object.freeze({
    path: '/api/serialLog/ports/list',
    method: 'serialLog/ports/list',
    endpoint: 'ports/list',
  }),
  Object.freeze({
    path: '/api/serialLog/session/open',
    method: 'serialLog/session/open',
    endpoint: 'session/open',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/terminal/open',
    method: 'serialLog/ssh/terminal/open',
    endpoint: 'ssh/terminal/open',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/terminal/input',
    method: 'serialLog/ssh/terminal/input',
    endpoint: 'ssh/terminal/input',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/terminal/resize',
    method: 'serialLog/ssh/terminal/resize',
    endpoint: 'ssh/terminal/resize',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/terminal/active',
    method: 'serialLog/ssh/terminal/active',
    endpoint: 'ssh/terminal/active',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/terminal/archive',
    method: 'serialLog/ssh/terminal/archive',
    endpoint: 'ssh/terminal/archive',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/terminal/archive-now',
    method: 'serialLog/ssh/terminal/archive-now',
    endpoint: 'ssh/terminal/archive-now',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/guard/get',
    method: 'serialLog/ssh/guard/get',
    endpoint: 'ssh/guard/get',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/guard/set',
    method: 'serialLog/ssh/guard/set',
    endpoint: 'ssh/guard/set',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/profiles/list',
    method: 'serialLog/ssh/profiles/list',
    endpoint: 'ssh/profiles/list',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/profiles/create',
    method: 'serialLog/ssh/profiles/create',
    endpoint: 'ssh/profiles/create',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/profiles/update',
    method: 'serialLog/ssh/profiles/update',
    endpoint: 'ssh/profiles/update',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/profiles/delete',
    method: 'serialLog/ssh/profiles/delete',
    endpoint: 'ssh/profiles/delete',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/profiles/repair',
    method: 'serialLog/ssh/profiles/repair',
    endpoint: 'ssh/profiles/repair',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/profiles/rotate',
    method: 'serialLog/ssh/profiles/rotate',
    endpoint: 'ssh/profiles/rotate',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/host-key/changes',
    method: 'serialLog/ssh/host-key/changes',
    endpoint: 'ssh/host-key/changes',
  }),
  Object.freeze({
    path: '/api/serialLog/ssh/profiles/audit',
    method: 'serialLog/ssh/profiles/audit',
    endpoint: 'ssh/profiles/audit',
  }),
  Object.freeze({
    path: '/api/serialLog/session/close',
    method: 'serialLog/session/close',
    endpoint: 'session/close',
  }),
  Object.freeze({
    path: '/api/serialLog/session/current',
    method: 'serialLog/session/current',
    endpoint: 'session/current',
  }),
  Object.freeze({
    path: '/api/serialLog/session/list',
    method: 'serialLog/session/list',
    endpoint: 'session/list',
  }),
  Object.freeze({
    path: '/api/serialLog/session/write',
    method: 'serialLog/session/write',
    endpoint: 'session/write',
  }),
  Object.freeze({
    path: '/api/serialLog/logs/prune',
    method: 'serialLog/logs/prune',
    endpoint: 'logs/prune',
  }),
  Object.freeze({
    path: '/api/serialLog/logs/read',
    method: 'serialLog/logs/read',
    endpoint: 'logs/read',
  }),
  Object.freeze({
    path: '/api/serialLog/logs/sessions',
    method: 'serialLog/logs/sessions',
    endpoint: 'logs/sessions',
  }),
  Object.freeze({
    path: '/api/serialLog/logs/settings',
    method: 'serialLog/logs/settings',
    endpoint: 'logs/settings',
  }),
]);

function invalidRequestResponse(rpcId) {
  return Response.json({
    type: 'server-response',
    rpcId: typeof rpcId === 'string' ? rpcId : INVALID_REQUEST_RPC_ID,
    result: failure('gateway/bad-request', 'invalid client-request message'),
  }, { status: 400 });
}

function profileServiceErrorCode(error) {
  return serviceErrorCode(error, 'ssh/profile-operation-failed', SSH_PROFILE_ERROR_PREFIXES);
}

function sessionMetaOf(payload) {
  const meta = { channel: 'panel' };
  if (typeof payload.dshSessionId === 'string' && payload.dshSessionId.trim() !== '') {
    meta.dshSessionId = payload.dshSessionId.trim();
  }
  if (typeof payload.projectKey === 'string' && payload.projectKey.trim() !== '') {
    meta.projectKey = payload.projectKey.trim();
  }
  return meta;
}

function validateOpenPayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, message: 'session/open payload must be an object' };
  }

  const path = typeof payload.path === 'string' ? payload.path.trim() : '';
  if (payload.presencePolicy !== undefined && !PRESENCE_POLICIES.includes(payload.presencePolicy)) {
    return { ok: false, message: 'session/open presencePolicy must be strict or intermittent' };
  }
  const presencePolicy = payload.presencePolicy;
  if (path.length === 0 && presencePolicy !== 'intermittent') {
    return { ok: false, message: 'session/open requires a non-empty path' };
  }

  if (!Number.isInteger(payload.baudRate) || payload.baudRate <= 0) {
    return { ok: false, message: 'session/open requires a positive integer baudRate' };
  }

  if (
    payload.kind !== undefined
    && payload.kind !== 'native'
    && payload.kind !== 'bridge'
    && payload.kind !== 'unknown'
  ) {
    return { ok: false, message: 'session/open kind must be native, bridge, or unknown' };
  }

  const stableId = payload.stableId === undefined ? '' : (typeof payload.stableId === 'string' ? payload.stableId.trim() : '');
  if (payload.stableId !== undefined && (typeof payload.stableId !== 'string' || stableId.length === 0)) {
    return { ok: false, message: 'session/open stableId must be a non-empty string' };
  }
  if (presencePolicy === 'intermittent' && stableId.length === 0) {
    return { ok: false, message: 'session/open intermittent presencePolicy requires a stableId' };
  }

  if (payload.autoReconnect !== undefined && typeof payload.autoReconnect !== 'boolean') {
    return { ok: false, message: 'session/open autoReconnect must be a boolean' };
  }

  if (payload.absenceTimeoutMs !== undefined && (!Number.isInteger(payload.absenceTimeoutMs) || payload.absenceTimeoutMs < 0)) {
    return { ok: false, message: 'session/open absenceTimeoutMs must be a non-negative integer' };
  }

  if (payload.waitForDeviceMs !== undefined && (!Number.isInteger(payload.waitForDeviceMs) || payload.waitForDeviceMs < 0)) {
    return { ok: false, message: 'session/open waitForDeviceMs must be a non-negative integer' };
  }

  if (payload.reconnectDelaysMs !== undefined) {
    if (!Array.isArray(payload.reconnectDelaysMs) || payload.reconnectDelaysMs.length === 0) {
      return { ok: false, message: 'session/open reconnectDelaysMs must be a non-empty array' };
    }
    for (const delay of payload.reconnectDelaysMs) {
      if (typeof delay !== 'number' || !Number.isFinite(delay) || delay < 0) {
        return { ok: false, message: 'session/open reconnectDelaysMs must contain non-negative numbers' };
      }
    }
  }

  if (payload.maxLines !== undefined && (!Number.isInteger(payload.maxLines) || payload.maxLines <= 0)) {
    return { ok: false, message: 'session/open maxLines must be a positive integer' };
  }

  if (payload.maxBytes !== undefined && (!Number.isInteger(payload.maxBytes) || payload.maxBytes <= 0)) {
    return { ok: false, message: 'session/open maxBytes must be a positive integer' };
  }

  if (payload.dataBits !== undefined && !DATA_BITS_VALUES.includes(payload.dataBits)) {
    return { ok: false, message: 'session/open dataBits must be 5, 6, 7, or 8' };
  }

  if (payload.parity !== undefined && !PARITY_VALUES.includes(payload.parity)) {
    return { ok: false, message: 'session/open parity must be none, even, or odd' };
  }

  if (payload.stopBits !== undefined && payload.stopBits !== 1 && payload.stopBits !== 2) {
    return { ok: false, message: 'session/open stopBits must be 1 or 2' };
  }

  if (payload.flow !== undefined && !FLOW_VALUES.includes(payload.flow)) {
    return { ok: false, message: 'session/open flow must be none or rtscts' };
  }

  if (payload.rts !== undefined && typeof payload.rts !== 'boolean') {
    return { ok: false, message: 'session/open rts must be a boolean' };
  }

  if (payload.dtr !== undefined && typeof payload.dtr !== 'boolean') {
    return { ok: false, message: 'session/open dtr must be a boolean' };
  }

  return {
    ok: true,
    value: {
      ...sessionMetaOf(payload),
      ...path.length === 0 ? {} : { path },
      baudRate: payload.baudRate,
      ...payload.kind === undefined ? {} : { kind: payload.kind },
      ...payload.stableId === undefined ? {} : { stableId },
      ...payload.autoReconnect === undefined ? {} : { autoReconnect: payload.autoReconnect },
      ...payload.maxLines === undefined ? {} : { maxLines: payload.maxLines },
      ...payload.maxBytes === undefined ? {} : { maxBytes: payload.maxBytes },
      ...payload.dataBits === undefined ? {} : { dataBits: payload.dataBits },
      ...payload.parity === undefined ? {} : { parity: payload.parity },
      ...payload.stopBits === undefined ? {} : { stopBits: payload.stopBits },
      ...payload.flow === undefined ? {} : { flow: payload.flow },
      ...payload.rts === undefined ? {} : { rts: payload.rts },
      ...payload.dtr === undefined ? {} : { dtr: payload.dtr },
      ...presencePolicy === undefined ? {} : { presencePolicy },
      ...payload.absenceTimeoutMs === undefined ? {} : { absenceTimeoutMs: payload.absenceTimeoutMs },
      ...payload.waitForDeviceMs === undefined ? {} : { waitForDeviceMs: payload.waitForDeviceMs },
      ...payload.reconnectDelaysMs === undefined ? {} : { reconnectDelaysMs: [...payload.reconnectDelaysMs] },
    },
  };
}

/** The visibility a caller acts in: a scope descriptor, or a bare key. */
function payloadProjectKey(payload) {
  const projectKey = typeof payload?.projectKey === 'string' && payload.projectKey.trim() !== ''
    ? payload.projectKey.trim()
    : undefined;
  // A caller that named neither a level nor a Session keeps the bare-key form,
  // so endpoints that never opted into levels behave exactly as before.
  if (payload?.scopeLevel === undefined && payload?.dshSessionId === undefined) return projectKey;
  return resolveScope({ level: payload?.scopeLevel, projectKey, dshSessionId: payload?.dshSessionId });
}

/**
 * True when a caller that named a project may not touch this live session.
 *
 * A caller that did not name one keeps the pre-scoping behaviour: the terminal
 * RPC surface is driven by the panel, which only ever acts on ids it received
 * from its own list. The agent tool is stricter — it always resolves a key.
 */
function scopeDeniesSession(service, visibility, sessionId) {
  if (visibility === undefined) return false;
  if (typeof service?.getSshTerminalSession !== 'function') return false;
  const options = typeof visibility === 'string' ? { projectKey: visibility } : { scope: visibility };
  return service.getSshTerminalSession(sessionId, options) === null;
}

function validateSshOpenPayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, code: SSH_VALIDATION_FAILED, message: 'ssh open payload must be an object' };
  }

  const profileId = typeof payload.profileId === 'string' ? payload.profileId.trim() : '';
  if (payload.profileId !== undefined && profileId === '') {
    return { ok: false, code: SSH_VALIDATION_FAILED, message: 'profileId must be a non-empty string' };
  }
  if (payload.managedKey !== undefined && typeof payload.managedKey !== 'boolean') {
    return { ok: false, code: SSH_VALIDATION_FAILED, message: 'managedKey must be a boolean' };
  }
  if (payload.reinstall !== undefined && typeof payload.reinstall !== 'boolean') {
    return { ok: false, code: SSH_VALIDATION_FAILED, message: 'reinstall must be a boolean' };
  }
  if (payload.alias !== undefined && (typeof payload.alias !== 'string' || payload.alias.trim() === '')) {
    return { ok: false, code: SSH_VALIDATION_FAILED, message: 'alias must be a non-empty string' };
  }
  const managedKey = payload.managedKey === true;
  const profileRequest = profileId !== '' || managedKey === true;

  let value;
  if (profileRequest) {
    if (managedKey === true && profileId === '') {
      // First connection requires the target fields plus a one-time password.
      if (typeof payload.host !== 'string' || payload.host.trim() === ''
        || typeof payload.user !== 'string' || payload.user.trim() === '') {
        return { ok: false, code: SSH_VALIDATION_FAILED, message: 'managedKey first connection requires host and user' };
      }
      if (typeof payload.password !== 'string' || payload.password.length === 0) {
        return {
          ok: false,
          code: 'ssh/bootstrap-blocked',
          message: 'managedKey first connection requires a one-time password; no console is available for interactive prompts',
        };
      }
    }
    try {
      value = normalizeSshOptions(payload);
    } catch (error) {
      if (profileId !== '' && managedKey !== true) {
        // Profile lookup supplies the connection fields; explicit host/user
        // values are optional and are only validated when complete.
        value = {};
      } else {
        return { ok: false, code: SSH_VALIDATION_FAILED, message: errorMessage(error) };
      }
    }
  } else {
    try {
      value = normalizeSshOptions(payload);
    } catch (error) {
      return { ok: false, code: SSH_VALIDATION_FAILED, message: errorMessage(error) };
    }
  }

  for (const name of ['maxLines', 'maxBytes', 'maxRawBytes', 'maxRawChunks']) {
    const field = payload[name];
    if (field !== undefined && (!Number.isInteger(field) || field <= 0)) {
      return { ok: false, code: SSH_VALIDATION_FAILED, message: `${name} must be a positive integer` };
    }
  }

  return {
    ok: true,
    value: {
      ...value,
      ...sessionMetaOf(payload),
      ...profileId === '' ? {} : { profileId },
      ...managedKey === true ? { managedKey: true } : {},
      ...payload.reinstall === true ? { reinstall: true } : {},
      ...typeof payload.alias === 'string' && payload.alias.trim() !== '' ? { alias: payload.alias.trim() } : {},
      ...payload.terminal === true ? { terminal: true } : {},
      ...payload.maxLines === undefined ? {} : { maxLines: payload.maxLines },
      ...payload.maxBytes === undefined ? {} : { maxBytes: payload.maxBytes },
      ...payload.maxRawBytes === undefined ? {} : { maxRawBytes: payload.maxRawBytes },
      ...payload.maxRawChunks === undefined ? {} : { maxRawChunks: payload.maxRawChunks },
    },
  };
}

function profileProjectKey(payload) {
  if (payload === undefined || payload === null) return undefined;
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { error: 'payload must be an object' };
  }
  if (payload.projectKey === undefined || payload.projectKey === null) return undefined;
  if (typeof payload.projectKey !== 'string' || payload.projectKey.trim() === '') {
    return { error: 'projectKey must be a non-empty string' };
  }
  return payload.projectKey.trim();
}

function validateProfileListPayload(payload) {
  if (payload !== undefined && payload !== null && (typeof payload !== 'object' || Array.isArray(payload))) {
    return { ok: false, message: 'ssh/profiles/list payload must be an object' };
  }
  const project = profileProjectKey(payload);
  if (project !== null && typeof project === 'object') return { ok: false, message: project.error };
  return { ok: true, value: project === undefined ? {} : { projectKey: project } };
}

function validateProfileCreatePayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, message: 'ssh/profiles/create payload must be an object' };
  }
  const project = profileProjectKey(payload);
  if (project !== null && typeof project === 'object') return { ok: false, message: project.error };
  const profile = payload.profile !== undefined ? payload.profile : payload.fields;
  if (profile === null || typeof profile !== 'object' || Array.isArray(profile)) {
    return { ok: false, message: 'ssh/profiles/create requires a profile object' };
  }
  return {
    ok: true,
    value: { ...(project === undefined ? {} : { projectKey: project }), profile },
  };
}

function validateProfileUpdatePayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, message: 'ssh/profiles/update payload must be an object' };
  }
  const project = profileProjectKey(payload);
  if (project !== null && typeof project === 'object') return { ok: false, message: project.error };
  if (typeof payload.profileId !== 'string' || payload.profileId.trim() === '') {
    return { ok: false, message: 'ssh/profiles/update requires a non-empty profileId' };
  }
  if (payload.patch === null || typeof payload.patch !== 'object' || Array.isArray(payload.patch)) {
    return { ok: false, message: 'ssh/profiles/update requires a patch object' };
  }
  return {
    ok: true,
    value: {
      ...(project === undefined ? {} : { projectKey: project }),
      profileId: payload.profileId.trim(),
      patch: payload.patch,
    },
  };
}

function validateProfileDeletePayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, message: 'ssh/profiles/delete payload must be an object' };
  }
  const project = profileProjectKey(payload);
  if (project !== null && typeof project === 'object') return { ok: false, message: project.error };
  if (typeof payload.profileId !== 'string' || payload.profileId.trim() === '') {
    return { ok: false, message: 'ssh/profiles/delete requires a non-empty profileId' };
  }
  return {
    ok: true,
    value: {
      ...(project === undefined ? {} : { projectKey: project }),
      profileId: payload.profileId.trim(),
    },
  };
}

function validateProfileKeyActionPayload(payload, action) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, message: `ssh/profiles/${action} payload must be an object` };
  }
  const project = profileProjectKey(payload);
  if (project !== null && typeof project === 'object') return { ok: false, message: project.error };
  if (typeof payload.profileId !== 'string' || payload.profileId.trim() === '') {
    return { ok: false, message: `ssh/profiles/${action} requires a non-empty profileId` };
  }
  if (payload.password !== undefined && typeof payload.password !== 'string') {
    return { ok: false, message: `ssh/profiles/${action} password must be a string` };
  }
  return {
    ok: true,
    value: {
      ...(project === undefined ? {} : { projectKey: project }),
      profileId: payload.profileId.trim(),
      ...typeof payload.password === 'string' ? { password: payload.password } : {},
    },
  };
}

function validateHostKeyChangesPayload(payload) {
  if (payload === undefined || payload === null) return { ok: true, value: {} };
  if (typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, message: 'ssh/host-key/changes payload must be an object' };
  }
  const project = profileProjectKey(payload);
  if (project !== null && typeof project === 'object') return { ok: false, message: project.error };
  if (payload.profileId !== undefined && (typeof payload.profileId !== 'string' || payload.profileId.trim() === '')) {
    return { ok: false, message: 'profileId must be a non-empty string' };
  }
  if (payload.limit !== undefined && (!Number.isInteger(payload.limit) || payload.limit < 1 || payload.limit > 500)) {
    return { ok: false, message: 'limit must be an integer between 1 and 500' };
  }
  return {
    ok: true,
    value: {
      ...(project === undefined ? {} : { projectKey: project }),
      ...payload.profileId === undefined ? {} : { profileId: payload.profileId.trim() },
      ...payload.limit === undefined ? {} : { limit: payload.limit },
    },
  };
}

function validateTerminalInputPayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/input payload must be an object' };
  }
  const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : '';
  if (sessionId.length === 0) {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/input requires a non-empty sessionId' };
  }

  const encoding = payload.encoding === undefined ? 'utf8' : payload.encoding;
  if (encoding !== 'utf8' && encoding !== 'base64') {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/input encoding must be utf8 or base64' };
  }

  const data = payload.data;
  let buffer;
  if (typeof data === 'string') {
    if (data.length === 0) {
      return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/input requires non-empty data' };
    }
    if (encoding === 'base64') {
      if (data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
        return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/input base64 data is invalid' };
      }
      buffer = Buffer.from(data, 'base64');
    } else {
      buffer = Buffer.from(data, 'utf8');
    }
  } else if (Array.isArray(data)) {
    if (data.length === 0) {
      return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/input requires non-empty data' };
    }
    for (const byte of data) {
      if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
        return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/input byte values must be 0-255' };
      }
    }
    buffer = Buffer.from(data);
  } else {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/input data must be a string or byte array' };
  }

  if (buffer.length === 0) {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/input requires non-empty data' };
  }
  if (buffer.length > MAX_WRITE_BYTES) {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: `ssh/terminal/input data exceeds ${MAX_WRITE_BYTES} bytes` };
  }
  return { ok: true, value: { sessionId, data: buffer, encoding } };
}

function validateTerminalResizePayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/resize payload must be an object' };
  }
  const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : '';
  if (sessionId.length === 0) {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/resize requires a non-empty sessionId' };
  }
  for (const name of ['cols', 'rows']) {
    const value = payload[name];
    if (!Number.isInteger(value) || value < 1 || value > 1000) {
      return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: `ssh/terminal/resize ${name} must be an integer between 1 and 1000` };
    }
  }
  return { ok: true, value: { sessionId, cols: payload.cols, rows: payload.rows } };
}

function validateTerminalActivePayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/active payload must be an object' };
  }
  const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : '';
  if (sessionId.length === 0) {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/active requires a non-empty sessionId' };
  }
  return { ok: true, value: { sessionId } };
}

function validateTerminalArchivePayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/archive payload must be an object' };
  }
  const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : '';
  if (sessionId.length === 0) {
    return { ok: false, code: TERMINAL_VALIDATION_FAILED, message: 'ssh/terminal/archive requires a non-empty sessionId' };
  }
  return { ok: true, value: { sessionId } };
}

function validateClosePayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, message: 'session/close payload must be an object' };
  }
  if (typeof payload.sessionId !== 'string' || payload.sessionId.trim().length === 0) {
    return { ok: false, message: 'session/close requires a non-empty sessionId' };
  }
  return { ok: true, value: payload.sessionId };
}

function validateWritePayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, message: 'session/write payload must be an object' };
  }

  const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : '';
  if (sessionId.length === 0) {
    return { ok: false, message: 'session/write requires a non-empty sessionId' };
  }

  const encoding = payload.encoding ?? 'utf8';
  if (!WRITE_ENCODINGS.includes(encoding)) {
    return { ok: false, message: 'session/write encoding must be utf8, hex, or base64' };
  }

  const data = payload.data;
  let buffer;
  if (typeof data === 'string') {
    if (data.length === 0) {
      return { ok: false, message: 'session/write requires non-empty data' };
    }
    if (encoding === 'hex') {
      if (data.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(data)) {
        return { ok: false, message: 'session/write hex data must be an even-length hexadecimal string' };
      }
      buffer = Buffer.from(data, 'hex');
    } else if (encoding === 'base64') {
      if (data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
        return { ok: false, message: 'session/write base64 data is invalid' };
      }
      buffer = Buffer.from(data, 'base64');
    } else {
      buffer = Buffer.from(data, 'utf8');
    }
  } else if (Array.isArray(data)) {
    if (data.length === 0) {
      return { ok: false, message: 'session/write requires non-empty data' };
    }
    for (const byte of data) {
      if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
        return { ok: false, message: 'session/write byte values must be integers from 0 to 255' };
      }
    }
    buffer = Buffer.from(data);
  } else {
    return { ok: false, message: 'session/write data must be a string or an array of byte values' };
  }

  if (buffer.length === 0) {
    return { ok: false, message: 'session/write requires non-empty data' };
  }
  if (buffer.length > MAX_WRITE_BYTES) {
    return { ok: false, message: `session/write data exceeds ${MAX_WRITE_BYTES} bytes` };
  }

  return { ok: true, value: { sessionId, data: buffer } };
}

/**
 * 日志会话目录名的形状由归档模块裁决（`isSafeLogSegment`）：RPC 这一层不复制
 * 一遍规则，否则「哪边先改」迟早会分叉成一条越界路径。
 */
function validateLogsPrunePayload(payload) {
  if (payload !== undefined && payload !== null && (typeof payload !== 'object' || Array.isArray(payload))) {
    return { ok: false, message: 'logs/prune payload must be an object' };
  }
  const days = payload?.days;
  // 0 与负数是合法的「不自动删」，不是错误；超出十年只可能是笔误。
  if (days !== undefined && (!Number.isInteger(days) || Math.abs(days) > 36500)) {
    return { ok: false, message: 'logs/prune days must be an integer within ±36500 (0 or negative disables pruning)' };
  }
  if (payload?.dryRun !== undefined && typeof payload.dryRun !== 'boolean') {
    return { ok: false, message: 'logs/prune dryRun must be a boolean' };
  }
  // 可选：本次调用临时覆盖「每项目容量上限」（0 = 本次不做容量淘汰，不改变 Host 配置）。
  const maxBytes = payload?.maxBytes;
  if (maxBytes !== undefined && (!Number.isInteger(maxBytes) || maxBytes < 0)) {
    return { ok: false, message: 'logs/prune maxBytes must be a non-negative integer (0 disables capacity eviction)' };
  }
  return { ok: true, value: { days, dryRun: payload?.dryRun === true, maxBytes } };
}

function validateLogsReadPayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, message: 'logs/read payload must be an object' };
  }
  const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : '';
  if (!isSafeLogSegment(sessionId)) {
    return { ok: false, message: 'logs/read requires a non-empty sessionId without path separators' };
  }
  const offsetBytes = payload.offsetBytes === undefined ? 0 : payload.offsetBytes;
  if (!Number.isInteger(offsetBytes) || offsetBytes < 0) {
    return { ok: false, message: 'logs/read offsetBytes must be a non-negative integer' };
  }
  const maxBytes = payload.maxBytes === undefined ? DEFAULT_LOG_READ_MAX_BYTES : payload.maxBytes;
  if (!Number.isInteger(maxBytes) || maxBytes <= 0 || maxBytes > MAX_LOG_READ_BYTES) {
    return { ok: false, message: `logs/read maxBytes must be an integer between 1 and ${MAX_LOG_READ_BYTES}` };
  }
  // 可选：同名会话重启产生的 `~n` 目录要分别读，所以允许指定目录名。
  // 它必须属于同一个 sessionId（`~n` 能被无歧义地剥掉），否则就是越权读别人的日志。
  const directoryName = payload.directoryName === undefined ? null : payload.directoryName;
  if (directoryName !== null && (typeof directoryName !== 'string' || !isSafeLogSegment(logSessionBaseName(directoryName) ?? ''))) {
    return { ok: false, message: 'logs/read directoryName must be a session log directory name' };
  }
  return { ok: true, value: { sessionId, offsetBytes, maxBytes, directoryName } };
}

function validateGuardPatchPayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, code: SSH_VALIDATION_FAILED, message: 'ssh/guard/set payload must be an object' };
  }
  const patch = {};
  if (payload.enabled !== undefined) {
    if (payload.enabled === null || typeof payload.enabled !== 'object' || Array.isArray(payload.enabled)) {
      return { ok: false, code: SSH_VALIDATION_FAILED, message: 'ssh/guard/set enabled must be an object' };
    }
    const enabled = {};
    for (const cls of ['A', 'B', 'C', 'custom']) {
      if (payload.enabled[cls] === undefined) continue;
      if (typeof payload.enabled[cls] !== 'boolean') {
        return { ok: false, code: SSH_VALIDATION_FAILED, message: `ssh/guard/set enabled.${cls} must be a boolean` };
      }
      enabled[cls] = payload.enabled[cls];
    }
    patch.enabled = enabled;
  }
  if (payload.custom !== undefined) {
    if (!Array.isArray(payload.custom)) {
      return { ok: false, code: SSH_VALIDATION_FAILED, message: 'ssh/guard/set custom must be an array' };
    }
    for (const item of payload.custom) {
      if (typeof item !== 'string' || item.trim() === '' || item.length > 200) {
        return { ok: false, code: SSH_VALIDATION_FAILED, message: 'ssh/guard/set custom entries must be non-empty strings under 200 characters' };
      }
    }
    patch.custom = payload.custom;
  }
  return { ok: true, value: patch };
}

/**
 * Create the Host-side RPC dispatcher for all Serial Log endpoints.
 * `ports/list` is read-only; session endpoints delegate to the multi-session
 * service.
 *
 * @param {{
 *   catalog?: { list: (options?: { signal?: AbortSignal, peer?: unknown }) => Promise<Array<object>> },
 *   service?: { open: Function, openSsh?: Function, close: Function, listSessions?: Function, write?: Function },
 *   logArchive?: { prune: Function, read: Function, listSessions?: Function, settings?: object } | null,
 * }} options
 * @returns {(endpoint: string, payload: unknown, signal: AbortSignal | undefined, peer: unknown) => Promise<object>}
 */
export function createSerialLogRpcHandler({
  catalog,
  service,
  sshProfileService = null,
  resolveCallerScope = null,
  commandGuard = null,
  logArchive = null,
  // 诊断面：同一件事在面板之外还要能落进日志，所以留一个可注入的出口（默认 console）。
  logger = console,
} = {}) {
  if (catalog !== undefined && (catalog === null || typeof catalog.list !== 'function')) {
    throw new TypeError('createSerialLogRpcHandler catalog must provide a list function');
  }
  if (
    service !== undefined
    && (service === null || typeof service !== 'object')
  ) {
    throw new TypeError('createSerialLogRpcHandler service must be an object');
  }
  if (catalog === undefined && service === undefined) {
    throw new TypeError('createSerialLogRpcHandler requires a catalog or service');
  }
  const profileServiceOf = () => service?.sshProfileService ?? sshProfileService;
  const logArchiveOf = () => service?.logArchive ?? logArchive;

  return async function handleSerialLogRpc(endpoint, payload, signal, peer) {
    // 调用方自称的 projectKey 先留底：日志的 prune/read 是破坏性/敏感操作，
    // 那两个端点只认 Host 从 DSH Session 推出来的值（评审 P1-6）。
    const claimedProjectKey = payload !== null && typeof payload === 'object' && typeof payload.projectKey === 'string'
      ? payload.projectKey.trim()
      : '';
    // Scope is decided once, here, for every endpoint below. The caller names a
    // DSH Session; the Host turns that into a project key from its own session
    // store, so no endpoint has to trust a client-supplied key and no new
    // endpoint can forget to apply one.
    if (payload !== null && typeof payload === 'object' && typeof resolveCallerScope === 'function') {
      // Only the derived key is written: the payload shape that endpoints forward
      // stays what the caller sent, and a request with no Session is untouched.
      const derived = resolveCallerScope(payload.dshSessionId);
      if (typeof derived === 'string' && derived !== '') payload.projectKey = derived;
    }
    /**
     * 日志清理/分页读的项目作用域：**只认派生值**。
     *
     * 没有 `dshSessionId`（或推不出项目）就拒绝——不许回落到默认项目，否则一个漏传
     * 参数的调用就能清掉 `io-workbench-default` 的全部历史；payload 里自带的 key
     * 与派生值不一致也拒绝（伪造 key 不许生效）。
     */
    const strictLogScope = () => {
      const dshSessionId = typeof payload?.dshSessionId === 'string' ? payload.dshSessionId.trim() : '';
      if (dshSessionId === '' || typeof resolveCallerScope !== 'function') {
        return {
          error: failure(
            'session/scope-required',
            'logs/prune and logs/read require dshSessionId; a projectKey from the payload is not trusted',
          ),
        };
      }
      let derived;
      try {
        derived = resolveCallerScope(dshSessionId);
      } catch {
        derived = null;
      }
      if (typeof derived !== 'string' || derived.trim() === '') {
        return {
          error: failure('session/scope-required', `cannot resolve a project for DSH session ${dshSessionId}`),
        };
      }
      if (claimedProjectKey !== '' && claimedProjectKey !== derived.trim()) {
        return {
          error: failure(
            'session/validation-failed',
            'projectKey in the payload does not match the project of the calling DSH session',
            { details: { claimedProjectKey, derivedProjectKey: derived.trim() } },
          ),
        };
      }
      return { projectKey: derived.trim() };
    };
    switch (endpoint) {
      case 'ports/list': {
        if (catalog === undefined) return failure(LIST_FAILED, 'No port catalog is available');
        try {
          const ports = await catalog.list({ signal, peer });
          if (typeof service?.listSessions !== 'function') {
            return { ok: true, value: { ports } };
          }
          // Occupancy is a Host fact: a COM port is busy when an open serial
          // session actually holds it. Presence-only states do not hold a port.
          const holdingStates = new Set(['connected', 'connecting', 'flashing', 'resuming']);
          const busyPaths = new Set(
            service.listSessions()
              .filter((info) => info && info.transport !== 'ssh' && holdingStates.has(info.state))
              .map((info) => info.path)
              .filter((path) => typeof path === 'string' && path !== ''),
          );
          return {
            ok: true,
            value: {
              ports: ports.map((port) => ({ ...port, inUse: busyPaths.has(port.path) })),
            },
          };
        } catch (error) {
          return failure(LIST_FAILED, errorMessage(error));
        }
      }

      case 'session/open': {
        // 行为不变：details 只在抛错方给了 cause 时出现，日志也只多一行。
        const openFailure = (error) => {
          const details = errorDetails(error);
          const code = serviceErrorCode(error, OPEN_FAILED);
          logger?.warn?.(`[serial-log] session/open failed: code=${code} cause=${details?.cause ?? 'unknown'}`);
          return failure(code, errorMessage(error), { details });
        };
        const validation = validateOpenPayload(payload);
        if (!validation.ok) return failure(VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.open !== 'function') {
          return failure(OPEN_FAILED, 'No serial session service is available');
        }
        try {
          const session = await service.open(validation.value);
          return { ok: true, value: { session: sessionInfo(session) } };
        } catch (error) {
          return openFailure(error);
        }
      }

      case 'ssh/terminal/open': {
        const validation = validateSshOpenPayload(payload);
        if (!validation.ok) return failure(validation.code ?? SSH_VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.openSshTerminal !== 'function') {
          return failure(TERMINAL_OPEN_FAILED, 'No SSH terminal service is available');
        }
        try {
          const session = await service.openSshTerminal({ ...validation.value, channel: 'panel' });
          const value = { session: sessionInfo(session) };
          if (session?.profile !== undefined && session.profile !== null) value.profile = session.profile;
          return { ok: true, value };
        } catch (error) {
          const code = typeof error?.code === 'string'
            && (error.code.startsWith('ssh/') || error.code.startsWith('session/'))
            ? error.code
            : TERMINAL_OPEN_FAILED;
          return failure(code, errorMessage(error));
        }
      }

      case 'ssh/terminal/input': {
        const validation = validateTerminalInputPayload(payload);
        if (!validation.ok) return failure(validation.code ?? TERMINAL_VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.writeTerminalInput !== 'function') {
          return failure(TERMINAL_INPUT_FAILED, 'No SSH terminal service is available');
        }
        if (scopeDeniesSession(service, payloadProjectKey(payload), validation.value.sessionId)) {
          return failure(NOT_FOUND, `No active SSH terminal session ${validation.value.sessionId}`);
        }
        try {
          const result = await service.writeTerminalInput(validation.value.sessionId, validation.value.data);
          const bytesWritten = result !== null && typeof result === 'object' && Number.isInteger(result.bytesWritten)
            ? result.bytesWritten
            : validation.value.data.length;
          return { ok: true, value: { bytesWritten } };
        } catch (error) {
          const code = typeof error?.code === 'string'
            && (error.code.startsWith('ssh/') || error.code.startsWith('session/'))
            ? error.code
            : TERMINAL_INPUT_FAILED;
          return failure(code, errorMessage(error));
        }
      }

      case 'ssh/terminal/resize': {
        const validation = validateTerminalResizePayload(payload);
        if (!validation.ok) return failure(validation.code ?? TERMINAL_VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.resizeTerminal !== 'function') {
          return failure(TERMINAL_RESIZE_FAILED, 'No SSH terminal service is available');
        }
        if (scopeDeniesSession(service, payloadProjectKey(payload), validation.value.sessionId)) {
          return failure(NOT_FOUND, `No active SSH terminal session ${validation.value.sessionId}`);
        }
        try {
          const result = service.resizeTerminal(validation.value.sessionId, validation.value.cols, validation.value.rows);
          return {
            ok: true,
            value: {
              cols: Number.isInteger(result?.cols) ? result.cols : validation.value.cols,
              rows: Number.isInteger(result?.rows) ? result.rows : validation.value.rows,
            },
          };
        } catch (error) {
          const code = typeof error?.code === 'string'
            && (error.code.startsWith('ssh/') || error.code.startsWith('session/'))
            ? error.code
            : TERMINAL_RESIZE_FAILED;
          return failure(code, errorMessage(error));
        }
      }

      case 'ssh/terminal/active': {
        const validation = validateTerminalActivePayload(payload);
        if (!validation.ok) return failure(validation.code ?? TERMINAL_VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.setActiveSshTerminal !== 'function') {
          return failure('ssh/unavailable', 'No SSH terminal service is available');
        }
        const projectKey = payloadProjectKey(payload);
        if (scopeDeniesSession(service, projectKey, validation.value.sessionId)) {
          return failure(NOT_FOUND, `No active SSH terminal session ${validation.value.sessionId}`);
        }
        const active = service.setActiveSshTerminal(validation.value.sessionId, { projectKey });
        if (active !== true) {
          return failure(NOT_FOUND, `No active SSH terminal session ${validation.value.sessionId}`);
        }
        return { ok: true, value: { sessionId: validation.value.sessionId, active: true } };
      }

      case 'ssh/terminal/archive-now': {
        const validation = validateTerminalArchivePayload(payload);
        if (!validation.ok) return failure(validation.code ?? TERMINAL_VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.archiveSshTerminal !== 'function') {
          return failure('ssh/archive-unavailable', 'No SSH terminal archive service is available');
        }
        if (scopeDeniesSession(service, payloadProjectKey(payload), validation.value.sessionId)) {
          return failure(NOT_FOUND, `No active SSH terminal session ${validation.value.sessionId}`);
        }
        try {
          const archive = await service.archiveSshTerminal(validation.value.sessionId);
          return {
            ok: true,
            value: {
              archived: true,
              sessionId: validation.value.sessionId,
              name: typeof archive?.name === 'string' ? archive.name : '',
              lines: Array.isArray(archive?.lines) ? archive.lines.length : 0,
            },
          };
        } catch (error) {
          const code = typeof error?.code === 'string' && error.code.startsWith('ssh/')
            ? error.code
            : 'ssh/archive-failed';
          return failure(code, errorMessage(error));
        }
      }

      case 'ssh/guard/get': {
        if (commandGuard === null || typeof commandGuard.snapshot !== 'function') {
          return failure('ssh/guard-unavailable', 'SSH command guard is unavailable');
        }
        return { ok: true, value: { guard: commandGuard.snapshot() } };
      }

      case 'ssh/guard/set': {
        if (commandGuard === null || typeof commandGuard.update !== 'function') {
          return failure('ssh/guard-unavailable', 'SSH command guard is unavailable');
        }
        const validation = validateGuardPatchPayload(payload);
        if (!validation.ok) return failure(validation.code ?? SSH_VALIDATION_FAILED, validation.message);
        try {
          return { ok: true, value: { guard: commandGuard.update(validation.value) } };
        } catch (error) {
          return failure('ssh/guard-save-failed', errorMessage(error));
        }
      }

      case 'ssh/terminal/archive': {
        const validation = validateTerminalArchivePayload(payload);
        if (!validation.ok) return failure(validation.code ?? TERMINAL_VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.getSshTerminalArchive !== 'function') {
          return failure('ssh/archive-unavailable', 'No SSH terminal archive service is available');
        }
        try {
          const archive = await service.getSshTerminalArchive(validation.value.sessionId);
          if (archive === null || archive === undefined) {
            return failure('ssh/archive-not-found', `No archived terminal session ${validation.value.sessionId}`);
          }
          // An archive carries its own project, so the record decides — not the
          // live session, which is already gone by the time anyone reads it.
          const visibility = payloadProjectKey(payload);
          const allowed = visibility === undefined
            || (typeof visibility === 'string'
              ? scopeAllows(archive.projectKey, visibility)
              : entryVisible(archive, visibility));
          if (!allowed) {
            return failure('ssh/archive-not-found', `No archived terminal session ${validation.value.sessionId}`);
          }
          return { ok: true, value: { archive } };
        } catch (error) {
          return failure('ssh/archive-failed', errorMessage(error));
        }
      }

      case 'session/close': {
        const validation = validateClosePayload(payload);
        if (!validation.ok) return failure(VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.close !== 'function') {
          return failure(CLOSE_FAILED, 'No serial session service is available');
        }
        try {
          const closed = await service.close(validation.value);
          if (closed === false) {
            return failure(NOT_FOUND, `No active session ${validation.value}`);
          }
          return { ok: true, value: { closed: true } };
        } catch (error) {
          // The code is unchanged; the message is what the panel shows for a
          // close it has no copy for, so it must say what to do next.
          // 调用方拿不到 cause 就分不清「句柄没交还」与「端口打不开」；这里只加字段。
          const code = serviceErrorCode(error, CLOSE_FAILED);
          const details = errorDetails(error);
          logger?.warn?.(`[serial-log] session/close failed: code=${code} cause=${details?.cause ?? 'unknown'}`);
          return failure(code, operationErrorMessage(error), { details });
        }
      }

      case 'session/current': {
        let projectKey;
        try {
          projectKey = resolveProjectKey(payload?.projectKey);
        } catch {
          return failure(TERMINAL_VALIDATION_FAILED, 'projectKey must be a non-empty string');
        }
        if (service === undefined || typeof service.getActiveSession !== 'function') {
          return { ok: true, value: { projectKey, session: null } };
        }
        const active = service.getActiveSession();
        return {
          ok: true,
          value: { projectKey, session: active === null || active === undefined ? null : sessionInfo(active) },
        };
      }

      case 'session/list': {
        // Omitting the key means the default project, never "every project".
        // A caller that sends nothing is treated as belonging to the default
        // project, which is what keeps an agent in one project from listing
        // another's sessions. A null visibility is "the caller named nothing",
        // not "no filter": treating it as a scope would widen the list to
        // every project.
        let options;
        let projectKey;
        try {
          const visibility = payloadProjectKey(payload);
          options = visibility === undefined || visibility === null
            ? { projectKey: resolveProjectKey(payload?.projectKey) }
            : (typeof visibility === 'string' ? { projectKey: visibility } : { scope: visibility });
          projectKey = options.scope === undefined ? options.projectKey : options.scope.projectKey;
        } catch {
          return failure(TERMINAL_VALIDATION_FAILED, 'projectKey must be a non-empty string');
        }
        // The caller's project is a Host fact. The response reports the exact
        // key this list was filtered by, so the panel can scope its local
        // state (history, devices, adopt re-checks) without guessing one.
        if (service === undefined || typeof service.listSessions !== 'function') {
          return { ok: true, value: { projectKey, sessions: [] } };
        }
        try {
          const sessions = service.listSessions(options);
          return { ok: true, value: { projectKey, sessions: Array.isArray(sessions) ? sessions : [] } };
        } catch (error) {
          return failure(LIST_SESSIONS_FAILED, errorMessage(error));
        }
      }

      case 'session/write': {
        const validation = validateWritePayload(payload);
        if (!validation.ok) return failure(VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.write !== 'function') {
          return failure(WRITE_FAILED, 'No serial session service is available');
        }
        try {
          const result = await service.write(validation.value.sessionId, validation.value.data);
          if (result === false) {
            return failure(NOT_FOUND, `No active session ${validation.value.sessionId}`);
          }
          const bytesWritten = result !== null && typeof result === 'object' && Number.isInteger(result.bytesWritten)
            ? result.bytesWritten
            : validation.value.data.length;
          return { ok: true, value: { bytesWritten } };
        } catch (error) {
          return failure(serviceErrorCode(error, WRITE_FAILED), errorMessage(error));
        }
      }

      case 'logs/prune': {
        const scope = strictLogScope();
        if (scope.error) return scope.error;
        const validation = validateLogsPrunePayload(payload);
        if (!validation.ok) return failure(VALIDATION_FAILED, validation.message);
        const archive = logArchiveOf();
        if (archive === null || typeof archive.prune !== 'function') {
          return failure('session/log-archive-unavailable', 'Serial log archive is unavailable');
        }
        try {
          const summary = await archive.prune({
            projectKey: scope.projectKey,
            ...validation.value.days === undefined ? {} : { days: validation.value.days },
            ...validation.value.maxBytes === undefined ? {} : { maxBytes: validation.value.maxBytes },
            dryRun: validation.value.dryRun,
            // 活动会话由服务给：RPC 层不许猜「哪些还开着」。
            activeSessionIds: typeof service?.listOpenSessionIds === 'function'
              ? service.listOpenSessionIds()
              : [],
          });
          return { ok: true, value: summary };
        } catch (error) {
          return failure(
            serviceErrorCode(error, 'session/prune-failed'),
            errorMessage(error),
            { details: error?.details },
          );
        }
      }

      case 'logs/read': {
        const scope = strictLogScope();
        if (scope.error) return scope.error;
        const validation = validateLogsReadPayload(payload);
        if (!validation.ok) return failure(VALIDATION_FAILED, validation.message);
        const archive = logArchiveOf();
        if (archive === null || typeof archive.read !== 'function') {
          return failure('session/log-archive-unavailable', 'Serial log archive is unavailable');
        }
        try {
          return {
            ok: true,
            value: await archive.read({
              projectKey: scope.projectKey,
              sessionId: validation.value.sessionId,
              offsetBytes: validation.value.offsetBytes,
              maxBytes: validation.value.maxBytes,
              ...validation.value.directoryName === null ? {} : { directoryName: validation.value.directoryName },
            }),
          };
        } catch (error) {
          return failure(
            serviceErrorCode(error, 'session/log-read-failed'),
            errorMessage(error),
            { details: error?.details },
          );
        }
      }

      case 'logs/sessions': {
        const scope = strictLogScope();
        if (scope.error) return scope.error;
        const archive = logArchiveOf();
        if (archive === null || typeof archive.listSessions !== 'function') {
          return failure('session/log-archive-unavailable', 'Serial log archive is unavailable');
        }
        try {
          return { ok: true, value: { sessions: await archive.listSessions({ projectKey: scope.projectKey }) } };
        } catch (error) {
          return failure(
            serviceErrorCode(error, 'session/log-read-failed'),
            errorMessage(error),
            { details: error?.details },
          );
        }
      }

      /**
       * 生效设置的只读通道（item 27）。
       *
       * 界面不许自己猜默认值：保留天数这类设置必须显示 Host 真正在用的值。这里只
       * 读归档实例的 `settings`，不接受任何写入；归档不可用时如实失败，而不是回
       * 落到前端默认值。
       */
      case 'logs/settings': {
        const archive = logArchiveOf();
        const settings = archive !== null && typeof archive === 'object' ? archive.settings : undefined;
        if (settings === null || typeof settings !== 'object') {
          return failure('session/log-archive-unavailable', 'Serial log archive settings are unavailable');
        }
        return { ok: true, value: { settings: { ...settings } } };
      }

      case 'ssh/profiles/list': {
        const validation = validateProfileListPayload(payload);
        if (!validation.ok) return failure(SSH_VALIDATION_FAILED, validation.message);
        const profileService = profileServiceOf();
        if (profileService === null || typeof profileService.list !== 'function') {
          return failure('ssh/profile-service-unavailable', 'SSH profile service is unavailable');
        }
        try {
          return { ok: true, value: await profileService.list(validation.value) };
        } catch (error) {
          return failure(profileServiceErrorCode(error), errorMessage(error));
        }
      }

      case 'ssh/profiles/create': {
        const validation = validateProfileCreatePayload(payload);
        if (!validation.ok) return failure(SSH_VALIDATION_FAILED, validation.message);
        const profileService = profileServiceOf();
        if (profileService === null || typeof profileService.create !== 'function') {
          return failure('ssh/profile-service-unavailable', 'SSH profile service is unavailable');
        }
        try {
          return { ok: true, value: { profile: await profileService.create(validation.value) } };
        } catch (error) {
          return failure(profileServiceErrorCode(error), errorMessage(error));
        }
      }

      case 'ssh/profiles/update': {
        const validation = validateProfileUpdatePayload(payload);
        if (!validation.ok) return failure(SSH_VALIDATION_FAILED, validation.message);
        const profileService = profileServiceOf();
        if (profileService === null || typeof profileService.update !== 'function') {
          return failure('ssh/profile-service-unavailable', 'SSH profile service is unavailable');
        }
        try {
          return { ok: true, value: { profile: await profileService.update(validation.value) } };
        } catch (error) {
          return failure(profileServiceErrorCode(error), errorMessage(error));
        }
      }

      case 'ssh/profiles/delete': {
        const validation = validateProfileDeletePayload(payload);
        if (!validation.ok) return failure(SSH_VALIDATION_FAILED, validation.message);
        const profileService = profileServiceOf();
        if (profileService === null || typeof profileService.delete !== 'function') {
          return failure('ssh/profile-service-unavailable', 'SSH profile service is unavailable');
        }
        try {
          return { ok: true, value: await profileService.delete(validation.value) };
        } catch (error) {
          return failure(profileServiceErrorCode(error), errorMessage(error));
        }
      }

      case 'ssh/profiles/repair': {
        const validation = validateProfileKeyActionPayload(payload, 'repair');
        if (!validation.ok) return failure(SSH_VALIDATION_FAILED, validation.message);
        const profileService = profileServiceOf();
        if (profileService === null || typeof profileService.repair !== 'function') {
          return failure('ssh/profile-service-unavailable', 'SSH profile service is unavailable');
        }
        try {
          return { ok: true, value: { profile: await profileService.repair(validation.value) } };
        } catch (error) {
          return failure(profileServiceErrorCode(error), errorMessage(error));
        }
      }

      case 'ssh/profiles/rotate': {
        const validation = validateProfileKeyActionPayload(payload, 'rotate');
        if (!validation.ok) return failure(SSH_VALIDATION_FAILED, validation.message);
        const profileService = profileServiceOf();
        if (profileService === null || typeof profileService.rotate !== 'function') {
          return failure('ssh/profile-service-unavailable', 'SSH profile service is unavailable');
        }
        try {
          return { ok: true, value: { profile: await profileService.rotate(validation.value) } };
        } catch (error) {
          return failure(profileServiceErrorCode(error), errorMessage(error));
        }
      }

      case 'ssh/host-key/changes': {
        const validation = validateHostKeyChangesPayload(payload);
        if (!validation.ok) return failure(SSH_VALIDATION_FAILED, validation.message);
        const profileService = profileServiceOf();
        if (profileService === null || typeof profileService.listHostKeyChanges !== 'function') {
          return failure('ssh/profile-service-unavailable', 'SSH profile service is unavailable');
        }
        try {
          return { ok: true, value: { changes: await profileService.listHostKeyChanges(validation.value) } };
        } catch (error) {
          return failure(profileServiceErrorCode(error), errorMessage(error));
        }
      }

      case 'ssh/profiles/audit': {
        const validation = validateHostKeyChangesPayload(payload);
        if (!validation.ok) return failure(SSH_VALIDATION_FAILED, validation.message);
        const profileService = profileServiceOf();
        if (profileService === null || typeof profileService.listAudit !== 'function') {
          return failure('ssh/profile-service-unavailable', 'SSH profile service is unavailable');
        }
        try {
          return { ok: true, value: { events: await profileService.listAudit(validation.value) } };
        } catch (error) {
          return failure(profileServiceErrorCode(error), errorMessage(error));
        }
      }

      default:
        return failure(UNKNOWN_ENDPOINT, `Unknown Serial Log RPC endpoint: ${String(endpoint)}`);
    }
  };
}

/**
 * Adapt one short-endpoint RPC handler to a Connection exact Fetch route.
 * The client sends `{ type: 'client-request', rpcId, method, payload }`;
 * the response wraps the handler result in the matching server envelope.
 *
 * @param {{
 *   handler: (endpoint: string, payload: unknown, signal: AbortSignal | undefined, peer: unknown) => Promise<object>,
 *   method?: string,
 *   endpoint?: string,
 * }} options
 * @returns {(request: Request) => Promise<Response>}
 */
export function createSerialLogFetchHandler({
  handler,
  method = SERIAL_LOG_METHOD,
  endpoint,
} = {}) {
  if (typeof handler !== 'function') {
    throw new TypeError('createSerialLogFetchHandler requires an RPC handler function');
  }
  if (typeof method !== 'string' || method.length === 0) {
    throw new TypeError('createSerialLogFetchHandler requires a method string');
  }
  const shortEndpoint = endpoint ?? (method.startsWith('serialLog/') ? method.slice('serialLog/'.length) : 'ports/list');
  if (typeof shortEndpoint !== 'string' || shortEndpoint.length === 0) {
    throw new TypeError('createSerialLogFetchHandler requires an endpoint string');
  }

  return async function fetchSerialLogRoute(request) {
    if (request.method !== 'POST') {
      return new Response('method not allowed', { status: 405 });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return invalidRequestResponse();
    }

    if (
      body === null
      || typeof body !== 'object'
      || body.type !== 'client-request'
      || typeof body.rpcId !== 'string'
      || body.method !== method
    ) {
      return invalidRequestResponse(body?.rpcId);
    }

    const result = await handler(shortEndpoint, body.payload, request.signal, undefined);
    return Response.json({
      type: 'server-response',
      rpcId: body.rpcId,
      result,
    });
  };
}

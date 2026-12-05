import { normalizeSshOptions } from './ssh-session.js';

const LIST_FAILED = 'port/list-failed';
const OPEN_FAILED = 'session/open-failed';
const SSH_OPEN_FAILED = 'ssh/open-failed';
const SSH_VALIDATION_FAILED = 'ssh/validation-failed';
const CLOSE_FAILED = 'session/close-failed';
const VALIDATION_FAILED = 'session/validation-failed';
const NOT_FOUND = 'session/not-found';
const WRITE_FAILED = 'session/write-failed';
const LIST_SESSIONS_FAILED = 'session/list-failed';
const UNKNOWN_ENDPOINT = 'serialLog/unknown-endpoint';
const INVALID_REQUEST_RPC_ID = 'invalid-request';
const MAX_WRITE_BYTES = 1024 * 1024;
const WRITE_ENCODINGS = ['utf8', 'hex', 'base64'];
const DATA_BITS_VALUES = [5, 6, 7, 8];
const PARITY_VALUES = ['none', 'even', 'odd'];
const FLOW_VALUES = ['none', 'rtscts'];
const PRESENCE_POLICIES = ['strict', 'intermittent'];

function isDeviceErrorCode(code) {
  return typeof code === 'string' && (code.startsWith('session/') || code.startsWith('port/') || code.startsWith('device/'));
}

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
    path: '/api/serialLog/ssh/open',
    method: 'serialLog/ssh/open',
    endpoint: 'ssh/open',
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
    path: '/api/serialLog/flash/approval',
    method: 'serialLog/flash/approval',
    endpoint: 'flash/approval',
  }),
]);

function failure(code, message) {
  return {
    ok: false,
    error: {
      code,
      message,
      details: {},
    },
  };
}

function invalidRequestResponse(rpcId) {
  return Response.json({
    type: 'server-response',
    rpcId: typeof rpcId === 'string' ? rpcId : INVALID_REQUEST_RPC_ID,
    result: failure('gateway/bad-request', 'invalid client-request message'),
  }, { status: 400 });
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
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

function validateSshOpenPayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, code: SSH_VALIDATION_FAILED, message: 'ssh/open payload must be an object' };
  }

  let value;
  try {
    value = normalizeSshOptions(payload);
  } catch (error) {
    return { ok: false, code: SSH_VALIDATION_FAILED, message: errorMessage(error) };
  }

  for (const name of ['maxLines', 'maxBytes']) {
    const field = payload[name];
    if (field !== undefined && (!Number.isInteger(field) || field <= 0)) {
      return { ok: false, code: SSH_VALIDATION_FAILED, message: `${name} must be a positive integer` };
    }
  }

  return {
    ok: true,
    value: {
      ...value,
      ...payload.maxLines === undefined ? {} : { maxLines: payload.maxLines },
      ...payload.maxBytes === undefined ? {} : { maxBytes: payload.maxBytes },
    },
  };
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

function validateApprovalPayload(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, message: 'flash/approval payload must be an object' };
  }
  if (typeof payload.token !== 'string' || payload.token.trim().length === 0) {
    return { ok: false, message: 'flash/approval requires a non-empty token' };
  }
  if (payload.decision !== 'allow-once' && payload.decision !== 'reject') {
    return { ok: false, message: 'flash/approval decision must be allow-once or reject' };
  }
  return {
    ok: true,
    value: {
      token: payload.token.trim(),
      decision: payload.decision,
    },
  };
}

function sessionInfo(session) {
  if (session !== null && typeof session === 'object' && typeof session.getInfo === 'function') {
    return session.getInfo();
  }
  return session;
}

/**
 * Create the Host-side RPC dispatcher for all Serial Log endpoints.
 * `ports/list` is read-only; session endpoints delegate to the multi-session
 * service.
 *
 * @param {{
 *   catalog?: { list: (options?: { signal?: AbortSignal, peer?: unknown }) => Promise<Array<object>> },
 *   service?: { open: Function, openSsh?: Function, close: Function, listSessions?: Function, write?: Function },
 * }} options
 * @returns {(endpoint: string, payload: unknown, signal: AbortSignal | undefined, peer: unknown) => Promise<object>}
 */
export function createSerialLogRpcHandler({ catalog, service } = {}) {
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

  return async function handleSerialLogRpc(endpoint, payload, signal, peer) {
    switch (endpoint) {
      case 'ports/list': {
        if (catalog === undefined) return failure(LIST_FAILED, 'No port catalog is available');
        try {
          const ports = await catalog.list({ signal, peer });
          return { ok: true, value: { ports } };
        } catch (error) {
          return failure(LIST_FAILED, errorMessage(error));
        }
      }

      case 'session/open': {
        const validation = validateOpenPayload(payload);
        if (!validation.ok) return failure(VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.open !== 'function') {
          return failure(OPEN_FAILED, 'No serial session service is available');
        }
        try {
          const session = await service.open(validation.value);
          return { ok: true, value: { session: sessionInfo(session) } };
        } catch (error) {
          return failure(isDeviceErrorCode(error?.code) ? error.code : OPEN_FAILED, errorMessage(error));
        }
      }

      case 'ssh/open': {
        const validation = validateSshOpenPayload(payload);
        if (!validation.ok) return failure(validation.code ?? SSH_VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.openSsh !== 'function') {
          return failure(SSH_OPEN_FAILED, 'No SSH session service is available');
        }
        try {
          const session = await service.openSsh(validation.value);
          return { ok: true, value: { session: sessionInfo(session) } };
        } catch (error) {
          const code = typeof error?.code === 'string'
            && (error.code.startsWith('ssh/') || error.code.startsWith('session/'))
            ? error.code
            : SSH_OPEN_FAILED;
          return failure(code, errorMessage(error));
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
          return failure(isDeviceErrorCode(error?.code) ? error.code : CLOSE_FAILED, errorMessage(error));
        }
      }

      case 'session/current': {
        if (service === undefined || typeof service.getActiveSession !== 'function') {
          return { ok: true, value: { session: null } };
        }
        const active = service.getActiveSession();
        return { ok: true, value: { session: active === null || active === undefined ? null : sessionInfo(active) } };
      }

      case 'session/list': {
        if (service === undefined || typeof service.listSessions !== 'function') {
          return { ok: true, value: { sessions: [] } };
        }
        try {
          const sessions = service.listSessions();
          return { ok: true, value: { sessions: Array.isArray(sessions) ? sessions : [] } };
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
          return failure(isDeviceErrorCode(error?.code) ? error.code : WRITE_FAILED, errorMessage(error));
        }
      }

      case 'flash/approval': {
        const validation = validateApprovalPayload(payload);
        if (!validation.ok) return failure(VALIDATION_FAILED, validation.message);
        if (service === undefined || typeof service.resolveApproval !== 'function') {
          return failure('flash/approval-unavailable', 'Panel approval is unavailable');
        }
        const resolved = service.resolveApproval(validation.value.token, validation.value.decision);
        if (resolved !== true) {
          return failure('flash/approval-not-found', 'Approval token is unknown or already resolved');
        }
        return { ok: true, value: { resolved: true } };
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

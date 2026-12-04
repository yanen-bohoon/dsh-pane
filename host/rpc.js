const LIST_FAILED = 'port/list-failed';
const OPEN_FAILED = 'session/open-failed';
const CLOSE_FAILED = 'session/close-failed';
const VALIDATION_FAILED = 'session/validation-failed';
const NOT_FOUND = 'session/not-found';
const UNKNOWN_ENDPOINT = 'serialLog/unknown-endpoint';
const INVALID_REQUEST_RPC_ID = 'invalid-request';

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
  if (path.length === 0) {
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

  if (payload.stableId !== undefined && (typeof payload.stableId !== 'string' || payload.stableId.trim().length === 0)) {
    return { ok: false, message: 'session/open stableId must be a non-empty string' };
  }

  if (payload.autoReconnect !== undefined && typeof payload.autoReconnect !== 'boolean') {
    return { ok: false, message: 'session/open autoReconnect must be a boolean' };
  }

  if (payload.maxLines !== undefined && (!Number.isInteger(payload.maxLines) || payload.maxLines <= 0)) {
    return { ok: false, message: 'session/open maxLines must be a positive integer' };
  }

  if (payload.maxBytes !== undefined && (!Number.isInteger(payload.maxBytes) || payload.maxBytes <= 0)) {
    return { ok: false, message: 'session/open maxBytes must be a positive integer' };
  }

  return {
    ok: true,
    value: {
      path,
      baudRate: payload.baudRate,
      ...payload.kind === undefined ? {} : { kind: payload.kind },
      ...payload.stableId === undefined ? {} : { stableId: payload.stableId.trim() },
      ...payload.autoReconnect === undefined ? {} : { autoReconnect: payload.autoReconnect },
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
 * `ports/list` is read-only; `session/open` and `session/close` delegate to
 * the single-session service.
 *
 * @param {{
 *   catalog?: { list: (options?: { signal?: AbortSignal, peer?: unknown }) => Promise<Array<object>> },
 *   service?: { open: Function, close: Function },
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
          const code = typeof error?.code === 'string'
            && (error.code.startsWith('session/') || error.code.startsWith('port/'))
            ? error.code
            : OPEN_FAILED;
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
          const code = typeof error?.code === 'string' && error.code.startsWith('session/')
            ? error.code
            : CLOSE_FAILED;
          return failure(code, errorMessage(error));
        }
      }

      case 'session/current': {
        if (service === undefined || typeof service.getActiveSession !== 'function') {
          return { ok: true, value: { session: null } };
        }
        const active = service.getActiveSession();
        return { ok: true, value: { session: active === null || active === undefined ? null : sessionInfo(active) } };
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

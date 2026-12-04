const LIST_FAILED = 'port/list-failed';
const UNKNOWN_ENDPOINT = 'serialLog/unknown-endpoint';

export const SERIAL_LOG_ROUTE_PATH = '/api/serialLog/ports/list';
export const SERIAL_LOG_METHOD = 'serialLog/ports/list';
const INVALID_REQUEST_RPC_ID = 'invalid-request';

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

/**
 * Create the Host-side RPC handler for the Serial Log connection channel.
 * Only `ports/list` is supported in this slice; connection and log streaming
 * endpoints belong to later issues.
 *
 * @param {{ catalog: { list: (options?: { signal?: AbortSignal, peer?: unknown }) => Promise<Array<object>> } }} options
 * @returns {(endpoint: string, payload: unknown, signal: AbortSignal | undefined, peer: unknown) => Promise<object>}
 */
export function createSerialLogRpcHandler({ catalog } = {}) {
  if (catalog === null || typeof catalog !== 'object' || typeof catalog.list !== 'function') {
    throw new TypeError('createSerialLogRpcHandler requires a catalog with a list function');
  }

  return async function handleSerialLogRpc(endpoint, payload, signal, peer) {
    if (endpoint !== 'ports/list') {
      return failure(UNKNOWN_ENDPOINT, `Unknown Serial Log RPC endpoint: ${String(endpoint)}`);
    }

    try {
      const ports = await catalog.list({ signal, peer });
      return { ok: true, value: { ports } };
    } catch (error) {
      return failure(LIST_FAILED, error instanceof Error ? error.message : String(error));
    }
  };
}

/**
 * Adapt the short-endpoint RPC handler to the exact Connection Fetch route.
 * The client sends `{ type: 'client-request', rpcId, method, payload }`;
 * the response wraps the handler result in the matching server envelope.
 *
 * @param {{ handler: (endpoint: string, payload: unknown, signal: AbortSignal | undefined, peer: unknown) => Promise<object> }} options
 * @returns {(request: Request) => Promise<Response>}
 */
export function createSerialLogFetchHandler({ handler } = {}) {
  if (typeof handler !== 'function') {
    throw new TypeError('createSerialLogFetchHandler requires an RPC handler function');
  }

  return async function fetchSerialLogPorts(request) {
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
      || body.method !== SERIAL_LOG_METHOD
    ) {
      return invalidRequestResponse(body?.rpcId);
    }

    const result = await handler('ports/list', body.payload, request.signal, undefined);
    return Response.json({
      type: 'server-response',
      rpcId: body.rpcId,
      result,
    });
  };
}

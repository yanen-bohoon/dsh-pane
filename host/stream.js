export const SERIAL_LOG_STREAM_PATH = '/serialLog/stream';

// A slow renderer must not make the Host retain unlimited WebSocket frames.
// Data frames are disposable because a fresh subscriber gets a snapshot of the
// bounded ring buffer; snapshots themselves are always attempted.
const MAX_WS_BUFFERED_BYTES = 8 * 1024 * 1024;

function rejectUpgrade(socket, status) {
  const reason = status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : 'Forbidden';
  try {
    if (typeof socket.write === 'function') {
      socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    }
  } finally {
    if (typeof socket.destroy === 'function') socket.destroy();
  }
}

function closeWithoutSession(ws) {
  try {
    if (typeof ws.close === 'function') ws.close(1008, 'session not found');
  } catch {
    // The peer may already have gone away.
  }
}

/**
 * Register the authenticated WebSocket log stream.
 *
 * The upgrade is admitted through Connection's existing authenticated bridge;
 * the WebSocket server itself is `noServer`, so the only HTTP entry point is
 * this exact upgrade route registered on the DSH web server.
 *
 * @param {{
 *   webServer: { registerUpgrade: (route: { path: string, handler: Function }) => Function },
 *   connection: { admitConnection: (request: object) => { peer?: unknown, release?: Function, rejection?: number } },
 *   service: { subscribe: (sessionId: string, listener: (frame: object) => void) => Function },
 *   WebSocketServer: new (options: { noServer: true }) => { handleUpgrade: Function, close?: Function },
 * }} options
 * @returns {() => void}
 */
export function registerSerialLogStream({ webServer, connection, service, WebSocketServer, resolveCallerScope = null } = {}) {
  if (webServer === null || typeof webServer !== 'object' || typeof webServer.registerUpgrade !== 'function') {
    throw new TypeError('registerSerialLogStream requires webServer.registerUpgrade');
  }
  if (connection === null || typeof connection !== 'object' || typeof connection.admitConnection !== 'function') {
    throw new TypeError('registerSerialLogStream requires connection.admitConnection');
  }
  if (service === null || typeof service !== 'object' || typeof service.subscribe !== 'function') {
    throw new TypeError('registerSerialLogStream requires service.subscribe');
  }
  if (typeof WebSocketServer !== 'function') {
    throw new TypeError('registerSerialLogStream requires a WebSocketServer constructor');
  }

  const wss = new WebSocketServer({ noServer: true });

  const handler = async (request, socket, head) => {
    let admission;
    try {
      admission = await connection.admitConnection(request);
    } catch {
      rejectUpgrade(socket, 403);
      return;
    }

    if (admission === null || typeof admission !== 'object' || 'rejection' in admission) {
      const status = admission?.rejection === 401 ? 401 : 403;
      rejectUpgrade(socket, status);
      return;
    }

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      try {
        void admission.release?.();
      } catch {
        // Releasing an already-closed peer is harmless.
      }
    };

    if (typeof socket.once === 'function') socket.once('close', release);

    let sessionId = null;
    let projectKey = null;
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      sessionId = url.searchParams.get('sessionId');
      // The caller names a DSH Session; the Host derives the project from it so
      // a client that sends no key, or a stale one, cannot stream across projects.
      const derived = typeof resolveCallerScope === 'function'
        ? resolveCallerScope(url.searchParams.get('dshSessionId'))
        : null;
      projectKey = typeof derived === 'string' && derived !== '' ? derived : url.searchParams.get('projectKey');
    } catch {
      sessionId = null;
      projectKey = null;
    }

    try {
      wss.handleUpgrade(request, socket, head, (ws) => {
        let unsubscribe = null;
        let cleanedUp = false;
        const cleanup = () => {
          if (cleanedUp) return;
          cleanedUp = true;
          try {
            unsubscribe?.();
          } catch {
            // Subscription cleanup must not break the WebSocket close path.
          }
          release();
        };

        if (typeof ws.on === 'function') {
          ws.on('close', cleanup);
          ws.on('error', cleanup);
        }

        if (typeof sessionId !== 'string' || sessionId.length === 0) {
          closeWithoutSession(ws);
          cleanup();
          return;
        }

        try {
          unsubscribe = service.subscribe(sessionId, (frame) => {
            try {
              if (frame?.type !== 'snapshot'
                && typeof ws.bufferedAmount === 'number'
                && ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) {
                return;
              }
              ws.send(JSON.stringify(frame));
            } catch {
              // A closed socket ends through its close/error handler.
            }
          }, { projectKey });
        } catch {
          closeWithoutSession(ws);
          cleanup();
        }
      });
    } catch {
      release();
      rejectUpgrade(socket, 400);
    }
  };

  const disposeRoute = webServer.registerUpgrade({
    path: SERIAL_LOG_STREAM_PATH,
    handler,
  });

  return () => {
    try {
      wss.close?.();
    } catch {
      // A server with no listening socket may throw on close.
    }
    disposeRoute?.();
  };
}

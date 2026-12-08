export const SSH_TERMINAL_STREAM_PATH = '/serialLog/ssh/terminal/stream';

// Raw terminal output is disposable: a slow renderer is skipped instead of
// making the Host retain WebSocket frames without bound. Reconnect/subscribe
// starts with the session's bounded replay buffer and/or headless screen
// snapshot. Control frames are tiny and always attempted.
const DEFAULT_MAX_WS_BUFFERED_BYTES = 8 * 1024 * 1024;
const DEFAULT_STATS_INTERVAL_MS = 500;
// A single PTY chunk is normally <= 64 KiB. Splitting larger chunks keeps one
// send from pushing a connection far past the backpressure threshold.
const DEFAULT_MAX_FRAME_BYTES = 256 * 1024;

function rejectUpgrade(socket, status) {
  const reason = status === 401 ? 'Unauthorized' : 'Forbidden';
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

function sendJson(ws, frame) {
  try {
    ws.send(JSON.stringify(frame));
    return true;
  } catch {
    // A closed socket ends through its close/error handler.
    return false;
  }
}

function sendBinary(ws, chunk) {
  try {
    if (typeof ws.send !== 'function') return false;
    ws.send(chunk, { binary: true });
    return true;
  } catch {
    // A closed socket ends through its close/error handler.
    return false;
  }
}

function positiveInteger(value, fallback, name) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
  return value;
}

function nonNegativeInteger(value, fallback, name) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 0) {
    throw new TypeError(`${name} must be a non-negative integer`);
  }
  return value;
}

/**
 * Register the authenticated raw SSH terminal WebSocket.
 *
 * Protocol:
 *  - JSON control frames: `ready`, `screen`, `resize`, `state`, `exit`,
 *    `input-state`, and `stats`. `screen` carries a serialized xterm snapshot
 *    used to rebuild the view on refresh/reconnect; old clients ignore the
 *    unknown frame. `stats` is emitted when raw output was skipped because the
 *    socket was backpressured, and carries both per-connection counters and
 *    the owning session's bounded-buffer counters. A client that missed output
 *    can reconnect with `?screen=1` and restore the complete headless screen.
 *  - Binary frames: raw PTY bytes (both replay and live output). Clients that
 *    request `?screen=1` skip the legacy replay and receive `screen` before any
 *    live binary frame.
 *
 * Backpressure policy: before sending each binary slice, the connection's
 * `bufferedAmount` is checked against `maxBufferedBytes`. When it is over the
 * limit, the frame is skipped, counted on the connection and on the owning
 * session, and a throttled `stats` control frame is scheduled. The session's
 * PTY reader never waits for a WebSocket send or for the socket to drain.
 *
 * @param {{
 *   webServer: { registerUpgrade: (route: { path: string, handler: Function }) => Function },
 *   connection: { admitConnection: (request: object) => { peer?: unknown, release?: Function, rejection?: number } },
 *   service: {
 *     subscribeTerminal: (sessionId: string, listener: Function, options?: object) => Function,
 *     getTerminalStats?: (sessionId: string) => object | null,
 *     noteTerminalOutputDropped?: (sessionId: string, bytes: number) => boolean,
 *   },
 *   WebSocketServer: new (options: { noServer: true }) => { handleUpgrade: Function, close?: Function },
 *   maxBufferedBytes?: number,
 *   statsIntervalMs?: number,
 *   maxFrameBytes?: number,
 *   now?: () => number,
 * }} options
 * @returns {() => void}
 */
export function registerSshTerminalStream({
  webServer,
  connection,
  service,
  WebSocketServer,
  maxBufferedBytes,
  resolveCallerScope = null,
  statsIntervalMs,
  maxFrameBytes,
  now,
} = {}) {
  if (webServer === null || typeof webServer !== 'object' || typeof webServer.registerUpgrade !== 'function') {
    throw new TypeError('registerSshTerminalStream requires webServer.registerUpgrade');
  }
  if (connection === null || typeof connection !== 'object' || typeof connection.admitConnection !== 'function') {
    throw new TypeError('registerSshTerminalStream requires connection.admitConnection');
  }
  if (service === null || typeof service !== 'object' || typeof service.subscribeTerminal !== 'function') {
    throw new TypeError('registerSshTerminalStream requires service.subscribeTerminal');
  }
  if (typeof WebSocketServer !== 'function') {
    throw new TypeError('registerSshTerminalStream requires a WebSocketServer constructor');
  }
  const bufferedLimit = positiveInteger(maxBufferedBytes, DEFAULT_MAX_WS_BUFFERED_BYTES, 'maxBufferedBytes');
  const statsInterval = nonNegativeInteger(statsIntervalMs, DEFAULT_STATS_INTERVAL_MS, 'statsIntervalMs');
  const frameLimit = positiveInteger(maxFrameBytes, DEFAULT_MAX_FRAME_BYTES, 'maxFrameBytes');
  const clock = typeof now === 'function' ? now : Date.now;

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
    let screen = false;
    let projectKey = null;
    try {
      const params = new URL(request.url ?? '/', 'http://localhost').searchParams;
      sessionId = params.get('sessionId');
      const derived = typeof resolveCallerScope === 'function'
        ? resolveCallerScope(params.get('dshSessionId'))
        : null;
      projectKey = typeof derived === 'string' && derived !== '' ? derived : params.get('projectKey');
      // Upgraded clients ask for the serialized screen and skip raw replay.
      // Old clients omit the flag and keep the pre-0022 replay behaviour.
      screen = params.get('screen') === '1' || params.get('snapshot') === '1';
    } catch {
      sessionId = null;
      screen = false;
    }

    try {
      wss.handleUpgrade(request, socket, head, (ws) => {
        let unsubscribe = null;
        let cleanedUp = false;
        let statsTimer = null;
        let lastStatsAt = Number.NEGATIVE_INFINITY;
        let droppedOutputFrames = 0;
        let droppedOutputBytes = 0;
        let sentOutputFrames = 0;
        let sentOutputBytes = 0;

        const bufferedAmount = () => {
          const value = typeof ws.bufferedAmount === 'number' ? ws.bufferedAmount : 0;
          return Number.isFinite(value) && value > 0 ? value : 0;
        };

        const clearStatsTimer = () => {
          if (statsTimer === null) return;
          clearTimeout(statsTimer);
          statsTimer = null;
        };

        const cleanup = () => {
          if (cleanedUp) return;
          cleanedUp = true;
          clearStatsTimer();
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

        const sessionStats = () => {
          try {
            return typeof service.getTerminalStats === 'function'
              ? service.getTerminalStats(sessionId)
              : null;
          } catch {
            return null;
          }
        };

        const reportStats = () => {
          statsTimer = null;
          if (cleanedUp) return;
          lastStatsAt = clock();
          sendJson(ws, {
            type: 'stats',
            sessionId,
            stats: sessionStats(),
            connection: {
              bufferedAmount: bufferedAmount(),
              droppedOutputFrames,
              droppedOutputBytes,
              sentOutputFrames,
              sentOutputBytes,
            },
            // Top-level counters keep the frame easy to consume without
            // depending on the nested connection object.
            droppedOutputFrames,
            droppedOutputBytes,
          });
        };

        const scheduleStats = () => {
          if (cleanedUp || statsTimer !== null) return;
          if (statsInterval === 0) {
            reportStats();
            return;
          }
          const elapsed = clock() - lastStatsAt;
          const delay = Number.isFinite(elapsed) ? Math.max(0, statsInterval - elapsed) : 0;
          statsTimer = setTimeout(reportStats, delay);
          statsTimer.unref?.();
        };

        const recordDropped = (bytes) => {
          const value = Number.isFinite(bytes) && bytes > 0 ? Math.trunc(bytes) : 0;
          droppedOutputFrames += 1;
          droppedOutputBytes += value;
          // Per-session accounting makes one slow viewer visible to the
          // session/AI without affecting any other session's counters.
          try {
            service.noteTerminalOutputDropped?.(sessionId, value);
          } catch {
            // Accounting must never break the PTY output path.
          }
          scheduleStats();
        };

        const sendOutput = (chunk) => {
          let offset = 0;
          while (offset < chunk.length) {
            if (bufferedAmount() > bufferedLimit) {
              recordDropped(chunk.length - offset);
              return;
            }
            const length = Math.min(frameLimit, chunk.length - offset);
            const slice = chunk.subarray(offset, offset + length);
            if (!sendBinary(ws, slice)) {
              recordDropped(chunk.length - offset);
              return;
            }
            sentOutputFrames += 1;
            sentOutputBytes += length;
            offset += length;
          }
        };

        try {
          unsubscribe = service.subscribeTerminal(sessionId, (frame) => {
            if (frame === null || typeof frame !== 'object') return;
            if (frame.type === 'output') {
              let chunk = frame.chunk;
              if (!Buffer.isBuffer(chunk) && chunk instanceof Uint8Array) chunk = Buffer.from(chunk);
              if (!Buffer.isBuffer(chunk)) return;
              if (chunk.length > 0) sendOutput(chunk);
              return;
            }
            sendJson(ws, frame);
          }, { screen, projectKey });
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
    path: SSH_TERMINAL_STREAM_PATH,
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

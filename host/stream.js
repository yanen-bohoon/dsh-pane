import { readBackpressureTransition, READ_BACKPRESSURE_POLL_MS } from './read-backpressure.js';

export const SERIAL_LOG_STREAM_PATH = '/serialLog/stream';

// A slow renderer must not make the Host retain unlimited WebSocket frames.
// Data frames are disposable because a fresh subscriber gets a snapshot of the
// bounded ring buffer; snapshots themselves are always attempted.
//
// This is the last gate, not the first line of defence: source backpressure
// (below) pauses the serial read at READ_BACKPRESSURE_HIGH_WATERMARK_BYTES, so
// this branch should almost never fire. It stays because a consumer that never
// drains, or a service without backpressure, still must not grow the Host
// without bound.
const MAX_WS_BUFFERED_BYTES = 8 * 1024 * 1024;

/**
 * The frames that carry the per-connection stream accounting.
 *
 * A stalled consumer drops the very frame that would announce the drop, so the
 * gap must not live in a message of its own: every counted frame carries the
 * cumulative `streamSeq`/`streamLines` of the connection, and the client
 * subtracts two of them to get the missing lines. `state`/`event`/`error`/
 * `dropped` frames stay out of `streamSeq`/`streamLines` — they carry no log
 * lines, and numbering them would let a dropped one look like lost data. They
 * are still counted in `streamDroppedFrames`, so the drop tally stays honest.
 *
 * `stats` is counted as well: the session emits it once a second even while
 * the port is idle, which is what guarantees that a connection that recovers
 * from a stall receives the accounting within one stats interval.
 */
const COUNTED_FRAME_TYPES = Object.freeze(['data', 'snapshot', 'stats']);

function isCountedFrame(frame) {
  return frame !== null && typeof frame === 'object'
    && typeof frame.type === 'string'
    && COUNTED_FRAME_TYPES.includes(frame.type);
}

/** Log lines one frame carries. Only `data` frames add to the accounting. */
function frameLineCount(frame) {
  if (frame.type !== 'data' || !Array.isArray(frame.lines)) return 0;
  return frame.lines.length;
}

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
export function registerSerialLogStream({
  webServer,
  connection,
  service,
  WebSocketServer,
  resolveCallerScope = null,
  watermarkPollMs = READ_BACKPRESSURE_POLL_MS,
} = {}) {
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

  // 每个消费者一个按名，专门用来按会话隔离源头回压。
  let consumerSeq = 0;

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
        // 这条连接的背压闸门状态（见下面的 checkWatermark）。
        let readPaused = false;
        let watermarkTimer = null;
        // 会话已经收尾（收到 state:disconnected）：它那边的读取闸门被 reset 了，
        // 这条连接再按住也没有意义，等它重新 connected 再恢复水位判断。
        let sessionClosed = false;
        const consumerToken = `ws-${++consumerSeq}`;
        const pushBackpressure = typeof service.setConsumerBackpressure === 'function'
          ? (stalled) => {
            try {
              service.setConsumerBackpressure(sessionId, consumerToken, stalled, { projectKey });
            } catch {
              // 会话已关或没有回压通道：8 MiB 兜底闸门仍然是最后一道闸。
            }
          }
          : null;

        const stopWatermarkTimer = () => {
          if (watermarkTimer !== null) {
            clearTimeout(watermarkTimer);
            watermarkTimer = null;
          }
        };

        /**
         * 发送缓冲过水位就按住串口读，回到低水位再放开。
         *
         * `bufferedAmount` 只在 socket 排空时下降，不发帧就没人来查；所以暂停
         * 期间必须自己定时看（见 READ_BACKPRESSURE_POLL_MS）。
         */
        const checkWatermark = () => {
          if (pushBackpressure === null || sessionClosed) return;
          const buffered = typeof ws.bufferedAmount === 'number' ? ws.bufferedAmount : 0;
          const action = readBackpressureTransition({ paused: readPaused, bufferedBytes: buffered });
          if (action !== null) {
            readPaused = action === 'pause';
            pushBackpressure(readPaused);
          }
          if (readPaused) {
            if (watermarkTimer === null) {
              watermarkTimer = setTimeout(() => {
                watermarkTimer = null;
                checkWatermark();
              }, watermarkPollMs);
              watermarkTimer.unref?.();
            }
            return;
          }
          stopWatermarkTimer();
        };

        const cleanup = () => {
          if (cleanedUp) return;
          cleanedUp = true;
          stopWatermarkTimer();
          // 断开/切标签/宿主 dispose：不管刚才有没有暂停，都把这个消费者的按名
          // 撤掉——留下的按名会让会话「永远暂停」，重新连上也读不到数据。
          readPaused = false;
          pushBackpressure?.(false);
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

        // Per-connection stream accounting. `streamSeq`/`streamLines` count what
        // this socket was *offered* (sent plus dropped), so any frame that does
        // arrive reveals how much went missing right before it. The counters
        // restart with every upgrade: a new WebSocket arrives with a fresh
        // snapshot, which is a baseline, not a continuation.
        let streamSeq = 0;
        let streamLines = 0;
        let streamDroppedFrames = 0;
        let streamDroppedLines = 0;
        const accountingOf = () => ({
          streamSeq,
          streamLines,
          streamDroppedFrames,
          streamDroppedLines,
        });

        try {
          unsubscribe = service.subscribe(sessionId, (frame) => {
            try {
              const counted = isCountedFrame(frame);
              if (counted) {
                streamSeq += 1;
                // A snapshot re-baselines the client's line list from the ring
                // buffer, so its lines are re-deliveries, not new lines.
                streamLines += frameLineCount(frame);
              }
              if (frame?.type === 'state' && frame.state === 'disconnected') {
                // 会话已经收尾，它那边的读取闸门被 reset 了（按名全清）。本连接
                // 的暂停状态必须跟着作废，否则同一条 ws 跨「关闭→重开」会一直以为
                // 自己在暂停态，再也不去按住新端口的源头。
                readPaused = false;
                sessionClosed = true;
                stopWatermarkTimer();
              } else if (frame?.type === 'state' && frame.state === 'connected') {
                // 同一条 ws 上的会话重开了：水位判断重新生效。
                sessionClosed = false;
              }
              if (frame?.type !== 'snapshot'
                && typeof ws.bufferedAmount === 'number'
                && ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) {
                // 消费者停摆：丢掉这一帧，但先把它带的行数记进账，
                // 恢复后送达的任意一帧都会把缺口一并带给客户端。
                streamDroppedFrames += 1;
                streamDroppedLines += frameLineCount(frame);
                return;
              }
              // Counters ride the existing frames; no extra frame and no extra
              // send frequency. The drop counters are the values *before* this
              // frame, which is what the client subtracts.
              ws.send(JSON.stringify(counted ? { ...frame, ...accountingOf() } : frame));
            } catch {
              // A closed socket ends through its close/error handler.
            } finally {
              // 每一帧之后都看一眼水位：暂停/恢复都按会话发出去。丢帧那条路径
              // 也要走一遍，否则停摆进入 8 MiB 之后再也按不住源头。
              checkWatermark();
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

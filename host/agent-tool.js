import { normalizeLevel, parseEspLogLine } from './esp-log.js';

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const DEFAULT_TIMEOUT_MS = 10000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 60000;
const NO_SESSION_MESSAGE = '请先在 Serial Log 面板连接设备';

const ACTION_VALUES = ['ports', 'tail', 'search', 'wait'];
const LEVEL_VALUES = ['I', 'W', 'E', 'D', 'V', 'info', 'warn', 'error', 'debug', 'verbose'];

const TOOL_DESCRIPTION = 'Read-only access to Serial Log ports and buffered serial lines. Lists ports, or reads, searches, and waits on the current serial session without opening, closing, reconnecting, or writing any serial port; the human controls the connection in the Serial Log panel.';

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  required: ['action'],
  properties: {
    action: {
      type: 'string',
      enum: ACTION_VALUES,
      description: 'ports lists available serial ports; tail returns recent buffered lines; search finds matching buffered lines; wait waits for a matching new line.',
    },
    portStableId: {
      type: 'string',
      description: 'Stable port id to target. Defaults to the active session.',
    },
    limit: {
      type: 'integer',
      default: DEFAULT_LIMIT,
      description: 'Maximum lines or matches to return, from 1 to 500. Defaults to 100.',
    },
    level: {
      type: 'string',
      enum: LEVEL_VALUES,
      description: 'Optional ESP-IDF level filter. Accepts I/W/E/D/V or info/warn/error/debug/verbose.',
    },
    tag: {
      type: 'string',
      description: 'Optional case-insensitive TAG exact-or-prefix filter.',
    },
    query: {
      type: 'string',
      description: 'Optional case-insensitive substring search. Required for wait together with level or tag.',
    },
    timeoutMs: {
      type: 'integer',
      default: DEFAULT_TIMEOUT_MS,
      description: 'Wait timeout in milliseconds, from 1000 to 60000. Defaults to 10000.',
    },
    waitForDevice: {
      type: 'boolean',
      description: 'For wait: first wait for an intermittent device to come online, then match the query in the lines that follow. Defaults to false.',
    },
  },
};

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
  properties: {},
};

function failure(code, message) {
  return {
    ok: false,
    error: { code, message },
  };
}

function noSession() {
  return failure('session/not-found', NO_SESSION_MESSAGE);
}

function invalidArguments(message) {
  return failure('tool/invalid-arguments', message);
}

function sessionInfo(session) {
  return typeof session?.getInfo === 'function' ? session.getInfo() : null;
}

function sessionStats(session) {
  return typeof session?.getStats === 'function' ? session.getStats() : null;
}

function snapshotOf(session) {
  if (typeof session?.getSnapshot !== 'function') return null;
  return session.getSnapshot();
}

function normalizePort(port) {
  if (port === null || typeof port !== 'object') return null;
  return {
    path: typeof port.path === 'string' ? port.path : '',
    name: typeof port.name === 'string' ? port.name : (typeof port.path === 'string' ? port.path : ''),
    vid: typeof port.vendorId === 'string' ? port.vendorId : null,
    pid: typeof port.productId === 'string' ? port.productId : null,
    kind: typeof port.kind === 'string' ? port.kind : 'unknown',
    chip: typeof port.chip === 'string' ? port.chip : 'Unknown serial',
    stableId: typeof port.stableId === 'string' ? port.stableId : null,
  };
}

function normalizeLines(lines) {
  if (!Array.isArray(lines)) return [];
  return lines.map((line) => {
    const normalized = {
      text: typeof line?.text === 'string' ? line.text : String(line?.text ?? ''),
      hostTime: line?.hostTime,
    };
    if (typeof line?.source === 'string' && line.source !== '') normalized.source = line.source;
    if (typeof line?.kind === 'string' && line.kind !== '') normalized.kind = line.kind;
    return normalized;
  });
}

function parseArgs(args = {}) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    return { ok: false, result: invalidArguments('arguments must be an object') };
  }

  if (!ACTION_VALUES.includes(args.action)) {
    return { ok: false, result: invalidArguments(`action must be one of ${ACTION_VALUES.join(', ')}`) };
  }

  const limit = args.limit === undefined ? DEFAULT_LIMIT : args.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return { ok: false, result: invalidArguments(`limit must be an integer between 1 and ${MAX_LIMIT}`) };
  }

  const timeoutMs = args.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : args.timeoutMs;
  if (!Number.isInteger(timeoutMs) || timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
    return {
      ok: false,
      result: invalidArguments(`timeoutMs must be an integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}`),
    };
  }

  if (args.portStableId !== undefined && typeof args.portStableId !== 'string') {
    return { ok: false, result: invalidArguments('portStableId must be a string') };
  }

  if (args.waitForDevice !== undefined && typeof args.waitForDevice !== 'boolean') {
    return { ok: false, result: invalidArguments('waitForDevice must be a boolean') };
  }

  let level = null;
  if (args.level !== undefined && args.level !== '') {
    if (typeof args.level !== 'string') return { ok: false, result: invalidArguments('level must be a string') };
    level = normalizeLevel(args.level);
    if (level === null) return { ok: false, result: invalidArguments(`unsupported level ${JSON.stringify(args.level)}`) };
  }

  const tag = typeof args.tag === 'string' && args.tag.trim() !== '' ? args.tag.trim().toLowerCase() : null;
  const query = typeof args.query === 'string' && args.query.trim() !== '' ? args.query.trim().toLowerCase() : null;

  return {
    ok: true,
    value: {
      action: args.action,
      portStableId: typeof args.portStableId === 'string' && args.portStableId.trim() !== ''
        ? args.portStableId.trim()
        : null,
      limit,
      timeoutMs,
      level,
      tag,
      query,
      waitForDevice: args.waitForDevice === true,
    },
  };
}

function lineMatches(line, filters) {
  const parsed = parseEspLogLine(line.text);
  if (filters.level !== null && parsed.level !== filters.level) return false;
  if (filters.tag !== null && (parsed.tag === null || !parsed.tag.toLowerCase().startsWith(filters.tag))) return false;
  if (filters.query !== null && !line.text.toLowerCase().includes(filters.query)) return false;
  return true;
}

function timeRangeOf(lines) {
  if (!Array.isArray(lines) || lines.length === 0) return null;
  return {
    from: lines[0].hostTime ?? null,
    to: lines[lines.length - 1].hostTime ?? null,
  };
}

function matchedLine(line, index) {
  return {
    index,
    text: line.text,
    hostTime: line.hostTime,
    ...line.source === undefined ? {} : { source: line.source },
    ...line.kind === undefined ? {} : { kind: line.kind },
  };
}

function sessionState(session) {
  return typeof session?.getState === 'function' ? session.getState() : null;
}

function resultBase(session, snapshot) {
  const state = sessionState(session);
  return {
    session: sessionInfo(session),
    state,
    online: state === null ? true : state === 'connected',
    droppedLines: typeof snapshot?.droppedLines === 'number' ? snapshot.droppedLines : 0,
    stats: sessionStats(session),
  };
}

function buildTool({ catalog, service }) {
  const tool = {
    name: 'serial_log',
    description: TOOL_DESCRIPTION,
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT_SCHEMA,
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value) }];
      },
    },
    async execute(args, exec = {}) {
      const parsed = parseArgs(args);
      if (!parsed.ok) return parsed.result;
      const filters = parsed.value;

      if (filters.action === 'ports') {
        if (catalog === null || typeof catalog?.list !== 'function') {
          return failure('port/list-failed', '串口端口列表不可用');
        }
        try {
          const ports = await catalog.list();
          const normalized = Array.isArray(ports) ? ports.map(normalizePort).filter((port) => port !== null) : [];
          return {
            ok: true,
            action: 'ports',
            ports: normalized,
            totalPorts: normalized.length,
          };
        } catch (error) {
          return failure('port/list-failed', error instanceof Error ? error.message : String(error));
        }
      }

      const active = typeof service?.getActiveSession === 'function' ? service.getActiveSession() : null;
      if (active === null) return noSession();
      const info = sessionInfo(active);
      if (filters.portStableId !== null && info?.stableId !== filters.portStableId) {
        return noSession();
      }

      const snapshot = snapshotOf(active);
      if (snapshot === null) return noSession();
      const lines = normalizeLines(snapshot.lines);

      if (filters.action === 'tail') {
        const port = await resolvePort(active, catalog, info);
        const matched = lines.map((line, index) => ({ line, index })).filter(({ line }) => lineMatches(line, filters));
        const selected = matched.slice(-filters.limit).map(({ line }) => line);
        return {
          ok: true,
          action: 'tail',
          ...resultBase(active, snapshot),
          port,
          lines: selected,
          totalLines: lines.length,
          matchedLines: matched.length,
          truncated: matched.length > filters.limit,
          timeRange: timeRangeOf(selected),
        };
      }

      if (filters.action === 'search') {
        const port = await resolvePort(active, catalog, info);
        const matched = lines.map((line, index) => ({ line, index })).filter(({ line }) => lineMatches(line, filters));
        return {
          ok: true,
          action: 'search',
          ...resultBase(active, snapshot),
          port,
          matches: matched.slice(0, filters.limit).map(({ line, index }) => matchedLine(line, index)),
          totalMatches: matched.length,
          truncated: matched.length > filters.limit,
          timeRange: timeRangeOf(matched.map(({ line }) => line)),
        };
      }

      if (filters.action === 'wait') {
        if (filters.query === null && filters.level === null && filters.tag === null) {
          return invalidArguments('wait requires at least one of query, level, or tag');
        }

        const stateNow = sessionState(active);
        if (stateNow === 'ambiguous') {
          return failure('device/ambiguous', '多个串口匹配该设备，请人工选择端口后再等待');
        }
        const waitForOnlineFirst = filters.waitForDevice && stateNow !== null && stateNow !== 'connected';
        const initial = waitForOnlineFirst
          ? []
          : lines
            .map((line, index) => ({ line, index }))
            .filter(({ line }) => lineMatches(line, filters));
        if (initial.length > 0) {
          const port = await resolvePort(active, catalog, info);
          return {
            ok: true,
            action: 'wait',
            matched: true,
            ...resultBase(active, snapshot),
            port,
            matches: initial.slice(0, filters.limit).map(({ line, index }) => matchedLine(line, index)),
            totalMatches: initial.length,
            truncated: initial.length > filters.limit,
            timeRange: timeRangeOf(initial.map(({ line }) => line)),
          };
        }

        // Start the subscription before the async catalog lookup so a data
        // frame emitted immediately after the tool call is never lost.
        const portPromise = resolvePort(active, catalog, info);
        return waitForMatch({
          session: active,
          portPromise,
          filters,
          limit: filters.limit,
          timeoutMs: filters.timeoutMs,
          signal: exec?.signal,
          baseIndex: lines.length,
          waitForDevice: filters.waitForDevice,
        });
      }

      return failure('tool/invalid-arguments', `unsupported action ${String(filters.action)}`);
    },
  };

  return tool;
}

function fallbackPort(info) {
  return {
    path: typeof info?.path === 'string' ? info.path : '',
    name: typeof info?.path === 'string' ? info.path : '',
    vid: null,
    pid: null,
    kind: 'unknown',
    chip: 'Unknown serial',
    stableId: typeof info?.stableId === 'string' ? info.stableId : null,
  };
}

async function resolvePort(session, catalog, info) {
  if (catalog === null || typeof catalog?.list !== 'function') {
    return fallbackPort(info);
  }

  try {
    const ports = await catalog.list();
    if (Array.isArray(ports)) {
      const match = ports.find((port) => port?.stableId === info?.stableId)
        ?? ports.find((port) => port?.path === info?.path);
      const normalized = normalizePort(match);
      if (normalized !== null) return normalized;
    }
  } catch {
    // The session itself is still enough to describe the active port.
  }

  return fallbackPort(info);
}

function waitForMatch({
  session,
  portPromise,
  filters,
  limit,
  timeoutMs,
  signal,
  baseIndex,
  waitForDevice = false,
}) {
  return new Promise((resolve) => {
    let settled = false;
    let unsubscribe = null;
    let timer = null;
    let online = !waitForDevice || sessionState(session) === null || sessionState(session) === 'connected';

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      try {
        unsubscribe?.();
      } catch {
        // Subscription cleanup must not mask the wait result.
      }
      unsubscribe = null;
      if (signal !== null && signal !== undefined && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      Promise.resolve(portPromise).then(
        (port) => resolve({ ...result, port }),
        () => resolve({ ...result, port: fallbackPort(sessionInfo(session)) }),
      );
    };

    const onAbort = () => {
      finish(failure('tool/aborted', 'serial_log wait was aborted'));
    };

    const onFrame = (frame) => {
      if (settled || frame === null || typeof frame !== 'object') return;
      if (frame.type === 'state') {
        if (frame.state === 'disconnected') {
          finish(failure('session/closed', '串口会话已关闭'));
          return;
        }
        if (frame.state === 'ambiguous') {
          finish(failure('device/ambiguous', frame.message ?? '多个设备匹配，需人工选择端口'));
          return;
        }
        if (frame.state === 'error' && frame.code === 'device/timeout') {
          finish(failure('device/timeout', frame.message ?? '设备离线超时'));
          return;
        }
        if (waitForDevice && frame.state === 'connected') {
          online = true;
        }
        return;
      }
      if (frame.type !== 'data' || !Array.isArray(frame.lines)) return;
      if (!online) return;

      const matches = normalizeLines(frame.lines)
        .map((line, index) => ({ line, index: baseIndex + index }))
        .filter(({ line }) => lineMatches(line, filters));
      if (matches.length === 0) return;

      const snapshot = snapshotOf(session);
      finish({
        ok: true,
        action: 'wait',
        matched: true,
        ...resultBase(session, snapshot),
        matches: matches.slice(0, limit).map(({ line, index }) => matchedLine(line, index)),
        totalMatches: matches.length,
        truncated: matches.length > limit,
        timeRange: timeRangeOf(matches.map(({ line }) => line)),
      });
    };

    if (signal !== null && signal !== undefined) {
      if (signal.aborted === true) {
        finish(failure('tool/aborted', 'serial_log wait was aborted'));
        return;
      }
      if (typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    try {
      unsubscribe = session.subscribe(onFrame);
    } catch (error) {
      finish(failure('session/not-found', error instanceof Error ? error.message : NO_SESSION_MESSAGE));
      return;
    }

    timer = setTimeout(() => {
      const snapshot = snapshotOf(session);
      finish({
        ok: true,
        action: 'wait',
        matched: false,
        timeout: true,
        ...resultBase(session, snapshot),
      });
    }, timeoutMs);
    timer.unref?.();
  });
}

/**
 * Build the read-only `serial_log` agent tool definition.
 *
 * @param {{ catalog?: { list: Function }, service?: { getActiveSession: Function } }} deps
 * @returns {object}
 */
export function createSerialLogTool({ catalog, service } = {}) {
  return buildTool({ catalog: catalog ?? null, service: service ?? null });
}

/**
 * Register the tool through the optional Host tools service. When `tools` is
 * unavailable, Cordis keeps this registration pending and the rest of the
 * plugin continues to work.
 *
 * @param {object} ctx
 * @param {{ catalog?: { list: Function }, service?: { getActiveSession: Function } }} deps
 * @returns {unknown}
 */
export function registerSerialLogTool(ctx, deps = {}) {
  if (ctx === null || typeof ctx !== 'object') return undefined;
  const tool = createSerialLogTool(deps);

  if (typeof ctx.inject === 'function') {
    return ctx.inject(['tools'], (toolsCtx) => {
      if (toolsCtx === null || typeof toolsCtx !== 'object') return undefined;
      if (toolsCtx.tools !== null && typeof toolsCtx.tools?.register === 'function') {
        if (typeof toolsCtx.effect === 'function') {
          return toolsCtx.effect(
            () => toolsCtx.tools.register(tool),
            'serial-log: agent tool',
          );
        }
        return toolsCtx.tools.register(tool);
      }
      return undefined;
    });
  }

  if (ctx.tools !== null && typeof ctx.tools?.register === 'function') {
    if (typeof ctx.effect === 'function') {
      return ctx.effect(() => ctx.tools.register(tool), 'serial-log: agent tool');
    }
    return ctx.tools.register(tool);
  }

  return undefined;
}

const ACTIONS = ['open', 'list', 'write', 'read', 'wait', 'interrupt', 'close'];
const LINE_ENDINGS = ['none', 'lf', 'crlf', 'cr'];
const LINE_ENDING_TEXT = Object.freeze({ none: '', lf: '\n', crlf: '\r\n', cr: '\r' });
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const DEFAULT_TIMEOUT_MS = 10000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 60000;

const TOOL_DESCRIPTION = 'Open or use an SSH remote-login terminal shared by the human panel and AI. Scope is SSH remote login only: the tool never starts a local shell, local PTY, ConPTY, or local command. Authentication is key/agent only because Host spawns ssh.exe with BatchMode=yes; password prompts never appear. The transcript is a bounded line log, not a full xterm screen, so full-screen TUI applications are not rendered faithfully. AI and the human have the same rights: no DSH approval is required. Every write appends an input marker tagged human/agent before the remote PTY echo, so AI commands stay identifiable.';

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  required: ['action'],
  properties: {
    action: {
      type: 'string',
      enum: ACTIONS,
      description: 'open starts an SSH session; list returns SSH sessions; write sends bytes; read returns recent transcript lines; wait waits for a matching line; interrupt sends Ctrl+C; close disconnects.',
    },
    host: {
      type: 'string',
      description: 'SSH hostname or IP address. Required for open.',
    },
    user: {
      type: 'string',
      description: 'SSH login user. Required for open.',
    },
    port: {
      type: 'integer',
      description: 'SSH TCP port from 1 to 65535. Defaults to 22.',
    },
    identityFile: {
      type: 'string',
      description: 'Optional local private-key path passed to ssh.exe as -i.',
    },
    connectTimeoutMs: {
      type: 'integer',
      description: 'SSH connect timeout in milliseconds. Defaults to 10000.',
    },
    cols: {
      type: 'integer',
      description: 'Terminal column count exported as COLUMNS. Defaults to 120.',
    },
    rows: {
      type: 'integer',
      description: 'Terminal row count exported as LINES. Defaults to 30.',
    },
    sessionId: {
      type: 'string',
      description: 'SSH session id from open/list. Defaults to the most recently opened SSH session.',
    },
    text: {
      type: 'string',
      description: 'Text to send for write. `data` is accepted as an alias.',
    },
    data: {
      type: 'string',
      description: 'Alias for text on write.',
    },
    lineEnding: {
      type: 'string',
      enum: LINE_ENDINGS,
      description: 'Line ending appended to write text: none, lf, crlf, or cr. Defaults to none.',
    },
    query: {
      type: 'string',
      description: 'Required for wait. Matched as a case-insensitive substring and, when valid, as a regular expression.',
    },
    limit: {
      type: 'integer',
      default: DEFAULT_LIMIT,
      description: 'Maximum lines or matches to return, from 1 to 500. Defaults to 100.',
    },
    timeoutMs: {
      type: 'integer',
      default: DEFAULT_TIMEOUT_MS,
      description: 'Wait timeout in milliseconds, from 1000 to 60000. Defaults to 10000.',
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

function invalidArguments(message) {
  return failure('tool/invalid-arguments', message);
}

function sessionInfo(session) {
  return typeof session?.getInfo === 'function' ? session.getInfo() : null;
}

function sessionState(session) {
  return typeof session?.getState === 'function' ? session.getState() : null;
}

function sessionStats(session) {
  return typeof session?.getStats === 'function' ? session.getStats() : null;
}

function snapshotOf(session) {
  return typeof session?.getSnapshot === 'function' ? session.getSnapshot() : null;
}

function noSession() {
  return failure('ssh/not-found', 'No SSH session is open');
}

function serviceErrorCode(error, fallback) {
  const code = error?.code;
  return typeof code === 'string' && (code.startsWith('ssh/') || code.startsWith('session/') || code.startsWith('port/'))
    ? code
    : fallback;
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
    if (typeof line?.direction === 'string' && line.direction !== '') normalized.direction = line.direction;
    return normalized;
  });
}

function lineMatches(line, matcher) {
  return typeof line?.text === 'string' && matcher(line.text);
}

function buildMatcher(query) {
  const needle = query.toLowerCase();
  let regex = null;
  try {
    regex = new RegExp(query, 'i');
  } catch {
    regex = null;
  }
  return (text) => {
    if (text.toLowerCase().includes(needle)) return true;
    return regex !== null && regex.test(text);
  };
}

function matchedLine(line, index) {
  return {
    index,
    text: line.text,
    hostTime: line.hostTime,
    ...line.source === undefined ? {} : { source: line.source },
    ...line.kind === undefined ? {} : { kind: line.kind },
    ...line.direction === undefined ? {} : { direction: line.direction },
  };
}

function resultBase(session) {
  const info = sessionInfo(session);
  const snapshot = snapshotOf(session);
  return {
    session: info,
    sessionId: info?.id ?? null,
    state: sessionState(session) ?? info?.state ?? null,
    droppedLines: typeof snapshot?.droppedLines === 'number' ? snapshot.droppedLines : 0,
    stats: sessionStats(session),
  };
}

function parseArgs(args = {}) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    return { ok: false, result: invalidArguments('arguments must be an object') };
  }
  if (!ACTIONS.includes(args.action)) {
    return { ok: false, result: invalidArguments(`action must be one of ${ACTIONS.join(', ')}`) };
  }

  if (args.host !== undefined && typeof args.host !== 'string') {
    return { ok: false, result: invalidArguments('host must be a string') };
  }
  if (args.user !== undefined && typeof args.user !== 'string') {
    return { ok: false, result: invalidArguments('user must be a string') };
  }
  if (args.identityFile !== undefined && typeof args.identityFile !== 'string') {
    return { ok: false, result: invalidArguments('identityFile must be a string') };
  }
  if (args.sessionId !== undefined && typeof args.sessionId !== 'string') {
    return { ok: false, result: invalidArguments('sessionId must be a string') };
  }
  if (args.text !== undefined && typeof args.text !== 'string') {
    return { ok: false, result: invalidArguments('text must be a string') };
  }
  if (args.data !== undefined && typeof args.data !== 'string') {
    return { ok: false, result: invalidArguments('data must be a string') };
  }
  if (args.query !== undefined && typeof args.query !== 'string') {
    return { ok: false, result: invalidArguments('query must be a string') };
  }

  const host = typeof args.host === 'string' ? args.host.trim() : '';
  const user = typeof args.user === 'string' ? args.user.trim() : '';
  if (args.action === 'open') {
    if (host.length === 0) return { ok: false, result: invalidArguments('open requires a non-empty host') };
    if (user.length === 0) return { ok: false, result: invalidArguments('open requires a non-empty user') };
  }

  if (args.port !== undefined && (!Number.isInteger(args.port) || args.port < 1 || args.port > 65535)) {
    return { ok: false, result: invalidArguments('port must be an integer between 1 and 65535') };
  }
  if (args.connectTimeoutMs !== undefined
    && (!Number.isInteger(args.connectTimeoutMs) || args.connectTimeoutMs < 1 || args.connectTimeoutMs > 600000)) {
    return { ok: false, result: invalidArguments('connectTimeoutMs must be an integer between 1 and 600000') };
  }
  if (args.cols !== undefined && (!Number.isInteger(args.cols) || args.cols < 1 || args.cols > 1000)) {
    return { ok: false, result: invalidArguments('cols must be an integer between 1 and 1000') };
  }
  if (args.rows !== undefined && (!Number.isInteger(args.rows) || args.rows < 1 || args.rows > 1000)) {
    return { ok: false, result: invalidArguments('rows must be an integer between 1 and 1000') };
  }

  const sessionId = typeof args.sessionId === 'string' && args.sessionId.trim() !== ''
    ? args.sessionId.trim()
    : null;
  if (args.sessionId !== undefined && sessionId === null) {
    return { ok: false, result: invalidArguments('sessionId must be a non-empty string') };
  }

  const lineEndingValue = args.lineEnding === undefined ? 'none' : args.lineEnding;
  const lineEnding = typeof lineEndingValue === 'string' ? lineEndingValue.toLowerCase() : lineEndingValue;
  if (!LINE_ENDINGS.includes(lineEnding)) {
    return { ok: false, result: invalidArguments(`lineEnding must be one of ${LINE_ENDINGS.join(', ')}`) };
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

  const query = typeof args.query === 'string' && args.query.trim() !== '' ? args.query.trim() : null;
  if (args.action === 'wait' && query === null) {
    return { ok: false, result: invalidArguments('wait requires a non-empty query') };
  }

  let text = null;
  if (typeof args.text === 'string' && args.text.length > 0) text = args.text;
  else if (typeof args.data === 'string' && args.data.length > 0) text = args.data;
  if (args.action === 'write' && (text === null || text.length === 0)) {
    return { ok: false, result: invalidArguments('write requires non-empty text or data') };
  }

  return {
    ok: true,
    value: {
      action: args.action,
      host,
      user,
      port: args.port,
      identityFile: typeof args.identityFile === 'string' && args.identityFile.trim() !== ''
        ? args.identityFile
        : undefined,
      connectTimeoutMs: args.connectTimeoutMs,
      cols: args.cols,
      rows: args.rows,
      sessionId,
      text,
      lineEnding,
      query,
      limit,
      timeoutMs,
    },
  };
}

function sshSessionInfos(service) {
  if (service === null || typeof service !== 'object' || typeof service.listSessions !== 'function') return [];
  try {
    const sessions = service.listSessions();
    if (!Array.isArray(sessions)) return [];
    return sessions.filter((info) => info !== null && typeof info === 'object' && info.transport === 'ssh');
  } catch {
    return [];
  }
}

function resolveSession(service, sessionId) {
  if (service === null || typeof service !== 'object') return null;

  if (sessionId !== null) {
    if (typeof service.getSshSession === 'function') {
      const session = service.getSshSession(sessionId);
      if (session !== null && session !== undefined) return session;
    }
    const session = typeof service.getSession === 'function' ? service.getSession(sessionId) : null;
    if (session === null || session === undefined) return null;
    return session.transport === 'ssh' || sessionInfo(session)?.transport === 'ssh' ? session : null;
  }

  if (typeof service.getActiveSshSession === 'function') {
    const active = service.getActiveSshSession();
    if (active !== null && active !== undefined) return active;
  }

  const infos = sshSessionInfos(service);
  if (infos.length === 0) return null;
  const id = infos[infos.length - 1].id;
  if (typeof service.getSshSession === 'function') return service.getSshSession(id);
  if (typeof service.getSession === 'function') return service.getSession(id);
  return null;
}

function openOptions(values) {
  const options = { host: values.host, user: values.user };
  if (values.port !== undefined) options.port = values.port;
  if (values.identityFile !== undefined) options.identityFile = values.identityFile;
  if (values.connectTimeoutMs !== undefined) options.connectTimeoutMs = values.connectTimeoutMs;
  if (values.cols !== undefined) options.cols = values.cols;
  if (values.rows !== undefined) options.rows = values.rows;
  return options;
}

function waitForMatch({ session, values, matcher, baseLines, signal }) {
  const baseCount = baseLines.length;
  return new Promise((resolve) => {
    let settled = false;
    let unsubscribe = null;
    let timer = null;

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
      resolve(result);
    };

    const success = (matches) => {
      finish({
        ok: true,
        action: 'wait',
        matched: true,
        ...resultBase(session),
        matches: matches.slice(0, values.limit).map(({ line, index }) => matchedLine(line, index)),
        totalMatches: matches.length,
        truncated: matches.length > values.limit,
      });
    };

    const onAbort = () => {
      finish(failure('tool/aborted', 'ssh_terminal wait was aborted'));
    };

    const scan = (lines, baseIndex) => {
      const matches = [];
      lines.forEach((line, offset) => {
        if (lineMatches(line, matcher)) matches.push({ line, index: baseIndex + offset });
      });
      return matches;
    };

    const onFrame = (frame) => {
      if (settled || frame === null || typeof frame !== 'object') return;
      if (frame.type === 'state' && (frame.state === 'disconnected' || frame.state === 'error')) {
        finish(failure('ssh/disconnected', typeof frame.message === 'string' && frame.message.length > 0
          ? frame.message
          : `SSH session ${sessionInfo(session)?.id ?? ''} is ${frame.state}`));
        return;
      }
      if (frame.type === 'snapshot') {
        // The initial buffered scan found no match before subscribing, so any
        // match in the subscription snapshot is newly arrived (or was missed
        // by a concurrent buffer drop) and safe to return.
        const matches = scan(normalizeLines(frame.lines), 0);
        if (matches.length > 0) success(matches);
        return;
      }
      if (frame.type === 'data') {
        const matches = scan(normalizeLines(frame.lines), baseCount);
        if (matches.length > 0) success(matches);
      }
    };

    if (signal !== null && signal !== undefined) {
      if (signal.aborted === true) {
        finish(failure('tool/aborted', 'ssh_terminal wait was aborted'));
        return;
      }
      if (typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    try {
      unsubscribe = session.subscribe(onFrame);
    } catch (error) {
      finish(failure('ssh/not-found', error instanceof Error ? error.message : 'No SSH session is open'));
      return;
    }

    timer = setTimeout(() => {
      finish({
        ok: true,
        action: 'wait',
        matched: false,
        timeout: true,
        ...resultBase(session),
      });
    }, values.timeoutMs);
    timer.unref?.();
  });
}

function buildTool({ service }) {
  return {
    name: 'ssh_terminal',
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
      const values = parsed.value;

      if (values.action === 'open') {
        if (service === null || typeof service !== 'object' || typeof service.openSsh !== 'function') {
          return failure('ssh/unavailable', 'SSH session service is unavailable');
        }
        try {
          const session = await service.openSsh(openOptions(values));
          return { ok: true, action: 'open', session: sessionInfo(session) };
        } catch (error) {
          return failure(serviceErrorCode(error, 'ssh/open-failed'), error instanceof Error ? error.message : String(error));
        }
      }

      if (values.action === 'list') {
        if (service === null || typeof service !== 'object') {
          return { ok: true, action: 'list', sessions: [], total: 0, activeSessionId: null };
        }
        const sessions = sshSessionInfos(service);
        const activeId = typeof service.getActiveSshSession === 'function'
          ? sessionInfo(service.getActiveSshSession())?.id ?? null
          : sessions.at(-1)?.id ?? null;
        return { ok: true, action: 'list', sessions, total: sessions.length, activeSessionId: activeId };
      }

      if (service === null || typeof service !== 'object') {
        return failure('ssh/unavailable', 'SSH session service is unavailable');
      }

      const session = resolveSession(service, values.sessionId);
      if (session === null) return noSession();
      const id = sessionInfo(session)?.id ?? values.sessionId ?? null;

      if (values.action === 'write') {
        const ending = LINE_ENDING_TEXT[values.lineEnding];
        try {
          const result = await session.write(`${values.text}${ending}`, { source: 'agent' });
          const bytesWritten = Number.isInteger(result?.bytesWritten)
            ? result.bytesWritten
            : Buffer.byteLength(`${values.text}${ending}`, 'utf8');
          return {
            ok: true,
            action: 'write',
            ...resultBase(session),
            source: 'agent',
            lineEnding: values.lineEnding,
            bytesWritten,
          };
        } catch (error) {
          return failure(serviceErrorCode(error, 'ssh/write-failed'), error instanceof Error ? error.message : String(error));
        }
      }

      if (values.action === 'read') {
        const snapshot = snapshotOf(session);
        if (snapshot === null) return noSession();
        const lines = normalizeLines(snapshot.lines);
        const selected = lines.slice(-values.limit);
        return {
          ok: true,
          action: 'read',
          ...resultBase(session),
          lines: selected,
          totalLines: lines.length,
          truncated: lines.length > values.limit,
          limit: values.limit,
        };
      }

      if (values.action === 'wait') {
        const matcher = buildMatcher(values.query);
        const snapshot = snapshotOf(session);
        if (snapshot === null) return noSession();
        const lines = normalizeLines(snapshot.lines);
        const initial = [];
        lines.forEach((line, index) => {
          if (lineMatches(line, matcher)) initial.push({ line, index });
        });
        if (initial.length > 0) {
          return {
            ok: true,
            action: 'wait',
            matched: true,
            ...resultBase(session),
            matches: initial.slice(0, values.limit).map(({ line, index }) => matchedLine(line, index)),
            totalMatches: initial.length,
            truncated: initial.length > values.limit,
          };
        }
        const state = sessionState(session);
        if (state === 'disconnected' || state === 'error') {
          return failure('ssh/disconnected', `SSH session ${String(id)} is ${state}`);
        }
        return waitForMatch({
          session,
          values,
          matcher,
          baseLines: lines,
          signal: exec?.signal,
        });
      }

      if (values.action === 'interrupt') {
        try {
          const result = await session.write(Buffer.from([0x03]), { source: 'agent' });
          return {
            ok: true,
            action: 'interrupt',
            ...resultBase(session),
            source: 'agent',
            bytesWritten: Number.isInteger(result?.bytesWritten) ? result.bytesWritten : 1,
            ctrlC: true,
          };
        } catch (error) {
          return failure(serviceErrorCode(error, 'ssh/interrupt-failed'), error instanceof Error ? error.message : String(error));
        }
      }

      if (values.action === 'close') {
        if (typeof service.close !== 'function') {
          return failure('ssh/unavailable', 'SSH session service cannot close a session');
        }
        try {
          const closed = await service.close(id);
          if (closed === false) return failure('ssh/not-found', `No active session ${String(id)}`);
          return { ok: true, action: 'close', sessionId: id, closed: true };
        } catch (error) {
          return failure(serviceErrorCode(error, 'ssh/close-failed'), error instanceof Error ? error.message : String(error));
        }
      }

      return invalidArguments(`unsupported action ${String(values.action)}`);
    },
  };
}

/**
 * Build the `ssh_terminal` agent tool definition.
 *
 * @param {{ service?: object }} deps
 * @returns {object}
 */
export function createSshTerminalTool({ service } = {}) {
  return buildTool({ service: service ?? null });
}

/**
 * Register the SSH terminal tool through the optional Host tools service.
 * The tool has the same rights as the human panel and needs no DSH approval.
 *
 * @param {object} ctx
 * @param {{ service?: object }} deps
 * @returns {unknown}
 */
export function registerSshTerminalTool(ctx, deps = {}) {
  if (ctx === null || typeof ctx !== 'object') return undefined;
  const tool = createSshTerminalTool(deps);

  if (typeof ctx.inject === 'function') {
    return ctx.inject(['tools'], (toolsCtx) => {
      if (toolsCtx === null || typeof toolsCtx !== 'object') return undefined;
      if (toolsCtx.tools !== null && typeof toolsCtx.tools?.register === 'function') {
        if (typeof toolsCtx.effect === 'function') {
          return toolsCtx.effect(
            () => toolsCtx.tools.register(tool),
            'serial-log: ssh tool',
          );
        }
        return toolsCtx.tools.register(tool);
      }
      return undefined;
    });
  }

  if (ctx.tools !== null && typeof ctx.tools?.register === 'function') {
    if (typeof ctx.effect === 'function') {
      return ctx.effect(() => ctx.tools.register(tool), 'serial-log: ssh tool');
    }
    return ctx.tools.register(tool);
  }

  return undefined;
}
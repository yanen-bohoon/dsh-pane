const DEFAULT_BAUD_RATE = 115200;
const ACTIONS = ['open', 'close', 'status', 'list', 'wait-online', 'write'];
const KINDS = ['native', 'bridge', 'unknown'];
const PRESENCE_POLICIES = ['strict', 'intermittent'];
const DEFAULT_WAIT_ONLINE_MS = 60000;
const MIN_WAIT_ONLINE_MS = 1000;
const MAX_WAIT_ONLINE_MS = 2 * 60 * 60 * 1000;

const TOOL_DESCRIPTION = 'Connect, disconnect, wait for, inspect, or write to Serial Log sessions. AI has the same serial-session privileges as the human panel: open, close and write use the same single SerialLogService and shared log buffer, with no human-only gate. An intermittent device (a sender that sleeps and disappears from USB) is opened with presencePolicy=intermittent plus a stableId; when it is offline the session is a preserved waiting-device session instead of an error, and wait-online waits for the next wake-up. Opening a port does not require DSH approval.';

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  required: ['action'],
  properties: {
    action: {
      type: 'string',
      enum: ACTIONS,
      description: 'open creates a serial session (multiple ports may stay open at once); close disconnects the given sessionId or the most recent session; status returns the active session or null; list returns every session; wait-online waits for an intermittent device to come online; write sends data through an existing session as source=agent.',
    },
    portPath: {
      type: 'string',
      description: 'Serial port path, such as COM7. Required for open unless presencePolicy=intermittent with a stableId.',
    },
    baudRate: {
      type: 'integer',
      default: DEFAULT_BAUD_RATE,
      description: 'Baud rate used when opening the port. Defaults to 115200.',
    },
    kind: {
      type: 'string',
      enum: KINDS,
      description: 'Optional port kind: native, bridge, or unknown.',
    },
    stableId: {
      type: 'string',
      description: 'Stable port identity (PnP id or serial number) used for discovery and reconnect. Required for presencePolicy=intermittent.',
    },
    autoReconnect: {
      type: 'boolean',
      description: 'Enable automatic reconnect after a transport loss.',
    },
    presencePolicy: {
      type: 'string',
      enum: PRESENCE_POLICIES,
      description: 'strict (device must be online) or intermittent (device may sleep and disappear; the session survives offline). Defaults to strict.',
    },
    absenceTimeoutMs: {
      type: 'integer',
      minimum: 0,
      description: 'How long an intermittent session may stay offline before it reports device/timeout. 0 waits forever. Defaults to 0.',
    },
    reconnectDelaysMs: {
      type: 'array',
      items: { type: 'integer', minimum: 0 },
      description: 'Backoff delays for intermittent device discovery. Defaults to [250,500,1000,2000,5000,10000].',
    },
    waitForDeviceMs: {
      type: 'integer',
      minimum: 0,
      description: 'How long open waits for the device to appear. 0 returns a pending waiting-device session for intermittent devices.',
    },
    sessionId: {
      type: 'string',
      description: 'Optional session id to target with wait-online or write.',
    },
    data: {
      type: 'string',
      description: 'Data to send with action=write. Text by default, or hex bytes when encoding=hex.',
    },
    encoding: {
      type: 'string',
      enum: ['text', 'hex'],
      default: 'text',
      description: 'How to interpret data for action=write. Defaults to text (UTF-8).',
    },
    timeoutMs: {
      type: 'integer',
      minimum: MIN_WAIT_ONLINE_MS,
      maximum: MAX_WAIT_ONLINE_MS,
      description: 'wait-online timeout in milliseconds, from 1000 to 7200000. Defaults to 60000.',
    },
  },
};

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
  properties: {},
};

function failure(code, message, extra = {}) {
  return { ok: false, error: { code, message }, ...extra };
}

function sessionInfo(session) {
  return session !== null && typeof session?.getInfo === 'function' ? session.getInfo() : null;
}

function sessionState(session) {
  return typeof session?.getState === 'function' ? session.getState() : null;
}

function normalizeReconnectDelays(value) {
  if (!Array.isArray(value) || value.length === 0) return null;
  for (const delay of value) {
    if (!Number.isInteger(delay) || delay < 0) return null;
  }
  return [...value];
}

function parseArgs(args = {}) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    return { ok: false, result: failure('session/validation-failed', 'arguments must be an object') };
  }
  if (!ACTIONS.includes(args.action)) {
    return { ok: false, result: failure('session/validation-failed', `action must be one of ${ACTIONS.join(', ')}`) };
  }
  if (args.portPath !== undefined && typeof args.portPath !== 'string') {
    return { ok: false, result: failure('session/validation-failed', 'portPath must be a string') };
  }
  if (args.sessionId !== undefined && typeof args.sessionId !== 'string') {
    return { ok: false, result: failure('session/validation-failed', 'sessionId must be a string') };
  }
  const portPath = typeof args.portPath === 'string' ? args.portPath.trim() : '';
  if (args.presencePolicy !== undefined && !PRESENCE_POLICIES.includes(args.presencePolicy)) {
    return { ok: false, result: failure('session/validation-failed', `presencePolicy must be one of ${PRESENCE_POLICIES.join(', ')}`) };
  }
  const baudRate = args.baudRate === undefined ? DEFAULT_BAUD_RATE : args.baudRate;
  if (!Number.isInteger(baudRate) || baudRate <= 0) {
    return { ok: false, result: failure('session/validation-failed', 'baudRate must be a positive integer') };
  }
  if (args.kind !== undefined && !KINDS.includes(args.kind)) {
    return { ok: false, result: failure('session/validation-failed', `kind must be one of ${KINDS.join(', ')}`) };
  }
  if (args.stableId !== undefined && typeof args.stableId !== 'string') {
    return { ok: false, result: failure('session/validation-failed', 'stableId must be a string') };
  }
  if (args.autoReconnect !== undefined && typeof args.autoReconnect !== 'boolean') {
    return { ok: false, result: failure('session/validation-failed', 'autoReconnect must be a boolean') };
  }
  if (args.absenceTimeoutMs !== undefined && (!Number.isInteger(args.absenceTimeoutMs) || args.absenceTimeoutMs < 0)) {
    return { ok: false, result: failure('session/validation-failed', 'absenceTimeoutMs must be a non-negative integer') };
  }
  if (args.waitForDeviceMs !== undefined && (!Number.isInteger(args.waitForDeviceMs) || args.waitForDeviceMs < 0)) {
    return { ok: false, result: failure('session/validation-failed', 'waitForDeviceMs must be a non-negative integer') };
  }
  let reconnectDelaysMs;
  if (args.reconnectDelaysMs !== undefined) {
    reconnectDelaysMs = normalizeReconnectDelays(args.reconnectDelaysMs);
    if (reconnectDelaysMs === null) {
      return { ok: false, result: failure('session/validation-failed', 'reconnectDelaysMs must be a non-empty array of non-negative integers') };
    }
  }

  const stableId = typeof args.stableId === 'string' && args.stableId.trim() !== '' ? args.stableId.trim() : undefined;

  if (args.action === 'open') {
    if (args.presencePolicy === 'intermittent' && stableId === undefined) {
      return { ok: false, result: failure('session/validation-failed', 'intermittent presencePolicy requires a stableId') };
    }
    if (args.presencePolicy !== 'intermittent' && portPath.length === 0) {
      return { ok: false, result: failure('session/validation-failed', 'open requires a non-empty portPath') };
    }
  }

  let timeoutMs = DEFAULT_WAIT_ONLINE_MS;
  if (args.action === 'wait-online') {
    timeoutMs = args.timeoutMs === undefined ? DEFAULT_WAIT_ONLINE_MS : args.timeoutMs;
    if (!Number.isInteger(timeoutMs) || timeoutMs < MIN_WAIT_ONLINE_MS || timeoutMs > MAX_WAIT_ONLINE_MS) {
      return {
        ok: false,
        result: failure('session/validation-failed', `timeoutMs must be an integer between ${MIN_WAIT_ONLINE_MS} and ${MAX_WAIT_ONLINE_MS}`),
      };
    }
  }

  let data;
  let encoding = 'text';
  if (args.action === 'write') {
    if (typeof args.data !== 'string' || args.data.length === 0) {
      return { ok: false, result: failure('session/validation-failed', 'write requires a non-empty data string') };
    }
    data = args.data;
    if (args.encoding !== undefined) {
      if (args.encoding !== 'text' && args.encoding !== 'hex') {
        return { ok: false, result: failure('session/validation-failed', 'encoding must be text or hex') };
      }
      encoding = args.encoding;
    }
    if (encoding === 'hex' && !/^([0-9a-fA-F]{2})+$/.test(data.replace(/\s+/g, ''))) {
      return { ok: false, result: failure('session/validation-failed', 'hex data must be an even number of hex digits') };
    }
  }

  return {
    ok: true,
    value: {
      action: args.action,
      portPath,
      baudRate,
      kind: args.kind,
      stableId,
      autoReconnect: args.autoReconnect,
      presencePolicy: args.presencePolicy,
      absenceTimeoutMs: args.absenceTimeoutMs,
      reconnectDelaysMs,
      waitForDeviceMs: args.waitForDeviceMs,
      sessionId: typeof args.sessionId === 'string' && args.sessionId.trim() !== '' ? args.sessionId.trim() : undefined,
      timeoutMs,
      data,
      encoding,
    },
  };
}

function serviceErrorCode(error, fallback) {
  return typeof error?.code === 'string'
    && (error.code.startsWith('session/') || error.code.startsWith('port/') || error.code.startsWith('device/'))
    ? error.code
    : fallback;
}

function openOptionsOf(values) {
  return {
    ...values.portPath.length === 0 ? {} : { path: values.portPath },
    baudRate: values.baudRate,
    ...values.kind === undefined ? {} : { kind: values.kind },
    ...values.stableId === undefined ? {} : { stableId: values.stableId },
    ...values.autoReconnect === undefined ? {} : { autoReconnect: values.autoReconnect },
    ...values.presencePolicy === undefined ? {} : { presencePolicy: values.presencePolicy },
    ...values.absenceTimeoutMs === undefined ? {} : { absenceTimeoutMs: values.absenceTimeoutMs },
    ...values.reconnectDelaysMs === undefined ? {} : { reconnectDelaysMs: values.reconnectDelaysMs },
    ...values.waitForDeviceMs === undefined ? {} : { waitForDeviceMs: values.waitForDeviceMs },
  };
}

function executionSessionMeta(exec = {}) {
  const source = exec !== null && typeof exec === 'object' ? exec : {};
  const nested = source.session !== null && typeof source.session === 'object' ? source.session : {};
  const dshSessionId = [
    source.sessionId,
    source.agentSessionId,
    nested.id,
  ].find(value => typeof value === 'string' && value.trim() !== '');
  const projectKey = [
    source.projectKey,
    source.workspace,
    source.cwd,
    nested.projectKey,
    nested.workspace,
  ].find(value => typeof value === 'string' && value.trim() !== '');
  return {
    origin: 'ai',
    ...dshSessionId === undefined ? {} : { dshSessionId: dshSessionId.trim() },
    ...projectKey === undefined ? {} : { projectKey: projectKey.trim() },
  };
}

function findTargetSession({ service, values }) {
  if (values.sessionId !== undefined) {
    const session = typeof service.getSession === 'function' ? service.getSession(values.sessionId) : null;
    return session !== null && session !== undefined ? session : null;
  }
  if (values.stableId !== undefined) {
    if (typeof service.findSerialSession === 'function') {
      const session = service.findSerialSession({ stableId: values.stableId });
      if (session !== null && session !== undefined) return session;
    }
    if (typeof service.listSessions === 'function' && typeof service.getSession === 'function') {
      for (const entry of service.listSessions() ?? []) {
        if (entry?.stableId === values.stableId && entry?.transport !== 'ssh') {
          const session = service.getSession(entry.id);
          if (session !== null && session !== undefined) return session;
        }
      }
    }
    return null;
  }
  if (typeof service.getActiveSession === 'function') {
    const active = service.getActiveSession();
    if (active !== null && active !== undefined) return active;
  }
  return null;
}

async function waitOnline({ service, values, exec }) {
  let session = findTargetSession({ service, values });
  let created = false;

  if (session === null && values.stableId !== undefined && values.presencePolicy !== 'strict' && typeof service.open === 'function') {
    const active = typeof service.getActiveSession === 'function' ? service.getActiveSession() : null;
    if (active === null || active === undefined) {
      try {
        session = await service.open({
          ...values.portPath.length === 0 ? {} : { path: values.portPath },
          baudRate: values.baudRate,
          ...values.kind === undefined ? {} : { kind: values.kind },
          stableId: values.stableId,
          presencePolicy: 'intermittent',
          waitForDeviceMs: 0,
          ...values.absenceTimeoutMs === undefined ? {} : { absenceTimeoutMs: values.absenceTimeoutMs },
          ...values.reconnectDelaysMs === undefined ? {} : { reconnectDelaysMs: values.reconnectDelaysMs },
        });
        created = true;
      } catch (error) {
        return failure(serviceErrorCode(error, 'session/open-failed'), error instanceof Error ? error.message : String(error));
      }
    }
  }

  if (session === null) {
    return failure(
      'session/not-found',
      '没有可等待的串口会话；请先 open，或提供 stableId 创建等待设备会话',
    );
  }

  const base = {
    ok: true,
    action: 'wait-online',
    created,
    session: sessionInfo(session),
  };

  if (sessionState(session) === 'connected') {
    return { ...base, online: true, timeout: false, state: 'connected' };
  }
  if (typeof session.waitForOnline !== 'function') {
    return failure('device/offline', '当前会话不支持等待设备上线', { state: sessionState(session), session: sessionInfo(session) });
  }

  try {
    const result = await session.waitForOnline({ timeoutMs: values.timeoutMs, signal: exec?.signal });
    return {
      ...base,
      // The path may have migrated while waiting, so read the session again.
      session: sessionInfo(session),
      online: result?.online === true,
      timeout: result?.timeout === true,
      state: result?.state ?? sessionState(session),
    };
  } catch (error) {
    return failure(
      serviceErrorCode(error, 'device/timeout'),
      error instanceof Error ? error.message : String(error),
      { state: sessionState(session), session: sessionInfo(session) },
    );
  }
}

export function createSerialSessionTool({ service } = {}) {
  return {
    name: 'serial_session',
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
      if (service === null || typeof service !== 'object') {
        return failure('session/unavailable', 'Serial Log service is unavailable');
      }

      if (values.action === 'status') {
        const active = typeof service.getActiveSession === 'function' ? service.getActiveSession() : null;
        return {
          ok: true,
          action: 'status',
          session: active === null || active === undefined ? null : sessionInfo(active),
        };
      }

      if (values.action === 'list') {
        const sessions = typeof service.listSessions === 'function' ? service.listSessions() : [];
        return { ok: true, action: 'list', sessions: Array.isArray(sessions) ? sessions : [] };
      }

      if (values.action === 'wait-online') {
        return waitOnline({ service, values, exec });
      }

      if (values.action === 'open') {
        if (typeof service.open !== 'function') {
          return failure('session/unavailable', 'Serial Log service cannot open a session');
        }
        try {
          const session = await service.open({
            ...openOptionsOf(values),
            ...executionSessionMeta(exec),
          });
          return { ok: true, action: 'open', session: sessionInfo(session) };
        } catch (error) {
          return failure(serviceErrorCode(error, 'session/open-failed'), error instanceof Error ? error.message : String(error));
        }
      }

      if (values.action === 'write') {
        const target = findTargetSession({ service, values });
        if (target === null) {
          return failure('session/not-found', values.sessionId !== undefined
            ? `No serial session ${values.sessionId}`
            : 'No active serial session');
        }
        if (typeof target.write !== 'function') {
          return failure('session/unavailable', 'Serial session cannot write');
        }
        let buffer;
        if (values.encoding === 'hex') {
          buffer = Buffer.from(values.data.replace(/\s+/g, ''), 'hex');
        } else {
          buffer = Buffer.from(values.data, 'utf8');
        }
        try {
          const result = await target.write(buffer, { source: 'agent' });
          return {
            ok: true,
            action: 'write',
            session: sessionInfo(target),
            bytesWritten: result?.bytesWritten ?? buffer.length,
          };
        } catch (error) {
          return failure(
            serviceErrorCode(error, 'session/write-failed'),
            error instanceof Error ? error.message : String(error),
            { session: sessionInfo(target) },
          );
        }
      }

      const target = values.sessionId !== undefined
        ? (typeof service.getSession === 'function' ? service.getSession(values.sessionId) : null)
        : (typeof service.getActiveSession === 'function' ? service.getActiveSession() : null);
      if (target === null || target === undefined) {
        return failure('session/not-found', values.sessionId !== undefined
          ? `No serial session ${values.sessionId}`
          : 'No active serial session');
      }
      if (typeof service.close !== 'function') {
        return failure('session/unavailable', 'Serial Log service cannot close a session');
      }
      try {
        const id = sessionInfo(target)?.id;
        const closed = await service.close(id);
        if (closed === false) return failure('session/not-found', `No active session ${String(id)}`);
        return { ok: true, action: 'close', session: null, sessionId: id, closed: true };
      } catch (error) {
        return failure(serviceErrorCode(error, 'session/close-failed'), error instanceof Error ? error.message : String(error));
      }
    },
  };
}

export function registerSerialSessionTool(ctx, deps = {}) {
  if (ctx === null || typeof ctx !== 'object') return undefined;
  const tool = createSerialSessionTool(deps);

  if (typeof ctx.inject === 'function') {
    return ctx.inject(['tools'], (toolsCtx) => {
      if (toolsCtx === null || typeof toolsCtx !== 'object') return undefined;
      if (toolsCtx.tools !== null && typeof toolsCtx.tools?.register === 'function') {
        if (typeof toolsCtx.effect === 'function') {
          return toolsCtx.effect(
            () => toolsCtx.tools.register(tool),
            'serial-log: session tool',
          );
        }
        return toolsCtx.tools.register(tool);
      }
      return undefined;
    });
  }

  if (ctx.tools !== null && typeof ctx.tools?.register === 'function') {
    if (typeof ctx.effect === 'function') {
      return ctx.effect(() => ctx.tools.register(tool), 'serial-log: session tool');
    }
    return ctx.tools.register(tool);
  }

  return undefined;
}
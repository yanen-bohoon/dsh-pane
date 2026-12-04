const DEFAULT_BAUD_RATE = 115200;
const ACTIONS = ['open', 'close', 'status'];
const KINDS = ['native', 'bridge', 'unknown'];

const TOOL_DESCRIPTION = 'Connect, disconnect, or inspect the Serial Log session. AI has the same serial-session connection privileges as the human panel: open and close use the same single SerialLogService and shared log buffer, with no human-only gate. Opening a port does not require DSH approval.';

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  required: ['action'],
  properties: {
    action: {
      type: 'string',
      enum: ACTIONS,
      description: 'open creates the active serial session; close disconnects it; status returns the active session or null.',
    },
    portPath: {
      type: 'string',
      description: 'Serial port path, such as COM7. Required for open.',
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
      description: 'Optional stable port identity used for reconnect.',
    },
    autoReconnect: {
      type: 'boolean',
      description: 'Enable automatic reconnect after a transport loss.',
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
  const portPath = typeof args.portPath === 'string' ? args.portPath.trim() : '';
  if (args.action === 'open' && portPath.length === 0) {
    return { ok: false, result: failure('session/validation-failed', 'open requires a non-empty portPath') };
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

  return {
    ok: true,
    value: {
      action: args.action,
      portPath,
      baudRate,
      kind: args.kind,
      stableId: typeof args.stableId === 'string' && args.stableId.trim() !== '' ? args.stableId.trim() : undefined,
      autoReconnect: args.autoReconnect,
    },
  };
}

function serviceErrorCode(error, fallback) {
  return typeof error?.code === 'string' && (error.code.startsWith('session/') || error.code.startsWith('port/'))
    ? error.code
    : fallback;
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
    async execute(args) {
      const parsed = parseArgs(args);
      if (!parsed.ok) return parsed.result;
      const values = parsed.value;
      if (service === null || typeof service !== 'object') {
        return failure('session/unavailable', 'Serial Log service is unavailable');
      }

      if (values.action === 'status') {
        const active = typeof service.getActiveSession === 'function' ? service.getActiveSession() : null;
        return { ok: true, action: 'status', session: active === null || active === undefined ? null : sessionInfo(active) };
      }

      if (values.action === 'open') {
        const active = typeof service.getActiveSession === 'function' ? service.getActiveSession() : null;
        if (active !== null && active !== undefined) {
          return failure('session/already-active', 'An active serial session already exists; close it explicitly before opening another port', {
            session: sessionInfo(active),
          });
        }
        if (typeof service.open !== 'function') {
          return failure('session/unavailable', 'Serial Log service cannot open a session');
        }
        try {
          const session = await service.open({
            path: values.portPath,
            baudRate: values.baudRate,
            ...values.kind === undefined ? {} : { kind: values.kind },
            ...values.stableId === undefined ? {} : { stableId: values.stableId },
            ...values.autoReconnect === undefined ? {} : { autoReconnect: values.autoReconnect },
          });
          return { ok: true, action: 'open', session: sessionInfo(session) };
        } catch (error) {
          return failure(serviceErrorCode(error, 'session/open-failed'), error instanceof Error ? error.message : String(error));
        }
      }

      const active = typeof service.getActiveSession === 'function' ? service.getActiveSession() : null;
      if (active === null || active === undefined) {
        return failure('session/not-found', 'No active serial session');
      }
      if (typeof service.close !== 'function') {
        return failure('session/unavailable', 'Serial Log service cannot close a session');
      }
      try {
        const id = sessionInfo(active)?.id;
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

import { SerialWatchError } from './serial-watch-service.js';

const PARAMETERS = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['create', 'cancel', 'list', 'wait'] },
    sessionId: { type: 'string', description: 'Serial session id, e.g. serial-log-5' },
    pattern: { type: 'string', description: 'Substring or regular expression to match' },
    matchMode: { type: 'string', enum: ['substring', 'regex'] },
    timeoutMs: { type: 'integer', minimum: 0, description: '0 means no watch timeout' },
    maxMatches: { type: 'integer', minimum: 1 },
    cooldownMs: { type: 'integer', minimum: 0 },
    notify: { type: 'string', enum: ['followup', 'none'] },
    watchId: { type: 'string' },
    dshSessionId: {
      type: 'string',
      description: 'Optional DSH session to notify; defaults to the calling session when available',
    },
    waitTimeoutMs: {
      type: 'integer',
      minimum: 0,
      description: '0 (default) waits until the watch is matched, times out or is cancelled; a positive value caps this wait call',
    },
  },
  required: ['action'],
};

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    action: { type: 'string' },
    watchId: { type: 'string' },
    state: { type: 'string' },
    matchCount: { type: 'integer' },
    matches: { type: 'array' },
    watches: { type: 'array' },
    error: { type: 'object' },
  },
};

function failure(code, message) {
  return { ok: false, error: { code, message } };
}

/**
 * Build the `serial_watch` tool: long-lived pattern watches over the plugin's
 * serial line stream. `create` returns immediately; `wait` is a synchronous
 * fallback for callers that want to block until a match or timeout.
 *
 * @param {{ watchService?: object }} deps
 */
export function createSerialWatchTool({ watchService = null } = {}) {
  return {
    name: 'serial_watch',
    description:
      'Watch a serial session for a pattern or timeout. create returns a watchId immediately; '
      + 'the watch keeps matching in the background. wait blocks until the watch settles unless '
      + 'waitTimeoutMs is set. cancel/list manage watches.',
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT_SCHEMA,
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value) }];
      },
    },
    async execute(args = {}, exec = {}) {
      if (watchService === null || typeof watchService !== 'object') {
        return failure('watch/unavailable', 'serial watch service is unavailable');
      }
      const action = typeof args.action === 'string' ? args.action : '';
      try {
        if (action === 'create') {
          return {
            ok: true,
            action,
            ...watchService.create({
              sessionId: args.sessionId,
              pattern: args.pattern,
              matchMode: args.matchMode,
              timeoutMs: args.timeoutMs,
              maxMatches: args.maxMatches,
              cooldownMs: args.cooldownMs,
              notify: args.notify,
              dshSessionId: typeof exec?.dshSessionId === 'string'
                ? exec.dshSessionId
                : (typeof exec?.sessionId === 'string'
                  ? exec.sessionId
                  : (typeof args.dshSessionId === 'string' ? args.dshSessionId : null)),
            }),
          };
        }
        if (action === 'cancel') {
          return { ok: true, action, ...watchService.cancel(args.watchId) };
        }
        if (action === 'list') {
          return { ok: true, action, watches: watchService.list() };
        }
        if (action === 'wait') {
          return {
            ok: true,
            action,
            ...(await watchService.wait(args.watchId, { timeoutMs: args.waitTimeoutMs })),
          };
        }
        return failure('watch/invalid-action', `unknown action ${JSON.stringify(action)}`);
      } catch (error) {
        if (error instanceof SerialWatchError) return failure(error.code, error.message);
        return failure('watch/failed', error instanceof Error ? error.message : String(error));
      }
    },
  };
}

/** Register the tool through the optional Host tools service. */
export function registerSerialWatchTool(ctx, deps = {}) {
  if (ctx === null || typeof ctx !== 'object') return undefined;
  const tool = createSerialWatchTool(deps);

  if (typeof ctx.inject === 'function') {
    return ctx.inject(['tools'], (toolsCtx) => {
      if (toolsCtx === null || typeof toolsCtx !== 'object') return undefined;
      if (toolsCtx.tools !== null && typeof toolsCtx.tools?.register === 'function') {
        if (typeof toolsCtx.effect === 'function') {
          return toolsCtx.effect(() => toolsCtx.tools.register(tool), 'serial-log: watch tool');
        }
        return toolsCtx.tools.register(tool);
      }
      return undefined;
    });
  }

  if (ctx.tools !== null && typeof ctx.tools?.register === 'function') {
    if (typeof ctx.effect === 'function') {
      return ctx.effect(() => ctx.tools.register(tool), 'serial-log: watch tool');
    }
    return ctx.tools.register(tool);
  }

  return undefined;
}

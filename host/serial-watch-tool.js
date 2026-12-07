import { SerialWatchError } from './serial-watch-service.js';

const PARAMETERS = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['create', 'cancel', 'list'] },
    sessionId: { type: 'string', description: 'Serial session id, e.g. serial-log-5' },
    pattern: { type: 'string', description: 'Substring or regular expression to match' },
    matchMode: { type: 'string', enum: ['substring', 'regex'] },
    timeoutMs: {
      type: 'integer',
      description: 'Watch lifetime in milliseconds. Defaults to 6 hours; maximum 7 days. 0 and permanent watches are rejected.',
    },
    maxMatches: { type: 'integer', minimum: 1 },
    cooldownMs: { type: 'integer', minimum: 0 },
    notify: { type: 'string', enum: ['followup', 'none'] },
    watchId: { type: 'string' },
    dshSessionId: {
      type: 'string',
      description: 'Optional DSH session to notify; defaults to the calling session when available',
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
 * Resolve the DSH session that created the watch.
 *
 * DSH 0.2.2's ToolRunContext exposes neither `dshSessionId` nor `sessionId`;
 * the live identity is on `exec.agent` (`agent.id`, with the session header as
 * a secondary path). Explicit tool arguments stay last so callers can override.
 *
 * @param {object} exec
 * @param {object} args
 * @returns {string | null}
 */
export function resolveDshSessionId(exec = {}, args = {}) {
  const agent = exec !== null && typeof exec === 'object' ? exec.agent : null;
  const header = agent !== null && typeof agent === 'object' ? agent.session?.header : null;
  const candidates = [
    agent?.id,
    header?.id,
    agent?.session?.id,
    exec?.dshSessionId,
    exec?.sessionId,
    args?.dshSessionId,
  ];
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return null;
}

/**
 * Build the `serial_watch` tool: long-lived background subscriptions over the
 * plugin's serial line stream. `create` returns a watchId immediately; matches
 * and timeouts are delivered as DSH follow-up messages to the creating session.
 *
 * @param {{ watchService?: object }} deps
 */
export function createSerialWatchTool({ watchService = null } = {}) {
  return {
    name: 'serial_watch',
    description:
      'Subscribe to a serial session in the background. create returns a watchId immediately and '
      + 'ends the turn; matches and timeouts wake the creating DSH session with a follow-up message. '
      + 'cancel/list manage watches. One active watch per serial session.',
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
          const dshSessionId = resolveDshSessionId(exec, args);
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
              dshSessionId,
            }),
          };
        }
        if (action === 'cancel') {
          return { ok: true, action, ...watchService.cancel(args.watchId) };
        }
        if (action === 'list') {
          return { ok: true, action, watches: watchService.list() };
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

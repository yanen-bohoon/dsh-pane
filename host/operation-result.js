/**
 * The parts of an operation result that every surface shares.
 *
 * Three surfaces expose `SerialLogService`: the Client RPC handler
 * (`host/rpc.js`), the four agent tools (`agent-tool`, `session-tool`,
 * `ssh-tool`, `flash-tool`), and the serial CLI bridge
 * (`host/serial-cli-bridge.js`, CONTEXT.md: 串口操作代理). Each one had grown
 * its own copy of the same predicates and projections, and the copies had
 * drifted: three different error-code allowlists meant the same service error
 * kept its code on one surface and lost it on another.
 *
 * Argument parsing and action dispatch stay in each surface — those genuinely
 * differ. Only the shared vocabulary lives here.
 */

/**
 * Error-code prefixes the Host owns.
 *
 * A code carrying one of these came from the service layer (or from the tool
 * layer below it) and is worth surfacing verbatim. Anything else — a Node
 * `ENOENT`, a library-specific code — must not reach a caller as if it were a
 * domain error, so `serviceErrorCode` replaces it with the caller's fallback.
 */
export const SERVICE_ERROR_PREFIXES = Object.freeze([
  'session/',
  'port/',
  'device/',
  'ssh/',
  'terminal/',
  'flash/',
  'tool/',
]);

/** The message of a thrown value, without assuming it is an `Error`. */
export function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * User-facing copy for the codes whose raw host message tells the panel the
 * wrong story.
 *
 * The panel titles a code it knows (`client-src/lib/error-copy.js`) and then
 * appends `code · message`, which is where the panel, the CLI JSON and every
 * agent tool read the same sentence. For `session/close-timeout` that message
 * is this curated line, not host English: the driver still holds the COM
 * handle, so "无法打开会话" plus an English stack-wording tells the user the
 * wrong story. Codes, fields and the RPC shape are unchanged; presentation only.
 */
const OPERATION_ERROR_COPY = Object.freeze({
  'session/close-timeout': '串口关闭超时：驱动仍握有串口句柄，这次断开没有真正完成。请稍后再试一次；仍然失败请重新插拔设备或重启宿主。',
  'session/worker-close-timeout': '串口关闭超时：负责读写串口的子进程没有退出，串口句柄还没交还，这次断开没有真正完成。请稍后再试一次；仍然失败请重启宿主。',
});

/**
 * The machine-readable reason a failure was given, when the thrower knows one.
 *
 * `details` was already carried by `SerialSessionError` and then dropped by
 * every surface that rebuilt the failure as `(code, message)`, so a log line
 * said only `session/close-timeout` and could not tell a COM handle the driver
 * never released from a port that never opened. Callers that pass no details
 * come out exactly as before (`undefined`, and `failure` omits the key).
 *
 * @param {unknown} error
 * @returns {{ cause: string } | undefined}
 */
export function errorDetails(error) {
  if (error === null || typeof error !== 'object') return undefined;
  const own = error.details !== null && typeof error.details === 'object' ? error.details : null;
  const cause = own?.cause ?? (error.cause instanceof Error ? error.cause.name : error.cause);
  return typeof cause === 'string' && cause !== '' ? { cause } : undefined;
}

/** The message to show for a service error: curated copy first, raw text second. */
export function operationErrorMessage(error) {
  const code = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : null;
  const copy = code === null ? undefined : OPERATION_ERROR_COPY[code];
  return typeof copy === 'string' ? copy : errorMessage(error);
}

/**
 * A failed operation result.
 *
 * `options.details` is the service error's own detail payload and stays inside
 * `error`; every other key lands on the result itself, which is where a surface
 * reports the session or state a caller needs in order to react. `details` is
 * omitted rather than sent as `{}` when the error carries none, so a caller can
 * tell "no details" from "empty details".
 *
 * @param {string} code
 * @param {string} message
 * @param {{ details?: object, [extra: string]: unknown }} [options]
 * @returns {{ ok: false, error: { code: string, message: string, details?: object } }}
 */
export function failure(code, message, options = {}) {
  const { details, ...extra } = options ?? {};
  const error = { code, message };
  if (details !== null && typeof details === 'object') error.details = details;
  return { ok: false, error, ...extra };
}

/**
 * The error's own domain code when it has one, otherwise `fallback`.
 *
 * @param {{ code?: unknown } | null | undefined} error
 * @param {string} fallback
 * @param {readonly string[]} [prefixes] Narrow the accepted prefixes when a
 *   surface has a smaller vocabulary than the whole Host (the profile
 *   endpoints only speak `ssh/`).
 * @returns {string}
 */
export function serviceErrorCode(error, fallback, prefixes = SERVICE_ERROR_PREFIXES) {
  const code = error?.code;
  if (typeof code !== 'string') return fallback;
  return prefixes.some(prefix => code.startsWith(prefix)) ? code : fallback;
}

/**
 * The session's own description, or null when it cannot describe itself.
 *
 * @param {unknown} session
 * @returns {object | null}
 */
export function sessionInfo(session) {
  return typeof session?.getInfo === 'function' ? session.getInfo() : null;
}

/** @param {unknown} session @returns {string | null} */
export function sessionState(session) {
  return typeof session?.getState === 'function' ? session.getState() : null;
}

/** @param {unknown} session @returns {object | null} */
export function sessionStats(session) {
  return typeof session?.getStats === 'function' ? session.getStats() : null;
}

/** @param {unknown} session @returns {object | null} */
export function snapshotOf(session) {
  return typeof session?.getSnapshot === 'function' ? session.getSnapshot() : null;
}

/**
 * Provenance for a session the Agent opened.
 *
 * The DSH execution context has used several field names for the same two
 * facts, so this accepts all of them and keeps the first non-empty one. Human
 * opens do not go through here; they carry their own meta.
 *
 * @param {object} [exec] DSH execution context.
 * @returns {{ channel: 'tool', dshSessionId?: string, projectKey?: string }}
 */
export function executionSessionMeta(exec = {}) {
  const source = exec !== null && typeof exec === 'object' ? exec : {};
  const nested = source.session !== null && typeof source.session === 'object' ? source.session : {};
  // A DSH tool execution carries the owning Agent as `exec.agent`; its
  // `agent.session` is the caller Session and `session.header.cwd` is the
  // workspace. Without this branch every agent tool fell back to the default
  // project, so `profiles` returned nothing and agent-opened sessions landed
  // outside the panel's project.
  const agent = source.agent !== null && typeof source.agent === 'object' ? source.agent : {};
  const agentSession = agent.session !== null && typeof agent.session === 'object' ? agent.session : {};
  const agentHeader = agentSession.header !== null && typeof agentSession.header === 'object' ? agentSession.header : {};
  const dshSessionId = [
    source.sessionId,
    source.agentSessionId,
    nested.id,
    agentSession.id,
    agent.sessionId,
  ].find(value => typeof value === 'string' && value.trim() !== '');
  const projectKey = [
    source.projectKey,
    source.workspace,
    source.cwd,
    nested.projectKey,
    nested.workspace,
    agentHeader.cwd,
    agentSession.cwd,
  ].find(value => typeof value === 'string' && value.trim() !== '');
  return {
    channel: 'tool',
    ...dshSessionId === undefined ? {} : { dshSessionId: dshSessionId.trim() },
    ...projectKey === undefined ? {} : { projectKey: projectKey.trim() },
  };
}

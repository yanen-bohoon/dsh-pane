import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { errorDetails, failure, operationErrorMessage, sessionInfo } from './operation-result.js';
import { writeFileAtomically } from './ssh-storage.js';

/**
 * 接头文件的固定目录：与临时目录策略无关。
 *
 * 工人的 TEMP 被沙箱重定向到会话私有目录，宿主如果按 os.tmpdir() 写，两边看到的
 * 就不是同一份文件——「宿主明明开着，工人报没开」。所以宿主写用户目录、命令行优先
 * 读它。Windows 用 %LOCALAPPDATA%；其它平台是「先找标准目录 $XDG_RUNTIME_DIR、
 * 找不到再退化 ~/.local/state」这一类做法（不是 ssh-storage 那套 DSH_HOME，两个模块
 * 的落点本来就不同，别混）。
 */
export function resolveStableDiscoveryDirectory({
  env = process.env,
  platform = process.platform,
  home = os.homedir(),
} = {}) {
  if (platform === 'win32') {
    const configured = typeof env.LOCALAPPDATA === 'string' ? env.LOCALAPPDATA.trim() : '';
    const base = configured !== '' ? configured : path.join(home, 'AppData', 'Local');
    return path.join(base, 'dsh-serial-log');
  }
  const runtime = typeof env.XDG_RUNTIME_DIR === 'string' ? env.XDG_RUNTIME_DIR.trim() : '';
  const base = runtime !== '' ? runtime : path.join(home, '.local', 'state');
  return path.join(base, 'dsh-serial-log');
}

/**
 * 每个宿主实例一份：`cli-<pid>-<token 前 8 位>.json`。
 *
 * 只按 pid 命名会漏掉「同一进程里两个插件实例」——那种情况 pid 相同，后到者会把先到
 * 者的文件当成自己那份。名字里带上本实例 token 的前 8 位，两个实例就各有各的文件。
 */
export function instanceDiscoveryFileName(pid, token) {
  const suffix = String(token).replace(/[^0-9a-z]/gi, '').slice(0, 8).toLowerCase() || 'anon';
  return `cli-${pid}-${suffix}.json`;
}

/** 固定目录里「本卡写出的实例文件」的命名规则；命令行只扫这些，别的一概不碰。 */
const INSTANCE_DISCOVERY_FILE = /^cli-\d+-[0-9a-z]+\.json$/;

/** 这个文件名是不是某个宿主实例的接头文件。 */
export function isInstanceDiscoveryFileName(name) {
  return INSTANCE_DISCOVERY_FILE.test(name);
}

/** 本实例在固定目录里的那份接头文件。 */
export function instanceDiscoveryFile({ pid = process.pid, token, directory } = {}) {
  const base = directory ?? resolveStableDiscoveryDirectory();
  return path.join(base, instanceDiscoveryFileName(pid, token));
}

/**
 * 过渡期的老位置：还没升级的老 CLI 只读 `%TEMP%\dsh-serial-log-cli.json`，所以宿主
 * 额外写一份内容相同的到这里。全仓检出都换成新 CLI 之后，这一档连同双写一起撤掉。
 */
export function resolveLegacyDiscoveryFile({ env = process.env } = {}) {
  return path.join(env.TEMP?.trim() || env.TMP?.trim() || os.tmpdir(), 'dsh-serial-log-cli.json');
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const DEFAULT_TOKEN_HEADER = 'x-serial-log-token';
const DEFAULT_STREAM_TIMEOUT_MS = 6 * 60 * 60 * 1000;
const MAX_STREAM_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000;
// 接头文件里有 token：目录只给当前用户，文件只给当前用户读写。
const DISCOVERY_DIR_MODE = 0o700;
const DISCOVERY_FILE_MODE = 0o600;
// 与命令行同一个超时口径：判「别人的文件还活着」不能比命令行更急，否则会把「活但忙」
// 的宿主判死并覆盖它。
const DISCOVERY_HEALTH_TIMEOUT_MS = 1500;

/**
 * 进程还在吗。EPERM 表示「存在但没权限打开」，和命令行同一个口径：只有 ESRCH 才是
 * 真的不存在。命令行侧只把 /health 当判据，这里仍需要它——先花几微秒排除已死的 pid，
 * 再决定要不要去打 /health。
 */
export function isProcessAlive(pid, kill = process.kill) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== 'ESRCH';
  }
}

/**
 * 宿主的 /health 免 token。三态，因为「没回」和「没人」是两件事：
 *
 * - `alive`：端点应了，且回了 `{ok:true, pid}`——它说 pid 是谁，就是谁在服务。
 * - `dead`：**确认那个人不是我们的宿主**，或者**确实没有端点在听**：HTTP 答了但不是
 *   我们的 /health（非 2xx、body 不是 JSON、形状不对），或者连接被拒（`ECONNREFUSED`）、
 *   主机/网络不可达、名字解析不到、URL 本身非法。残留文件里的 pid 被无关进程复用
 *   时走的就是这一类。
 * - `unknown`：问了没回（超时/中止），或者认不出来的错误。拿不到证据，既不能证明
 *   活着也不能证明死了。
 *
 * 认不出来的错误也归 `unknown`：宁可多问一次（命令行回退到 pid 存活这条旁证），
 * 也不要因为一次意外错误就断定宿主没开、再开一个窗口。
 */
export async function probeHostHealth(url, { timeoutMs = DISCOVERY_HEALTH_TIMEOUT_MS } = {}) {
  let response;
  try {
    response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    return probeFailure(error);
  }
  // 端口答了就说明「有人在那里」，下面的判断都是确定事实：答的不是我们的 /health
  // （旧端口被别的服务占了、或者复用了）——那不是我们的宿主，判死。
  if (!response.ok) return { state: 'dead' };
  let body;
  try {
    body = await response.json();
  } catch (error) {
    // 读到一半超时仍然只是「拿不到证据」；解析失败才是「答的不是我们的 /health」。
    return isProbeTimeout(error) ? { state: 'unknown' } : { state: 'dead' };
  }
  return body?.ok === true && Number.isInteger(body.pid)
    ? { state: 'alive', pid: body.pid }
    : { state: 'dead' };
}

/**
 * 这几类失败说明「问过了，确实没有人」；其余（含超时）都是「拿不到证据」。
 *
 * 清单里保留的是各平台/各层实际会出现的确定性失败：`ECONNREFUSED`（没人听）、
 * `EHOSTUNREACH`/`ENETUNREACH`/`ENOTFOUND`（连不上/解析不到）、`ERR_INVALID_URL`
 * （`http://%` 这种真的非法 URL）、`ECONNRESET`/`ECONNABORTED`（其它层抛出的重置）。
 * 注意两个别照抄：① 对端接了就砍连接，undici 抛的是 `UND_ERR_SOCKET`，**不在**名单里
 * → 归 unknown；② 空 host 的 `http://` 抛的是 `TimeoutError` → 也是 unknown。
 */
const DEAD_PROBE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EADDRNOTAVAIL',
  'ERR_INVALID_URL',
]);

/** 超时/中止：问了没回，不代表没人。 */
function isProbeTimeout(error) {
  const name = typeof error?.name === 'string' ? error.name : '';
  return name === 'TimeoutError' || name === 'AbortError';
}

function probeFailure(error) {
  if (isProbeTimeout(error)) return { state: 'unknown' };
  const code = error?.cause?.code ?? error?.code;
  if (typeof code === 'string' && DEAD_PROBE_CODES.has(code)) return { state: 'dead' };
  // fetch 对「不允许连接的端口」只给 message，没有 code。
  if (error?.cause?.message === 'bad port') return { state: 'dead' };
  return { state: 'unknown' };
}

/**
 * 这个位置是不是已经被另一个活着的宿主占用：pid 活着，并且那个 url 的 /health 回的
 * 就是同一个 pid。读不出、明确没人应、pid 对不上都按已死处理——契约要的是「已死的
 * 旧文件直接覆盖」，在这里犹豫会让新宿主永远写不出接头文件。
 *
 * 探测超时（`unknown`）不当成占用：被写的是本实例自己那一份，拒写等于让自己隐身，
 * 代价远大于「把别人的老位置覆盖掉」（那份只是过渡期的兼容副本）。
 */
async function discoverySlotTaken(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
  if (parsed === null || typeof parsed !== 'object') return false;
  if (typeof parsed.url !== 'string' || parsed.url === '') return false;
  if (!isProcessAlive(parsed.pid)) return false;
  const probe = await probeHostHealth(parsed.url);
  return probe.state === 'alive' && probe.pid === parsed.pid;
}

/**
 * 往一个位置发布：别人的活文件不覆盖；写失败要留下一条能查的 warn（带路径与错误码，
 * 不带 token）——「宿主起来了、接头文件没写、谁都看不出来」正是本卡要消灭的状态。
 */
async function publishTo(file, payload) {
  try {
    if (await discoverySlotTaken(file)) return;
    await writeFileAtomically({
      path: file,
      text: JSON.stringify(payload, null, 2),
      directoryMode: DISCOVERY_DIR_MODE,
      fileMode: DISCOVERY_FILE_MODE,
    });
  } catch (error) {
    console.warn(`[serial-cli] 接头文件写入失败 ${file}${error?.code ? ` (${error.code})` : ''}`);
  }
}

/**
 * 只删自己那份：内容里的 token 与 pid 都要对得上，缺一不删。读不出来就**不动**——
 * 半截文件可能是别人正在原子替换中的临时产物，删它会让那个宿主立刻变透明（评审 S3）。
 */
function removeOwnDiscovery(file, token) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return;
  }
  if (parsed?.token !== token || parsed?.pid !== process.pid) return;
  try {
    fs.rmSync(file, { force: true });
  } catch {}
}

/**
 * 接头文件写到哪：主位置（固定目录，每实例一份）+ 过渡期的老位置（`%TEMP%` 下那份，
 * 给还没升级的老 CLI 用），两处内容一致。
 *
 * 显式指定 discoveryFile、或设了 DSH_SERIAL_CLI_DISCOVERY_FILE，就只写那一份：测试与
 * 高级用户要的是「别去别处找」，也就不该往系统临时目录里写。
 */
function resolveDiscoveryTargets({ discoveryFile, legacyDiscoveryFile, token, env = process.env }) {
  const override = typeof env.DSH_SERIAL_CLI_DISCOVERY_FILE === 'string'
    ? env.DSH_SERIAL_CLI_DISCOVERY_FILE.trim()
    : '';
  const explicit = typeof discoveryFile === 'string' && discoveryFile !== '';
  const isolated = explicit || override !== '';
  const primary = explicit
    ? discoveryFile
    : (override !== '' ? override : instanceDiscoveryFile({ token }));
  const legacy = legacyDiscoveryFile === undefined
    ? (isolated ? null : resolveLegacyDiscoveryFile({ env }))
    : legacyDiscoveryFile;
  return { primary, legacy };
}

/** Strip ANSI escape sequences so CLI output is plain text for Agents. */
export function stripAnsi(text) {
  return typeof text === 'string' ? text.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '') : text;
}

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  response.end(body);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('request body too large'), { code: 'cli/body-too-large' }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

/**
 * Local operation proxy for Agent-written background scripts.
 *
 * The plugin owns every serial session; scripts talk to this localhost bridge
 * instead of opening a COM port themselves. One random token is written to a
 * per-user discovery file so only local callers that can read it may connect.
 *
 * @param {{
 *   service: object,
 *   flashTool?: object | null,
 *   host?: string,
 *   port?: number,
 *   token?: string,
 *   discoveryFile?: string | null,
 *   legacyDiscoveryFile?: string | null,
 *   now?: () => number,
 * }} options
 */
export function createSerialCliBridge({
  service,
  flashTool = null,
  resolveCallerScope = null,
  host = '127.0.0.1',
  port = 0,
  token = randomUUID(),
  discoveryFile = null,
  legacyDiscoveryFile = undefined,
  now = Date.now,
} = {}) {
  if (service === null || typeof service !== 'object') {
    throw new TypeError('Serial CLI bridge requires the serial service');
  }

  const targets = resolveDiscoveryTargets({ discoveryFile, legacyDiscoveryFile, token });
  const discoveryPath = targets.primary;
  const legacyPath = targets.legacy;

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', `http://${host}`);
      if (request.method === 'GET' && url.pathname === '/health') {
        sendJson(response, 200, { ok: true, pid: process.pid, time: now() });
        return;
      }
      const provided = request.headers[DEFAULT_TOKEN_HEADER] ?? url.searchParams.get('token');
      if (provided !== token) {
        sendJson(response, 401, failure('cli/unauthorized', 'missing or invalid CLI token'));
        return;
      }
      if (request.method === 'POST' && url.pathname === '/rpc') {
        const raw = await readBody(request);
        let payload;
        try {
          payload = raw === '' ? {} : JSON.parse(raw);
        } catch {
          sendJson(response, 400, failure('cli/invalid-json', 'request body is not valid JSON'));
          return;
        }
        const result = await handleRpc(payload);
        sendJson(response, result.ok === false ? 400 : 200, result);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/stream') {
        handleStream(request, response, url);
        return;
      }
      sendJson(response, 404, failure('cli/not-found', `no route ${request.method} ${url.pathname}`));
    } catch (error) {
      try {
        sendJson(response, 500, failure('cli/failed', error instanceof Error ? error.message : String(error)));
      } catch {
        // The socket may already be gone.
      }
    }
  });

  async function handleRpc(payload) {
    const action = typeof payload?.action === 'string' ? payload.action : '';
    // One place decides the caller's project, exactly as the RPC handler does:
    // a request that names a DSH Session gets the key the Host resolves for it.
    // Without this, `ssh-open --dsh-session` created a session in the default
    // project while `status --dsh-session` reported the real workspace.
    if (payload !== null && typeof payload === 'object' && typeof resolveCallerScope === 'function') {
      const derived = resolveCallerScope(payload.dshSessionId);
      if (typeof derived === 'string' && derived !== '') payload.projectKey = derived;
    }
    try {
      if (action === 'status') {
        // `--dsh-session` reports the same key `session/list` filters by and
        // scopes the list the same way, so the CLI sees exactly what the panel
        // sees for that caller.
        const dshSessionId = typeof payload.dshSessionId === 'string' ? payload.dshSessionId.trim() : '';
        const projectKey = dshSessionId !== '' && typeof resolveCallerScope === 'function'
          ? resolveCallerScope(dshSessionId)
          : null;
        const sessions = typeof service.listSessions === 'function'
          ? service.listSessions(projectKey === null ? {} : { projectKey })
          : [];
        if (dshSessionId === '') return { ok: true, action, sessions };
        return { ok: true, action, sessions, dshSessionId, projectKey };
      }
      if (action === 'open') {
        if (typeof service.open !== 'function') return failure('session/unavailable', 'serial service cannot open');
        const session = await service.open({
          path: payload.portPath,
          baudRate: payload.baudRate,
          dataBits: payload.dataBits,
          parity: payload.parity,
          stopBits: payload.stopBits,
          flow: payload.flow,
          rts: payload.rts,
          dtr: payload.dtr,
          stableId: payload.stableId,
          presencePolicy: payload.presencePolicy,
          absenceTimeoutMs: payload.absenceTimeoutMs,
          reconnectDelaysMs: payload.reconnectDelaysMs,
          autoReconnect: payload.autoReconnect,
          channel: 'cli',
        });
        return { ok: true, action, session: sessionInfo(session) };
      }
      if (action === 'ssh-open') {
        if (typeof service.openSshTerminal !== 'function') {
          return failure('ssh/unavailable', 'serial service cannot open an SSH terminal');
        }
        // Same derivation as the RPC funnel: a caller that names a DSH Session
        // gets the project the Host resolves for it, so a session opened from
        // here lands where the panel will look for it.
        const dshSessionId = typeof payload.dshSessionId === 'string' && payload.dshSessionId.trim() !== ''
          ? payload.dshSessionId.trim()
          : null;
        const derived = dshSessionId !== null && typeof resolveCallerScope === 'function'
          ? resolveCallerScope(dshSessionId)
          : null;
        const projectKey = typeof derived === 'string' && derived !== ''
          ? derived
          : (typeof payload.projectKey === 'string' && payload.projectKey !== '' ? payload.projectKey : undefined);
        const options = { host: payload.host, user: payload.user, channel: 'cli' };
        const port = Number(payload.port);
        if (Number.isInteger(port) && port > 0) options.port = port;
        if (dshSessionId !== null) options.dshSessionId = dshSessionId;
        if (projectKey !== undefined) options.projectKey = projectKey;
        for (const key of ['identityFile', 'password', 'profileId', 'alias']) {
          if (typeof payload[key] === 'string' && payload[key] !== '') options[key] = payload[key];
        }
        if (payload.managedKey === true) options.managedKey = true;
        const session = await service.openSshTerminal(options);
        return { ok: true, action, session: sessionInfo(session) };
      }
      if (action === 'close') {
        if (typeof service.close !== 'function') return failure('session/unavailable', 'serial service cannot close');
        const closed = await service.close(payload.sessionId);
        return closed === false
          ? failure('session/not-found', `no serial session ${String(payload.sessionId)}`)
          : { ok: true, action, sessionId: payload.sessionId, closed: true };
      }
      if (action === 'read') {
        const session = typeof service.getSession === 'function' ? service.getSession(payload.sessionId) : null;
        if (session === null) return failure('session/not-found', `no serial session ${String(payload.sessionId)}`);
        const snapshot = typeof session.getSnapshot === 'function' ? session.getSnapshot() : null;
        const lines = Array.isArray(snapshot?.lines) ? snapshot.lines : [];
        const limit = Number.isInteger(payload.limit) && payload.limit > 0 ? Math.min(payload.limit, 5000) : 200;
        return {
          ok: true,
          action,
          sessionId: payload.sessionId,
          totalLines: lines.length,
          lines: lines.slice(-limit),
        };
      }
      if (action === 'write') {
        if (typeof service.write !== 'function') return failure('session/unavailable', 'serial service cannot write');
        const result = await service.write(payload.sessionId, payload.data, {
          source: payload.source === 'human' ? 'human' : 'agent',
        });
        return { ok: true, action, sessionId: payload.sessionId, ...result };
      }
      if (action === 'ssh-write') {
        const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : '';
        if (sessionId === '') return failure('cli/validation-failed', 'ssh-write requires a sessionId');
        if (typeof service.getSshTerminalSession !== 'function') {
          return failure('ssh/unavailable', 'ssh terminal service is unavailable');
        }
        const projectKey = typeof payload.projectKey === 'string' && payload.projectKey !== ''
          ? payload.projectKey
          : undefined;
        const session = service.getSshTerminalSession(sessionId, projectKey === undefined ? {} : { projectKey });
        if (session === null) return failure('session/not-found', `no SSH terminal session ${sessionId}`);
        const data = typeof payload.data === 'string' ? payload.data : '';
        const result = await session.write(data, {
          source: 'agent',
          actor: 'agent',
          kind: 'input',
          transcriptText: data,
        });
        return { ok: true, action, sessionId, bytesWritten: result?.bytesWritten ?? data.length };
      }
      if (action === 'flash') {
        if (flashTool === null || typeof flashTool.execute !== 'function') {
          return failure('flash/unavailable', 'flash tool is unavailable');
        }
        const result = await flashTool.execute(payload.arguments ?? payload, {});
        return { ok: result?.ok !== false, action, result };
      }
      return failure('cli/invalid-action', `unknown action ${JSON.stringify(action)}`);
    } catch (error) {
      // CLI 的唯一出口就是这份 JSON：给它中文可读文案 + code + cause，
      // CLI 不必懂 code 也能把「句柄没交还」和「端口打不开」讲成两件事。
      return failure(
        typeof error?.code === 'string' ? error.code : 'cli/failed',
        operationErrorMessage(error),
        { details: errorDetails(error) },
      );
    }
  }

  function handleStream(request, response, url) {
    const sessionId = url.searchParams.get('sessionId') ?? '';
    const pattern = url.searchParams.get('pattern') ?? '';
    const matchMode = url.searchParams.get('matchMode') === 'regex' ? 'regex' : 'substring';
    const rawTimeout = url.searchParams.get('timeoutMs');
    const timeoutMs = rawTimeout === null || rawTimeout === ''
      ? DEFAULT_STREAM_TIMEOUT_MS
      : Number(rawTimeout);
    const maxMatches = Number(url.searchParams.get('maxMatches') ?? 1);
    if (sessionId === '' || pattern === '') {
      sendJson(response, 400, failure('cli/invalid-argument', 'stream requires sessionId and pattern'));
      return;
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_STREAM_TIMEOUT_MS) {
      sendJson(response, 400, failure(
        'cli/invalid-timeout',
        `timeoutMs must be a positive integer up to ${MAX_STREAM_TIMEOUT_MS} (7 days); permanent streams are not allowed`,
      ));
      return;
    }
    let matcher;
    try {
      matcher = matchMode === 'regex' ? new RegExp(pattern, 'u') : null;
    } catch (error) {
      sendJson(response, 400, failure('cli/invalid-pattern', `invalid regex: ${error.message}`));
      return;
    }

    response.writeHead(200, {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    const write = (payload) => {
      try {
        response.write(`${JSON.stringify(payload)}\n`);
      } catch {
        // The reader may have disconnected.
      }
    };
    // Flush headers immediately so the CLI knows the subscription is live.
    write({ type: 'ready', sessionId });
    let matches = 0;
    let finished = false;
    const finish = (payload) => {
      if (finished) return;
      finished = true;
      write(payload);
      cleanup();
      try {
        response.end();
      } catch {}
    };
    const onLine = ({ sessionId: id, line }) => {
      if (id !== sessionId || finished) return;
      const text = typeof line?.text === 'string' ? line.text : '';
      const matched = matchMode === 'regex' ? matcher.test(text) : text.includes(pattern);
      if (!matched) return;
      matches += 1;
      write({ type: 'match', sessionId, index: matches, line });
      if (matches >= (Number.isInteger(maxMatches) && maxMatches > 0 ? maxMatches : 1)) {
        finish({ type: 'done', sessionId, matches });
      }
    };
    const off = typeof service.onLine === 'function' ? service.onLine(onLine) : null;
    const timer = setTimeout(() => finish({ type: 'timeout', sessionId, matches }), timeoutMs);
    timer?.unref?.();
    const cleanup = () => {
      try {
        off?.();
      } catch {}
      if (timer !== null) clearTimeout(timer);
    };
    response.on('close', cleanup);
  }

  /**
   * 把接头文件写到两处：固定目录里自己那份，以及过渡期给老 CLI 用的 `%TEMP%` 那份，
   * 内容逐字相同。两处都守「别人的活文件不覆盖」——覆盖它会让那个宿主的命令行调用
   * 全部 401。
   */
  async function publishDiscovery(url) {
    const payload = { url, token, pid: process.pid };
    await publishTo(discoveryPath, payload);
    if (legacyPath !== null) await publishTo(legacyPath, payload);
  }

  const ready = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address();
      const actualPort = typeof address === 'object' && address !== null ? address.port : port;
      const endpoint = `http://${host}:${actualPort}`;
      // Do not keep a test process (or an unloading Host) alive by the listener.
      server.unref?.();
      // ready 覆盖「接头文件已落盘」：`host open` 与测试拿到 ready 就能读到它。
      void publishDiscovery(endpoint).then(() => resolve({ url: endpoint, token }));
    });
  });

  return {
    server,
    ready,
    get url() {
      return server.address();
    },
    token,
    discoveryFile: discoveryPath,
    dispose() {
      // 正常退出把自己写的那两处清掉；别人的活文件不碰（token + pid 双重比对）。
      removeOwnDiscovery(discoveryPath, token);
      if (legacyPath !== null) removeOwnDiscovery(legacyPath, token);
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

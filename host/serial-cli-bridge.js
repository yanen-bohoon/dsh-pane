import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { failure, sessionInfo } from './operation-result.js';

export const CLI_DISCOVERY_FILE = path.join(os.tmpdir(), 'dsh-serial-log-cli.json');

/** Tests and parallel workbenches can redirect the discovery file. */
function defaultDiscoveryFile() {
  const override = process.env.DSH_SERIAL_CLI_DISCOVERY_FILE;
  if (typeof override === 'string' && override.trim() !== '') return override;
  return CLI_DISCOVERY_FILE;
}
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const DEFAULT_TOKEN_HEADER = 'x-serial-log-token';
const DEFAULT_STREAM_TIMEOUT_MS = 6 * 60 * 60 * 1000;
const MAX_STREAM_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000;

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
 *   discoveryFile?: string,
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
  discoveryFile = defaultDiscoveryFile(),
  now = Date.now,
} = {}) {
  if (service === null || typeof service !== 'object') {
    throw new TypeError('Serial CLI bridge requires the serial service');
  }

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
          origin: 'agent',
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
        const options = { host: payload.host, user: payload.user, origin: 'agent' };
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
      return failure(
        typeof error?.code === 'string' ? error.code : 'cli/failed',
        error instanceof Error ? error.message : String(error),
        { details: error?.details },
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

  const ready = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address();
      const actualPort = typeof address === 'object' && address !== null ? address.port : port;
      const endpoint = `http://${host}:${actualPort}`;
      // Do not keep a test process (or an unloading Host) alive by the listener.
      server.unref?.();
      try {
        fs.writeFileSync(discoveryFile, JSON.stringify({ url: endpoint, token, pid: process.pid }, null, 2));
      } catch {
        // The bridge still works; the caller can pass the URL explicitly.
      }
      resolve({ url: endpoint, token });
    });
  });

  return {
    server,
    ready,
    get url() {
      return server.address();
    },
    token,
    discoveryFile,
    dispose() {
      try {
        fs.rmSync(discoveryFile, { force: true });
      } catch {}
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

#!/usr/bin/env node
/**
 * Local CLI for the IO Workbench serial proxy.
 *
 * Agent-written background scripts use this instead of opening a COM port:
 * every open/close/read/tail/write/status/flash operation is executed by the
 * plugin's Host process, which owns the port.
 *
 * Endpoint discovery: the plugin writes %TEMP%/dsh-serial-log-cli.json
 * ({ url, token }). Override with DSH_SERIAL_CLI_URL and DSH_SERIAL_CLI_TOKEN.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripAnsi } from '../host/serial-cli-bridge.js';

const DISCOVERY_FILE = path.join(os.tmpdir(), 'dsh-serial-log-cli.json');
const DEFAULT_TAIL_TIMEOUT_MS = 6 * 60 * 60 * 1000;
const MAX_TAIL_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * `tail` must always be bounded: 0/negative/permanent streams are rejected and
 * the default lifetime is six hours, with a seven-day cap.
 *
 * @param {unknown} raw
 * @returns {number}
 */
function tailTimeout(raw) {  if (raw === undefined) return DEFAULT_TAIL_TIMEOUT_MS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error('--timeout must be a positive integer in milliseconds; permanent streams are not allowed');
  }
  if (value > MAX_TAIL_TIMEOUT_MS) {
    throw new Error(`--timeout must not exceed ${MAX_TAIL_TIMEOUT_MS} (7 days)`);
  }
  return value;
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = rest[index + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      index += 1;
    }
  }
  return { command, flags };
}

function readEndpoint() {
  if (process.env.DSH_SERIAL_CLI_URL) {
    return { url: process.env.DSH_SERIAL_CLI_URL, token: process.env.DSH_SERIAL_CLI_TOKEN ?? '' };
  }
  const raw = fs.readFileSync(DISCOVERY_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  if (typeof parsed.url !== 'string' || typeof parsed.token !== 'string') {
    throw new Error(`invalid discovery file ${DISCOVERY_FILE}`);
  }
  return parsed;
}

async function rpc(endpoint, payload) {
  const response = await fetch(`${endpoint.url}/rpc`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-serial-log-token': endpoint.token,
    },
    body: JSON.stringify(payload),
  });
  const body = await response.json();
  return { status: response.status, body };
}

async function tail(endpoint, flags) {
  const params = new URLSearchParams({
    sessionId: flags.session ?? '',
    pattern: flags.pattern ?? '',
    matchMode: flags.mode === 'regex' ? 'regex' : 'substring',
    timeoutMs: String(tailTimeout(flags.timeout)),
    maxMatches: String(flags.max ?? 1),
  });
  const response = await fetch(`${endpoint.url}/stream?${params.toString()}`, {
    headers: { 'x-serial-log-token': endpoint.token },
  });
  if (!response.ok) {
    console.log(await response.text());
    return 1;
  }
  let matched = 0;
  let timedOut = false;
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
      if (line === '') continue;
      const event = JSON.parse(line);
      if (event.type === 'match') {
        matched += 1;
        console.log(stripAnsi(event.line?.text ?? JSON.stringify(event.line)));
      } else if (event.type === 'timeout') {
        timedOut = true;
      } else if (event.type === 'done') {
        // Stream finished after the requested number of matches.
      }
    }
  }
  return matched > 0 ? 0 : (timedOut ? 2 : 1);
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  const endpoint = readEndpoint();

  if (command === 'status') {
    const { body } = await rpc(endpoint, { action: 'status', dshSessionId: flags['dsh-session'] });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'open') {
    const { body } = await rpc(endpoint, {
      action: 'open',
      portPath: flags.port,
      baudRate: flags.baud === undefined ? undefined : Number(flags.baud),
      presencePolicy: flags['presence-policy'],
      stableId: flags['stable-id'],
    });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'ssh-open') {
    const { body } = await rpc(endpoint, {
      action: 'ssh-open',
      host: flags.host,
      user: flags.user,
      port: flags.port === undefined ? undefined : Number(flags.port),
      identityFile: flags['identity-file'],
      password: flags.password,
      profileId: flags.profile,
      dshSessionId: flags['dsh-session'],
      projectKey: flags['project-key'],
    });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'close') {
    const { body } = await rpc(endpoint, { action: 'close', sessionId: flags.session });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'read') {
    const { body } = await rpc(endpoint, {
      action: 'read',
      sessionId: flags.session,
      limit: flags.limit === undefined ? undefined : Number(flags.limit),
    });
    if (Array.isArray(body.lines)) {
      body.lines = body.lines.map((line) => (
        line !== null && typeof line === 'object' && typeof line.text === 'string'
          ? { ...line, text: stripAnsi(line.text) }
          : line
      ));
    }
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'write') {
    const { body } = await rpc(endpoint, {
      action: 'write',
      sessionId: flags.session,
      data: flags.data,
      source: 'agent',
    });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'ssh-write') {
    const { body } = await rpc(endpoint, {
      action: 'ssh-write',
      sessionId: flags.session,
      data: flags.data,
      dshSessionId: flags['dsh-session'],
    });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'flash') {
    let args = {};
    if (typeof flags.json === 'string') args = JSON.parse(flags.json);
    const { body } = await rpc(endpoint, { action: 'flash', arguments: args });
    console.log(JSON.stringify(body));
    return body.ok === true ? 0 : 1;
  }
  if (command === 'tail') {
    return tail(endpoint, flags);
  }

  console.error('usage: serial-cli.mjs <status|open|close|read|write|ssh-open|ssh-write|tail|flash> [--flag value]');
  return 64;
}

const isDirectRun = process.argv[1] !== undefined
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().then((code) => process.exit(code), (error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}

export { tailTimeout };
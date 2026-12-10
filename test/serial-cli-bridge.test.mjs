import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createSerialCliBridge, stripAnsi } from '../host/serial-cli-bridge.js';

function createFakeService() {
  const sessions = new Map();
  const lineListeners = new Set();
  let writeActive = 0;
  const writeEvents = [];
  const sshWrites = [];
  let sshOpenOptions = null;
  const service = {
    listSessions: () => [...sessions.values()].map((session) => session.getInfo()),
    getSession: (id) => sessions.get(id) ?? null,
    async open(options) {
      const id = `serial-log-${sessions.size + 1}`;
      const session = {
        getInfo: () => ({ id, path: options.path, baudRate: options.baudRate, state: 'connected' }),
        getSnapshot: () => ({ lines: [{ text: 'RX_PKT first' }, { text: 'noise' }] }),
        async write(data) {
          writeActive += 1;
          writeEvents.push(`start:${String(data)}`);
          await new Promise((resolve) => setTimeout(resolve, 5));
          writeEvents.push(`end:${String(data)}`);
          writeActive -= 1;
          return { bytesWritten: String(data).length };
        },
      };
      sessions.set(id, session);
      return session;
    },
    async close(id) {
      return sessions.delete(id);
    },
    async write(_id, data) {
      return { bytesWritten: String(data).length };
    },
    onLine(listener) {
      lineListeners.add(listener);
      return () => lineListeners.delete(listener);
    },
    emit(sessionId, text) {
      for (const listener of [...lineListeners]) listener({ sessionId, line: { text } });
    },
    getSshTerminalSession: (id) => (id === 'ssh-1' ? {
      async write(data, options) {
        sshWrites.push({ data, options });
        return { bytesWritten: String(data).length };
      },
    } : null),
    async openSshTerminal(options) {
      sshOpenOptions = options;
      return {
        getInfo: () => ({
          id: 'ssh-cli-1',
          origin: options.channel === 'cli' ? 'ai' : 'human',
          host: options.host,
          user: options.user,
          port: options.port ?? 22,
          transport: 'ssh',
          terminal: true,
          state: 'connected',
        }),
      };
    },
    get sshOpenOptions() {
      return sshOpenOptions;
    },
    get sshWrites() {
      return sshWrites;
    },
    get writeActive() {
      return writeActive;
    },
    writeEvents,
  };
  return service;
}

async function boot() {
  const service = createFakeService();
  // Never touch the live plugin's %TEMP%/dsh-serial-log-cli.json discovery file.
  const discoveryFile = path.join(os.tmpdir(), `dsh-serial-log-cli-test-${randomUUID()}.json`);
  const bridge = createSerialCliBridge({ service, discoveryFile });
  const endpoint = await bridge.ready;
  return { service, bridge, endpoint, discoveryFile };
}

async function rpc(endpoint, payload) {
  const response = await fetch(`${endpoint.url}/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-serial-log-token': endpoint.token },
    body: JSON.stringify(payload),
  });
  return { status: response.status, body: await response.json() };
}

test('serial CLI bridge: rejects callers without the token', async () => {
  const { bridge, endpoint } = await boot();
  try {
    const response = await fetch(`${endpoint.url}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'status' }),
    });
    assert.equal(response.status, 401);
  } finally {
    await bridge.dispose();
  }
});

test('serial CLI bridge: open/read/write/close round-trip through the plugin', async () => {
  const { bridge, endpoint, service } = await boot();
  try {
    const opened = await rpc(endpoint, { action: 'open', portPath: 'COM18', baudRate: 115200 });
    assert.equal(opened.body.ok, true);
    assert.equal(opened.body.session.path, 'COM18');
    const id = opened.body.session.id;

    const read = await rpc(endpoint, { action: 'read', sessionId: id, limit: 1 });
    assert.equal(read.body.lines.length, 1);
    assert.equal(read.body.lines[0].text, 'noise');

    const write = await rpc(endpoint, { action: 'write', sessionId: id, data: 'AT\r\n' });
    assert.equal(write.body.ok, true);
    assert.equal(write.body.bytesWritten, 4);

    const closed = await rpc(endpoint, { action: 'close', sessionId: id });
    assert.equal(closed.body.closed, true);
    assert.equal(service.getSession(id), null);
  } finally {
    await bridge.dispose();
  }
});

test('serial CLI bridge: ssh-write records agent input on the shared terminal', async () => {
  const { bridge, endpoint, service } = await boot();
  try {
    const result = await rpc(endpoint, {
      action: 'ssh-write',
      sessionId: 'ssh-1',
      data: 'uname -a\r',
    });
    assert.equal(result.body.ok, true);
    assert.equal(result.body.bytesWritten, 9);
    assert.equal(service.sshWrites[0].data, 'uname -a\r');
    assert.equal(service.sshWrites[0].options.source, 'agent');
    assert.equal(service.sshWrites[0].options.actor, 'agent');

    const missing = await rpc(endpoint, { action: 'ssh-write', sessionId: 'ssh-404', data: 'x' });
    assert.equal(missing.body.ok, false);
    assert.equal(missing.body.error.code, 'session/not-found');
  } finally {
    await bridge.dispose();
  }
});

test('serial CLI bridge: two readers on one session both receive the match', async () => {
  const { bridge, endpoint, service } = await boot();
  try {
    const opened = await rpc(endpoint, { action: 'open', portPath: 'COM18' });
    const id = opened.body.session.id;
    const params = new URLSearchParams({ sessionId: id, pattern: 'RX_PKT', timeoutMs: '5000' });

    const readStream = async (response) => {
      const text = await response.text();
      return text.trim().split('\n').map((line) => JSON.parse(line));
    };
    const responses = await Promise.all([
      fetch(`${endpoint.url}/stream?${params}`, { headers: { 'x-serial-log-token': endpoint.token } }),
      fetch(`${endpoint.url}/stream?${params}`, { headers: { 'x-serial-log-token': endpoint.token } }),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    service.emit(id, 'RX_PKT type=0x30 crc=OK');

    const [first, second] = await Promise.all(responses.map(readStream));
    const firstMatch = first.find((event) => event.type === 'match');
    const secondMatch = second.find((event) => event.type === 'match');
    assert.equal(firstMatch?.line.text, 'RX_PKT type=0x30 crc=OK');
    assert.equal(secondMatch?.line.text, 'RX_PKT type=0x30 crc=OK');
  } finally {
    await bridge.dispose();
  }
});

test('serial CLI bridge: status lists every open session', async () => {
  const { bridge, endpoint } = await boot();
  try {
    await rpc(endpoint, { action: 'open', portPath: 'COM18' });
    await rpc(endpoint, { action: 'open', portPath: 'COM19' });
    const status = await rpc(endpoint, { action: 'status' });
    assert.equal(status.body.sessions.length, 2);
    assert.deepEqual(status.body.sessions.map((session) => session.path), ['COM18', 'COM19']);
  } finally {
    await bridge.dispose();
  }
});

test('serial CLI bridge: stream rejects a zero or permanent timeout', async () => {
  const { bridge, endpoint, service } = await boot();
  try {
    const opened = await rpc(endpoint, { action: 'open', portPath: 'COM18' });
    const id = opened.body.session.id;
    for (const timeout of ['0', '-1', String(8 * 24 * 60 * 60 * 1000)]) {
      const response = await fetch(
        `${endpoint.url}/stream?sessionId=${id}&pattern=RX&timeoutMs=${timeout}`,
        { headers: { 'x-serial-log-token': endpoint.token } },
      );
      assert.equal(response.status, 400);
      const body = await response.json();
      assert.equal(body.error.code, 'cli/invalid-timeout');
    }
    void service;
  } finally {
    await bridge.dispose();
  }
});

test('serial CLI bridge: ssh-open marks the session as AI, not human', async () => {
  const { bridge, endpoint, service } = await boot();
  try {
    const opened = await rpc(endpoint, { action: 'ssh-open', host: 'example.com', user: 'dev' });
    assert.equal(opened.body.ok, true);
    assert.equal(service.sshOpenOptions.channel, 'cli');
    assert.equal(opened.body.session.origin, 'ai');
  } finally {
    await bridge.dispose();
  }
});

test('stripAnsi removes terminal colour codes from CLI output', () => {
  assert.equal(stripAnsi('\u001b[0;32mI (1029) RX_ALIVE n=1029\u001b[0m'), 'I (1029) RX_ALIVE n=1029');
  assert.equal(stripAnsi('plain text'), 'plain text');
});

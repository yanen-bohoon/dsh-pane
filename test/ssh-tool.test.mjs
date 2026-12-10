import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Never touch the live plugin discovery file when apply() starts the CLI bridge.
process.env.DSH_SERIAL_CLI_DISCOVERY_FILE = path.join(os.tmpdir(), `dsh-serial-log-cli-test-${process.pid}-ssh-tool.test.json`);
process.on('exit', () => { try { fs.rmSync(process.env.DSH_SERIAL_CLI_DISCOVERY_FILE, { force: true }); } catch {} });

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSshTerminalTool, registerSshTerminalTool } from '../host/ssh-tool.js';

class FakeSshTerminalSession {
  constructor({
    id = 'ssh-1',
    host = 'h',
    user = 'u',
    port = 22,
    state = 'connected',
    lines = [],
  } = {}) {
    this.id = id;
    this.host = host;
    this.user = user;
    this.port = port;
    this.state = state;
    this.lines = lines.map((line) => ({ ...line }));
    this.listeners = new Set();
    this.writes = [];
    this.subscribeCalls = 0;
    this.unsubscribeCalls = 0;
  }

  getInfo() {
    return {
      id: this.id,
      transport: 'ssh',
      host: this.host,
      user: this.user,
      port: this.port,
      label: `${this.user}@${this.host}`,
      state: this.state,
    };
  }

  getState() {
    return this.state;
  }

  getStats() {
    return {
      totalBytes: this.lines.reduce((sum, line) => sum + Buffer.byteLength(line.text, 'utf8'), 0),
      totalLines: this.lines.length,
      currentBufferLines: this.lines.length,
      currentBufferBytes: this.lines.reduce((sum, line) => sum + Buffer.byteLength(line.text, 'utf8'), 0),
      droppedLines: 0,
    };
  }

  getSnapshot() {
    return {
      type: 'snapshot',
      session: this.getInfo(),
      lines: this.lines.map((line) => ({ ...line })),
      droppedLines: 0,
      stats: this.getStats(),
    };
  }

  subscribe(listener) {
    this.subscribeCalls += 1;
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      if (this.listeners.delete(listener)) this.unsubscribeCalls += 1;
    };
  }

  async write(data, { source = 'human' } = {}) {
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    this.writes.push({ data: buffer, source });
    this.lines.push({
      text: `[input] ${buffer.toString('utf8')}`,
      hostTime: 1,
      source,
      kind: 'input',
      direction: 'tx',
    });
    return { bytesWritten: buffer.length };
  }

  emit(frame) {
    for (const listener of [...this.listeners]) listener(frame);
  }
}

class FakeTerminalSession {
  constructor({ id = 'ssh-term-1', screen = {}, lines = [] } = {}) {
    this.id = id;
    this.host = 'h';
    this.user = 'u';
    this.port = 22;
    this.state = 'connected';
    this.lines = lines.map((line) => ({ ...line }));
    this.listeners = new Set();
    this.writes = [];
    this.screenCalls = [];
    this.screen = {
      cols: 80,
      rows: 24,
      cursor: { x: 0, y: 0 },
      altScreen: false,
      title: '',
      lines: [],
      totalLines: undefined,
      truncatedRows: 0,
      truncatedChars: false,
      truncated: false,
      ...screen,
    };
  }

  getInfo() {
    return {
      id: this.id,
      transport: 'ssh',
      terminal: true,
      host: this.host,
      user: this.user,
      port: this.port,
      label: `${this.user}@${this.host}`,
      state: this.state,
      cols: this.screen.cols,
      rows: this.screen.rows,
      altScreen: this.screen.altScreen,
      title: this.screen.title,
    };
  }

  getState() {
    return this.state;
  }

  getStats() {
    return {
      totalBytes: 0,
      totalLines: this.lines.length,
      currentBufferLines: this.lines.length,
      currentBufferBytes: 0,
      droppedLines: 0,
    };
  }

  getSnapshot() {
    return {
      type: 'snapshot',
      session: this.getInfo(),
      lines: this.lines.map((line) => ({ ...line })),
      droppedLines: 0,
      stats: this.getStats(),
    };
  }

  async getScreenSnapshot(options = {}) {
    this.screenCalls.push({ ...options });
    const lines = this.screen.lines.map((line) => String(line));
    return {
      ...this.screen,
      lines,
      lineCount: lines.length,
      totalLines: this.screen.totalLines ?? lines.length,
      truncated: this.screen.truncated === true,
      truncatedRows: this.screen.truncatedRows ?? 0,
      truncatedChars: this.screen.truncatedChars === true,
    };
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  async write(data, { source = 'human' } = {}) {
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    this.writes.push({ data: buffer, source });
    return { bytesWritten: buffer.length };
  }
}

function createFakeService({ sessions = [], openError = null } = {}) {
  const calls = [];
  const open = [];
  const service = {
    calls,
    sessions: open,
    async openSshTerminal(options) {
      calls.push(['openSshTerminal', options]);
      if (openError !== null) throw openError;
      const session = new FakeSshTerminalSession({
        ...options,
        id: `ssh-${sessions.length + open.length + 1}`,
      });
      open.push(session);
      return session;
    },
    listSessions() {
      return [...sessions, ...open].map((session) => session.getInfo());
    },
    getSshTerminalSession(id) {
      return [...sessions, ...open].find((session) => session.id === id) ?? null;
    },
    getSession(id) {
      return [...sessions, ...open].find((session) => session.id === id) ?? null;
    },
    getActiveSshTerminalSession() {
      const all = [...sessions, ...open];
      return all.length > 0 ? all[all.length - 1] : null;
    },
    async close(id) {
      calls.push(['close', id]);
      const openedIndex = open.findIndex((session) => session.id === id);
      if (openedIndex >= 0) {
        const [session] = open.splice(openedIndex, 1);
        session.state = 'disconnected';
        return true;
      }
      const fixedIndex = sessions.findIndex((session) => session.id === id);
      if (fixedIndex < 0) return false;
      const [session] = sessions.splice(fixedIndex, 1);
      session.state = 'disconnected';
      return true;
    },
  };
  return service;
}

test('ssh_terminal: definition exposes the SSH actions and no local shell actions', () => {
  const tool = createSshTerminalTool({ service: createFakeService() });

  assert.equal(tool.name, 'ssh_terminal');
  assert.match(tool.description, /SSH remote-login/);
  assert.match(tool.description, /never starts a local shell/);
  assert.match(tool.description, /connects through ssh2/);
  assert.match(tool.description, /full-screen TUI/);
  assert.deepEqual(tool.parameters.required, ['action']);
  assert.deepEqual(tool.parameters.properties.action.enum, [
    'profiles',
    'open',
    'list',
    'snapshot',
    'type',
    'keys',
    'write',
    'read',
    'wait',
    'exec',
    'interrupt',
    'archive',
    'close',
  ]);
  assert.deepEqual(tool.parameters.properties.mode.enum, ['screen', 'transcript']);
  assert.equal(tool.parameters.properties.submit.type, 'boolean');
  assert.equal(tool.parameters.properties.keys.type, 'array');
  assert.equal(tool.parameters.properties.screenRegex.type, 'string');
  assert.equal(tool.parameters.properties.promptRegex.type, 'string');
  assert.equal(tool.parameters.properties.idleMs.type, 'integer');
  assert.equal(tool.parameters.properties.command.type, 'string');
  for (const forbidden of ['shell', 'cwd', 'pty', 'localCommand']) {
    assert.equal(Object.hasOwn(tool.parameters.properties, forbidden), false, forbidden);
  }
  assert.equal(typeof tool.output.render, 'function');
});

test('ssh_terminal open: forwards only supplied options and returns the SSH session info', async () => {
  const service = createFakeService();
  const tool = createSshTerminalTool({ service });

  const minimal = await tool.execute({ action: 'open', host: ' example.com ', user: ' alice ' }, {});
  assert.equal(minimal.ok, true);
  assert.equal(minimal.action, 'open');
  assert.deepEqual(service.calls[0], ['openSshTerminal', {
    host: 'example.com',
    user: 'alice',
    channel: 'tool',
  }]);
  assert.deepEqual(minimal.session, {
    id: 'ssh-1',
    transport: 'ssh',
    host: 'example.com',
    user: 'alice',
    port: 22,
    label: 'alice@example.com',
    state: 'connected',
  });

  const full = await tool.execute({
    action: 'open',
    host: '10.0.0.2',
    user: 'bob',
    port: 2222,
    identityFile: 'C:\\keys\\id_ed25519',
    connectTimeoutMs: 5000,
    cols: 100,
    rows: 40,
  }, {});
  assert.equal(full.ok, true);
  assert.deepEqual(service.calls[1], ['openSshTerminal', {
    host: '10.0.0.2',
    user: 'bob',
    port: 2222,
    identityFile: 'C:\\keys\\id_ed25519',
    connectTimeoutMs: 5000,
    cols: 100,
    rows: 40,
    channel: 'tool',
  }]);
});

test('ssh_terminal open: validates required fields and maps service errors', async () => {
  const tool = createSshTerminalTool({ service: createFakeService() });

  for (const args of [
    { action: 'open' },
    { action: 'open', host: 'h' },
    { action: 'open', user: 'u' },
    { action: 'open', host: 'h', user: 'u', port: 0 },
    { action: 'open', host: 'h', user: 'u', port: 70000 },
    { action: 'open', host: 'h', user: 'u', identityFile: 42 },
    { action: 'open', host: 'h', user: 'u', cols: 0 },
  ]) {
    const result = await tool.execute(args, {});
    assert.equal(result.ok, false, JSON.stringify(args));
    assert.equal(result.error.code, 'tool/invalid-arguments', JSON.stringify(args));
  }

  const authTool = createSshTerminalTool({
    service: createFakeService({
      openError: Object.assign(new Error('Permission denied (publickey)'), { code: 'ssh/auth-failed' }),
    }),
  });
  const auth = await authTool.execute({ action: 'open', host: 'h', user: 'u' }, {});
  assert.equal(auth.ok, false);
  assert.equal(auth.error.code, 'ssh/auth-failed');

  const genericTool = createSshTerminalTool({
    service: createFakeService({ openError: new Error('spawn failed') }),
  });
  const generic = await genericTool.execute({ action: 'open', host: 'h', user: 'u' }, {});
  assert.equal(generic.error.code, 'ssh/terminal-open-failed');
});

test('ssh_terminal profiles: lists managed profiles scoped to the caller project', async () => {
  const calls = [];
  const profileService = {
    async list({ projectKey } = {}) {
      calls.push(projectKey);
      return {
        profiles: [{
          id: 'profile-a001',
          alias: 'a001@127.0.0.1',
          host: '127.0.0.1',
          user: 'a001',
          port: 12222,
          keyStatus: 'managed',
        }],
      };
    },
  };
  const tool = createSshTerminalTool({ service: createFakeService(), sshProfileService: profileService });

  const result = await tool.execute({ action: 'profiles' }, { projectKey: 'C:/work/a' });

  assert.equal(result.ok, true);
  assert.equal(result.action, 'profiles');
  assert.equal(result.total, 1);
  assert.equal(result.profiles[0].id, 'profile-a001');
  assert.equal(result.profiles[0].alias, 'a001@127.0.0.1');
  assert.deepEqual(calls, ['C:/work/a']);
});

test('ssh_terminal list: returns SSH sessions only and the latest active SSH id', async () => {
  const serialInfo = { id: 'serial-log-1', path: 'COM3', baudRate: 115200, kind: 'native', state: 'connected' };
  const first = new FakeSshTerminalSession({ id: 'ssh-1', host: 'a', user: 'alice' });
  const second = new FakeSshTerminalSession({ id: 'ssh-2', host: 'b', user: 'bob', port: 2222 });
  const service = {
    listSessions: () => [serialInfo, first.getInfo(), second.getInfo()],
    getActiveSshTerminalSession: () => second,
    getSshTerminalSession: (id) => (id === 'ssh-1' ? first : id === 'ssh-2' ? second : null),
  };
  const tool = createSshTerminalTool({ service });

  const result = await tool.execute({ action: 'list' }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'list');
  assert.equal(result.total, 2);
  assert.deepEqual(result.sessions.map((session) => session.id), ['ssh-1', 'ssh-2']);
  assert.equal(result.activeSessionId, 'ssh-2');
  assert.equal(result.sessions.every((session) => session.transport === 'ssh'), true);
});

test('ssh_terminal write: appends the requested line ending and uses source agent', async () => {
  const session = new FakeSshTerminalSession();
  const service = createFakeService({ sessions: [session] });
  const tool = createSshTerminalTool({ service });

  const crlf = await tool.execute({ action: 'write', text: 'ls -la', lineEnding: 'crlf' }, {});
  assert.equal(crlf.ok, true);
  assert.equal(crlf.action, 'write');
  assert.equal(crlf.source, 'agent');
  assert.equal(crlf.lineEnding, 'crlf');
  assert.equal(crlf.bytesWritten, 8);
  assert.equal(session.writes[0].data.toString('utf8'), 'ls -la\r\n');
  assert.equal(session.writes[0].source, 'agent');

  const lf = await tool.execute({ action: 'write', text: 'pwd', lineEnding: 'lf' }, {});
  assert.equal(lf.bytesWritten, 4);
  assert.equal(session.writes[1].data.toString('utf8'), 'pwd\n');

  const none = await tool.execute({ action: 'write', data: 'whoami' }, {});
  assert.equal(none.lineEnding, 'none');
  assert.equal(session.writes[2].data.toString('utf8'), 'whoami');

  const upper = await tool.execute({ action: 'write', text: 'uptime', lineEnding: 'CRLF' }, {});
  assert.equal(upper.ok, true);
  assert.equal(upper.lineEnding, 'crlf');
  assert.equal(session.writes[3].data.toString('utf8'), 'uptime\r\n');

  const invalid = await tool.execute({ action: 'write', text: 'x', lineEnding: 'crlfcrlf' }, {});
  assert.equal(invalid.error.code, 'tool/invalid-arguments');

  const empty = await tool.execute({ action: 'write', text: '' }, {});
  assert.equal(empty.error.code, 'tool/invalid-arguments');
});

test('ssh_terminal read: returns the newest bounded lines, state, dropped count, and stats', async () => {
  const lines = Array.from({ length: 150 }, (_, index) => ({
    text: `line-${index}`,
    hostTime: index,
    source: 'device',
  }));
  const session = new FakeSshTerminalSession({ lines });
  const service = createFakeService({ sessions: [session] });
  const tool = createSshTerminalTool({ service });

  const result = await tool.execute({ action: 'read' }, {});
  assert.equal(result.ok, true);
  assert.equal(result.action, 'read');
  assert.equal(result.limit, 100);
  assert.equal(result.lines.length, 100);
  assert.equal(result.totalLines, 150);
  assert.equal(result.truncated, true);
  assert.equal(result.lines[0].text, 'line-50');
  assert.equal(result.lines.at(-1).text, 'line-149');
  assert.equal(result.state, 'connected');
  assert.equal(result.stats.totalLines, 150);
  assert.equal(result.droppedLines, 0);

  const all = await tool.execute({ action: 'read', limit: 500 }, {});
  assert.equal(all.lines.length, 150);
  assert.equal(all.truncated, false);

  for (const limit of [0, 501, 1.5]) {
    const invalid = await tool.execute({ action: 'read', limit }, {});
    assert.equal(invalid.error.code, 'tool/invalid-arguments', String(limit));
  }
});

test('ssh_terminal snapshot: returns stable screen fields and forwards bounds', async () => {
  const session = new FakeTerminalSession({
    screen: {
      cols: 100,
      rows: 30,
      cursor: { x: 5, y: 7 },
      altScreen: true,
      title: 'vim',
      lines: ['one', 'two'],
      totalLines: 2,
    },
  });
  const tool = createSshTerminalTool({ service: createFakeService({ sessions: [session] }) });

  const result = await tool.execute({ action: 'snapshot', limit: 50, maxChars: 1000 });
  assert.equal(result.ok, true);
  assert.equal(result.action, 'snapshot');
  assert.equal(result.mode, 'screen');
  assert.equal(result.sessionId, session.id);
  assert.equal(result.cols, 100);
  assert.equal(result.rows, 30);
  assert.deepEqual(result.cursor, { x: 5, y: 7 });
  assert.equal(result.altScreen, true);
  assert.equal(result.title, 'vim');
  assert.deepEqual(result.lines, ['one', 'two']);
  assert.equal(result.lineCount, 2);
  assert.equal(result.totalLines, 2);
  assert.equal(result.truncated, false);
  assert.equal(result.maxRows, 50);
  assert.equal(result.maxChars, 1000);
  assert.deepEqual(session.screenCalls[0], { maxRows: 50, maxChars: 1000 });
});

test('ssh_terminal snapshot: character cap keeps output bounded and strips ANSI/OSC bytes', async () => {
  const session = new FakeTerminalSession({
    screen: {
      title: '\x1b]0;build\x07ready',
      lines: [`\x1b[31m${'A'.repeat(50)}`, 'B'.repeat(30)],
      totalLines: 2,
    },
  });
  const tool = createSshTerminalTool({ service: createFakeService({ sessions: [session] }) });

  const result = await tool.execute({ action: 'snapshot', maxChars: 20 });
  assert.equal(result.ok, true);
  assert.equal(result.truncatedChars, true);
  assert.equal(result.truncated, true);
  assert.equal(result.lines.length, 1);
  assert.equal(result.lines[0], 'B'.repeat(20));
  assert.ok(result.lines.join('\n').length <= 20);
  assert.equal(result.title, 'ready');
  assert.doesNotMatch(JSON.stringify(result), /\u001b/, 'AI snapshot must not leak ESC bytes');
});

test('ssh_terminal snapshot: validates bounds, reports unknown sessions and line-only sessions', async () => {
  const tool = createSshTerminalTool({ service: createFakeService() });
  for (const args of [
    { action: 'snapshot', limit: 0 },
    { action: 'snapshot', limit: 501 },
    { action: 'snapshot', maxRows: 0 },
    { action: 'snapshot', maxRows: 501 },
    { action: 'snapshot', maxChars: 0 },
    { action: 'snapshot', maxChars: 50001 },
    { action: 'read', mode: 'raw' },
  ]) {
    const result = await tool.execute(args);
    assert.equal(result.ok, false, JSON.stringify(args));
    assert.equal(result.error.code, 'tool/invalid-arguments', JSON.stringify(args));
  }

  const missing = await tool.execute({ action: 'snapshot', sessionId: 'ssh-404' });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'ssh/not-found');

  const legacy = new FakeSshTerminalSession({ id: 'ssh-legacy' });
  const legacyTool = createSshTerminalTool({ service: createFakeService({ sessions: [legacy] }) });
  const unavailable = await legacyTool.execute({ action: 'snapshot' });
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.error.code, 'ssh/screen-unavailable');
  assert.match(unavailable.error.message, /mode="transcript"/);
});

test('ssh_terminal: no sessionId follows the panel active tab, not open order', async () => {
  const first = new FakeTerminalSession({ id: 'ssh-1', screen: { lines: ['first'] } });
  const second = new FakeTerminalSession({ id: 'ssh-2', screen: { lines: ['second'] } });
  const service = createFakeService({ sessions: [first, second] });
  service.getActiveSshTerminalSession = () => first;
  const tool = createSshTerminalTool({ service });

  const result = await tool.execute({ action: 'read' });
  assert.equal(result.ok, true);
  assert.equal(result.sessionId, 'ssh-1');
});

test('ssh_terminal read: defaults to the screen and keeps transcript available explicitly', async () => {
  const session = new FakeTerminalSession({
    screen: { lines: ['screen-line'], totalLines: 1, cursor: { x: 3, y: 0 } },
    lines: [{ text: 'transcript-line', hostTime: 1, source: 'device' }],
  });
  const tool = createSshTerminalTool({ service: createFakeService({ sessions: [session] }) });

  const screen = await tool.execute({ action: 'read' });
  assert.equal(screen.ok, true);
  assert.equal(screen.mode, 'screen');
  assert.deepEqual(screen.lines, ['screen-line']);
  assert.deepEqual(screen.cursor, { x: 3, y: 0 });

  const transcript = await tool.execute({ action: 'read', mode: 'transcript' });
  assert.equal(transcript.ok, true);
  assert.equal(transcript.mode, 'transcript');
  assert.deepEqual(transcript.lines.map((line) => line.text), ['transcript-line']);
});

test('ssh_terminal wait: finds buffered substring and regex matches immediately', async () => {
  const session = new FakeSshTerminalSession({
    lines: [
      { text: 'boot ready', hostTime: 1, source: 'device' },
      { text: 'ERROR: panic 42', hostTime: 2, source: 'device' },
    ],
  });
  const service = createFakeService({ sessions: [session] });
  const tool = createSshTerminalTool({ service });

  const substring = await tool.execute({ action: 'wait', query: 'panic' }, {});
  assert.equal(substring.ok, true);
  assert.equal(substring.matched, true);
  assert.deepEqual(substring.matches.map((match) => match.text), ['ERROR: panic 42']);
  assert.equal(substring.totalMatches, 1);
  assert.equal(session.subscribeCalls, 0);

  const regex = await tool.execute({ action: 'wait', query: 'panic\\s+\\d+' }, {});
  assert.equal(regex.matched, true);
  assert.equal(regex.matches[0].index, 1);
  assert.equal(regex.matches[0].source, 'device');
});

test('ssh_terminal wait: watches live data frames and cleans up on a match', async () => {
  const session = new FakeSshTerminalSession();
  const tool = createSshTerminalTool({ service: createFakeService({ sessions: [session] }) });

  const pending = tool.execute({ action: 'wait', query: 'done', timeoutMs: 1000 }, {});
  await new Promise((resolve) => setTimeout(resolve, 0));
  session.emit({
    type: 'data',
    lines: [{ text: 'build done', hostTime: 10, source: 'device' }],
  });
  const result = await pending;

  assert.equal(result.ok, true);
  assert.equal(result.action, 'wait');
  assert.equal(result.matched, true);
  assert.deepEqual(result.matches.map((match) => match.text), ['build done']);
  assert.equal(session.unsubscribeCalls, 1);
});

test('ssh_terminal wait: returns timeout and cleans up when no line matches', async () => {
  const session = new FakeSshTerminalSession();
  const tool = createSshTerminalTool({ service: createFakeService({ sessions: [session] }) });

  const result = await tool.execute({ action: 'wait', query: 'never', timeoutMs: 1000 }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'wait');
  assert.equal(result.matched, false);
  assert.equal(result.timeout, true);
  assert.equal(session.unsubscribeCalls, 1);
});

test('ssh_terminal wait: ends on a disconnected state, honors abort, and requires a query', async () => {
  const session = new FakeSshTerminalSession();
  const tool = createSshTerminalTool({ service: createFakeService({ sessions: [session] }) });

  const pending = tool.execute({ action: 'wait', query: 'never', timeoutMs: 1000 }, {});
  await new Promise((resolve) => setTimeout(resolve, 0));
  session.emit({ type: 'state', state: 'disconnected' });
  const closed = await pending;
  assert.equal(closed.ok, false);
  assert.equal(closed.error.code, 'ssh/disconnected');
  assert.equal(session.unsubscribeCalls, 1);

  const controller = new AbortController();
  const aborted = tool.execute(
    { action: 'wait', query: 'never', timeoutMs: 1000 },
    { signal: controller.signal },
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.abort();
  const abortResult = await aborted;
  assert.equal(abortResult.ok, false);
  assert.equal(abortResult.error.code, 'tool/aborted');
  assert.equal(session.unsubscribeCalls, 2);

  const noQuery = await tool.execute({ action: 'wait' }, {});
  assert.equal(noQuery.error.code, 'tool/invalid-arguments');

  const errored = new FakeSshTerminalSession({ state: 'error' });
  const errorTool = createSshTerminalTool({ service: createFakeService({ sessions: [errored] }) });
  const dead = await errorTool.execute({ action: 'wait', query: 'x', timeoutMs: 1000 }, {});
  assert.equal(dead.error.code, 'ssh/disconnected');
});

test('ssh_terminal interrupt: sends Ctrl+C as agent input', async () => {
  const session = new FakeSshTerminalSession();
  const tool = createSshTerminalTool({ service: createFakeService({ sessions: [session] }) });

  const result = await tool.execute({ action: 'interrupt' }, {});

  assert.equal(result.ok, true);
  assert.equal(result.action, 'interrupt');
  assert.equal(result.ctrlC, true);
  assert.equal(session.writes.length, 1);
  assert.equal(session.writes[0].data.length, 1);
  assert.equal(session.writes[0].data[0], 0x03);
  assert.equal(session.writes[0].source, 'agent');
});

test('ssh_terminal close: closes by id or the active SSH session and reports unknown ids', async () => {
  const first = new FakeSshTerminalSession({ id: 'ssh-1' });
  const second = new FakeSshTerminalSession({ id: 'ssh-2' });
  const service = createFakeService({ sessions: [first, second] });
  const tool = createSshTerminalTool({ service });

  const byId = await tool.execute({ action: 'close', sessionId: 'ssh-1' }, {});
  assert.equal(byId.ok, true);
  assert.equal(byId.closed, true);
  assert.equal(byId.sessionId, 'ssh-1');
  assert.deepEqual(service.calls.at(-1), ['close', 'ssh-1']);

  const active = await tool.execute({ action: 'close' }, {});
  assert.equal(active.ok, true);
  assert.equal(active.sessionId, 'ssh-2');

  const missing = await tool.execute({ action: 'close', sessionId: 'ssh-404' }, {});
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'ssh/not-found');

  const noService = createSshTerminalTool({ service: null });
  const unavailable = await noService.execute({ action: 'close' }, {});
  assert.equal(unavailable.error.code, 'ssh/unavailable');
});

test('ssh_terminal: session actions fail clearly without a service or session', async () => {
  const tool = createSshTerminalTool({ service: createFakeService() });
  for (const action of ['write', 'read', 'wait', 'interrupt']) {
    const args = action === 'write'
      ? { action, text: 'x' }
      : action === 'wait'
        ? { action, query: 'x' }
        : { action };
    const result = await tool.execute(args, {});
    assert.equal(result.ok, false, action);
    assert.equal(result.error.code, 'ssh/not-found', action);
  }

  const list = await tool.execute({ action: 'list' }, {});
  assert.deepEqual(list.sessions, []);
  assert.equal(list.total, 0);
});

test('index.js registers the ssh_terminal tool through the optional tools service', async () => {
  const mod = await import('../index.js');
  const registered = [];
  const labels = [];
  const effect = (callback, label) => {
    labels.push(label);
    const disposer = callback();
    return typeof disposer === 'function' ? disposer : () => {};
  };
  const ctx = {
    effect,
    inject(names, callback) {
      if (!Array.isArray(names) || !names.includes('tools')) return;
      callback({
        effect,
        tools: {
          register(tool) {
            registered.push(tool.name);
            return () => {};
          },
        },
      });
    },
    connection: {
      fetch: {
        register() {
          return () => {};
        },
      },
      admitConnection() {
        return { peer: { id: 'test-peer' }, release: () => {} };
      },
    },
    webServer: {
      registerUpgrade() {
        return () => {};
      },
    },
  };

  mod.apply(ctx);

  assert.ok(registered.includes('ssh_terminal'), 'the Host plugin must register ssh_terminal');
  assert.ok(registered.includes('serial_log'));
  assert.ok(registered.includes('serial_session'));
  assert.ok(registered.includes('serial_flash'));
  assert.ok(labels.includes('serial-log: ssh tool'));
});

test('ssh_terminal registration uses the optional tools service and the expected effect label', () => {
  let registered = null;
  let effectLabel = null;
  const toolsCtx = {
    effect(callback, label) {
      effectLabel = label;
      return callback();
    },
    tools: {
      register(tool) {
        registered = tool;
        return () => {};
      },
    },
  };
  const ctx = {
    inject(names, callback) {
      assert.deepEqual(names, ['tools']);
      callback(toolsCtx);
    },
  };

  registerSshTerminalTool(ctx, { service: createFakeService() });

  assert.equal(registered.name, 'ssh_terminal');
  assert.equal(effectLabel, 'serial-log: ssh tool');
  assert.doesNotThrow(() => registerSshTerminalTool({ inject() {} }, {}));
  assert.doesNotThrow(() => registerSshTerminalTool({}, {}));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SSH_PATH,
  SshSession,
  buildSshArgs,
  classifySshFailure,
  maskControlCharacters,
  normalizeSshOptions,
} from '../host/ssh-session.js';
import { createFakeSpawn, waitFor } from './ssh-harness.mjs';

function validationError(error) {
  assert.equal(error.name, 'SshSessionError');
  assert.equal(error.code, 'ssh/validation-failed');
  return true;
}

test('SshSession: validates host, user, port, identityFile, timeout, and dimensions', () => {
  const base = { id: 'ssh-validate', host: 'example.com', user: 'alice', spawn: () => ({}) };
  const invalid = [
    { ...base, host: '' },
    { ...base, host: '   ' },
    { ...base, host: '-oProxyCommand=calc' },
    { ...base, host: 'host name' },
    { ...base, host: 'user@host' },
    { ...base, host: 42 },
    { ...base, user: '' },
    { ...base, user: '-oProxyCommand=calc' },
    { ...base, user: 'a@b' },
    { ...base, user: 'a b' },
    { ...base, port: 0 },
    { ...base, port: 65536 },
    { ...base, port: 22.5 },
    { ...base, port: '22' },
    { ...base, identityFile: 42 },
    { ...base, identityFile: '   ' },
    { ...base, identityFile: 'id\nfile' },
    { ...base, connectTimeoutMs: 0 },
    { ...base, cols: 0 },
    { ...base, rows: 0 },
  ];

  for (const options of invalid) {
    assert.throws(() => new SshSession(options), validationError, JSON.stringify(options));
  }
  assert.throws(() => new SshSession({ host: 'example.com', user: 'alice' }), TypeError);
  assert.throws(() => normalizeSshOptions(null), validationError);
  assert.throws(() => normalizeSshOptions([]), validationError);
});

test('SshSession: normalizes defaults and builds the exact BatchMode ssh.exe argument array', async () => {
  const fake = createFakeSpawn();
  const session = new SshSession({
    id: 'ssh-args',
    host: ' example.com ',
    user: ' alice ',
    port: 2222,
    identityFile: 'C:\\keys\\id_ed25519',
    connectTimeoutMs: 10000,
    cols: 100,
    rows: 40,
    spawn: fake.spawn,
  });
  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  await session.open();
  const call = fake.calls[0];

  assert.equal(call.command, DEFAULT_SSH_PATH);
  assert.deepEqual(call.args, [
    '-tt',
    '-p',
    '2222',
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    'ConnectTimeout=10',
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
    '-i',
    'C:\\keys\\id_ed25519',
    'alice@example.com',
  ]);
  assert.equal(call.options.shell, false);
  assert.equal(call.options.windowsHide, true);
  assert.deepEqual(call.options.stdio, ['pipe', 'pipe', 'pipe']);
  assert.equal(call.options.env.TERM, 'xterm-256color');
  assert.equal(call.options.env.COLUMNS, '100');
  assert.equal(call.options.env.LINES, '40');

  assert.deepEqual(session.getInfo(), {
    id: 'ssh-args',
    transport: 'ssh',
    host: 'example.com',
    user: 'alice',
    port: 2222,
    label: 'alice@example.com',
    state: 'connected',
    identityFile: 'C:\\keys\\id_ed25519',
  });
  assert.deepEqual(
    frames.filter((frame) => frame.type === 'state').map((frame) => frame.state),
    ['connecting', 'connected'],
  );

  await session.close();
});

test('SshSession: buildSshArgs omits -i and falls back to port 22 and a 10 second timeout', () => {
  assert.deepEqual(buildSshArgs({ host: 'h', user: 'u' }), [
    '-tt',
    '-p',
    '22',
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    'ConnectTimeout=10',
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
    'u@h',
  ]);
  assert.deepEqual(normalizeSshOptions({ host: 'h', user: 'u' }), {
    host: 'h',
    user: 'u',
    port: 22,
    connectTimeoutMs: 10000,
    cols: 120,
    rows: 30,
  });
  assert.equal(buildSshArgs({ host: 'h', user: 'u', connectTimeoutMs: 1500 })[8], 'ConnectTimeout=2');
});

test('SshSession: password auth uses an askpass helper and never puts the secret in argv', async () => {
  const fake = createFakeSpawn();
  const session = new SshSession({
    id: 'ssh-password',
    host: 'h',
    user: 'u',
    password: 'secret-value',
    spawn: fake.spawn,
  });
  await session.open();

  const call = fake.calls[0];
  assert.equal(call.args.includes('BatchMode=no'), true);
  assert.equal(call.args.includes('NumberOfPasswordPrompts=1'), true);
  assert.equal(call.options.env.DSH_SSH_PASSWORD, 'secret-value');
  assert.equal(typeof call.options.env.SSH_ASKPASS, 'string');
  assert.equal(call.args.some((arg) => arg.includes('secret-value')), false);
  assert.equal(Object.prototype.hasOwnProperty.call(session.getInfo(), 'password'), false);

  await session.close();
});

test('SshSession: stdout and stderr merge into one transcript with source device and ANSI preserved', async () => {
  const fake = createFakeSpawn();
  const session = new SshSession({ id: 'ssh-output', host: 'h', user: 'u', spawn: fake.spawn });
  await session.open();
  const child = fake.children[0];
  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  child.emitStdout('hello\r\n');
  child.emitStdout('\x1b[31mred\x1b[0m\n');
  child.emitStderr('stderr line\n');
  child.emitStdout('partial');

  const snapshot = session.getSnapshot();
  assert.deepEqual(snapshot.lines.map((line) => line.text), [
    'hello',
    '\x1b[31mred\x1b[0m',
    'stderr line',
  ]);
  for (const line of snapshot.lines) assert.equal(line.source, 'device');
  assert.ok(frames.some((frame) => frame.type === 'data' && frame.lines[0].text === 'hello'));

  await session.close();
  assert.deepEqual(session.getSnapshot().lines.map((line) => line.text), [
    'hello',
    '\x1b[31mred\x1b[0m',
    'stderr line',
    'partial',
  ]);
  assert.equal(session.getSnapshot().lines.at(-1).source, 'device');
});

test('SshSession: a bare carriage return redraws the current SSH line', async () => {
  const fake = createFakeSpawn();
  const session = new SshSession({ id: 'ssh-redraw', host: 'h', user: 'u', spawn: fake.spawn });
  await session.open();
  fake.children[0].emitStdout('old prompt\rupdated prompt\r\n');
  assert.deepEqual(
    session.getSnapshot().lines.map((line) => line.text),
    ['updated prompt'],
  );
  await session.close();
});

test('SshSession: write sends bytes and prepends a masked source marker line', async () => {
  const fake = createFakeSpawn();
  const session = new SshSession({ id: 'ssh-write', host: 'h', user: 'u', spawn: fake.spawn });
  await session.open();
  const child = fake.children[0];

  assert.deepEqual(await session.write('echo hello\r\n', { source: 'agent' }), { bytesWritten: 12 });
  assert.equal(child.stdin.writes.length, 1);
  assert.equal(child.stdin.writes[0].toString('utf8'), 'echo hello\r\n');
  assert.deepEqual(
    session.getSnapshot().lines.map((line) => ({
      text: line.text,
      source: line.source,
      kind: line.kind,
      direction: line.direction,
    })),
    [{ text: '[input] echo hello', source: 'agent', kind: 'input', direction: 'tx' }],
  );

  child.emitStdout('echo hello\r\n');
  assert.deepEqual(
    session.getSnapshot().lines.map((line) => [line.text, line.source]),
    [
      ['[input] echo hello', 'agent'],
      ['echo hello', 'device'],
    ],
  );

  assert.deepEqual(await session.write(Buffer.from([0x03]), { source: 'human' }), { bytesWritten: 1 });
  assert.equal(session.getSnapshot().lines.at(-1).text, '[input] ^C');
  assert.equal(session.getSnapshot().lines.at(-1).source, 'human');

  const before = child.stdin.writes.length;
  const linesBefore = session.getSnapshot().lines.length;
  assert.deepEqual(await session.write('', { source: 'agent' }), { bytesWritten: 0 });
  assert.equal(child.stdin.writes.length, before);
  assert.equal(session.getSnapshot().lines.length, linesBefore);

  const longText = 'a'.repeat(300);
  await session.write(longText, { source: 'agent' });
  const marker = session.getSnapshot().lines.at(-1).text;
  assert.ok(marker.startsWith('[input] '));
  assert.ok(marker.endsWith('(300 bytes)'));
  assert.ok(marker.length < 300);

  assert.equal(maskControlCharacters('a\r\n\t\x03\x1b'), 'a^M^J^I^C^[');

  await session.close();
});

test('SshSession: write rejects before open, after exit, and on a stdin failure', async () => {
  const fake = createFakeSpawn();
  const session = new SshSession({ id: 'ssh-write-fail', host: 'h', user: 'u', spawn: fake.spawn });

  await assert.rejects(session.write('x'), (error) => {
    assert.equal(error.code, 'session/not-connected');
    return true;
  });

  await session.open();
  const child = fake.children[0];
  child.stdin.writeError = new Error('EPIPE');
  await assert.rejects(session.write('x', { source: 'agent' }), (error) => {
    assert.equal(error.code, 'session/write-failed');
    assert.equal(error.message, 'EPIPE');
    return true;
  });
  assert.equal(session.getSnapshot().lines[0].source, 'agent', 'the input marker remains the local record');

  child.exit(1);
  assert.equal(session.getState(), 'error');
  await assert.rejects(session.write('x'), (error) => {
    assert.equal(error.code, 'session/not-connected');
    return true;
  });
});

test('SshSession: nonzero child exit becomes an error state, flushes the partial line, and stops stats', async () => {
  const fake = createFakeSpawn();
  const session = new SshSession({ id: 'ssh-exit', host: 'h', user: 'u', spawn: fake.spawn });
  await session.open();
  const child = fake.children[0];
  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  child.emitStdout('partial output');
  child.emitStderr('Permission denied (publickey).\n');
  child.exit(255);

  assert.equal(session.getState(), 'error');
  assert.deepEqual(session.getSnapshot().lines.map((line) => line.text), [
    'partial outputPermission denied (publickey).',
  ]);
  const state = frames.findLast((frame) => frame.type === 'state');
  assert.equal(state.state, 'error');
  assert.equal(state.code, 'ssh/auth-failed');
  assert.match(state.message, /ssh exited with code 255/);
  assert.match(state.message, /Permission denied \(publickey\)/);
  assert.deepEqual(session.getInfo().error, {
    code: 'ssh/auth-failed',
    message: state.message,
  });

  await session.close();
});

test('classifySshFailure: maps the common OpenSSH failures to stable codes', () => {
  assert.equal(
    classifySshFailure('root@host: Permission denied (publickey,gssapi-keyex,gssapi-with-mic,password).'),
    'ssh/auth-failed',
  );
  assert.equal(classifySshFailure('Host key verification failed.'), 'ssh/host-key-failed');
  assert.equal(classifySshFailure('ssh: Could not resolve hostname hw.invalid'), 'ssh/host-not-found');
  assert.equal(classifySshFailure('ssh: connect to host h port 22: Connection timed out'), 'ssh/connection-failed');
  assert.equal(classifySshFailure('unknown failure'), 'ssh/connection-failed');
});

test('SshSession: child error events set an error state and a zero exit becomes disconnected', async () => {
  const errorFake = createFakeSpawn();
  const errorSession = new SshSession({ id: 'ssh-error', host: 'h', user: 'u', spawn: errorFake.spawn });
  await errorSession.open();
  errorFake.children[0].emitStdout('incomplete');
  errorFake.children[0].emit('error', Object.assign(new Error('spawn EACCES'), { code: 'EACCES' }));
  assert.equal(errorSession.getState(), 'error');
  assert.match(errorSession.getSnapshot().session.state, /error/);
  assert.deepEqual(errorSession.getSnapshot().lines.map((line) => line.text), ['incomplete']);
  await errorSession.close();
  assert.equal(errorSession.getState(), 'disconnected');

  const cleanFake = createFakeSpawn();
  const cleanSession = new SshSession({ id: 'ssh-clean-exit', host: 'h', user: 'u', spawn: cleanFake.spawn });
  await cleanSession.open();
  cleanFake.children[0].exit(0);
  assert.equal(cleanSession.getState(), 'disconnected');
});

test('SshSession: close flushes, ends stdin, kills SIGTERM, and is idempotent', async () => {
  const fake = createFakeSpawn();
  const session = new SshSession({ id: 'ssh-close', host: 'h', user: 'u', spawn: fake.spawn });
  await session.open();
  const child = fake.children[0];
  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  child.emitStdout('unterminated');
  await session.close();

  assert.equal(child.stdin.ended, true);
  assert.deepEqual(child.killed, ['SIGTERM']);
  assert.equal(session.getState(), 'disconnected');
  assert.deepEqual(session.getSnapshot().lines.map((line) => line.text), ['unterminated']);
  assert.deepEqual(frames.at(-1), { type: 'state', state: 'disconnected' });

  await session.close();
  assert.equal(session.getState(), 'disconnected');
  assert.deepEqual(child.killed, ['SIGTERM']);
});

test('SshSession: close stays bounded when the child ignores SIGTERM', async () => {
  const fake = createFakeSpawn({ autoCloseOnKill: false });
  const session = new SshSession({
    id: 'ssh-close-timeout',
    host: 'h',
    user: 'u',
    spawn: fake.spawn,
    closeTimeoutMs: 25,
  });
  await session.open();
  const child = fake.children[0];

  const started = Date.now();
  await session.close();

  assert.ok(Date.now() - started < 500);
  assert.equal(session.getState(), 'disconnected');
  assert.deepEqual(child.killed, ['SIGTERM', 'SIGKILL']);
});

test('SshSession: snapshots expose lines/dropped/stats and the bounded buffer emits dropped frames', async () => {
  const fake = createFakeSpawn();
  const session = new SshSession({
    id: 'ssh-buffer',
    host: 'h',
    user: 'u',
    spawn: fake.spawn,
    maxLines: 2,
    statsIntervalMs: 10,
  });
  await session.open();
  const child = fake.children[0];
  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  child.emitStdout('one\r\ntwo\r\nthree\r\n');
  const dropped = frames.find((frame) => frame.type === 'dropped');
  assert.deepEqual(dropped, { type: 'dropped', count: 1, total: 1 });

  const snapshot = session.getSnapshot();
  assert.equal(snapshot.type, 'snapshot');
  assert.deepEqual(snapshot.lines.map((line) => line.text), ['two', 'three']);
  assert.equal(snapshot.droppedLines, 1);
  assert.deepEqual(snapshot.stats, {
    totalBytes: 11,
    totalLines: 3,
    currentBufferLines: 2,
    currentBufferBytes: 8,
    droppedLines: 1,
  });

  await waitFor(() => frames.some((frame) => frame.type === 'stats'));
  const stats = frames.find((frame) => frame.type === 'stats');
  assert.equal(typeof stats.bytesPerSecond, 'number');
  assert.equal(typeof stats.linesPerSecond, 'number');
  assert.equal(stats.totalBytes, 11);
  assert.equal(stats.totalLines, 3);
  assert.equal(stats.droppedLines, 1);

  await session.close();
});

test('SshSession: spawn failures reject and already-open sessions are refused', async () => {
  const failing = new SshSession({
    id: 'ssh-spawn-fail',
    host: 'h',
    user: 'u',
    spawn: () => {
      throw new Error('ssh missing');
    },
  });
  await assert.rejects(failing.open(), (error) => {
    assert.equal(error.code, 'ssh/spawn-failed');
    assert.match(error.message, /ssh missing/);
    return true;
  });
  assert.equal(failing.getState(), 'error');

  const fake = createFakeSpawn();
  const session = new SshSession({ id: 'ssh-open-twice', host: 'h', user: 'u', spawn: fake.spawn });
  await session.open();
  await assert.rejects(session.open(), (error) => {
    assert.equal(error.code, 'session/already-open');
    return true;
  });
  assert.equal(fake.calls.length, 1);
  await session.close();

  await session.open();
  assert.equal(fake.calls.length, 2);
  assert.equal(session.getState(), 'connected');
  await session.close();
});
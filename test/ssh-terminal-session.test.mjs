import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SshTerminalSession } from '../host/ssh-terminal-session.js';
import { createFakeTerminalTransportFactory } from './ssh-terminal-harness.mjs';

function makeSession(overrides = {}) {
  const fake = createFakeTerminalTransportFactory();
  const session = new SshTerminalSession({
    id: 'ssh-terminal-1',
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    cols: 120,
    rows: 30,
    transportFactory: fake.factory,
    ...overrides,
  });
  return { session, fake };
}

test('SshTerminalSession: open creates one transport with defaults and exposes terminal info', async () => {
  const { session, fake } = makeSession();
  const frames = [];
  session.subscribe((frame) => frames.push(frame));

  await session.open();
  assert.equal(fake.transports.length, 1);
  assert.deepEqual({
    host: fake.transports[0].options.host,
    user: fake.transports[0].options.user,
    port: fake.transports[0].options.port,
    cols: fake.transports[0].options.cols,
    rows: fake.transports[0].options.rows,
    term: fake.transports[0].options.term,
  }, {
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    cols: 120,
    rows: 30,
    term: 'xterm-256color',
  });
  assert.equal(session.getState(), 'connected');
  const info = session.getInfo();
  assert.equal(info.terminal, true);
  assert.equal(info.cols, 120);
  assert.equal(info.rows, 30);
  assert.deepEqual(frames.filter((frame) => frame.type === 'state').map((frame) => frame.state), ['connecting', 'connected']);
  await session.close();
});

test('SshTerminalSession: raw output reaches subscribers and the transcript tap, and Tab bytes stay raw', async () => {
  const { session, fake } = makeSession({ humanIdleMs: 10 });
  await session.open();
  const transport = fake.transports[0];
  const outputFrames = [];
  const transcriptFrames = [];
  session.subscribeOutput((frame) => outputFrames.push(frame));
  session.subscribe((frame) => transcriptFrames.push(frame));

  const ready = outputFrames[0];
  assert.equal(ready.type, 'ready');
  assert.equal(ready.cols, 120);
  assert.equal(ready.rows, 30);

  transport.emitData('dev@buildbox:~$ ');
  transport.emitData('in\t');
  transport.emitData('init\r\ndev@buildbox:~$ ');
  transport.emitData('\x1b[31mred\x1b[0m\n');

  const chunks = outputFrames.filter((frame) => frame.type === 'output').map((frame) => frame.chunk);
  assert.equal(Buffer.concat(chunks).toString('utf8'), 'dev@buildbox:~$ in\tinit\r\ndev@buildbox:~$ \x1b[31mred\x1b[0m\n');

  // Raw input goes exactly as typed: no [input] marker and no local echo.
  assert.deepEqual(await session.write('in\t'), { bytesWritten: 3 });
  // A fresh human write owns the terminal now: an agent write cannot slip its
  // bytes into the human command line and must report terminal/busy instead.
  await assert.rejects(
    session.write(Buffer.from([0x03]), { source: 'agent' }),
    (error) => error.code === 'terminal/busy',
  );
  assert.equal(transport.writtenText(), 'in\t');
  // Explicitly queueing waits for the human idle window, then sends the exact
  // raw Ctrl+C byte.
  assert.deepEqual(
    await session.write(Buffer.from([0x03]), { source: 'agent', queue: true }),
    { bytesWritten: 1 },
  );
  assert.equal(transport.writtenText(), 'in\t\x03');
  assert.equal(session.getSnapshot().lines.some((line) => line.text.includes('[input]')), false);

  const lines = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(lines.some((line) => line.includes('init')), `transcript lines: ${JSON.stringify(lines)}`);
  assert.ok(lines.some((line) => line.includes('\x1b[31mred')), 'ANSI is preserved in the transcript');

  await session.close();
  assert.equal(transport.closed, true);
  const exit = outputFrames.find((frame) => frame.type === 'exit');
  assert.equal(exit.reason, 'closed');
  assert.equal(session.getState(), 'disconnected');
});

test('SshTerminalSession: human submit is recorded as an input line for archives', async () => {
  const { session } = makeSession();
  await session.open();
  await session.write('echo archived-human\r');
  const lines = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(lines.includes('[Human] echo archived-human'), `transcript lines: ${JSON.stringify(lines)}`);
  await session.close();
});

test('SshTerminalSession: browser paste markers are stripped from the human archive line', async () => {
  const { session } = makeSession();
  await session.open();
  await session.write('\x1b[200~echo pasted-human\r\x1b[201~');
  const lines = session.getSnapshot().lines.map((line) => line.text);
  assert.ok(lines.includes('[Human] echo pasted-human'), `transcript lines: ${JSON.stringify(lines)}`);
  await session.close();
});

test('SshTerminalSession: replay ring gives a late subscriber the bounded prior output', async () => {
  const { session, fake } = makeSession({ maxRawBytes: 16, maxRawChunks: 4 });
  await session.open();
  const transport = fake.transports[0];
  transport.emitData('01234567');
  transport.emitData('abcdefgh');
  transport.emitData('ABCDEFGH');

  const frames = [];
  session.subscribeOutput((frame) => frames.push(frame));
  const replay = frames.find((frame) => frame.type === 'output');
  assert.ok(replay);
  assert.equal(replay.replay, true);
  assert.equal(replay.chunk.toString('utf8'), 'abcdefghABCDEFGH');
  assert.ok(session.getStats().droppedReplayBytes > 0);
  await session.close();
});

test('SshTerminalSession: resize validates dimensions and forwards to the transport', async () => {
  const { session, fake } = makeSession();
  await session.open();
  assert.deepEqual(session.resize(132, 43), { cols: 132, rows: 43, changed: true });
  assert.deepEqual(fake.transports[0].resizes, [[132, 43]]);
  assert.deepEqual(session.resize(132, 43), { cols: 132, rows: 43, changed: false });
  assert.throws(() => session.resize(0, 30), (error) => error.code === 'ssh/validation-failed');
  assert.throws(() => session.resize(80, 0), (error) => error.code === 'ssh/validation-failed');
  await session.close();
});

test('SshTerminalSession: nonzero exit becomes an error and close is idempotent', async () => {
  const { session, fake } = makeSession();
  await session.open();
  const transport = fake.transports[0];
  const output = [];
  session.subscribeOutput((frame) => output.push(frame));

  transport.emitData('partial');
  transport.emitExit({ code: 255, signal: null });
  assert.equal(session.getState(), 'error');
  assert.equal(session.getInfo().error.code, 'ssh/terminal-exit');
  assert.ok(session.getSnapshot().lines.some((line) => line.text === 'partial'));
  assert.equal(output.find((frame) => frame.type === 'exit').code, 255);

  await session.close();
  const closeCalls = transport.closeCalls;
  await session.close();
  assert.equal(transport.closeCalls, closeCalls, 'close must be idempotent');
});

test('SshTerminalSession: fake PTY output is mirrored into a real headless screen snapshot', async () => {
  const { session, fake } = makeSession({ cols: 60, rows: 10 });
  await session.open();
  fake.transports[0].emitData('prompt$ init\r\n');

  const snapshot = await session.getScreenSnapshot();
  assert.deepEqual(snapshot.lines, ['prompt$ init']);
  assert.deepEqual(snapshot.cursor, { x: 0, y: 1 });
  assert.equal(snapshot.cols, 60);
  assert.equal(snapshot.rows, 10);
  assert.equal(snapshot.altScreen, false);
  assert.equal(snapshot.title, '');
  assert.equal(snapshot.truncated, false);

  // The line transcript remains available through the legacy reader path.
  assert.ok(session.getSnapshot().lines.some((line) => line.text.includes('prompt$ init')));
  await session.close();
});

test('SshTerminalSession: screen snapshot handles ANSI, OSC title, alt screen and bounded rows', async () => {
  const { session, fake } = makeSession({ cols: 50, rows: 8, maxSnapshotRows: 2 });
  await session.open();
  const transport = fake.transports[0];
  transport.emitData('\x1b]0;remote shell\x07');
  transport.emitData('\x1b[32mok\x1b[0m\r\n');
  transport.emitData('\x1b[?1049hALT-SCREEN');
  let snapshot = await session.getScreenSnapshot();
  assert.equal(snapshot.altScreen, true);
  assert.equal(snapshot.title, 'remote shell');
  assert.ok(snapshot.lines.includes('ALT-SCREEN'), JSON.stringify(snapshot.lines));
  assert.equal(snapshot.lines.some((line) => line.includes('\u001b')), false);

  transport.emitData('\x1b[?1049l');
  transport.emitData('one\r\ntwo\r\nthree');
  snapshot = await session.getScreenSnapshot();
  assert.equal(snapshot.altScreen, false);
  assert.equal(snapshot.lines.length, 2);
  assert.equal(snapshot.lines.at(-1), 'three');
  assert.equal(snapshot.truncatedRows > 0, true);
  assert.equal(snapshot.truncated, true);
  await session.close();
});

test('SshTerminalSession: resize updates the headless screen dimensions', async () => {
  const { session, fake } = makeSession();
  await session.open();
  const resized = session.resize(100, 20);
  assert.deepEqual(resized, { cols: 100, rows: 20, changed: true });
  const snapshot = await session.getScreenSnapshot();
  assert.equal(snapshot.cols, 100);
  assert.equal(snapshot.rows, 20);
  await session.close();
});

test('SshTerminalSession: dispose releases the headless screen after close', async () => {
  const { session, fake } = makeSession();
  await session.open();
  fake.transports[0].emitData('final screen');
  await session.dispose();
  assert.equal(session.getState(), 'disconnected');
  await assert.rejects(session.getScreenSnapshot(), (error) => error.code === 'ssh/screen-unavailable');
});

test('SshTerminalSession: a failed open removes the transport state and reports the code', async () => {
  const fake = createFakeTerminalTransportFactory();
  const session = new SshTerminalSession({
    id: 'ssh-terminal-fail',
    host: 'h',
    user: 'u',
    transportFactory: (options) => {
      const transport = fake.factory(options);
      transport.openError = Object.assign(new Error('auth failed'), { code: 'ssh/auth-failed' });
      return transport;
    },
  });
  await assert.rejects(session.open(), (error) => {
    assert.equal(error.code, 'ssh/auth-failed');
    return true;
  });
  assert.equal(session.getState(), 'error');
  assert.equal(session.getInfo().error.code, 'ssh/auth-failed');
  assert.equal(fake.transports[0].closed, true);
});

test('SshTerminalSession: input events attribute human and AI writes without exposing human text', async () => {
  const { session } = makeSession({ humanIdleMs: 10 });
  await session.open();
  const frames = [];
  session.subscribeOutput((frame) => frames.push(frame));
  try {
    await session.write('ls', { source: 'human' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await session.write('echo ai-visible', {
      source: 'agent',
      transcriptText: 'echo ai-visible',
      queue: false,
    });
    await session.write('secret-value', {
      source: 'agent',
      transcriptText: 'secret-value',
      sensitive: true,
      queue: false,
    });
    const events = frames.filter((frame) => frame.type === 'input-event');
    assert.equal(events.length, 3);
    assert.deepEqual(
      events.map((event) => ({ actor: event.actor, text: event.text, bytes: event.bytes })),
      [
        { actor: 'human', text: '', bytes: 2 },
        { actor: 'agent', text: '[AI] echo ai-visible', bytes: 15 },
        { actor: 'agent', text: '[AI] [redacted 12 bytes]', bytes: 12 },
      ],
    );
    assert.equal(events.some((event) => event.text.includes('secret-value')), false);
  } finally {
    await session.close();
  }
});

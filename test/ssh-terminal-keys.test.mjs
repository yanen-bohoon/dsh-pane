import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogService } from '../host/serial-service.js';
import { SshTerminalSession } from '../host/ssh-terminal-session.js';
import { createSshTerminalTool } from '../host/ssh-tool.js';
import { createFakeTerminalTransportFactory } from './ssh-terminal-harness.mjs';

const KEY_BYTES = Object.freeze({
  Tab: '\t',
  Enter: '\r',
  Escape: '\x1b',
  Up: '\x1b[A',
  Down: '\x1b[B',
  Left: '\x1b[D',
  Right: '\x1b[C',
  Home: '\x1b[H',
  End: '\x1b[F',
  PageUp: '\x1b[5~',
  PageDown: '\x1b[6~',
  Delete: '\x1b[3~',
  Backspace: '\x7f',
  'Ctrl+C': '\x03',
  'Ctrl+D': '\x04',
  'Ctrl+Z': '\x1a',
  'Ctrl+L': '\x0c',
});

async function createHarness({ now = () => 1000 } = {}) {
  const fake = createFakeTerminalTransportFactory();
  const service = new SerialLogService({
    createSshTerminalSession: (options) => new SshTerminalSession({
      ...options,
      now,
      transportFactory: fake.factory,
    }),
  });
  const session = await service.openSshTerminal({ host: 'h', user: 'u', cols: 80, rows: 24 });
  const tool = createSshTerminalTool({ service });
  return { fake, service, session, tool, transport: fake.transports[0] };
}

function agentLines(session) {
  return session.getSnapshot().lines.filter((line) => line.source === 'agent');
}

test('ssh_terminal type: sends exact UTF-8 text and appends Enter only when submit is true', async () => {
  const { session, tool, transport } = await createHarness();

  const plain = await tool.execute({ action: 'type', text: 'echo hi', sessionId: session.id });
  assert.equal(plain.ok, true);
  assert.equal(plain.action, 'type');
  assert.equal(plain.source, 'agent');
  assert.equal(plain.submit, false);
  assert.equal(plain.bytesWritten, 7);
  assert.equal(transport.writtenText(), 'echo hi');

  const submitted = await tool.execute({
    action: 'type',
    data: 'echo hi',
    submit: true,
    sessionId: session.id,
  });
  assert.equal(submitted.ok, true);
  assert.equal(submitted.submit, true);
  assert.equal(submitted.bytesWritten, 8);
  assert.equal(transport.writes.at(-1).toString('utf8'), 'echo hi\r');

  const utf8 = await tool.execute({ action: 'type', text: '你好', sessionId: session.id });
  assert.equal(utf8.ok, true);
  assert.equal(utf8.bytesWritten, 6);
  assert.equal(transport.writes.at(-1).toString('utf8'), '你好');

  const enterOnly = await tool.execute({ action: 'type', submit: true, sessionId: session.id });
  assert.equal(enterOnly.ok, true);
  assert.equal(enterOnly.bytesWritten, 1);
  assert.equal(transport.writes.at(-1).toString('utf8'), '\r');

  const invalid = await tool.execute({ action: 'type', text: '', sessionId: session.id });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, 'tool/invalid-arguments');

  const badSubmit = await tool.execute({ action: 'type', text: 'x', submit: 'yes', sessionId: session.id });
  assert.equal(badSubmit.ok, false);
  assert.equal(badSubmit.error.code, 'tool/invalid-arguments');

  await session.dispose();
});

test('ssh_terminal keys: every stable key name maps to the exact terminal bytes', async () => {
  const { session, tool, transport } = await createHarness();

  for (const [name, bytes] of Object.entries(KEY_BYTES)) {
    const result = await tool.execute({ action: 'keys', keys: [name], sessionId: session.id });
    assert.equal(result.ok, true, name);
    assert.equal(result.action, 'keys', name);
    assert.equal(result.source, 'agent', name);
    assert.deepEqual(result.keys, [name], name);
    assert.equal(result.bytesWritten, Buffer.byteLength(bytes, 'utf8'), name);
    assert.deepEqual(transport.writes.at(-1), Buffer.from(bytes, 'utf8'), name);
  }

  const lowerCase = await tool.execute({ action: 'keys', keys: ['tab', 'ctrl+c'], sessionId: session.id });
  assert.equal(lowerCase.ok, true);
  assert.deepEqual(lowerCase.keys, ['Tab', 'Ctrl+C']);
  assert.deepEqual(transport.writes.at(-1), Buffer.from('\t\x03', 'utf8'));

  const before = transport.writes.length;
  for (const args of [
    { action: 'keys', sessionId: session.id },
    { action: 'keys', keys: [], sessionId: session.id },
    { action: 'keys', keys: 'Tab', sessionId: session.id },
    { action: 'keys', keys: ['Tab', 'F13'], sessionId: session.id },
  ]) {
    const result = await tool.execute(args);
    assert.equal(result.ok, false, JSON.stringify(args));
    assert.equal(result.error.code, 'tool/invalid-arguments', JSON.stringify(args));
  }
  assert.equal(transport.writes.length, before, 'invalid keys must not write to the PTY');

  await session.dispose();
});

test('ssh_terminal type in + keys Tab reaches the fake PTY as in<Tab> and the screen completes to init', async () => {
  const { session, tool, transport } = await createHarness();
  transport.afterWrite = (buffer, fakeTransport) => {
    const text = buffer.toString('utf8');
    if (text === 'in') fakeTransport.emitData('in');
    else if (text === '\t') fakeTransport.emitData('it\r\n');
  };
  const output = [];
  session.subscribeOutput((frame) => {
    if (frame.type === 'output') output.push(frame.chunk);
  });

  const typed = await tool.execute({ action: 'type', text: 'in', sessionId: session.id });
  assert.equal(typed.ok, true);
  const tabbed = await tool.execute({ action: 'keys', keys: ['Tab'], sessionId: session.id });
  assert.equal(tabbed.ok, true);

  assert.equal(transport.writtenText(), 'in\t', 'the fake PTY must receive exactly in followed by a raw Tab byte');
  assert.equal(Buffer.concat(output).toString('utf8'), 'init\r\n', 'the remote echo reaches the human terminal output stream');
  const screen = await session.getScreenSnapshot();
  assert.deepEqual(screen.lines, ['init']);
  assert.equal(screen.lines.join('\n').includes('[input]'), false);

  const transcript = await tool.execute({ action: 'read', mode: 'transcript', sessionId: session.id });
  assert.equal(transcript.ok, true);
  const events = transcript.lines.filter((line) => line.source === 'agent');
  assert.ok(events.some((line) => line.text.includes('[AI]') && line.text.includes('type') && line.text.includes('in')));
  assert.ok(events.some((line) => line.text.includes('[AI]') && line.text.includes('keys') && line.text.includes('Tab')));
  assert.equal(JSON.stringify(transcript).includes('[input]'), false);

  await session.dispose();
});

test('ssh_terminal transcript: AI type/keys are auditable with session id, actor and time even with remote echo off', async () => {
  const { session, tool, transport } = await createHarness({ now: () => 4242 });
  // No afterWrite echo: the remote shell is silent (for example `stty -echo`).
  const typed = await tool.execute({ action: 'type', text: 'echo secretish', sessionId: session.id });
  assert.equal(typed.ok, true);
  const tabbed = await tool.execute({ action: 'keys', keys: ['Tab', 'Up'], sessionId: session.id });
  assert.equal(tabbed.ok, true);
  assert.equal(transport.writtenText(), 'echo secretish\t\x1b[A');

  const screen = await session.getScreenSnapshot();
  assert.deepEqual(screen.lines, [], 'AI input must not be inserted into the headless screen as local echo');

  const lines = session.getSnapshot().lines;
  const typeEvent = lines.find((line) => line.source === 'agent' && line.kind === 'input');
  assert.ok(typeEvent, JSON.stringify(lines));
  assert.match(typeEvent.text, /^\[AI\] type "echo secretish"$/);
  assert.equal(typeEvent.sessionId, session.id);
  assert.equal(typeEvent.actor, 'agent');
  assert.equal(typeEvent.hostTime, 4242);
  assert.equal(typeEvent.at, 4242);
  assert.equal(typeEvent.direction, 'tx');

  const keyEvent = lines.find((line) => line.source === 'agent' && line.kind === 'key');
  assert.ok(keyEvent, JSON.stringify(lines));
  assert.equal(keyEvent.text, '[AI] keys Tab, Up');
  assert.deepEqual(keyEvent.keys, ['Tab', 'Up']);
  assert.equal(keyEvent.sessionId, session.id);
  assert.equal(keyEvent.actor, 'agent');
  assert.equal(keyEvent.at, 4242);
  assert.equal(lines.some((line) => line.text.includes('[input]')), false);
  assert.equal(JSON.stringify(lines).includes('[input]'), false);

  await session.dispose();
});

test('SshTerminalSession write: sensitive agent input is redacted from the transcript but still reaches the PTY', async () => {
  const { session, transport } = await createHarness({ now: () => 77 });
  await session.write('s3cr3t-token', { source: 'agent', sensitive: true });

  assert.equal(transport.writtenText(), 's3cr3t-token');
  const lines = session.getSnapshot().lines;
  const event = lines.find((line) => line.source === 'agent');
  assert.ok(event);
  assert.equal(event.text, '[AI] [redacted 12 bytes]');
  assert.equal(JSON.stringify(lines).includes('s3cr3t-token'), false);
  assert.equal(event.sessionId, session.id);
  assert.equal(event.actor, 'agent');
  assert.equal(event.at, 77);

  await session.dispose();
});

test('ssh_terminal type/keys: line-log sessions reject keyboard actions instead of inserting [input] markers', async () => {
  const writes = [];
  const legacy = {
    id: 'ssh-legacy',
    transport: 'ssh',
    getInfo() {
      return {
        id: this.id, transport: 'ssh', host: 'h', user: 'u', port: 22, state: 'connected',
      };
    },
    getState() {
      return 'connected';
    },
    getStats() {
      return { totalBytes: 0, totalLines: 0, currentBufferLines: 0, currentBufferBytes: 0, droppedLines: 0 };
    },
    getSnapshot() {
      return { type: 'snapshot', session: this.getInfo(), lines: [], droppedLines: 0, stats: this.getStats() };
    },
    subscribe(listener) {
      listener(this.getSnapshot());
      return () => {};
    },
    async write(data, options = {}) {
      writes.push({ data, options });
      return { bytesWritten: Buffer.byteLength(String(data), 'utf8') };
    },
  };
  const service = {
    listSessions: () => [legacy.getInfo()],
    getSshSession: () => legacy,
    getSession: () => legacy,
    getActiveSshSession: () => legacy,
  };
  const tool = createSshTerminalTool({ service });

  for (const args of [
    { action: 'type', text: 'in' },
    { action: 'keys', keys: ['Tab'] },
  ]) {
    const result = await tool.execute(args);
    assert.equal(result.ok, false, JSON.stringify(args));
    assert.equal(result.error.code, 'ssh/screen-unavailable', JSON.stringify(args));
  }
  assert.deepEqual(writes, [], 'line-log keyboard actions must not fall back to SshSession.write [input] markers');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogService } from '../host/serial-service.js';
import { SshTerminalSession } from '../host/ssh-terminal-session.js';
import { createSshTerminalTool } from '../host/ssh-tool.js';
import { createFakeTerminalTransportFactory } from './ssh-terminal-harness.mjs';

function createTerminalService(overrides = {}) {
  const fake = createFakeTerminalTransportFactory();
  let nextId = 0;
  const service = new SerialLogService({
    createSshTerminalSession: (options) => new SshTerminalSession({
      ...options,
      transportFactory: fake.factory,
    }),
    sshIdFactory: () => `ssh-${++nextId}`,
    ...overrides,
  });
  return { service, fake };
}

test('SerialLogService: openSshTerminal lists terminal metadata and keeps the line-log factory separate', async () => {
  const { service, fake } = createTerminalService();
  const session = await service.openSshTerminal({ host: 'h', user: 'u', port: 2222, cols: 100, rows: 40 });
  assert.equal(session.getInfo().terminal, true);
  assert.equal(session.getInfo().cols, 100);
  assert.equal(session.getInfo().rows, 40);

  const listed = service.listSessions();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].transport, 'ssh');
  assert.equal(listed[0].terminal, true);
  assert.equal(listed[0].cols, 100);
  assert.equal(listed[0].rows, 40);

  assert.equal(service.getSshSession(session.id), null, 'the legacy ssh_terminal path must not treat a terminal session as a line session');
  assert.equal(service.getSshTerminalSession(session.id), session);
  assert.equal(service.getActiveSshTerminalSession(), session);
  assert.equal(service.getActiveSshSession(), null);

  const frames = [];
  const unsubscribe = service.subscribeTerminal(session.id, (frame) => frames.push(frame));
  assert.equal(frames[0].type, 'ready');
  fake.transports[0].emitData('prompt$ ');
  assert.ok(frames.some((frame) => frame.type === 'output' && frame.chunk.toString('utf8') === 'prompt$ '));

  assert.deepEqual(await service.writeTerminalInput(session.id, 'in\t'), { bytesWritten: 3 });
  assert.equal(fake.transports[0].writtenText(), 'in\t');
  assert.deepEqual(service.resizeTerminal(session.id, 132, 43), { cols: 132, rows: 43, changed: true });
  assert.deepEqual(fake.transports[0].resizes, [[132, 43]]);
  unsubscribe();

  assert.equal(await service.close(session.id), true);
  assert.equal(fake.transports[0].closed, true);
  assert.equal(service.getSshTerminalSession(session.id), null);
});

test('SerialLogService: ssh_terminal list exposes terminal sessions for AI snapshot access', async () => {
  const { service, fake } = createTerminalService();
  const session = await service.openSshTerminal({ host: 'h', user: 'u', cols: 90, rows: 30 });
  fake.transports[0].emitData('prompt$ ');
  const tool = createSshTerminalTool({ service });
  const result = await tool.execute({ action: 'list' });
  assert.equal(result.ok, true);
  assert.equal(result.total, 1);
  assert.equal(result.activeSessionId, session.id);
  assert.equal(result.sessions[0].id, session.id);
  assert.equal(result.sessions[0].terminal, true);
  assert.equal(result.sessions[0].cols, 90);
  assert.equal(result.sessions[0].rows, 30);
  assert.equal(result.sessions[0].altScreen, false);
  assert.equal(result.sessions[0].title, '');
});

test('SerialLogService: openSsh({terminal:true}) is a compatibility entry to the real terminal session', async () => {
  const { service } = createTerminalService();
  const session = await service.openSsh({ host: 'h', user: 'u', terminal: true });
  assert.equal(session.terminal, true);
  assert.equal(service.getSshSession(session.id), null);
  assert.equal(service.getSshTerminalSession(session.id), session);
  await service.close(session.id);
});

test('SerialLogService: getTerminalSnapshot returns bounded screen data and rejects unknown/non-terminal sessions', async () => {
  const { service, fake } = createTerminalService();
  const session = await service.openSshTerminal({ host: 'h', user: 'u', cols: 40, rows: 6 });
  fake.transports[0].emitData('prompt$ ls\r\nfile.txt');

  const snapshot = await service.getTerminalSnapshot(session.id, { maxRows: 5, maxChars: 100 });
  assert.deepEqual(snapshot.lines, ['prompt$ ls', 'file.txt']);
  assert.deepEqual(snapshot.cursor, { x: 8, y: 1 });
  assert.equal(snapshot.cols, 40);
  assert.equal(snapshot.rows, 6);
  assert.equal(snapshot.altScreen, false);

  await assert.rejects(
    service.getTerminalSnapshot('missing'),
    (error) => error.code === 'session/not-found',
  );

  const legacy = new SerialLogService({
    createSshSession: (options) => ({
      id: options.id,
      transport: 'ssh',
      terminal: false,
      async open() {},
      async close() {},
      getInfo() {
        return {
          id: options.id, transport: 'ssh', host: 'h', user: 'u', port: 22, state: 'connected',
        };
      },
      getState() {
        return 'connected';
      },
    }),
    sshIdFactory: () => 'ssh-legacy-1',
  });
  const legacySession = await legacy.openSsh({ host: 'h', user: 'u' });
  await assert.rejects(
    legacy.getTerminalSnapshot(legacySession.id),
    (error) => error.code === 'session/not-found',
  );
  await legacy.dispose();
});

test('SerialLogService + ssh_terminal: snapshot and transcript read share one fake PTY session', async () => {
  const { service, fake } = createTerminalService();
  const session = await service.openSshTerminal({ host: 'h', user: 'u', cols: 60, rows: 12 });
  fake.transports[0].emitData('prompt$ init\r\n');

  const tool = createSshTerminalTool({ service });
  const listed = await tool.execute({ action: 'list' });
  assert.deepEqual(listed.sessions.map((entry) => entry.id), [session.id]);

  const snapshot = await tool.execute({ action: 'snapshot', sessionId: session.id });
  assert.equal(snapshot.ok, true);
  assert.deepEqual(snapshot.lines, ['prompt$ init']);
  assert.deepEqual(snapshot.cursor, { x: 0, y: 1 });
  assert.equal(snapshot.cols, 60);
  assert.equal(snapshot.rows, 12);
  assert.equal(snapshot.altScreen, false);

  const screenRead = await tool.execute({ action: 'read', sessionId: session.id });
  assert.equal(screenRead.mode, 'screen');
  assert.deepEqual(screenRead.lines, ['prompt$ init']);

  const transcript = await tool.execute({ action: 'read', sessionId: session.id, mode: 'transcript' });
  assert.equal(transcript.mode, 'transcript');
  assert.ok(transcript.lines.some((line) => line.text.includes('prompt$ init')));
  assert.equal(fake.transports.length, 1, 'AI snapshot must not open a second SSH transport');
});

test('SerialLogService: terminal session errors are stable and a failed terminal open is not listed', async () => {
  const fake = createFakeTerminalTransportFactory();
  const service = new SerialLogService({
    createSshTerminalSession: (options) => new SshTerminalSession({
      ...options,
      transportFactory: (transportOptions) => {
        const transport = fake.factory(transportOptions);
        transport.openError = Object.assign(new Error('auth failed'), { code: 'ssh/auth-failed' });
        return transport;
      },
    }),
  });
  await assert.rejects(service.openSshTerminal({ host: 'h', user: 'u' }), (error) => {
    assert.equal(error.code, 'ssh/auth-failed');
    return true;
  });
  assert.deepEqual(service.listSessions(), []);

  assert.throws(() => service.subscribeTerminal('missing', () => {}), (error) => error.code === 'session/not-found');
  await assert.rejects(service.writeTerminalInput('missing', 'x'), (error) => error.code === 'session/not-found');
  assert.throws(() => service.resizeTerminal('missing', 80, 24), (error) => error.code === 'session/not-found');
});

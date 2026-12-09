import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SshTerminalSession } from '../host/ssh-terminal-session.js';
import { SshCommandGuard } from '../host/ssh-command-guard.js';
import { createFakeTerminalTransportFactory } from './ssh-terminal-harness.mjs';

function makeSession({ enabled = { A: true, B: false, C: false, custom: false } } = {}) {
  const guard = new SshCommandGuard({ state: { enabled, custom: [], counts: {} } });
  const fake = createFakeTerminalTransportFactory();
  const session = new SshTerminalSession({
    id: 'ssh-guard-1',
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    cols: 120,
    rows: 30,
    transportFactory: fake.factory,
    commandGuard: guard,
    humanIdleMs: 10,
  });
  return { session, fake, guard };
}

test('SshTerminalSession guard: an agent line is blocked before it reaches the PTY', async () => {
  const { session, fake, guard } = makeSession();
  await session.open();
  const transport = fake.transports[0];

  await assert.rejects(
    session.write('rm -rf /\n', { source: 'agent' }),
    (error) => error.code === 'terminal/command-blocked'
      && error.details.rule.id === 'A1'
      && typeof error.details.hint === 'string',
  );

  // Only the Ctrl+C used to clear a half-typed line is written.
  assert.deepEqual(transport.writes.map((buffer) => buffer.toString('utf8')), ['\u0003']);
  assert.equal(guard.snapshot().counts.A1, 1);
  const transcript = session.getTranscriptLines({ limit: 20 });
  assert.equal(transcript.some((text) => text.includes('[blocked]') && text.includes('rm -rf /')), true);
  await session.close();
});

test('SshTerminalSession guard: human input is never blocked', async () => {
  const { session, fake } = makeSession();
  await session.open();
  const transport = fake.transports[0];

  await session.write('rm -rf /\n', { source: 'human' });
  assert.equal(transport.writes.at(-1).toString('utf8'), 'rm -rf /\n');
  await session.close();
});

test('SshTerminalSession guard: typing a command character by character is caught on Enter', async () => {
  const { session, fake } = makeSession();
  await session.open();
  const transport = fake.transports[0];

  await session.write('rm -rf ', { source: 'agent' });
  await session.write('/', { source: 'agent' });
  await assert.rejects(
    session.write('\r', { source: 'agent' }),
    (error) => error.code === 'terminal/command-blocked',
  );
  assert.equal(transport.writes.some((buffer) => buffer.toString('utf8') === 'rm -rf /\r'), false);
  await session.close();
});

test('SshTerminalSession guard: C-class matches are logged and still written', async () => {
  const { session, fake, guard } = makeSession({ enabled: { A: true, B: false, C: true, custom: false } });
  await session.open();
  const transport = fake.transports[0];

  await session.write('cat ~/.ssh/id_ed25519\n', { source: 'agent' });
  assert.equal(transport.writes.at(-1).toString('utf8'), 'cat ~/.ssh/id_ed25519\n');
  assert.equal(guard.snapshot().counts.C1, 1);
  await session.close();
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SerialLogService } from '../host/serial-service.js';
import { SshTerminalSession } from '../host/ssh-terminal-session.js';
import { createSshTerminalTool } from '../host/ssh-tool.js';
import { createFakeTerminalTransportFactory } from './ssh-terminal-harness.mjs';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntil(predicate, timeoutMs = 1000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for condition');
    await delay(5);
  }
}

function createHarness({ humanIdleMs = 30, agentLeaseMs = 1000 } = {}) {
  const fake = createFakeTerminalTransportFactory();
  let nextId = 0;
  const service = new SerialLogService({
    createSshTerminalSession: (options) => new SshTerminalSession({
      ...options,
      humanIdleMs,
      agentLeaseMs,
      transportFactory: fake.factory,
    }),
    sshIdFactory: () => `ssh-${++nextId}`,
  });
  return { fake, service, tool: createSshTerminalTool({ service }) };
}

async function openTerminal(harness) {
  const session = await harness.service.openSshTerminal({ host: 'h', user: 'u', cols: 80, rows: 24 });
  return { session, transport: harness.fake.transports[0] };
}

test('ssh terminal ownership: human RPC input marks actor human and agent type/keys/exec return terminal/busy', async () => {
  const harness = createHarness({ humanIdleMs: 80 });
  const { session, transport } = await openTerminal(harness);

  await harness.service.writeTerminalInput(session.id, 'echo human');
  const state = session.getInfo().input;
  assert.equal(state.owner, 'human');
  assert.equal(state.humanActive, true);
  assert.equal(state.active.actor, 'human');
  const listed = harness.service.listSessions().find((entry) => entry.id === session.id);
  assert.equal(listed.input.owner, 'human');
  assert.equal(listed.inputOwner, 'human');
  assert.equal(listed.inputWaiting, 0);

  const typed = await harness.tool.execute({ action: 'type', text: ' rm -rf /', sessionId: session.id });
  assert.equal(typed.ok, false);
  assert.equal(typed.error.code, 'terminal/busy');
  assert.equal(typed.busy, true);
  assert.equal(typed.retryable, true);

  const keys = await harness.tool.execute({ action: 'keys', keys: ['Tab'], sessionId: session.id });
  assert.equal(keys.ok, false);
  assert.equal(keys.error.code, 'terminal/busy');

  const exec = await harness.tool.execute({ action: 'exec', command: 'ls', sessionId: session.id });
  assert.equal(exec.ok, false);
  assert.equal(exec.error.code, 'terminal/busy');

  assert.equal(transport.writtenText(), 'echo human', 'no agent byte may be inserted into the human command line');
  assert.equal(
    session.getSnapshot().lines.filter((line) => line.source === 'agent').length,
    0,
    'a blocked AI operation must not be audited as a sent command',
  );

  // Once the human has been idle past the configured window, AI input works
  // again only after it re-acquires ownership.
  await delay(100);
  const retried = await harness.tool.execute({ action: 'type', text: 'ls', sessionId: session.id });
  assert.equal(retried.ok, true);
  assert.equal(transport.writtenText(), 'echo humanls');
  assert.equal(session.getInfo().input.owner, null);

  await session.dispose();
});

test('ssh terminal ownership: AI operations are serialized — type waits until exec releases its lease', async () => {
  const harness = createHarness();
  const { session, transport } = await openTerminal(harness);

  const pendingExec = harness.tool.execute({
    action: 'exec',
    command: 'sleep 5',
    sentinelText: 'seq1',
    timeoutMs: 1000,
    sessionId: session.id,
  });
  await waitUntil(() => transport.writes.length === 1);

  const pendingType = harness.tool.execute({ action: 'type', text: 'echo next', sessionId: session.id });
  await waitUntil(() => session.getInfo().input.waiting.length === 1);
  await delay(10);

  assert.equal(transport.writes.length, 1, 'the queued type must not write while exec owns the PTY');
  const during = session.getInfo().input;
  assert.equal(during.owner, 'agent');
  assert.equal(during.active.operation, 'exec');
  assert.equal(during.waiting.length, 1);
  assert.equal(during.waiting[0].operation, 'type');

  transport.emitData('__DSH_EXEC_seq1_0__\r\ndev@host:~$ ');
  const execResult = await pendingExec;
  assert.equal(execResult.ok, true, JSON.stringify(execResult));
  const typeResult = await pendingType;
  assert.equal(typeResult.ok, true, JSON.stringify(typeResult));

  assert.equal(transport.writes.length, 2);
  assert.equal(transport.writes[1].toString('utf8'), 'echo next');
  assert.equal(session.getInfo().input.owner, null);

  await session.dispose();
});

test('ssh terminal ownership: a human keystroke during exec revokes the AI lease and fails exec with terminal/busy', async () => {
  const harness = createHarness({ humanIdleMs: 50 });
  const { session, transport } = await openTerminal(harness);

  const pendingExec = harness.tool.execute({
    action: 'exec',
    command: 'sleep 100',
    sentinelText: 'human1',
    timeoutMs: 1000,
    sessionId: session.id,
  });
  await waitUntil(() => transport.writes.length === 1);

  const inputFrames = [];
  session.subscribeOutput((frame) => {
    if (frame.type === 'input-state') inputFrames.push(frame);
  });

  await harness.service.writeTerminalInput(session.id, 'x');
  const result = await pendingExec;
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'terminal/busy');
  assert.equal(result.busy, true);
  assert.equal(transport.writes.length, 2, 'the human byte is the only additional write');
  assert.equal(transport.writes[1].toString('utf8'), 'x');

  const revoked = inputFrames.find((frame) => frame.event === 'agent-revoked');
  assert.ok(revoked, JSON.stringify(inputFrames));
  assert.equal(revoked.reason, 'human-priority');
  assert.equal(revoked.owner, 'human');
  assert.equal(revoked.active.actor, 'human');

  await session.dispose();
});

test('ssh terminal ownership: input-state frames expose agent running and waiting states to the terminal UI', async () => {
  const harness = createHarness();
  const { session, transport } = await openTerminal(harness);
  const frames = [];
  session.subscribeOutput((frame) => frames.push(frame));

  const typed = await harness.tool.execute({ action: 'type', text: 'echo hi', sessionId: session.id });
  assert.equal(typed.ok, true);
  await waitUntil(() => frames.some((frame) => frame.type === 'input-state' && frame.event === 'agent-released'));

  const acquired = frames.find((frame) => frame.type === 'input-state' && frame.event === 'agent-acquired');
  assert.ok(acquired, JSON.stringify(frames.map((frame) => frame.event)));
  assert.equal(acquired.owner, 'agent');
  assert.equal(acquired.active.actor, 'agent');
  assert.equal(acquired.active.operation, 'type');
  const released = frames.find((frame) => frame.type === 'input-state' && frame.event === 'agent-released');
  assert.equal(released.owner, null);
  assert.equal(released.active, null);
  assert.equal(transport.writtenText(), 'echo hi');

  await session.dispose();
});

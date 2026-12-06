import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TerminalInputArbiter } from '../host/terminal-input-arbiter.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function makeArbiter(overrides = {}) {
  return new TerminalInputArbiter({
    humanIdleMs: 20,
    agentLeaseMs: 1000,
    queueTimeoutMs: 500,
    ...overrides,
  });
}

function isBusy(reason = undefined) {
  return (error) => {
    assert.equal(error.code, 'terminal/busy');
    if (reason !== undefined) assert.equal(error.details?.reason, reason);
    return true;
  };
}

test('TerminalInputArbiter: a human keystroke revokes an active agent lease and wins the next write', async () => {
  const arbiter = makeArbiter();
  const lease = await arbiter.acquireAgent({ operation: 'exec', kind: 'exec', label: 'long command' });
  assert.equal(arbiter.getState().owner, 'agent');
  assert.equal(arbiter.getState().active.operation, 'exec');

  const revocations = [];
  lease.onRevoked((reason) => revocations.push(reason));

  const written = [];
  const humanResult = await arbiter.writeHuman(async () => {
    written.push('human');
    return 'human-ok';
  });
  assert.equal(humanResult, 'human-ok');
  assert.deepEqual(written, ['human']);
  assert.equal(lease.revoked, true);
  assert.deepEqual(revocations, ['human-priority']);

  await assert.rejects(
    lease.write(async () => written.push('stale-agent')),
    isBusy('stale-lease'),
  );
  const state = arbiter.getState();
  assert.equal(state.owner, 'human');
  assert.equal(state.humanActive, true);
  assert.equal(state.active.actor, 'human');
  assert.equal(state.queueLength, 0);
});

test('TerminalInputArbiter: an agent operation during fresh human input is terminal/busy by default and can queue explicitly', async () => {
  const arbiter = makeArbiter({ humanIdleMs: 30 });
  await arbiter.writeHuman(async () => 'h1');

  await assert.rejects(
    arbiter.acquireAgent({ operation: 'type', queue: 'auto' }),
    isBusy('human-priority'),
  );
  await assert.rejects(
    arbiter.acquireAgent({ operation: 'keys', queue: false }),
    isBusy('human-priority'),
  );

  const pending = arbiter.acquireAgent({ operation: 'type', label: 'queued type', queue: true });
  let settled = false;
  pending.then(() => {
    settled = true;
  });
  await delay(5);
  assert.equal(settled, false, 'a queued agent operation must wait while the human is active');
  assert.equal(arbiter.getState().owner, 'human');
  assert.equal(arbiter.getState().waiting.length, 1);
  assert.equal(arbiter.getState().waiting[0].operation, 'type');

  const lease = await pending;
  assert.equal(arbiter.getState().owner, 'agent');
  assert.equal(arbiter.getState().waiting.length, 0);
  lease.release();
});

test('TerminalInputArbiter: multiple agent operations run in FIFO order and never write concurrently', async () => {
  const arbiter = makeArbiter();
  const order = [];

  const first = await arbiter.acquireAgent({ operation: 'exec', label: 'first' });
  const secondPromise = arbiter.acquireAgent({ operation: 'type', label: 'second' });
  let secondSettled = false;
  secondPromise.then(() => {
    secondSettled = true;
  });
  await delay(5);
  assert.equal(secondSettled, false, 'the second agent operation must wait for the first lease');
  assert.equal(arbiter.getState().waiting.length, 1);

  await first.write(async () => order.push('first'));
  first.release('completed');
  const second = await secondPromise;
  await second.write(async () => order.push('second'));
  second.release('completed');

  assert.deepEqual(order, ['first', 'second']);
  assert.equal(arbiter.getState().owner, null);
});

test('TerminalInputArbiter: lease watchdog releases a stuck owner and admits the queue', async () => {
  const arbiter = makeArbiter({ agentLeaseMs: 40, humanIdleMs: 50 });
  const first = await arbiter.acquireAgent({ operation: 'exec' });
  const secondPromise = arbiter.acquireAgent({ operation: 'type', queue: true });
  assert.equal(arbiter.getState().waiting.length, 1);

  await delay(55);
  assert.equal(first.revoked, true);
  assert.equal(first.revokedReason, 'lease-expired');
  const second = await secondPromise;
  assert.equal(arbiter.getState().owner, 'agent');
  second.release();
});

test('TerminalInputArbiter: human bytes stay before agent bytes in final PTY write order', async () => {
  const arbiter = makeArbiter({ humanIdleMs: 25 });
  const writes = [];
  const execLease = await arbiter.acquireAgent({ operation: 'exec' });
  await execLease.write(async () => writes.push('exec-command'));

  await arbiter.writeHuman(async () => writes.push('human-key'));
  execLease.release('completed');

  await delay(5);
  assert.deepEqual(writes, ['exec-command', 'human-key'], 'an agent write must not run while human input is fresh');

  await delay(30);
  const lease = await arbiter.acquireAgent({ operation: 'type' });
  await lease.write(async () => writes.push('agent-type'));
  lease.release('completed');
  assert.deepEqual(writes, ['exec-command', 'human-key', 'agent-type']);
});

test('TerminalInputArbiter: a human keystroke cancels queued agent operations so they must re-acquire', async () => {
  const arbiter = makeArbiter({ humanIdleMs: 20 });
  const first = await arbiter.acquireAgent({ operation: 'exec' });
  const queued = arbiter.acquireAgent({ operation: 'type', queue: true });
  assert.equal(arbiter.getState().waiting.length, 1);

  await arbiter.writeHuman(async () => 'h');
  await assert.rejects(queued, isBusy('human-priority'));
  assert.equal(arbiter.getState().waiting.length, 0);
  assert.equal(first.revoked, true);

  const retried = await arbiter.acquireAgent({ operation: 'type', queue: true });
  assert.equal(arbiter.getState().owner, 'agent');
  retried.release('completed');
});

test('TerminalInputArbiter: state subscribers see ownership transitions and queue visibility', async () => {
  const arbiter = makeArbiter({ humanIdleMs: 25 });
  const frames = [];
  const unsubscribe = arbiter.subscribe((frame) => frames.push(frame));

  const lease = await arbiter.acquireAgent({ operation: 'exec', label: 'echo hi' });
  const queued = arbiter.acquireAgent({ operation: 'type', queue: true });
  assert.equal(arbiter.getState().waiting.length, 1);
  await arbiter.writeHuman(async () => 'x');
  await assert.rejects(arbiter.acquireAgent({ operation: 'keys', queue: false }), isBusy());
  await assert.rejects(queued, isBusy('human-priority'));

  await delay(30);
  const next = await arbiter.acquireAgent({ operation: 'input' });
  next.release('completed');

  const events = frames.map((frame) => frame.event);
  assert.ok(events.includes('agent-acquired'), JSON.stringify(events));
  assert.ok(events.includes('agent-queued'), JSON.stringify(events));
  assert.ok(events.includes('agent-revoked'), JSON.stringify(events));
  assert.ok(events.includes('agent-released'), JSON.stringify(events));

  const revoked = frames.find((frame) => frame.event === 'agent-revoked');
  assert.equal(revoked.reason, 'human-priority');
  assert.equal(revoked.owner, 'human');
  assert.equal(revoked.active.actor, 'human');
  assert.equal(revoked.waiting.length, 0);

  unsubscribe();
});

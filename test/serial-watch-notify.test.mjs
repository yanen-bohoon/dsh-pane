import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSerialWatchNotifier } from '../host/serial-watch-notify.js';

function fakeAgents() {
  const agents = new Map();
  return {
    agents,
    get: (id) => agents.get(id) ?? undefined,
  };
}

test('serial_watch notifier: followup delivers a user message to the creating DSH session', () => {
  const registry = fakeAgents();
  const calls = [];
  registry.agents.set('dsh-1', { followup: (message) => calls.push(message) });
  const notify = createSerialWatchNotifier({ agents: registry, randomUUID: () => 'msg-1' });

  const delivered = notify({
    kind: 'match',
    watch: {
      dshSessionId: 'dsh-1',
      sessionId: 'serial-log-1',
      pattern: 'RX_PKT',
      lastMatch: 'RX_PKT type=0x30 crc=OK',
      timeoutMs: 21600000,
    },
  });

  assert.equal(delivered, true);
  assert.deepEqual(calls[0], {
    id: 'msg-1',
    role: 'user',
    content: [{ type: 'text', text: '[IO Workbench serial-log-1] RX_PKT type=0x30 crc=OK' }],
    source: { kind: 'user' },
  });
});

test('serial_watch notifier: timeout message names the timeout and last match', () => {
  const registry = fakeAgents();
  const calls = [];
  registry.agents.set('dsh-1', { followup: (message) => calls.push(message) });
  const notify = createSerialWatchNotifier({ agents: registry, randomUUID: () => 'msg-2' });

  notify({
    kind: 'timeout',
    watch: {
      dshSessionId: 'dsh-1',
      sessionId: 'serial-log-1',
      pattern: 'RX_PKT',
      lastMatch: null,
      timeoutMs: 600000,
    },
  });

  assert.match(calls[0].content[0].text, /watch timeout after 600000ms; last: \(none\)/);
});

test('serial_watch notifier: missing session or agent is a no-op', () => {
  const notify = createSerialWatchNotifier({ agents: fakeAgents() });

  assert.equal(notify({ kind: 'match', watch: { dshSessionId: null, sessionId: 's', pattern: 'X' } }), false);
  assert.equal(notify({ kind: 'match', watch: { dshSessionId: 'missing', sessionId: 's', pattern: 'X' } }), false);
});

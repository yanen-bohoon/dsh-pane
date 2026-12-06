import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SshTerminalArchiveStore } from '../host/ssh-terminal-archive.js';

function createDocumentStore(initial = undefined) {
  let current = initial;
  return {
    get current() {
      return current;
    },
    async read() {
      return current === undefined ? undefined : structuredClone(current);
    },
    async write(value) {
      current = structuredClone(value);
    },
  };
}

function archive(sessionId, closedAt, lines = ['prompt', 'output']) {
  return {
    sessionId,
    host: 'example.com',
    user: 'dev',
    port: 22,
    label: 'dev@example.com',
    origin: 'ai',
    closedAt,
    cols: 80,
    rows: 24,
    ansi: 'ansi',
    lines,
  };
}

test('SshTerminalArchiveStore: records, reads and orders closed terminal sessions', async () => {
  const documents = createDocumentStore();
  const store = new SshTerminalArchiveStore({ documentStore: documents });

  await store.record(archive('ssh-1', 100, ['first']));
  await store.record(archive('ssh-2', 200, ['second']));

  const first = await store.get('ssh-1');
  assert.equal(first.sessionId, 'ssh-1');
  assert.deepEqual(first.lines, ['first']);
  assert.equal(first.transport, 'ssh');

  const listed = await store.list();
  assert.deepEqual(listed.map(item => item.sessionId), ['ssh-2', 'ssh-1']);
  assert.equal(await store.get('missing'), null);
  assert.equal(await store.get(''), null);
});

test('SshTerminalArchiveStore: keeps the newest twenty records', async () => {
  const documents = createDocumentStore();
  const store = new SshTerminalArchiveStore({ documentStore: documents });
  for (let index = 0; index < 25; index += 1) {
    await store.record(archive(`ssh-${index}`, index));
  }
  const listed = await store.list();
  assert.equal(listed.length, 20);
  assert.equal(listed[0].sessionId, 'ssh-24');
  assert.equal(listed.at(-1).sessionId, 'ssh-5');
});

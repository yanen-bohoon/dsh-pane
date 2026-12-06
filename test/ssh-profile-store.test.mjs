import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { SshKeyStore } from '../host/ssh-key-store.js';
import { SshProfileStore } from '../host/ssh-profile-store.js';
import { SshStorageError } from '../host/ssh-storage.js';
import {
  createClock,
  createFakeDocumentStore,
  createFakeFileSystem,
  createFakeSecretStore,
} from './ssh-store-harness.mjs';

const FINGERPRINT = 'SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

function profileEnvironment({ keyStore = null, document = undefined, start = 1000 } = {}) {
  const clock = createClock(start);
  const documents = createFakeDocumentStore(document);
  let next = 0;
  const store = new SshProfileStore({
    documentStore: documents,
    keyStore,
    now: clock.now,
    idFactory: () => `profile-test-${++next}`,
  });
  return { store, documents, clock };
}

test('SshProfileStore: profile CRUD, defaults, editing, and lastConnectedAt', async () => {
  const { store, clock } = profileEnvironment();
  const created = await store.create('project-a', {
    alias: 'dev board',
    host: '192.168.1.20',
    port: 2222,
    user: 'root',
    authMode: 'managed',
    keyId: 'key-test-1',
    hostKeyPolicy: 'dev-auto',
  });
  assert.equal(created.id, 'profile-test-1');
  assert.equal(created.projectKey, 'project-a');
  assert.equal(created.alias, 'dev board');
  assert.equal(created.port, 2222);
  assert.equal(created.authMode, 'managed');
  assert.equal(created.keyId, 'key-test-1');
  assert.equal(created.identityFile, null);
  assert.equal(created.hostKeyFingerprint, null);
  assert.equal(created.hostKeyPolicy, 'dev-auto');
  assert.equal(created.keyState, 'ready');
  assert.equal(created.lastConnectedAt, null);
  assert.equal(created.createdAt, 1000);
  assert.equal(created.updatedAt, 1000);
  assert.deepEqual(await store.get('project-a', created.id), created);

  clock.set(2000);
  const renamed = await store.update('project-a', created.id, { alias: 'lab board' });
  assert.equal(renamed.alias, 'lab board');
  assert.equal(renamed.updatedAt, 2000);

  const fingerprinted = await store.update('project-a', created.id, { hostKeyFingerprint: FINGERPRINT });
  assert.equal(fingerprinted.hostKeyFingerprint, FINGERPRINT);

  clock.set(3000);
  const moved = await store.update('project-a', created.id, { host: '192.168.1.21' });
  assert.equal(moved.host, '192.168.1.21');
  assert.equal(moved.hostKeyFingerprint, null, 'an endpoint change clears the stale host-key fingerprint');

  const connected = await store.touchConnected('project-a', created.id, 4000);
  assert.equal(connected.lastConnectedAt, 4000);
  assert.equal(connected.updatedAt, 3000, 'a connection does not count as a config edit');
  assert.equal((await store.list('project-a')).length, 1);

  const deleted = await store.delete('project-a', created.id);
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.keyCleanup, 'skipped');
  assert.deepEqual(await store.list('project-a'), []);
  assert.equal(await store.get('project-a', created.id), null);
});

test('SshProfileStore: projects cannot see, edit, or delete each other profiles', async () => {
  const { store } = profileEnvironment();
  const first = await store.create('project-a', { alias: 'a-board', host: '10.0.0.1', user: 'root' });
  const second = await store.create('project-b', { alias: 'b-board', host: '10.0.0.2', user: 'root' });

  const listA = await store.list('project-a');
  const listB = await store.list('project-b');
  assert.deepEqual(listA.map((profile) => profile.id), [first.id]);
  assert.deepEqual(listB.map((profile) => profile.id), [second.id]);
  assert.deepEqual((await store.list('project-c')), []);
  assert.equal(await store.get('project-a', second.id), null);
  assert.equal(await store.get('project-b', first.id), null);

  await assert.rejects(
    store.update('project-b', first.id, { alias: 'hijacked' }),
    (error) => error.code === 'ssh/profile-not-found',
  );
  await assert.rejects(
    store.delete('project-b', first.id),
    (error) => error.code === 'ssh/profile-not-found',
  );
  assert.equal((await store.get('project-a', first.id)).alias, 'a-board');
});

test('SshProfileStore: deleting a profile deletes its active managed key and retains retired keys', async () => {
  const clock = createClock(1000);
  const secretStore = createFakeSecretStore();
  let nextKey = 0;
  const keyStore = new SshKeyStore({
    secretStore,
    now: clock.now,
    idFactory: () => `key-${++nextKey}`,
  });
  const activeKey = await keyStore.generateKey();
  const retiredKey = await keyStore.generateKey();
  await keyStore.retire(retiredKey.id);

  const { store } = profileEnvironment({ keyStore, start: 2000 });
  const activeProfile = await store.create('project-a', {
    alias: 'active',
    host: '10.0.0.3',
    user: 'root',
    authMode: 'managed',
    keyId: activeKey.id,
  });
  const retiredProfile = await store.create('project-a', {
    alias: 'retired',
    host: '10.0.0.4',
    user: 'root',
    authMode: 'managed',
    keyId: retiredKey.id,
  });

  const activeResult = await store.delete('project-a', activeProfile.id);
  assert.equal(activeResult.keyCleanup, 'deleted');
  assert.equal(activeResult.keyDeleted, true);
  assert.equal(await keyStore.hasKey(activeKey.id), false);

  const retiredResult = await store.delete('project-a', retiredProfile.id);
  assert.equal(retiredResult.keyCleanup, 'retained');
  assert.equal(retiredResult.keyRetained, true);
  assert.equal((await keyStore.getPublicKey(retiredKey.id)).state, 'retired');
});

test('SshProfileStore: an active key referenced by another profile is not deleted', async () => {
  const secretStore = createFakeSecretStore();
  const keyStore = new SshKeyStore({ secretStore, idFactory: () => 'key-shared-1' });
  const sharedKey = await keyStore.generateKey();
  const { store } = profileEnvironment({ keyStore });
  const first = await store.create('project-a', {
    alias: 'first', host: '10.0.0.5', user: 'root', authMode: 'managed', keyId: sharedKey.id,
  });
  await store.create('project-b', {
    alias: 'second', host: '10.0.0.6', user: 'root', authMode: 'managed', keyId: sharedKey.id,
  });

  const result = await store.delete('project-a', first.id);
  assert.equal(result.keyCleanup, 'retained');
  assert.equal(await keyStore.hasKey(sharedKey.id), true);
});

test('SshProfileStore: missing storage is empty and corrupt storage is an error', async () => {
  const missing = new SshProfileStore({ documentStore: createFakeDocumentStore() });
  assert.deepEqual(await missing.list('project-a'), []);

  const corruptVersion = new SshProfileStore({
    documentStore: createFakeDocumentStore({ version: 99, projects: {} }),
  });
  await assert.rejects(corruptVersion.list('project-a'), (error) => error.code === 'ssh/profile-store-corrupt');

  const corruptRead = new SshProfileStore({
    documentStore: {
      async read() {
        throw new SshStorageError('ssh/storage-corrupt', 'bad file');
      },
      async write() {},
    },
  });
  await assert.rejects(corruptRead.list('project-a'), (error) => error.code === 'ssh/profile-store-corrupt');

  const malformedProfile = new SshProfileStore({
    documentStore: createFakeDocumentStore({
      version: 1,
      projects: {
        'project-a': {
          profiles: {
            'profile-test-1': { id: 'profile-test-1', projectKey: 'project-a' },
          },
        },
      },
    }),
  });
  await assert.rejects(malformedProfile.list('project-a'), (error) => error.code === 'ssh/profile-store-corrupt');
});

test('SshProfileStore: file fallback round-trips profiles and reports corrupt files', async () => {
  const fileSystem = createFakeFileSystem();
  const clock = createClock(1000);
  let next = 0;
  const store = new SshProfileStore({
    dataDir: 'fake-dsh-home',
    fileSystem,
    now: clock.now,
    idFactory: () => `profile-file-${++next}`,
  });
  const created = await store.create('project-file', {
    alias: 'file board',
    host: '10.0.0.7',
    user: 'root',
    authMode: 'managed',
    keyId: 'key-file-1',
  });
  const path = join('fake-dsh-home', 'ssh-profiles.json');
  const persisted = JSON.parse(fileSystem.files.get(path));
  assert.equal(persisted.projects['project-file'].profiles[created.id].alias, 'file board');
  assert.equal(fileSystem.writes.at(-1).mode, 0o600);
  assert.equal(JSON.stringify(persisted).includes('PRIVATE KEY'), false);

  const reopened = new SshProfileStore({ dataDir: 'fake-dsh-home', fileSystem });
  assert.deepEqual((await reopened.list('project-file')).map((profile) => profile.id), [created.id]);

  fileSystem.files.set(path, '{corrupt');
  await assert.rejects(reopened.list('project-file'), (error) => error.code === 'ssh/profile-store-corrupt');
});

test('SshProfileStore: validates connections, store-owned fields, and unknown fields', async () => {
  const { store } = profileEnvironment();
  await assert.rejects(
    store.create('project-a', { host: '10.0.0.1', user: 'root', port: 0 }),
    (error) => error.code === 'ssh/profile-invalid',
  );
  await assert.rejects(
    store.create('project-a', { id: 'profile-made-up', host: '10.0.0.1', user: 'root' }),
    (error) => error.code === 'ssh/profile-invalid',
  );
  await assert.rejects(
    store.create('project-a', { host: '10.0.0.1', user: 'root', surprise: true }),
    (error) => error.code === 'ssh/profile-invalid',
  );
  const external = await store.create('project-a', {
    alias: 'external',
    host: '10.0.0.1',
    user: 'root',
    authMode: 'external-key',
    identityFile: 'C:\\Users\\tester\\.ssh\\id_ed25519',
  });
  assert.equal(external.authMode, 'external');
  assert.equal(external.identityFile, 'C:\\Users\\tester\\.ssh\\id_ed25519');
  await assert.rejects(store.delete('project-a', 'profile-missing'), (error) => error.code === 'ssh/profile-not-found');
});

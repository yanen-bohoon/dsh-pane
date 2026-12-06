import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { HostKeyVerifier } from '../host/host-key-verifier.js';
import { SshStorageError } from '../host/ssh-storage.js';
import { createClock, createFakeDocumentStore, createFakeFileSystem } from './ssh-store-harness.mjs';

const FP1 = 'SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const FP2 = 'SHA256:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const FP3 = 'SHA256:CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';

function verifierEnvironment({ document = undefined, start = 1000 } = {}) {
  const clock = createClock(start);
  const documents = createFakeDocumentStore(document);
  const verifier = new HostKeyVerifier({ documentStore: documents, now: clock.now });
  return { verifier, documents, clock };
}

test('HostKeyVerifier: first use is TOFU and a matching fingerprint passes', async () => {
  const { verifier } = verifierEnvironment();
  const first = await verifier.verify({ host: '192.168.1.10', fingerprint: FP1 });
  assert.equal(first.ok, true);
  assert.equal(first.firstUse, true);
  assert.equal(first.changed, false);
  assert.equal(first.fingerprint, FP1);
  assert.equal(first.port, 22);

  const second = await verifier.verify({ host: '192.168.1.10', port: 22, fingerprint: FP1 });
  assert.equal(second.firstUse, false);
  assert.equal(second.changed, false);

  const otherEndpoint = await verifier.verify({ host: '192.168.1.10', port: 2222, fingerprint: FP2 });
  assert.equal(otherEndpoint.firstUse, true);

  const remembered = await verifier.getFingerprint('192.168.1.10', 22);
  assert.equal(remembered.fingerprint, FP1);
  assert.equal(remembered.firstSeenAt, 1000);
  assert.deepEqual(await verifier.getFingerprint('192.168.1.10', 23), null);
});

test('HostKeyVerifier: dev-auto change updates the fingerprint and emits an old/new SHA256 event', async () => {
  const { verifier, documents, clock } = verifierEnvironment();
  await verifier.verify({ host: 'board.local', fingerprint: FP1 });
  const events = [];
  const unsubscribe = verifier.subscribe((event) => events.push(event));
  clock.set(2000);

  const changed = await verifier.verify({
    host: 'board.local',
    fingerprint: FP2,
    profileId: 'profile-1',
    projectKey: 'project-a',
    sessionId: 'session-1',
  });
  assert.equal(changed.firstUse, false);
  assert.equal(changed.changed, true);
  assert.equal(changed.previousFingerprint, FP1);
  assert.equal(changed.fingerprint, FP2);
  assert.equal(changed.event.type, 'ssh/host-key-auto-updated');
  assert.equal(changed.event.result, 'auto-accepted');
  assert.equal(changed.event.oldFingerprint, FP1);
  assert.equal(changed.event.newFingerprint, FP2);
  assert.equal(changed.event.at, 2000);
  assert.equal(changed.event.profileId, 'profile-1');
  assert.equal(changed.event.projectKey, 'project-a');
  assert.equal(changed.event.sessionId, 'session-1');
  assert.deepEqual(events, [changed.event]);

  const history = await verifier.listChanges({ profileId: 'profile-1' });
  assert.equal(history.length, 1);
  assert.deepEqual(history[0], changed.event);
  assert.deepEqual(await verifier.listChanges({ host: 'other.local' }), []);

  assert.equal((await verifier.getFingerprint('board.local')).fingerprint, FP2);
  assert.equal((await verifier.verify({ host: 'board.local', fingerprint: FP2 })).changed, false);

  const reopened = new HostKeyVerifier({ documentStore: documents });
  assert.equal((await reopened.getFingerprint('board.local')).fingerprint, FP2);
  assert.equal((await reopened.listChanges()).length, 1);
  unsubscribe();
});

test('HostKeyVerifier: strict rejects a changed host key without replacing the trusted value', async () => {
  const { verifier } = verifierEnvironment();
  await verifier.verify({ host: 'strict.local', fingerprint: FP1 });

  await assert.rejects(
    verifier.verify({ host: 'strict.local', fingerprint: FP2, policy: 'strict' }),
    (error) => {
      assert.equal(error.code, 'ssh/host-key-verification-failed');
      assert.equal(error.details.oldFingerprint, FP1);
      assert.equal(error.details.newFingerprint, FP2);
      assert.equal(error.details.reason, 'host-key-changed');
      return true;
    },
  );
  assert.equal((await verifier.getFingerprint('strict.local')).fingerprint, FP1);
  assert.deepEqual(await verifier.listChanges(), []);

  const firstStrict = await verifier.verify({ host: 'unknown.local', fingerprint: FP3, policy: 'strict' });
  assert.equal(firstStrict.firstUse, true, 'first contact remains TOFU even under a future strict policy');
});

test('HostKeyVerifier: remember() pins a fingerprint for the future strict enrollment seam', async () => {
  const { verifier } = verifierEnvironment();
  const pinned = await verifier.remember({ host: 'pinned.local', port: 2200, fingerprint: FP1 });
  assert.equal(pinned.fingerprint, FP1);
  assert.equal((await verifier.verify({ host: 'pinned.local', port: 2200, fingerprint: FP1, policy: 'strict' })).firstUse, false);
  await assert.rejects(
    verifier.verify({ host: 'pinned.local', port: 2200, fingerprint: FP2, policy: 'strict' }),
    (error) => error.code === 'ssh/host-key-verification-failed',
  );
});

test('HostKeyVerifier: missing, malformed, and corrupt fingerprints are explicit errors', async () => {
  const { verifier } = verifierEnvironment();
  await assert.rejects(
    verifier.verify({ host: 'h' }),
    (error) => error.code === 'ssh/host-key-missing',
  );
  await assert.rejects(
    verifier.verify({ host: 'h', fingerprint: 'MD5:abcd' }),
    (error) => error.code === 'ssh/host-key-fingerprint-invalid',
  );
  await assert.rejects(
    verifier.verify({ host: 'h', fingerprint: FP1, policy: 'permissive' }),
    (error) => error.code === 'ssh/validation-failed',
  );

  const missingFingerprintRecord = verifierEnvironment({
    document: { version: 1, hosts: { 'h|22': { updatedAt: 1 } }, events: [] },
  }).verifier;
  await assert.rejects(
    missingFingerprintRecord.verify({ host: 'h', fingerprint: FP1 }),
    (error) => error.code === 'ssh/host-key-store-corrupt',
  );

  const corruptRead = new HostKeyVerifier({
    documentStore: {
      async read() {
        throw new SshStorageError('ssh/storage-corrupt', 'bad');
      },
      async write() {},
    },
  });
  await assert.rejects(
    corruptRead.verify({ host: 'h', fingerprint: FP1 }),
    (error) => error.code === 'ssh/host-key-store-corrupt',
  );
});

test('HostKeyVerifier: file fallback works through the injected fake file system', async () => {
  const fileSystem = createFakeFileSystem();
  const verifier = new HostKeyVerifier({ dataDir: 'fake-dsh-home', fileSystem, now: createClock(500).now });
  await verifier.verify({ host: 'file.local', fingerprint: FP1 });
  const path = join('fake-dsh-home', 'ssh-host-keys.json');
  const persisted = JSON.parse(fileSystem.files.get(path));
  assert.equal(persisted.hosts['file.local|22'].fingerprint, FP1);
  assert.equal(fileSystem.writes.at(-1).mode, 0o600);
  const reopened = new HostKeyVerifier({ dataDir: 'fake-dsh-home', fileSystem });
  assert.equal((await reopened.getFingerprint('file.local')).fingerprint, FP1);
});

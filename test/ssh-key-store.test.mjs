import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import ssh2 from 'ssh2';
import {
  DshCredentialSecretStore,
  JsonFileSecretStore,
  SshKeyStore,
  computeSshFingerprint,
  normalizeSha256Fingerprint,
} from '../host/ssh-key-store.js';
import { resolveSshDataDirectory } from '../host/ssh-storage.js';
import {
  createClock,
  createFakeDshCredentials,
  createFakeFileSystem,
  createFakeSecretStore,
  parseEd25519PublicKey,
} from './ssh-store-harness.mjs';

const TEST_VECTOR_PUBLIC_KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA747fmRMaDtYBTUveDZJnXSBANjbjQhZNy/UD5WNyge io-workbench-test-vector';
const TEST_VECTOR_FINGERPRINT = 'SHA256:vUmjtBSixfF1GQ96nee2vIy9rEOR5W3MIHT2KEFfm6M';
const { utils: ssh2Utils } = ssh2;

function keyStoreEnvironment(overrides = {}) {
  const clock = createClock(1000);
  const secretStore = createFakeSecretStore();
  let next = 0;
  const store = new SshKeyStore({
    secretStore,
    now: clock.now,
    idFactory: () => `key-test-${++next}`,
    ...overrides,
  });
  return { store, secretStore, clock };
}

test('SshKeyStore: generates matching Ed25519 keys with stable SHA256 fingerprints', async () => {
  const { store } = keyStoreEnvironment();
  const key = await store.generateKey({ comment: 'dev-board' });

  assert.equal(key.algorithm, 'ssh-ed25519');
  assert.equal(key.state, 'active');
  assert.equal(key.createdAt, 1000);
  assert.match(key.publicKey, /^ssh-ed25519 [A-Za-z0-9+/]+=* dev-board$/u);
  assert.equal(key.fingerprint, computeSshFingerprint(key.publicKey));
  assert.equal(normalizeSha256Fingerprint(key.fingerprint), key.fingerprint);

  const publicParts = parseEd25519PublicKey(key.publicKey);
  assert.equal(publicParts.algorithm, 'ssh-ed25519');
  let privatePem;
  await store.withPrivateKey(key.id, (pem) => {
    privatePem = Buffer.from(pem);
  });
  assert.match(privatePem.toString('utf8'), /^-----BEGIN OPENSSH PRIVATE KEY-----/u);
  const parsed = ssh2Utils.parseKey(privatePem);
  assert.equal(parsed instanceof Error, false);
  assert.equal(parsed.type, 'ssh-ed25519');
  assert.ok(Buffer.compare(parsed.getPublicSSH(), publicParts.blob) === 0, 'private key belongs to the stored public key');

  const second = await store.generateKey();
  assert.notEqual(second.id, key.id);
  assert.notEqual(second.fingerprint, key.fingerprint);

  const used = await store.markUsed(key.id, 2000);
  assert.equal(used.lastUsedAt, 2000);
  const retired = await store.retire(key.id);
  assert.equal(retired.state, 'retired');
  assert.equal(retired.retiredAt, 1000);
  const activeOnly = await store.listKeys({ includeRetired: false });
  assert.deepEqual(activeOnly.map((entry) => entry.id), [second.id]);
  assert.equal((await store.listKeys()).length, 2);
});

test('SshKeyStore: a static public key vector produces the ssh-keygen SHA256 fingerprint', () => {
  assert.equal(computeSshFingerprint(TEST_VECTOR_PUBLIC_KEY), TEST_VECTOR_FINGERPRINT);
  assert.equal(normalizeSha256Fingerprint(`sha256:${TEST_VECTOR_FINGERPRINT.slice(7)}`), TEST_VECTOR_FINGERPRINT);
  assert.equal(normalizeSha256Fingerprint('SHA256:not-base64'), null);
  assert.equal(normalizeSha256Fingerprint(undefined), null);
});

test('SshKeyStore: persists only an encrypted private-key blob and public APIs never expose it', async () => {
  const { store, secretStore } = keyStoreEnvironment();
  const key = await store.generateKey();

  const storedText = secretStore.secrets.get(`ssh-managed-key-${key.id}`);
  assert.equal(typeof storedText, 'string');
  assert.equal(storedText.includes('BEGIN PRIVATE KEY'), false);
  const stored = JSON.parse(storedText);
  assert.ok(stored.encryptedPrivateKey);
  assert.equal(stored.encryptedPrivateKey.v, 1);
  assert.equal(typeof stored.encryptedPrivateKey.iv, 'string');
  assert.equal(typeof stored.encryptedPrivateKey.tag, 'string');
  assert.equal(typeof stored.encryptedPrivateKey.ciphertext, 'string');
  assert.equal(stored.publicKey, key.publicKey);

  let plaintextPem;
  await store.withPrivateKey(key.id, (pem) => {
    plaintextPem = pem.toString('utf8');
  });
  assert.equal(storedText.includes(plaintextPem), false);

  const publicView = await store.getPublicKey(key.id);
  assert.equal(JSON.stringify(publicView).includes('PRIVATE KEY'), false);
  assert.equal(JSON.stringify(publicView).includes('encryptedPrivateKey'), false);
  assert.equal(Object.hasOwn(publicView, 'privateKey'), false);
  const listed = await store.listKeys();
  assert.equal(JSON.stringify(listed).includes('encryptedPrivateKey'), false);
});

test('SshKeyStore: decrypt failures and corrupt/missing records return stable codes without leaking material', async () => {
  const { store, secretStore } = keyStoreEnvironment();
  const key = await store.generateKey();
  const recordId = `ssh-managed-key-${key.id}`;
  const record = JSON.parse(secretStore.secrets.get(recordId));
  const originalCiphertext = record.encryptedPrivateKey.ciphertext;
  record.encryptedPrivateKey.ciphertext = Buffer.from('broken').toString('base64');
  secretStore.secrets.set(recordId, JSON.stringify(record));

  await assert.rejects(
    store.withPrivateKey(key.id, () => {}),
    (error) => {
      assert.equal(error.code, 'ssh/key-decrypt-failed');
      assert.equal(error.message.includes(originalCiphertext), false);
      assert.equal(error.message.includes('BEGIN PRIVATE KEY'), false);
      return true;
    },
  );

  secretStore.secrets.set('ssh-managed-key-key-broken', '{not json');
  await assert.rejects(store.getPublicKey('key-broken'), (error) => error.code === 'ssh/key-store-corrupt');

  const { store: secondStore, secretStore: secondSecrets } = keyStoreEnvironment();
  const secondKey = await secondStore.generateKey();
  const secondRecord = JSON.parse(secondSecrets.secrets.get(`ssh-managed-key-${secondKey.id}`));
  secondRecord.fingerprint = TEST_VECTOR_FINGERPRINT;
  secondSecrets.secrets.set(`ssh-managed-key-${secondKey.id}`, JSON.stringify(secondRecord));
  await assert.rejects(secondStore.getPublicKey(secondKey.id), (error) => error.code === 'ssh/key-store-corrupt');

  await assert.rejects(store.getPublicKey('key-missing'), (error) => error.code === 'ssh/key-not-found');
  assert.equal(await store.delete('key-missing'), false);
  await assert.rejects(store.retire('key-missing'), (error) => error.code === 'ssh/key-not-found');

  const generationFailure = new SshKeyStore({
    secretStore: createFakeSecretStore(),
    generateKeyPair: () => {
      throw new Error('entropy unavailable for secret-value-that-must-not-leak');
    },
  });
  await assert.rejects(
    generationFailure.generateKey(),
    (error) => {
      assert.equal(error.code, 'ssh/key-generation-failed');
      assert.equal(error.message.includes('entropy unavailable'), false);
      return true;
    },
  );

  const unavailableStore = new SshKeyStore({
    secretStore: {
      async readSecret() {
        throw new Error('disk path with secret-value-that-must-not-leak');
      },
      async writeSecret() {},
      async deleteSecret() {},
      async listSecrets() {
        return [];
      },
    },
  });
  await assert.rejects(
    unavailableStore.getPublicKey('key-unavailable'),
    (error) => {
      assert.equal(error.code, 'ssh/key-store-unavailable');
      assert.equal(error.message.includes('secret-value-that-must-not-leak'), false);
      return true;
    },
  );
});

test('SshKeyStore: DSH credential store records carry opaque encrypted payloads under valid keys', async () => {
  const credentials = createFakeDshCredentials();
  const store = new SshKeyStore({
    credentials,
    idFactory: () => 'key-adapter-1',
    now: createClock(500).now,
  });
  const key = await store.generateKey({ comment: 'adapter-board' });

  const names = [...credentials.records.keys()].sort();
  assert.deepEqual(names, [
    'io-workbench/ssh-key-master',
    'io-workbench/ssh-managed-key-key-adapter-1',
  ]);
  for (const [keyName, record] of credentials.records) {
    assert.equal(record.kind, 'grant');
    assert.equal(typeof record.payload.value, 'string');
    assert.equal(record.payload.value.includes('BEGIN PRIVATE KEY'), false, keyName);
  }

  const adapter = new DshCredentialSecretStore(credentials);
  assert.equal(await adapter.readSecret('ssh-managed-key-key-adapter-1'), credentials.records.get(
    'io-workbench/ssh-managed-key-key-adapter-1',
  ).payload.value);
  const reopened = new SshKeyStore({ credentials });
  assert.equal((await reopened.getPublicKey(key.id)).fingerprint, key.fingerprint);
});

test('JsonFileSecretStore: fallback uses owner-only atomic writes, round-trips, and rejects corrupt files', async () => {
  const fileSystem = createFakeFileSystem();
  const path = join('fake-dsh-home', 'ssh-key-secrets.json');
  const secrets = new JsonFileSecretStore({ path, fs: fileSystem });
  const masterValue = Buffer.alloc(32, 7).toString('base64');
  await secrets.writeSecret('ssh-key-master', masterValue);
  assert.equal(await secrets.readSecret('ssh-key-master'), masterValue);
  assert.equal(fileSystem.writes.length, 1);
  assert.equal(fileSystem.writes[0].mode, 0o600);
  assert.equal(fileSystem.renames.length, 1);
  assert.equal(fileSystem.chmods.at(-1).mode, 0o600);

  const keyStore = new SshKeyStore({
    dataDir: 'fake-dsh-home',
    fileSystem,
    idFactory: () => 'key-file-1',
    now: createClock(700).now,
  });
  const key = await keyStore.generateKey();
  const fileText = fileSystem.files.get(path);
  assert.equal(fileText.includes('BEGIN OPENSSH PRIVATE KEY'), false);
  assert.equal(fileText.includes(key.publicKey.split(' ')[1]), true, 'the public key is not secret and may be stored');

  const reopened = new SshKeyStore({ dataDir: 'fake-dsh-home', fileSystem });
  assert.equal((await reopened.getPublicKey(key.id)).fingerprint, key.fingerprint);
  await reopened.withPrivateKey(key.id, (pem) => {
    assert.match(pem.toString('utf8'), /^-----BEGIN OPENSSH PRIVATE KEY-----/u);
  });

  fileSystem.files.set(path, '{corrupt');
  await assert.rejects(secrets.readSecret('ssh-key-master'), (error) => error.code === 'ssh/storage-corrupt');
  const emptyPath = join('fake-dsh-home', 'missing.json');
  const missing = new JsonFileSecretStore({ path: emptyPath, fs: fileSystem });
  assert.equal(await missing.readSecret('anything'), undefined);
});

test('resolveSshDataDirectory: honors DSH_HOME and falls back to the user harness home', () => {
  assert.equal(
    resolveSshDataDirectory({ env: { DSH_HOME: 'C:\\dsh-home' }, home: 'C:\\Users\\tester' }),
    join('C:\\dsh-home', 'storages', 'io-workbench', 'ssh'),
  );
  assert.equal(
    resolveSshDataDirectory({ env: {}, home: 'C:\\Users\\tester' }),
    join('C:\\Users\\tester', '.dsh', 'storages', 'io-workbench', 'ssh'),
  );
});

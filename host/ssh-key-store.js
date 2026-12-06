import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
} from 'node:crypto';
import { join } from 'node:path';
import { JsonFileSecretStore, SshStorageError } from './ssh-storage.js';

/**
 * Host-side managed SSH key store.
 *
 * Public reads return metadata and the OpenSSH public key only. Private key
 * material is never returned by a getter: it is decrypted only inside
 * `withPrivateKey(keyId, consumer)`, passed to Host-internal code, and zeroed
 * after the callback returns. Errors and logs carry stable codes without key
 * material, passwords, or ciphertext.
 *
 * Persisted key records contain the encrypted private key (AES-256-GCM) and
 * non-secret metadata. The encryption key is a random 32-byte master key kept
 * in the injected secret store; the DSH credential store is the preferred
 * backing store, with a restricted JSON file as the fallback.
 */

const RECORD_VERSION = 1;
const ALGORITHM = 'ssh-ed25519';
const MASTER_SECRET_ID = 'ssh-key-master';
const KEY_SECRET_PREFIX = 'ssh-managed-key-';
const KEY_ID_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
const MASTER_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;
const MAX_COMMENT_LENGTH = 256;

const DEFAULT_SCOPE = 'io-workbench';

/** Error with a stable SSH key-store error code. */
export class SshKeyStoreError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SshKeyStoreError';
    this.code = code;
    this.details = details;
  }
}

function invalid(message) {
  return new SshKeyStoreError('ssh/validation-failed', message);
}

function corrupt(message = 'Stored SSH key data is corrupt') {
  return new SshKeyStoreError('ssh/key-store-corrupt', message);
}

function storageUnavailable() {
  return new SshKeyStoreError('ssh/key-store-unavailable', 'SSH key storage is unavailable');
}

function decodeBase64Exact(value, expectedLength) {
  if (typeof value !== 'string' || value.length === 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  let decoded;
  try {
    decoded = Buffer.from(value, 'base64');
  } catch {
    return null;
  }
  if (decoded.length === 0) return null;
  if (expectedLength !== undefined && decoded.length !== expectedLength) return null;
  return decoded;
}

function sshField(value) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(value.length, 0);
  return Buffer.concat([length, value]);
}

/**
 * Parse a standard OpenSSH Ed25519 authorized_keys line.
 *
 * @param {string} publicKey
 * @returns {{ blob: Buffer, rawKey: Buffer, comment: string }}
 */
export function parseOpenSshPublicKey(publicKey) {
  if (typeof publicKey !== 'string' || publicKey.trim().length === 0) {
    throw invalid('OpenSSH public key must be a non-empty string');
  }
  const fields = publicKey.trim().split(/\s+/);
  if (fields.length < 2 || fields[0] !== ALGORITHM) {
    throw invalid('OpenSSH public key must use the ssh-ed25519 algorithm');
  }
  let blob;
  try {
    blob = Buffer.from(fields[1], 'base64');
  } catch {
    throw invalid('OpenSSH public key has an invalid base64 body');
  }
  if (blob.length < 4) throw invalid('OpenSSH public key has an invalid body');
  const algorithmLength = blob.readUInt32BE(0);
  if (algorithmLength !== Buffer.byteLength(ALGORITHM) || blob.length < 4 + algorithmLength + 4) {
    throw invalid('OpenSSH public key has an invalid body');
  }
  if (blob.subarray(4, 4 + algorithmLength).toString('utf8') !== ALGORITHM) {
    throw invalid('OpenSSH public key algorithm does not match its body');
  }
  const keyOffset = 4 + algorithmLength;
  const keyLength = blob.readUInt32BE(keyOffset);
  if (keyLength !== 32 || blob.length !== keyOffset + 4 + keyLength) {
    throw invalid('OpenSSH public key has an invalid Ed25519 key length');
  }
  return {
    blob,
    rawKey: blob.subarray(keyOffset + 4),
    comment: fields.slice(2).join(' '),
  };
}

/**
 * Compute the OpenSSH SHA256 fingerprint of a public key. The fingerprint is
 * stable for the same key regardless of its authorized_keys comment, and is
 * computed from the same wire blob `ssh-keygen -lf` hashes.
 *
 * @param {string} publicKey
 * @returns {string} `SHA256:<unpadded base64>`
 */
export function computeSshFingerprint(publicKey) {
  const { blob } = parseOpenSshPublicKey(publicKey);
  return `SHA256:${createHash('sha256').update(blob).digest('base64').replace(/=+$/u, '')}`;
}

/**
 * Normalize a SHA256 fingerprint to its canonical `SHA256:<base64>` spelling.
 *
 * @param {unknown} value
 * @returns {string | null} the canonical fingerprint, or null when malformed.
 */
export function normalizeSha256Fingerprint(value) {
  if (typeof value !== 'string') return null;
  const match = /^SHA256:([A-Za-z0-9+/]+={0,2})$/iu.exec(value.trim());
  if (match === null) return null;
  const encoded = match[1].replace(/=+$/u, '');
  if (!/^[A-Za-z0-9+/]{43}$/u.test(encoded)) return null;
  const decoded = decodeBase64Exact(encoded, 32);
  if (decoded === null) return null;
  return `SHA256:${encoded}`;
}

function formatOpenSshPublicKey(rawKey, comment) {
  const blob = Buffer.concat([sshField(Buffer.from(ALGORITHM, 'utf8')), sshField(rawKey)]);
  const encoded = blob.toString('base64');
  return comment.length > 0 ? `${ALGORITHM} ${encoded} ${comment}` : `${ALGORITHM} ${encoded}`;
}

function publicKeyFromKeyObject(publicKey, comment) {
  let jwk;
  try {
    jwk = publicKey.export({ format: 'jwk' });
  } catch {
    throw new SshKeyStoreError('ssh/key-generation-failed', 'SSH key generation failed');
  }
  if (jwk === null || typeof jwk !== 'object' || jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519'
    || typeof jwk.x !== 'string') {
    throw new SshKeyStoreError('ssh/key-generation-failed', 'SSH key generation failed');
  }
  let rawKey;
  try {
    rawKey = Buffer.from(jwk.x, 'base64url');
  } catch {
    throw new SshKeyStoreError('ssh/key-generation-failed', 'SSH key generation failed');
  }
  if (rawKey.length !== 32) {
    throw new SshKeyStoreError('ssh/key-generation-failed', 'SSH key generation failed');
  }
  return formatOpenSshPublicKey(rawKey, comment);
}

function privateKeyPemFromKeyObject(privateKey) {
  let pem;
  try {
    pem = privateKey.export({ format: 'pem', type: 'pkcs8' });
  } catch {
    throw new SshKeyStoreError('ssh/key-generation-failed', 'SSH key generation failed');
  }
  if (typeof pem !== 'string' || pem.length === 0 || !pem.includes('BEGIN PRIVATE KEY')) {
    throw new SshKeyStoreError('ssh/key-generation-failed', 'SSH key generation failed');
  }
  return pem;
}

function uint32(value) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value, 0);
  return buffer;
}

/**
 * Convert the PKCS#8 PEM kept at rest into the OpenSSH private-key format that
 * `ssh2` and the OpenSSH client understand. Node cannot parse the OpenSSH
 * private-key format back, so the decrypted PKCS#8 form stays an internal
 * encoding only; the callback receives an OpenSSH PEM.
 */
function openSshPrivateKeyPem(pkcs8Pem, comment, expectedPublicKey) {
  const privateKey = createPrivateKey(pkcs8Pem);
  const jwk = privateKey.export({ format: 'jwk' });
  if (jwk === null || typeof jwk !== 'object' || jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519'
    || typeof jwk.d !== 'string' || typeof jwk.x !== 'string') {
    throw new Error('unsupported private key');
  }
  const seed = Buffer.from(jwk.d, 'base64url');
  const publicKey = Buffer.from(jwk.x, 'base64url');
  const expected = parseOpenSshPublicKey(expectedPublicKey);
  if (seed.length !== 32 || publicKey.length !== 32 || !publicKey.equals(expected.rawKey)) {
    throw new Error('private key does not match public key');
  }
  const keyType = Buffer.from(ALGORITHM, 'utf8');
  const check = randomBytes(4).readUInt32BE(0);
  const privateBlock = Buffer.concat([
    uint32(check),
    uint32(check),
    sshField(keyType),
    sshField(publicKey),
    sshField(Buffer.concat([seed, publicKey])),
    sshField(Buffer.from(comment, 'utf8')),
  ]);
  const padding = [];
  let pad = 1;
  while ((privateBlock.length + padding.length) % 8 !== 0) padding.push(pad++);
  const body = Buffer.concat([
    Buffer.from('openssh-key-v1\0', 'utf8'),
    sshField(Buffer.from('none', 'utf8')),
    sshField(Buffer.from('none', 'utf8')),
    sshField(Buffer.alloc(0)),
    uint32(1),
    sshField(Buffer.concat([sshField(keyType), sshField(publicKey)])),
    sshField(Buffer.concat([privateBlock, Buffer.from(padding)])),
  ]);
  seed.fill(0);
  const encoded = body.toString('base64').match(/.{1,70}/gu).join('\n');
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${encoded}\n-----END OPENSSH PRIVATE KEY-----\n`;
}

function defaultKeyIdFactory() {
  return `key-${randomBytes(8).toString('hex')}`;
}

function defaultGenerateKeyPair() {
  return generateKeyPairSync('ed25519');
}

function normalizeRecord(record, expectedKeyId) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)
    || record.version !== RECORD_VERSION
    || record.id !== expectedKeyId
    || record.algorithm !== ALGORITHM
    || typeof record.publicKey !== 'string'
    || record.state !== 'active' && record.state !== 'retired'
    || !Number.isFinite(record.createdAt)
    || (record.lastUsedAt !== null && !Number.isFinite(record.lastUsedAt))
    || (record.retiredAt !== null && !Number.isFinite(record.retiredAt))
    || typeof record.comment !== 'string'
    || record.encryptedPrivateKey === null
    || typeof record.encryptedPrivateKey !== 'object'
    || Array.isArray(record.encryptedPrivateKey)) {
    throw corrupt();
  }
  const fingerprint = normalizeSha256Fingerprint(record.fingerprint);
  if (fingerprint === null || fingerprint !== computeSshFingerprint(record.publicKey)) {
    throw corrupt();
  }
  const encrypted = record.encryptedPrivateKey;
  if (encrypted.v !== RECORD_VERSION
    || decodeBase64Exact(encrypted.iv, GCM_IV_BYTES) === null
    || decodeBase64Exact(encrypted.tag, GCM_TAG_BYTES) === null
    || decodeBase64Exact(encrypted.ciphertext) === null) {
    throw corrupt();
  }
  return {
    version: RECORD_VERSION,
    id: record.id,
    algorithm: ALGORITHM,
    publicKey: record.publicKey,
    fingerprint,
    state: record.state,
    createdAt: record.createdAt,
    lastUsedAt: record.lastUsedAt ?? null,
    retiredAt: record.retiredAt ?? null,
    comment: record.comment,
    encryptedPrivateKey: {
      v: RECORD_VERSION,
      iv: encrypted.iv,
      tag: encrypted.tag,
      ciphertext: encrypted.ciphertext,
    },
  };
}

function metadataOf(record) {
  return {
    id: record.id,
    algorithm: record.algorithm,
    publicKey: record.publicKey,
    fingerprint: record.fingerprint,
    state: record.state,
    createdAt: record.createdAt,
    lastUsedAt: record.lastUsedAt,
    retiredAt: record.retiredAt,
    comment: record.comment,
  };
}

function assertSecretStore(store) {
  if (store === null || typeof store !== 'object') {
    throw new TypeError('SSH key store requires a secret store object');
  }
  for (const method of ['readSecret', 'writeSecret', 'deleteSecret', 'listSecrets']) {
    if (typeof store[method] !== 'function') {
      throw new TypeError(`SSH key secret store must provide ${method}()`);
    }
  }
}

/**
 * Adapter from the DSH credential service's record API to the opaque
 * `SshKeyStore` secret interface.
 *
 * DSH credential records are durable per-plugin values; the SSH key records are
 * stored as `grant` payloads under `<scope>/<id>`. The payload holds only the
 * opaque serialized value produced by `SshKeyStore` (encrypted for private
 * keys), so the credential file never contains a readable private key.
 */
export class DshCredentialSecretStore {
  #credentials;
  #scope;

  /**
   * @param {{ readRecord: Function, modifyRecord: Function, deleteRecord: Function, listRecords: Function }} credentials
   * @param {{ scope?: string }} [options]
   */
  constructor(credentials, { scope = DEFAULT_SCOPE } = {}) {
    if (credentials === null || typeof credentials !== 'object') {
      throw new TypeError('DshCredentialSecretStore requires a credentials service');
    }
    for (const method of ['readRecord', 'modifyRecord', 'deleteRecord', 'listRecords']) {
      if (typeof credentials[method] !== 'function') {
        throw new TypeError(`DshCredentialSecretStore requires credentials.${method}()`);
      }
    }
    if (typeof scope !== 'string' || !/^[a-z][a-z0-9-]*$/u.test(scope)) {
      throw new TypeError('DshCredentialSecretStore scope must be a lowercase identifier');
    }
    this.#credentials = credentials;
    this.#scope = scope;
  }

  #keyFor(id) {
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/u.test(id)) {
      throw new TypeError('SSH secret id must be a lowercase identifier');
    }
    return `${this.#scope}/${id}`;
  }

  async readSecret(id) {
    const key = this.#keyFor(id);
    let record;
    try {
      record = await this.#credentials.readRecord(key);
    } catch {
      throw new SshStorageError('ssh/storage-unavailable', 'SSH credential storage is unavailable');
    }
    if (record === undefined) return undefined;
    if (record === null || typeof record !== 'object' || record.kind !== 'grant'
      || record.payload === null || typeof record.payload !== 'object'
      || typeof record.payload.value !== 'string') {
      throw new SshStorageError('ssh/storage-corrupt', 'SSH credential record is corrupt');
    }
    return record.payload.value;
  }

  async writeSecret(id, value) {
    if (typeof value !== 'string' || value.length === 0) {
      throw new TypeError('SSH secret value must be a non-empty string');
    }
    const key = this.#keyFor(id);
    try {
      await this.#credentials.modifyRecord(key, async () => ({
        kind: 'grant',
        payload: { format: 'io-workbench-ssh-secret-v1', value },
      }));
    } catch {
      throw new SshStorageError('ssh/storage-unavailable', 'SSH credential storage is unavailable');
    }
  }

  async deleteSecret(id) {
    const key = this.#keyFor(id);
    try {
      await this.#credentials.deleteRecord(key);
    } catch {
      throw new SshStorageError('ssh/storage-unavailable', 'SSH credential storage is unavailable');
    }
  }

  async listSecrets() {
    let records;
    try {
      records = await this.#credentials.listRecords();
    } catch {
      throw new SshStorageError('ssh/storage-unavailable', 'SSH credential storage is unavailable');
    }
    if (!Array.isArray(records)) {
      throw new SshStorageError('ssh/storage-corrupt', 'SSH credential records are corrupt');
    }
    const prefix = `${this.#scope}/`;
    const ids = [];
    for (const entry of records) {
      if (entry === null || typeof entry !== 'object' || typeof entry.key !== 'string') continue;
      if (entry.key.startsWith(prefix)) ids.push(entry.key.slice(prefix.length));
    }
    return ids.sort();
  }
}

/**
 * Deep module for managed Ed25519 SSH keys.
 *
 * @example
 * const store = new SshKeyStore({ dataDir: resolveSshDataDirectory() });
 * const key = await store.generateKey({ comment: 'io-workbench-dev-board' });
 * await store.withPrivateKey(key.id, async (pem) => {
 *   // Host-internal use only; never return or log `pem`.
 * });
 */
export class SshKeyStore {
  #store;
  #now;
  #idFactory;
  #generateKeyPair;

  /**
   * @param {{
   *   secretStore?: object,
   *   credentials?: object,
   *   dataDir?: string,
   *   fileSystem?: object,
   *   scope?: string,
   *   now?: () => number,
   *   idFactory?: () => string,
   *   generateKeyPair?: () => { publicKey: object, privateKey: object },
   * }} [options]
   */
  constructor({
    secretStore,
    credentials,
    dataDir,
    fileSystem,
    scope = DEFAULT_SCOPE,
    now = Date.now,
    idFactory = defaultKeyIdFactory,
    generateKeyPair = defaultGenerateKeyPair,
  } = {}) {
    if (secretStore !== undefined) {
      assertSecretStore(secretStore);
      this.#store = secretStore;
    } else if (credentials !== undefined) {
      this.#store = new DshCredentialSecretStore(credentials, { scope });
    } else if (typeof dataDir === 'string' && dataDir.trim().length > 0) {
      this.#store = new JsonFileSecretStore({
        path: join(dataDir, 'ssh-key-secrets.json'),
        fs: fileSystem,
      });
    } else {
      throw new TypeError('SshKeyStore requires secretStore, credentials, or dataDir');
    }
    if (typeof now !== 'function') throw new TypeError('now must be a function');
    if (typeof idFactory !== 'function') throw new TypeError('idFactory must be a function');
    if (typeof generateKeyPair !== 'function') throw new TypeError('generateKeyPair must be a function');
    this.#now = now;
    this.#idFactory = idFactory;
    this.#generateKeyPair = generateKeyPair;
  }

  #keyIdFor(keyId) {
    if (typeof keyId !== 'string' || !KEY_ID_PATTERN.test(keyId)) {
      throw invalid('SSH key id must be a lowercase identifier');
    }
    return keyId;
  }

  #recordSecretId(keyId) {
    return `${KEY_SECRET_PREFIX}${keyId}`;
  }

  async #readSecret(id) {
    try {
      return await this.#store.readSecret(id);
    } catch (error) {
      throw this.#storageError(error);
    }
  }

  async #writeSecret(id, value) {
    try {
      await this.#store.writeSecret(id, value);
    } catch (error) {
      throw this.#storageError(error);
    }
  }

  async #deleteSecret(id) {
    try {
      return await this.#store.deleteSecret(id);
    } catch (error) {
      throw this.#storageError(error);
    }
  }

  async #listSecrets() {
    try {
      return await this.#store.listSecrets();
    } catch (error) {
      throw this.#storageError(error);
    }
  }

  #storageError(error) {
    if (error instanceof SshKeyStoreError) return error;
    if (error instanceof SshStorageError) {
      if (error.code === 'ssh/storage-corrupt') return corrupt();
      return storageUnavailable();
    }
    return storageUnavailable();
  }

  async #ensureMasterKey() {
    let encoded = await this.#readSecret(MASTER_SECRET_ID);
    if (encoded === undefined) {
      encoded = randomBytes(MASTER_KEY_BYTES).toString('base64');
      await this.#writeSecret(MASTER_SECRET_ID, encoded);
    }
    const masterKey = decodeBase64Exact(encoded, MASTER_KEY_BYTES);
    if (masterKey === null) throw corrupt('SSH key encryption key is corrupt');
    return masterKey;
  }

  #encryptPrivateKey(pem, masterKey) {
    const iv = randomBytes(GCM_IV_BYTES);
    let ciphertext;
    let tag;
    try {
      const cipher = createCipheriv('aes-256-gcm', masterKey, iv);
      ciphertext = Buffer.concat([cipher.update(pem, 'utf8'), cipher.final()]);
      tag = cipher.getAuthTag();
    } catch {
      throw new SshKeyStoreError('ssh/key-generation-failed', 'SSH key generation failed');
    }
    return {
      v: RECORD_VERSION,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
  }

  #decryptPrivateKey(record, masterKey) {
    const encrypted = record.encryptedPrivateKey;
    try {
      const iv = decodeBase64Exact(encrypted.iv, GCM_IV_BYTES);
      const tag = decodeBase64Exact(encrypted.tag, GCM_TAG_BYTES);
      const ciphertext = decodeBase64Exact(encrypted.ciphertext);
      if (iv === null || tag === null || ciphertext === null) throw new Error('invalid envelope');
      const decipher = createDecipheriv('aes-256-gcm', masterKey, iv);
      decipher.setAuthTag(tag);
      const pem = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      if (!pem.toString('utf8').includes('BEGIN PRIVATE KEY')) throw new Error('invalid private key');
      return pem;
    } catch {
      throw new SshKeyStoreError('ssh/key-decrypt-failed', 'Stored SSH private key cannot be decrypted');
    }
  }

  async #readRecord(keyId) {
    this.#keyIdFor(keyId);
    const raw = await this.#readSecret(this.#recordSecretId(keyId));
    if (raw === undefined) {
      throw new SshKeyStoreError('ssh/key-not-found', `SSH key ${keyId} does not exist`, { keyId });
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw corrupt();
    }
    return normalizeRecord(parsed, keyId);
  }

  async #writeRecord(record) {
    await this.#writeSecret(this.#recordSecretId(record.id), JSON.stringify(record));
  }

  /**
   * Generate a new Ed25519 key pair and persist the encrypted private key.
   *
   * @param {{ comment?: string }} [options]
   * @returns {Promise<object>} public metadata (never private key material).
   */
  async generateKey({ comment } = {}) {
    if (comment !== undefined && (typeof comment !== 'string' || comment.length > MAX_COMMENT_LENGTH)) {
      throw invalid(`comment must be a string of at most ${MAX_COMMENT_LENGTH} characters`);
    }
    if (comment !== undefined && /[\u0000-\u001f\u007f]/u.test(comment)) {
      throw invalid('comment must not contain control characters');
    }
    const keyId = this.#idFactory();
    this.#keyIdFor(keyId);
    const masterKey = await this.#ensureMasterKey();
    let privatePem = null;
    try {
      let publicKey;
      try {
        const pair = this.#generateKeyPair();
        if (pair === null || typeof pair !== 'object' || pair.publicKey === undefined || pair.privateKey === undefined) {
          throw new Error('invalid key pair');
        }
        const resolvedComment = comment !== undefined && comment.trim().length > 0
          ? comment.trim()
          : `io-workbench-${keyId}`;
        publicKey = publicKeyFromKeyObject(pair.publicKey, resolvedComment);
        privatePem = privateKeyPemFromKeyObject(pair.privateKey);
      } catch (error) {
        if (error instanceof SshKeyStoreError) throw error;
        throw new SshKeyStoreError('ssh/key-generation-failed', 'SSH key generation failed');
      }
      const createdAt = this.#now();
      const record = {
        version: RECORD_VERSION,
        id: keyId,
        algorithm: ALGORITHM,
        publicKey,
        fingerprint: computeSshFingerprint(publicKey),
        state: 'active',
        createdAt,
        lastUsedAt: null,
        retiredAt: null,
        comment: parseOpenSshPublicKey(publicKey).comment,
        encryptedPrivateKey: this.#encryptPrivateKey(privatePem, masterKey),
      };
      await this.#writeRecord(record);
      return metadataOf(record);
    } finally {
      masterKey.fill(0);
      privatePem = null;
    }
  }

  /**
   * Read public metadata for one key. Never returns private key material or the
   * encrypted envelope.
   *
   * @param {string} keyId
   * @returns {Promise<object>}
   */
  async getPublicKey(keyId) {
    return metadataOf(await this.#readRecord(keyId));
  }

  /**
   * List public key metadata.
   *
   * @param {{ includeRetired?: boolean }} [options]
   * @returns {Promise<object[]>}
   */
  async listKeys({ includeRetired = true } = {}) {
    const ids = (await this.#listSecrets())
      .filter((id) => id.startsWith(KEY_SECRET_PREFIX))
      .map((id) => id.slice(KEY_SECRET_PREFIX.length));
    const keys = [];
    for (const keyId of ids) {
      const record = await this.#readRecord(keyId);
      if (includeRetired || record.state !== 'retired') keys.push(metadataOf(record));
    }
    return keys.sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
  }

  /**
   * Whether one key record exists.
   *
   * @param {string} keyId
   * @returns {Promise<boolean>}
   */
  async hasKey(keyId) {
    try {
      await this.#readRecord(keyId);
      return true;
    } catch (error) {
      if (error instanceof SshKeyStoreError && error.code === 'ssh/key-not-found') return false;
      throw error;
    }
  }

  /**
   * Retire one key. Retired keys stay on disk for audit and rollback until an
   * explicit `delete()`; retiring an already retired key is idempotent.
   *
   * @param {string} keyId
   * @returns {Promise<object>} public metadata.
   */
  async retire(keyId) {
    const record = await this.#readRecord(keyId);
    if (record.state === 'retired') return metadataOf(record);
    record.state = 'retired';
    record.retiredAt = this.#now();
    await this.#writeRecord(record);
    return metadataOf(record);
  }

  /**
   * Mark a key as used at the given time.
   *
   * @param {string} keyId
   * @param {number} [at]
   * @returns {Promise<object>} public metadata.
   */
  async markUsed(keyId, at = this.#now()) {
    if (!Number.isFinite(at)) throw invalid('lastUsedAt must be a finite timestamp');
    const record = await this.#readRecord(keyId);
    record.lastUsedAt = at;
    await this.#writeRecord(record);
    return metadataOf(record);
  }

  /**
   * Delete one key record. Deleting an absent key is a no-op.
   *
   * @param {string} keyId
   * @returns {Promise<boolean>} whether a record was removed.
   */
  async delete(keyId) {
    this.#keyIdFor(keyId);
    return Boolean(await this.#deleteSecret(this.#recordSecretId(keyId)));
  }

  /**
   * Run Host-internal code with the decrypted private key.
   *
   * The callback argument is a Buffer that is zeroed when the callback settles.
   * Callers must not retain it, return it, log it, or expose it to Client/Agent
   * surfaces. This is the only API that yields private key material.
   *
   * @param {string} keyId
   * @param {(privateKeyPem: Buffer) => unknown} consumer
   * @returns {Promise<unknown>}
   */
  async withPrivateKey(keyId, consumer) {
    if (typeof consumer !== 'function') throw new TypeError('withPrivateKey requires a consumer function');
    const record = await this.#readRecord(keyId);
    const masterKey = await this.#ensureMasterKey();
    let pkcs8Pem = null;
    let openSshPem = null;
    try {
      pkcs8Pem = this.#decryptPrivateKey(record, masterKey);
      try {
        openSshPem = Buffer.from(openSshPrivateKeyPem(pkcs8Pem.toString('utf8'), record.comment, record.publicKey), 'utf8');
      } catch {
        throw new SshKeyStoreError('ssh/key-decrypt-failed', 'Stored SSH private key cannot be decrypted');
      }
      return await consumer(openSshPem);
    } finally {
      masterKey.fill(0);
      pkcs8Pem?.fill(0);
      openSshPem?.fill(0);
    }
  }
}

export { JsonFileSecretStore, SshStorageError };

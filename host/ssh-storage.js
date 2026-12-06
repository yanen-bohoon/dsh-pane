import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  chmod as nodeChmod,
  mkdir as nodeMkdir,
  readFile as nodeReadFile,
  rename as nodeRename,
  writeFile as nodeWriteFile,
} from 'node:fs/promises';

/**
 * Storage primitives shared by the SSH key/profile/host-key deep modules.
 *
 * The SSH key layer never writes a private key in clear text. Concrete stores
 * only see opaque serialized strings: the key layer encrypts private key
 * material before handing a value to a store, and validates the shape again on
 * read. A host may substitute the DSH credential store, a file-backed store, or
 * a test double without changing the key/profile/host-key modules.
 */

const DEFAULT_FILE_MODE = 0o600;
const SECRETS_DOCUMENT_VERSION = 1;

/** Error with a stable SSH storage error code. */
export class SshStorageError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SshStorageError';
    this.code = code;
    this.details = details;
  }
}

function isENOENT(error) {
  return error !== null && typeof error === 'object' && error.code === 'ENOENT';
}

function randomTempId() {
  return `${process.pid}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2)}`;
}

const DEFAULT_FILE_SYSTEM = {
  readFile: nodeReadFile,
  writeFile: nodeWriteFile,
  rename: nodeRename,
  mkdir: nodeMkdir,
  chmod: nodeChmod,
};

function assertFileSystem(fileSystem) {
  if (fileSystem === null || typeof fileSystem !== 'object') {
    throw new TypeError('SSH storage requires a file system object');
  }
  for (const name of ['readFile', 'writeFile', 'rename', 'mkdir', 'chmod']) {
    if (typeof fileSystem[name] !== 'function') {
      throw new TypeError(`SSH storage file system must provide ${name}()`);
    }
  }
}

function assertPath(value, name = 'path') {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`SSH storage ${name} must be a non-empty string`);
  }
  return value;
}

/**
 * JSON document store used by the profile and host-key records. Writes are
 * serialized in one process and replaced atomically (temp file + rename), with
 * owner-only permissions where the platform supports them.
 *
 * The injected `fs` shape is intentionally small (`readFile`, `writeFile`,
 * `rename`, `mkdir`, `chmod`) so tests can use a fake file system and never
 * touch the host disk.
 */
export class JsonFileDocumentStore {
  #path;
  #fileSystem;
  #tmpIdFactory;
  #queue = Promise.resolve();

  /**
   * @param {{
   *   path: string,
   *   fs?: object,
   *   tmpIdFactory?: () => string,
   * }} options
   */
  constructor({ path, fs = DEFAULT_FILE_SYSTEM, tmpIdFactory = randomTempId } = {}) {
    this.#path = assertPath(path);
    assertFileSystem(fs);
    if (typeof tmpIdFactory !== 'function') throw new TypeError('tmpIdFactory must be a function');
    this.#fileSystem = fs;
    this.#tmpIdFactory = tmpIdFactory;
  }

  /** Absolute path of the document (not a secret). */
  get path() {
    return this.#path;
  }

  /**
   * Read and parse the document.
   *
   * @returns {Promise<object | undefined>} `undefined` when the file does not exist yet.
   */
  async read() {
    let text;
    try {
      text = await this.#fileSystem.readFile(this.#path, 'utf8');
    } catch (error) {
      if (isENOENT(error)) return undefined;
      throw new SshStorageError('ssh/storage-unavailable', 'SSH storage is unavailable');
    }
    if (Buffer.isBuffer(text)) text = text.toString('utf8');
    if (typeof text !== 'string') {
      throw new SshStorageError('ssh/storage-corrupt', 'SSH storage is corrupt');
    }
    if (text.trim().length === 0) return undefined;
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      // Never quote the offending text: a corrupted document may contain
      // ciphertext or other sensitive material.
      throw new SshStorageError('ssh/storage-corrupt', 'SSH storage is corrupt');
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new SshStorageError('ssh/storage-corrupt', 'SSH storage is corrupt');
    }
    return value;
  }

  /**
   * Replace the document atomically with owner-only permissions.
   *
   * @param {object} value
   * @returns {Promise<void>}
   */
  async write(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('SSH storage document must be an object');
    }
    const operation = async () => {
      let text;
      try {
        text = JSON.stringify(value);
      } catch {
        throw new SshStorageError('ssh/storage-unavailable', 'SSH storage is unavailable');
      }
      const temporaryPath = `${this.#path}.${this.#tmpIdFactory()}.tmp`;
      try {
        await this.#fileSystem.mkdir(dirname(this.#path), { recursive: true });
        await this.#fileSystem.writeFile(temporaryPath, text, { encoding: 'utf8', mode: DEFAULT_FILE_MODE });
        await this.#fileSystem.rename(temporaryPath, this.#path);
      } catch {
        throw new SshStorageError('ssh/storage-unavailable', 'SSH storage is unavailable');
      }
      try {
        await this.#fileSystem.chmod(this.#path, DEFAULT_FILE_MODE);
      } catch {
        // Windows has no POSIX mode to enforce; the file lives under the
        // current user's DSH home and inherits that profile's ACL.
      }
    };
    this.#queue = this.#queue.then(operation, operation);
    return this.#queue;
  }
}

function normalizeSecretsDocument(document) {
  if (document === undefined) return { version: SECRETS_DOCUMENT_VERSION, secrets: {} };
  if (document === null || typeof document !== 'object' || Array.isArray(document)
    || document.version !== SECRETS_DOCUMENT_VERSION
    || document.secrets === null || typeof document.secrets !== 'object' || Array.isArray(document.secrets)) {
    throw new SshStorageError('ssh/storage-corrupt', 'SSH secret storage is corrupt');
  }
  const secrets = {};
  for (const [id, value] of Object.entries(document.secrets)) {
    if (typeof value !== 'string') {
      throw new SshStorageError('ssh/storage-corrupt', 'SSH secret storage is corrupt');
    }
    secrets[id] = value;
  }
  return { version: SECRETS_DOCUMENT_VERSION, secrets };
}

/**
 * File-backed secret store: the fallback used when the host has no DSH
 * credential store. Values are opaque to this store; the SSH key layer only
 * writes encrypted private key records through it.
 */
export class JsonFileSecretStore {
  #documents;
  #queue = Promise.resolve();

  /**
   * @param {{ path: string, fs?: object, tmpIdFactory?: () => string }} options
   */
  constructor({ path, fs = DEFAULT_FILE_SYSTEM, tmpIdFactory } = {}) {
    this.#documents = new JsonFileDocumentStore({ path, fs, tmpIdFactory });
  }

  /** Absolute path of the secret document (not a secret). */
  get path() {
    return this.#documents.path;
  }

  async #read() {
    return normalizeSecretsDocument(await this.#documents.read());
  }

  async #mutate(mutate) {
    const operation = async () => {
      const document = await this.#read();
      const next = mutate(document);
      await this.#documents.write(next);
      return next;
    };
    this.#queue = this.#queue.then(operation, operation);
    return this.#queue;
  }

  /**
   * Read one opaque secret value.
   *
   * @param {string} id
   * @returns {Promise<string | undefined>}
   */
  async readSecret(id) {
    if (typeof id !== 'string' || id.length === 0) throw new TypeError('secret id must be a non-empty string');
    const document = await this.#read();
    return document.secrets[id];
  }

  /**
   * Write one opaque secret value.
   *
   * @param {string} id
   * @param {string} value
   * @returns {Promise<void>}
   */
  async writeSecret(id, value) {
    if (typeof id !== 'string' || id.length === 0) throw new TypeError('secret id must be a non-empty string');
    if (typeof value !== 'string' || value.length === 0) throw new TypeError('secret value must be a non-empty string');
    await this.#mutate((document) => {
      document.secrets[id] = value;
      return document;
    });
  }

  /**
   * Remove one secret. Removing an absent id is a no-op.
   *
   * @param {string} id
   * @returns {Promise<boolean>} whether a value was removed.
   */
  async deleteSecret(id) {
    if (typeof id !== 'string' || id.length === 0) throw new TypeError('secret id must be a non-empty string');
    let removed = false;
    await this.#mutate((document) => {
      if (Object.prototype.hasOwnProperty.call(document.secrets, id)) {
        delete document.secrets[id];
        removed = true;
      }
      return document;
    });
    return removed;
  }

  /**
   * List stored secret ids, sorted for deterministic callers.
   *
   * @returns {Promise<string[]>}
   */
  async listSecrets() {
    const document = await this.#read();
    return Object.keys(document.secrets).sort();
  }
}

/**
 * Resolve the plugin-owned data directory used by the file fallback.
 * `$DSH_HOME/storages/io-workbench/ssh` keeps SSH state with the harness home
 * and out of workspace files; tests pass an explicit directory instead.
 *
 * @param {{ env?: Record<string, string | undefined>, home?: string }} [options]
 * @returns {string}
 */
export function resolveSshDataDirectory({ env = process.env, home = homedir() } = {}) {
  const configured = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim().length > 0
    ? env.DSH_HOME.trim()
    : null;
  return join(configured ?? join(home, '.dsh'), 'storages', 'io-workbench', 'ssh');
}

export { DEFAULT_FILE_MODE };

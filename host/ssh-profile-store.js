import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { normalizeSshOptions } from './ssh-options.js';
import { normalizeSha256Fingerprint } from './ssh-key-store.js';
import { JsonFileDocumentStore, SshStorageError } from './ssh-storage.js';

/**
 * Project-scoped SSH profile store.
 *
 * Profiles are stored per DSH project key. Every list/get/update/delete takes
 * the caller's project key, so one project cannot see another project's
 * profiles even though all profiles share one Host process. Deleting a profile
 * also cleans up its active managed key through the injected `SshKeyStore`;
 * retired keys are deliberately retained for audit/rollback and must be
 * deleted explicitly.
 */

const DOCUMENT_VERSION = 1;
const DEFAULT_PORT = 22;
const PROFILE_ID_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
const KEY_ID_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
const AUTH_MODES = new Set(['managed', 'external']);
const HOST_KEY_POLICIES = new Set(['dev-auto', 'strict']);
const KEY_STATES = new Set(['ready', 'key-missing', 'installing', 'error']);
const RESERVED_PROJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_ALIAS_LENGTH = 128;
const MAX_PROJECT_KEY_LENGTH = 512;

const PROFILE_FIELDS = new Set([
  'alias',
  'host',
  'port',
  'user',
  'authMode',
  'keyId',
  'identityFile',
  'hostKeyFingerprint',
  'hostKeyPolicy',
  'keyState',
  'lastConnectedAt',
]);

/** Error with a stable SSH profile-store error code. */
export class SshProfileStoreError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SshProfileStoreError';
    this.code = code;
    this.details = details;
  }
}

function invalid(message, details = {}) {
  return new SshProfileStoreError('ssh/profile-invalid', message, details);
}

function corrupt() {
  return new SshProfileStoreError('ssh/profile-store-corrupt', 'Stored SSH profiles are corrupt');
}

function unavailable() {
  return new SshProfileStoreError('ssh/profile-store-unavailable', 'SSH profile storage is unavailable');
}

function notFound(profileId) {
  return new SshProfileStoreError('ssh/profile-not-found', `SSH profile ${profileId} does not exist`, { profileId });
}

function defaultProfileIdFactory() {
  return `profile-${randomBytes(6).toString('hex')}`;
}

function normalizeProjectKey(projectKey) {
  if (typeof projectKey !== 'string') throw invalid('projectKey must be a non-empty string');
  const value = projectKey.trim();
  if (value.length === 0) throw invalid('projectKey must be a non-empty string');
  if (value.length > MAX_PROJECT_KEY_LENGTH) throw invalid('projectKey is too long');
  if (RESERVED_PROJECT_KEYS.has(value)) throw invalid('projectKey is not allowed');
  return value;
}

function normalizeProfileId(profileId) {
  if (typeof profileId !== 'string' || !PROFILE_ID_PATTERN.test(profileId)) {
    throw invalid('profile id must be a lowercase identifier');
  }
  return profileId;
}

function normalizeAlias(value) {
  if (typeof value !== 'string') throw invalid('alias must be a non-empty string');
  const alias = value.trim();
  if (alias.length === 0) throw invalid('alias must be a non-empty string');
  if (alias.length > MAX_ALIAS_LENGTH) throw invalid(`alias must be at most ${MAX_ALIAS_LENGTH} characters`);
  if (/[\u0000-\u001f\u007f]/u.test(alias)) throw invalid('alias must not contain control characters');
  return alias;
}

function normalizeAuthMode(value) {
  if (value === 'managed' || value === 'managed-key') return 'managed';
  if (value === 'external' || value === 'external-key') return 'external';
  throw invalid("authMode must be 'managed' or 'external'");
}

function normalizeHostKeyPolicy(value) {
  if (value === 'dev-auto' || value === 'strict') return value;
  throw invalid("hostKeyPolicy must be 'dev-auto' or 'strict'");
}

function normalizeKeyState(value) {
  if (KEY_STATES.has(value)) return value;
  throw invalid("keyState must be 'ready', 'key-missing', 'installing', or 'error'");
}

function normalizeOptionalKeyId(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !KEY_ID_PATTERN.test(value)) {
    throw invalid('keyId must be a lowercase identifier');
  }
  return value;
}

function normalizeOptionalIdentityFile(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 4096) {
    throw invalid('identityFile must be a non-empty path');
  }
  if (/[\u0000\r\n]/u.test(value) || /[\u0001-\u001f\u007f]/u.test(value)) {
    throw invalid('identityFile must not contain control characters');
  }
  return value;
}

function normalizeOptionalFingerprint(value) {
  if (value === null || value === undefined) return null;
  const fingerprint = normalizeSha256Fingerprint(value);
  if (fingerprint === null) throw invalid('hostKeyFingerprint must be a SHA256 fingerprint');
  return fingerprint;
}

function normalizeOptionalTimestamp(value, name) {
  if (value === null || value === undefined) return null;
  if (!Number.isFinite(value) || value < 0) throw invalid(`${name} must be a finite timestamp`);
  return value;
}

function normalizeConnectionFields(input, existing) {
  const host = input.host ?? existing?.host;
  const user = input.user ?? existing?.user;
  const port = input.port ?? existing?.port ?? DEFAULT_PORT;
  try {
    const normalized = normalizeSshOptions({ host, user, port });
    return { host: normalized.host, user: normalized.user, port: normalized.port };
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : 'host, user, or port is invalid');
  }
}

function buildProfileFields(input, existing, now) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw invalid('profile fields must be an object');
  }
  const connection = normalizeConnectionFields(input, existing);
  const alias = input.alias !== undefined
    ? normalizeAlias(input.alias)
    : existing?.alias ?? `${connection.user}@${connection.host}`;
  const authMode = input.authMode !== undefined
    ? normalizeAuthMode(input.authMode)
    : existing?.authMode ?? 'managed';
  const keyId = input.keyId !== undefined
    ? normalizeOptionalKeyId(input.keyId)
    : existing?.keyId ?? null;
  const identityFile = input.identityFile !== undefined
    ? normalizeOptionalIdentityFile(input.identityFile)
    : existing?.identityFile ?? null;
  const hostKeyPolicy = input.hostKeyPolicy !== undefined
    ? normalizeHostKeyPolicy(input.hostKeyPolicy)
    : existing?.hostKeyPolicy ?? 'dev-auto';
  const keyState = input.keyState !== undefined
    ? normalizeKeyState(input.keyState)
    : existing?.keyState ?? 'ready';
  const hostKeyFingerprint = input.hostKeyFingerprint !== undefined
    ? normalizeOptionalFingerprint(input.hostKeyFingerprint)
    : existing?.hostKeyFingerprint ?? null;
  const lastConnectedAt = input.lastConnectedAt !== undefined
    ? normalizeOptionalTimestamp(input.lastConnectedAt, 'lastConnectedAt')
    : existing?.lastConnectedAt ?? null;
  return {
    alias,
    host: connection.host,
    port: connection.port,
    user: connection.user,
    authMode,
    keyId,
    identityFile,
    hostKeyFingerprint,
    hostKeyPolicy,
    keyState,
    lastConnectedAt,
    updatedAt: now,
  };
}

function validateStoredProfile(raw, expectedId, expectedProjectKey) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)
    || raw.id !== expectedId
    || raw.projectKey !== expectedProjectKey
    || typeof raw.alias !== 'string' || raw.alias.trim().length === 0
    || typeof raw.host !== 'string' || raw.host.length === 0
    || typeof raw.user !== 'string' || raw.user.length === 0
    || !Number.isInteger(raw.port) || raw.port < 1 || raw.port > 65535
    || !AUTH_MODES.has(raw.authMode)
    || (raw.keyId !== null && (typeof raw.keyId !== 'string' || !KEY_ID_PATTERN.test(raw.keyId)))
    || (raw.identityFile !== null && typeof raw.identityFile !== 'string')
    || (raw.hostKeyFingerprint !== null && normalizeSha256Fingerprint(raw.hostKeyFingerprint) === null)
    || !HOST_KEY_POLICIES.has(raw.hostKeyPolicy)
    || !KEY_STATES.has(raw.keyState)
    || (raw.lastConnectedAt !== null && !Number.isFinite(raw.lastConnectedAt))
    || !Number.isFinite(raw.createdAt)
    || !Number.isFinite(raw.updatedAt)) {
    throw corrupt();
  }
  return {
    id: raw.id,
    projectKey: raw.projectKey,
    alias: raw.alias,
    host: raw.host,
    port: raw.port,
    user: raw.user,
    authMode: raw.authMode,
    keyId: raw.keyId ?? null,
    identityFile: raw.identityFile ?? null,
    hostKeyFingerprint: raw.hostKeyFingerprint,
    hostKeyPolicy: raw.hostKeyPolicy,
    keyState: raw.keyState,
    lastConnectedAt: raw.lastConnectedAt,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

function emptyDocument() {
  return { version: DOCUMENT_VERSION, projects: {} };
}

function assertDocumentShape(document) {
  if (document === null || typeof document !== 'object' || Array.isArray(document)
    || document.version !== DOCUMENT_VERSION
    || document.projects === null || typeof document.projects !== 'object' || Array.isArray(document.projects)) {
    throw corrupt();
  }
  for (const [projectKey, project] of Object.entries(document.projects)) {
    if (project === null || typeof project !== 'object' || Array.isArray(project)
      || project.profiles === null || typeof project.profiles !== 'object' || Array.isArray(project.profiles)) {
      throw corrupt();
    }
    for (const [profileId, profile] of Object.entries(project.profiles)) {
      project.profiles[profileId] = validateStoredProfile(profile, profileId, projectKey);
    }
  }
  return document;
}

function copyProfile(profile) {
  return { ...profile };
}

/**
 * Deep module for project-scoped SSH profiles.
 */
export class SshProfileStore {
  #documents;
  #keyStore;
  #now;
  #idFactory;

  /**
   * @param {{
   *   documentStore?: { read: () => Promise<object | undefined>, write: (value: object) => Promise<void> },
   *   dataDir?: string,
   *   fileSystem?: object,
   *   keyStore?: object,
   *   now?: () => number,
   *   idFactory?: () => string,
   * }} [options]
   */
  constructor({ documentStore, dataDir, fileSystem, keyStore = null, now = Date.now, idFactory = defaultProfileIdFactory } = {}) {
    if (documentStore !== undefined) {
      if (documentStore === null || typeof documentStore !== 'object'
        || typeof documentStore.read !== 'function' || typeof documentStore.write !== 'function') {
        throw new TypeError('SshProfileStore documentStore must provide read() and write()');
      }
      this.#documents = documentStore;
    } else if (typeof dataDir === 'string' && dataDir.trim().length > 0) {
      this.#documents = new JsonFileDocumentStore({
        path: join(dataDir, 'ssh-profiles.json'),
        fs: fileSystem,
      });
    } else {
      throw new TypeError('SshProfileStore requires a documentStore or dataDir');
    }
    if (keyStore !== null && typeof keyStore !== 'object') {
      throw new TypeError('keyStore must be an object or null');
    }
    if (typeof now !== 'function') throw new TypeError('now must be a function');
    if (typeof idFactory !== 'function') throw new TypeError('idFactory must be a function');
    this.#keyStore = keyStore;
    this.#now = now;
    this.#idFactory = idFactory;
  }

  #storageError(error) {
    if (error instanceof SshProfileStoreError) return error;
    if (error instanceof SshStorageError) {
      if (error.code === 'ssh/storage-corrupt') return corrupt();
      return unavailable();
    }
    return unavailable();
  }

  async #load() {
    let document;
    try {
      document = await this.#documents.read();
    } catch (error) {
      throw this.#storageError(error);
    }
    if (document === undefined) return emptyDocument();
    return assertDocumentShape(document);
  }

  async #save(document) {
    try {
      await this.#documents.write(document);
    } catch (error) {
      throw this.#storageError(error);
    }
  }

  #project(document, projectKey) {
    return Object.prototype.hasOwnProperty.call(document.projects, projectKey)
      ? document.projects[projectKey]
      : null;
  }

  /**
   * List profiles visible to one project, ordered by creation time.
   *
   * @param {string} projectKey
   * @returns {Promise<object[]>}
   */
  async list(projectKey) {
    const scope = normalizeProjectKey(projectKey);
    const document = await this.#load();
    const project = this.#project(document, scope);
    if (project === null) return [];
    return Object.values(project.profiles)
      .map(copyProfile)
      .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
  }

  /**
   * Read one profile visible to one project.
   *
   * @param {string} projectKey
   * @param {string} profileId
   * @returns {Promise<object | null>}
   */
  async get(projectKey, profileId) {
    const scope = normalizeProjectKey(projectKey);
    const id = normalizeProfileId(profileId);
    const document = await this.#load();
    const project = this.#project(document, scope);
    if (project === null) return null;
    const profile = project.profiles[id];
    return profile === undefined ? null : copyProfile(profile);
  }

  /**
   * Create a profile in one project.
   *
   * @param {string} projectKey
   * @param {object} input
   * @returns {Promise<object>}
   */
  async create(projectKey, input) {
    const scope = normalizeProjectKey(projectKey);
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw invalid('profile fields must be an object');
    }
    for (const key of Object.keys(input)) {
      if (key === 'id' || key === 'projectKey' || key === 'createdAt' || key === 'updatedAt') {
        throw invalid(`${key} is assigned by the store`);
      }
      if (!PROFILE_FIELDS.has(key)) throw invalid(`unknown profile field ${key}`);
    }
    const id = this.#idFactory();
    if (typeof id !== 'string' || !PROFILE_ID_PATTERN.test(id)) {
      throw invalid('profile id factory returned an invalid id');
    }
    const now = this.#now();
    const fields = buildProfileFields(input, null, now);
    const profile = {
      id,
      projectKey: scope,
      ...fields,
      createdAt: now,
    };
    const document = await this.#load();
    if (!Object.prototype.hasOwnProperty.call(document.projects, scope)) {
      document.projects[scope] = { profiles: {} };
    }
    const project = document.projects[scope];
    if (Object.prototype.hasOwnProperty.call(project.profiles, id)) {
      throw invalid('profile id already exists', { profileId: id });
    }
    project.profiles[id] = profile;
    await this.#save(document);
    return copyProfile(profile);
  }

  /**
   * Edit one profile. Host/port changes clear the previous host key fingerprint
   * unless the patch supplies a new one, because a fingerprint belongs to an
   * endpoint. Fields that the store owns (`id`, `projectKey`, timestamps)
   * cannot be patched.
   *
   * @param {string} projectKey
   * @param {string} profileId
   * @param {object} patch
   * @returns {Promise<object>}
   */
  async update(projectKey, profileId, patch) {
    const scope = normalizeProjectKey(projectKey);
    const id = normalizeProfileId(profileId);
    if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
      throw invalid('profile patch must be an object');
    }
    for (const key of Object.keys(patch)) {
      if (key === 'id' || key === 'projectKey' || key === 'createdAt' || key === 'updatedAt') {
        throw invalid(`${key} is assigned by the store`);
      }
      if (!PROFILE_FIELDS.has(key)) throw invalid(`unknown profile field ${key}`);
    }
    const document = await this.#load();
    const project = this.#project(document, scope);
    const existing = project?.profiles[id];
    if (existing === undefined) throw notFound(id);

    const mergedInput = { ...patch };
    const connectionChanged = (patch.host !== undefined && patch.host !== existing.host)
      || (patch.port !== undefined && patch.port !== existing.port);
    if (connectionChanged && patch.hostKeyFingerprint === undefined) {
      mergedInput.hostKeyFingerprint = null;
    }
    const fields = buildProfileFields(mergedInput, existing, this.#now());
    const next = { ...existing, ...fields };
    project.profiles[id] = next;
    await this.#save(document);
    return copyProfile(next);
  }

  /**
   * Record a successful connection time without touching configuration fields.
   *
   * @param {string} projectKey
   * @param {string} profileId
   * @param {number} [at]
   * @returns {Promise<object>}
   */
  async touchConnected(projectKey, profileId, at = this.#now()) {
    const scope = normalizeProjectKey(projectKey);
    const id = normalizeProfileId(profileId);
    if (!Number.isFinite(at) || at < 0) throw invalid('lastConnectedAt must be a finite timestamp');
    const document = await this.#load();
    const project = this.#project(document, scope);
    const existing = project?.profiles[id];
    if (existing === undefined) throw notFound(id);
    const next = { ...existing, lastConnectedAt: at };
    project.profiles[id] = next;
    await this.#save(document);
    return copyProfile(next);
  }

  /**
   * Delete one profile and clean up its active managed key.
   *
   * The profile is removed first (the authoritative visibility change); key
   * cleanup then runs best-effort and is reported in `keyCleanup`. Retired keys
   * are retained, and a key still referenced by another profile is retained.
   *
   * @param {string} projectKey
   * @param {string} profileId
   * @returns {Promise<{id: string, deleted: boolean, keyId: string | null, keyCleanup: string, keyDeleted: boolean, keyRetained: boolean, keyErrorCode?: string}>}
   */
  async delete(projectKey, profileId) {
    const scope = normalizeProjectKey(projectKey);
    const id = normalizeProfileId(profileId);
    const document = await this.#load();
    const project = this.#project(document, scope);
    const existing = project?.profiles[id];
    if (existing === undefined) throw notFound(id);

    delete project.profiles[id];
    if (Object.keys(project.profiles).length === 0) delete document.projects[scope];
    await this.#save(document);

    const result = {
      id,
      deleted: true,
      keyId: existing.keyId ?? null,
      keyCleanup: 'skipped',
      keyDeleted: false,
      keyRetained: false,
    };
    if (existing.authMode !== 'managed' || existing.keyId === null || this.#keyStore === null) {
      return result;
    }

    if (this.#keyReferencedElsewhere(document, existing.keyId)) {
      result.keyCleanup = 'retained';
      result.keyRetained = true;
      return result;
    }

    let metadata;
    try {
      metadata = await this.#keyStore.getPublicKey(existing.keyId);
    } catch (error) {
      if (error !== null && typeof error === 'object' && error.code === 'ssh/key-not-found') {
        result.keyCleanup = 'missing';
        return result;
      }
      result.keyCleanup = 'failed';
      result.keyErrorCode = error !== null && typeof error === 'object' && typeof error.code === 'string'
        ? error.code
        : 'ssh/key-store-unavailable';
      return result;
    }
    if (metadata.state === 'retired') {
      result.keyCleanup = 'retained';
      result.keyRetained = true;
      return result;
    }
    try {
      const removed = await this.#keyStore.delete(existing.keyId);
      if (removed === false) {
        result.keyCleanup = 'missing';
      } else {
        result.keyCleanup = 'deleted';
        result.keyDeleted = true;
      }
    } catch (error) {
      result.keyCleanup = 'failed';
      result.keyErrorCode = error !== null && typeof error === 'object' && typeof error.code === 'string'
        ? error.code
        : 'ssh/key-store-unavailable';
    }
    return result;
  }

  #keyReferencedElsewhere(document, keyId) {
    for (const project of Object.values(document.projects)) {
      for (const profile of Object.values(project.profiles)) {
        if (profile.authMode === 'managed' && profile.keyId === keyId) return true;
      }
    }
    return false;
  }
}

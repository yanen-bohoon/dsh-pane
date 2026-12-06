import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { JsonFileDocumentStore, SshStorageError } from './ssh-storage.js';
import { SshBootstrapService } from './ssh-bootstrap-service.js';

/**
 * Profile-level SSH connection service.
 *
 * It is the single Host-side seam that turns a project-scoped profile id into
 * either a human PTY or an AI terminal session:
 *  - managed profiles decrypt the private key only inside `withPrivateKey` and
 *    pass the OpenSSH PEM directly to `Ssh2PtyTransport`;
 *  - external profiles keep using the user's `identityFile`;
 *  - both paths share one `HostKeyVerifier` (`dev-auto`), so human and AI
 *    connections cannot diverge into two host-key policies;
 *  - an authentication failure marks the profile `key-missing` and offers the
 *    password reinstallation path instead of retrying forever.
 *
 * Nothing returned by this module contains a private key, password, or
 * encrypted key blob.
 */

const AUDIT_VERSION = 1;
const MAX_AUDIT_EVENTS = 500;
const DEFAULT_PROJECT_KEY = 'io-workbench-default';

/** Error with a stable SSH profile-service error code. */
export class SshProfileServiceError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SshProfileServiceError';
    this.code = code;
    this.details = details;
  }
}

function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message;
  return String(error);
}

function invalid(message, details = {}) {
  return new SshProfileServiceError('ssh/profile-invalid', message, details);
}

function notFound(profileId) {
  return new SshProfileServiceError('ssh/profile-not-found', `SSH profile ${profileId} does not exist`, { profileId });
}

function assertService(value, methods, name) {
  if (value === null || typeof value !== 'object') throw new TypeError(`${name} must be an object`);
  for (const method of methods) {
    if (typeof value[method] !== 'function') throw new TypeError(`${name} must provide ${method}()`);
  }
}

const AUDIT_FIELDS = new Set([
  'projectKey',
  'profileId',
  'host',
  'port',
  'keyId',
  'keyFingerprint',
  'previousKeyId',
  'result',
  'code',
  'reason',
  'sessionId',
  'cleanup',
]);

function sanitizeAuditEvent(input, now) {
  const event = {
    id: `ssh-audit-${randomBytes(6).toString('hex')}`,
    at: Number.isFinite(input?.at) ? input.at : now,
    type: typeof input?.type === 'string' ? input.type : 'ssh/unknown',
  };
  for (const [name, value] of Object.entries(input ?? {})) {
    if (name === 'at' || name === 'type' || name === 'id') continue;
    if (!AUDIT_FIELDS.has(name)) continue;
    if (value === undefined || value === null) continue;
    if (name === 'cleanup') {
      if (typeof value === 'object' && !Array.isArray(value)) {
        event.cleanup = {
          ...(typeof value.local === 'string' ? { local: value.local } : {}),
          ...(typeof value.remote === 'string' ? { remote: value.remote } : {}),
        };
      }
      continue;
    }
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      event[name] = value;
    }
  }
  return event;
}

/**
 * Append-only project-scoped SSH audit log. Records contain metadata only: no
 * password, private key, encrypted key blob, or shell output.
 */
export class SshAuditLog {
  #documents;
  #now;
  #maxEvents;

  constructor({ documentStore, dataDir, fileSystem, now = Date.now, maxEvents = MAX_AUDIT_EVENTS } = {}) {
    if (documentStore !== undefined) {
      if (documentStore === null || typeof documentStore !== 'object'
        || typeof documentStore.read !== 'function' || typeof documentStore.write !== 'function') {
        throw new TypeError('SshAuditLog documentStore must provide read() and write()');
      }
      this.#documents = documentStore;
    } else if (typeof dataDir === 'string' && dataDir.trim().length > 0) {
      this.#documents = new JsonFileDocumentStore({
        path: join(dataDir, 'ssh-audit.json'),
        fs: fileSystem,
      });
    } else {
      throw new TypeError('SshAuditLog requires a documentStore or dataDir');
    }
    if (typeof now !== 'function') throw new TypeError('SshAuditLog now must be a function');
    this.#now = now;
    this.#maxEvents = Number.isInteger(maxEvents) && maxEvents > 0 ? maxEvents : MAX_AUDIT_EVENTS;
  }

  async #load() {
    let document;
    try {
      document = await this.#documents.read();
    } catch (error) {
      if (error instanceof SshStorageError) {
        throw new SshProfileServiceError('ssh/audit-unavailable', 'SSH audit storage is unavailable');
      }
      throw error;
    }
    if (document === undefined) return { version: AUDIT_VERSION, events: [] };
    if (document === null || typeof document !== 'object' || Array.isArray(document)
      || document.version !== AUDIT_VERSION || !Array.isArray(document.events)) {
      throw new SshProfileServiceError('ssh/audit-corrupt', 'SSH audit storage is corrupt');
    }
    return { version: AUDIT_VERSION, events: document.events.slice(-this.#maxEvents) };
  }

  /**
   * @param {object} input
   * @returns {Promise<object>} persisted event
   */
  async record(input) {
    const document = await this.#load();
    const event = sanitizeAuditEvent({ ...input, at: this.#now() }, this.#now());
    document.events.push(event);
    if (document.events.length > this.#maxEvents) {
      document.events.splice(0, document.events.length - this.#maxEvents);
    }
    try {
      await this.#documents.write(document);
    } catch (error) {
      throw new SshProfileServiceError('ssh/audit-unavailable', 'SSH audit storage is unavailable');
    }
    return { ...event };
  }

  /**
   * @param {{ projectKey?: string, profileId?: string, limit?: number }} [filter]
   * @returns {Promise<object[]>}
   */
  async list({ projectKey, profileId, limit = 100 } = {}) {
    if (!Number.isInteger(limit) || limit < 1) throw invalid('audit limit must be a positive integer');
    const document = await this.#load();
    let events = document.events;
    if (typeof projectKey === 'string') events = events.filter((event) => event.projectKey === projectKey);
    if (typeof profileId === 'string') events = events.filter((event) => event.profileId === profileId);
    return events.slice(-limit).reverse().map((event) => ({ ...event }));
  }
}

function normalizeProjectKey(value, fallback) {
  const source = typeof value === 'string' && value.trim().length > 0 ? value : fallback;
  if (typeof source !== 'string' || source.trim().length === 0) {
    throw invalid('projectKey is required');
  }
  return source.trim();
}

function normalizeProfileId(value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalid('profileId must be a non-empty string');
  }
  return value.trim();
}

/**
 * Project-scoped profile facade used by RPC and the AI tool.
 */
export class SshProfileService {
  #profileStore;
  #keyStore;
  #hostKeyVerifier;
  #sessionService;
  #bootstrap;
  #audit;
  #now;
  #defaultProjectKey;
  #sessionId;
  #openingProfiles = new Set();

  /**
   * @param {{
   *   profileStore: object,
   *   keyStore: object,
   *   hostKeyVerifier: object,
   *   sessionService: object,
   *   bootstrapService?: object,
   *   commandRunner?: object | null,
   *   audit?: object | null,
   *   projectKey?: string | null,
   *   sessionId?: string | null,
   *   now?: () => number,
   * }} options
   */
  constructor({
    profileStore,
    keyStore,
    hostKeyVerifier,
    sessionService,
    bootstrapService = null,
    commandRunner = null,
    audit = null,
    projectKey = null,
    sessionId = null,
    now = Date.now,
  } = {}) {
    assertService(profileStore, ['list', 'get', 'create', 'update', 'delete', 'touchConnected'], 'SshProfileService profileStore');
    assertService(keyStore, ['getPublicKey', 'withPrivateKey', 'delete', 'markUsed', 'retire'], 'SshProfileService keyStore');
    assertService(hostKeyVerifier, ['verify', 'listChanges'], 'SshProfileService hostKeyVerifier');
    assertService(sessionService, ['openSshTerminal'], 'SshProfileService sessionService');
    if (bootstrapService !== null) {
      assertService(bootstrapService, ['bootstrap', 'repair', 'rotate'], 'SshProfileService bootstrapService');
    } else {
      assertService(commandRunner, ['run'], 'SshProfileService commandRunner');
      bootstrapService = new SshBootstrapService({
        keyStore,
        profileStore,
        hostKeyVerifier,
        commandRunner,
        audit,
        now,
      });
    }
    if (typeof now !== 'function') throw new TypeError('SshProfileService now must be a function');
    this.#profileStore = profileStore;
    this.#keyStore = keyStore;
    this.#hostKeyVerifier = hostKeyVerifier;
    this.#sessionService = sessionService;
    this.#bootstrap = bootstrapService;
    this.#audit = audit;
    this.#now = now;
    this.#defaultProjectKey = typeof projectKey === 'string' && projectKey.trim() !== '' ? projectKey.trim() : null;
    this.#sessionId = typeof sessionId === 'string' && sessionId.trim() !== '' ? sessionId.trim() : null;
  }

  get defaultProjectKey() {
    return this.#defaultProjectKey;
  }

  #record(type, fields = {}) {
    if (this.#audit === null) return;
    try {
      const result = this.#audit.record({ type, at: this.#now(), ...fields });
      if (result !== null && typeof result === 'object' && typeof result.then === 'function') {
        result.catch(() => {
          // Audit failures must not change a committed profile operation.
        });
      }
    } catch {
      // Audit failure must not turn a committed profile operation into an error.
    }
  }

  #scope(projectKey) {
    return normalizeProjectKey(projectKey, this.#defaultProjectKey ?? DEFAULT_PROJECT_KEY);
  }

  async #profileKey(profile) {
    if (profile.authMode !== 'managed' || typeof profile.keyId !== 'string') return null;
    try {
      return await this.#keyStore.getPublicKey(profile.keyId);
    } catch (error) {
      if (error?.code === 'ssh/key-not-found') return null;
      throw error;
    }
  }

  async #publicProfile(profile) {
    const key = await this.#profileKey(profile);
    let keyStatus;
    if (profile.authMode === 'external') keyStatus = 'external';
    else if (profile.keyState === 'key-missing') keyStatus = 'needs-reauthorization';
    else if (key !== null && key.state === 'active') keyStatus = 'managed';
    else keyStatus = 'needs-reauthorization';
    return {
      ...profile,
      keyState: keyStatus === 'needs-reauthorization' && profile.authMode === 'managed'
        ? 'key-missing'
        : profile.keyState,
      keyStatus,
      keyFingerprint: key?.fingerprint ?? null,
      keyAlgorithm: key?.algorithm ?? null,
    };
  }

  /**
   * List profiles visible to one project with a computed `keyStatus`:
   * `managed`, `external`, or `needs-reauthorization`.
   *
   * @param {{ projectKey?: string }} [options]
   * @returns {Promise<{profiles: object[], hostKeyChanges: object[], hostKeyPolicy: string}>}
   */
  async list({ projectKey } = {}) {
    const scope = this.#scope(projectKey);
    const profiles = await this.#profileStore.list(scope);
    const annotated = [];
    for (const profile of profiles) annotated.push(await this.#publicProfile(profile));
    return {
      profiles: annotated,
      hostKeyChanges: await this.listHostKeyChanges({ projectKey: scope, limit: 20 }),
      hostKeyPolicy: 'dev-auto',
    };
  }

  /**
   * @param {{ projectKey?: string, profileId: string }} options
   * @returns {Promise<object | null>}
   */
  async getProfile({ projectKey, profileId } = {}) {
    const scope = this.#scope(projectKey);
    const profile = await this.#profileStore.get(scope, normalizeProfileId(profileId));
    return profile === null ? null : this.#publicProfile(profile);
  }

  /**
   * Create a profile from RPC/UI fields. Managed profiles normally come from
   * `bootstrapAndOpen`; direct creation is reserved for imported keys and tests.
   *
   * @param {{ projectKey?: string, profile?: object }} options
   * @returns {Promise<object>} annotated profile
   */
  async create({ projectKey, profile } = {}) {
    const scope = this.#scope(projectKey);
    const fields = profile !== null && typeof profile === 'object' && !Array.isArray(profile) ? profile : {};
    if (fields.authMode === 'managed' && typeof fields.keyId === 'string') {
      try {
        await this.#keyStore.getPublicKey(fields.keyId);
      } catch (error) {
        if (error?.code === 'ssh/key-not-found') {
          throw invalid('managed profile keyId does not exist', { keyId: fields.keyId });
        }
        throw error;
      }
    }
    const created = await this.#profileStore.create(scope, fields);
    this.#record('ssh/profile-created', {
      projectKey: scope,
      profileId: created.id,
      host: created.host,
      port: created.port,
      keyId: created.keyId,
      result: 'succeeded',
    });
    return this.#publicProfile(created);
  }

  /**
   * @param {{ projectKey?: string, profileId: string, patch: object }} options
   * @returns {Promise<object>} annotated profile
   */
  async update({ projectKey, profileId, patch } = {}) {
    const scope = this.#scope(projectKey);
    const id = normalizeProfileId(profileId);
    const fields = patch !== null && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
    const allowed = new Set(['alias', 'host', 'port', 'user', 'identityFile', 'hostKeyPolicy']);
    for (const key of Object.keys(fields)) {
      if (!allowed.has(key)) {
        throw invalid(`profile field ${key} cannot be edited through this API`, { field: key });
      }
    }
    const updated = await this.#profileStore.update(scope, id, fields);
    this.#record('ssh/profile-updated', {
      projectKey: scope,
      profileId: id,
      host: updated.host,
      port: updated.port,
      result: 'succeeded',
    });
    return this.#publicProfile(updated);
  }

  /**
   * @param {{ projectKey?: string, profileId: string }} options
   * @returns {Promise<object>}
   */
  async delete({ projectKey, profileId } = {}) {
    const scope = this.#scope(projectKey);
    const id = normalizeProfileId(profileId);
    const result = await this.#profileStore.delete(scope, id);
    this.#record('ssh/profile-deleted', {
      projectKey: scope,
      profileId: id,
      keyId: result.keyId,
      result: 'succeeded',
    });
    return result;
  }

  /**
   * @param {{ projectKey?: string, profileId?: string, limit?: number }} [options]
   * @returns {Promise<object[]>}
   */
  async listHostKeyChanges({ projectKey, profileId, limit = 50 } = {}) {
    const scope = this.#scope(projectKey);
    const events = await this.#hostKeyVerifier.listChanges({
      ...(typeof profileId === 'string' && profileId.length > 0 ? { profileId } : {}),
      limit: 200,
    });
    return events.filter((event) => event.projectKey === scope).slice(0, limit);
  }

  /**
   * @param {{ projectKey?: string, profileId?: string, limit?: number }} [options]
   * @returns {Promise<object[]>}
   */
  async listAudit({ projectKey, profileId, limit = 100 } = {}) {
    if (this.#audit === null) return [];
    const scope = this.#scope(projectKey);
    return this.#audit.list({ projectKey: scope, ...(profileId ? { profileId } : {}), limit });
  }

  #hostVerifierFor({ scope, profile, sessionId }) {
    let fingerprint = null;
    let event = null;
    let error = null;
    const verify = async (nextFingerprint) => {
      try {
        const outcome = await this.#hostKeyVerifier.verify({
          host: profile.host,
          port: profile.port,
          fingerprint: nextFingerprint,
          policy: profile.hostKeyPolicy === 'strict' ? 'strict' : 'dev-auto',
          profileId: profile.id,
          projectKey: scope,
          sessionId: sessionId ?? this.#sessionId,
        });
        fingerprint = nextFingerprint;
        if (outcome.changed === true) event = outcome.event ?? null;
        return true;
      } catch (hostError) {
        error = hostError;
        return false;
      }
    };
    return {
      verify,
      get fingerprint() {
        return fingerprint;
      },
      get event() {
        return event;
      },
      get error() {
        return error;
      },
    };
  }

  /**
   * Open one real PTY session for a profile. Used by both the human panel and
   * the AI `ssh_terminal profileId` path.
   *
   * @param {{
   *   projectKey?: string,
   *   profileId: string,
   *   origin?: 'human' | 'ai',
   *   dshSessionId?: string,
   *   cols?: number,
   *   rows?: number,
   *   term?: string,
   *   connectTimeoutMs?: number,
   * }} options
   * @returns {Promise<object>} SshTerminalSession
   */
  async openTerminal(options = {}) {
    const profileId = normalizeProfileId(options?.profileId);
    if (this.#openingProfiles.has(profileId)) {
      throw new SshProfileServiceError(
        'ssh/profile-recursion',
        `SSH profile ${profileId} open request re-entered itself`,
        { profileId },
      );
    }
    this.#openingProfiles.add(profileId);
    try {
      return await this.#openTerminal(options);
    } finally {
      this.#openingProfiles.delete(profileId);
    }
  }

  async #openTerminal(options = {}) {
    const scope = this.#scope(options.projectKey);
    const profileId = normalizeProfileId(options.profileId);
    const profile = await this.#profileStore.get(scope, profileId);
    if (profile === null) throw notFound(profileId);
    if (profile.authMode === 'external' && (typeof profile.identityFile !== 'string' || profile.identityFile.length === 0)) {
      throw invalid('external-key profile has no identityFile', { profileId });
    }

    const verifier = this.#hostVerifierFor({
      scope,
      profile,
      sessionId: options.dshSessionId ?? null,
    });
    const sessionOptions = {
      host: profile.host,
      user: profile.user,
      port: profile.port,
      hostVerifier: verifier.verify,
      ...(Number.isInteger(options.cols) ? { cols: options.cols } : {}),
      ...(Number.isInteger(options.rows) ? { rows: options.rows } : {}),
      ...(typeof options.term === 'string' ? { term: options.term } : {}),
      ...(typeof options.name === 'string' && options.name.trim() !== '' ? { name: options.name.trim() } : {}),
      ...(Number.isInteger(options.connectTimeoutMs) ? { connectTimeoutMs: options.connectTimeoutMs } : {}),
      profileId: profile.id,
      // This call is already inside the profile service; the session service
      // must create the PTY directly instead of routing back into this method.
      profileResolved: true,
      origin: options.origin === 'ai' ? 'ai' : 'human',
      ...(typeof options.dshSessionId === 'string' ? { dshSessionId: options.dshSessionId } : {}),
    };

    let session = null;
    try {
      if (profile.authMode === 'managed') {
        if (typeof profile.keyId !== 'string' || profile.keyId.length === 0) {
          await this.#markKeyMissing(scope, profile);
          throw new SshProfileServiceError('ssh/key-missing', 'Managed key is missing; reinstall it with a one-time password', {
            profileId: profile.id,
          });
        }
        await this.#keyStore.withPrivateKey(profile.keyId, async (privateKeyPem) => {
          session = await this.#sessionService.openSshTerminal({
            ...sessionOptions,
            privateKey: Buffer.from(privateKeyPem),
          });
        });
      } else {
        session = await this.#sessionService.openSshTerminal({
          ...sessionOptions,
          identityFile: profile.identityFile,
        });
      }
    } catch (error) {
      if (verifier.error !== null) throw verifier.error;
      if (error?.code === 'ssh/key-not-authorized' || error?.code === 'ssh/key-missing') {
        await this.#markKeyMissing(scope, profile);
        this.#record('ssh/key-not-authorized', {
          projectKey: scope,
          profileId: profile.id,
          host: profile.host,
          port: profile.port,
          code: error.code,
          result: 'failed',
        });
      }
      throw error;
    }

    const patch = {
      keyState: 'ready',
      ...(verifier.fingerprint !== null ? { hostKeyFingerprint: verifier.fingerprint } : {}),
    };
    try {
      await this.#profileStore.update(scope, profile.id, patch);
      await this.#profileStore.touchConnected(scope, profile.id, this.#now());
    } catch {
      // A profile metadata update must not tear down an established session.
    }
    if (profile.authMode === 'managed' && typeof profile.keyId === 'string') {
      try {
        await this.#keyStore.markUsed(profile.keyId, this.#now());
      } catch {
        // Usage metadata is best-effort.
      }
    }
    if (verifier.event !== null) {
      // HostKeyVerifier already persisted the audit event; nothing secret here.
      this.#record('ssh/host-key-auto-updated', {
        projectKey: scope,
        profileId: profile.id,
        host: verifier.event.host,
        port: verifier.event.port,
        result: 'auto-accepted',
        code: verifier.event.type,
      });
    }
    return session;
  }

  async #markKeyMissing(scope, profile) {
    try {
      await this.#profileStore.update(scope, profile.id, { keyState: 'key-missing' });
    } catch {
      // Keep the original connection error.
    }
  }

  /**
   * First connection: bootstrap a managed key and immediately open the
   * session. If opening fails, the just-created profile/key are rolled back so
   * an unsuccessful first connection leaves no half-built state.
   *
   * @param {object} options
   * @returns {Promise<{profile: object, session: object}>}
   */
  async bootstrapAndOpen(options = {}) {
    const scope = this.#scope(options.projectKey);
    const result = await this.#bootstrap.bootstrap({ ...options, projectKey: scope });
    try {
      const session = await this.openTerminal({
        ...options,
        projectKey: scope,
        profileId: result.profile.id,
      });
      return {
        profile: await this.getProfile({ projectKey: scope, profileId: result.profile.id }),
        session,
        key: result.key,
      };
    } catch (error) {
      if (typeof this.#bootstrap.cleanupRemoteKey === 'function' && result.key?.publicKey) {
        try {
          await this.#bootstrap.cleanupRemoteKey({
            host: result.profile.host,
            user: result.profile.user,
            port: result.profile.port,
            password: options.password,
            publicKey: result.key.publicKey,
          });
        } catch {
          // Remote cleanup is best-effort; the local rollback below still runs.
        }
      }
      try {
        await this.#profileStore.delete(scope, result.profile.id);
      } catch {
        // The original first-connection failure is the actionable error.
      }
      if (error !== null && typeof error === 'object') {
        error.details = { ...(error.details ?? {}), bootstrapRolledBack: true };
      }
      throw error;
    }
  }

  /**
   * Reinstall the managed key using one password. The profile is never deleted
   * on failure.
   *
   * @param {object} options
   * @returns {Promise<object>} annotated profile
   */
  async repair(options = {}) {
    const scope = this.#scope(options.projectKey);
    const profile = await this.#bootstrap.repair({ ...options, projectKey: scope });
    return this.#publicProfile(profile);
  }

  /**
   * Rotate the managed key after installing/verifying the replacement.
   *
   * @param {object} options
   * @returns {Promise<object>} annotated profile
   */
  async rotate(options = {}) {
    const scope = this.#scope(options.projectKey);
    const profile = await this.#bootstrap.rotate({ ...options, projectKey: scope });
    return this.#publicProfile(profile);
  }
}

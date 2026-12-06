import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { normalizeSha256Fingerprint } from './ssh-key-store.js';
import { JsonFileDocumentStore, SshStorageError } from './ssh-storage.js';

/**
 * Host-level host-key verifier implementing the product's global `dev-auto`
 * policy.
 *
 * First contact records the SHA256 fingerprint (TOFU). A matching fingerprint
 * passes. A changed fingerprint under `dev-auto` is accepted, persisted, and
 * published as an `ssh/host-key-auto-updated` event carrying old/new SHA256 values;
 * under `strict` the same change is rejected without replacing the stored
 * fingerprint. Corrupt stored state is always an error and is never treated as
 * first contact, so corruption cannot silently trust a new key.
 *
 * The verifier is independent of SSH transports: humans and agents share one
 * instance so they cannot diverge into two host-key policies.
 */

const DOCUMENT_VERSION = 1;
const DEFAULT_PORT = 22;
const DEFAULT_POLICY = 'dev-auto';
const MAX_EVENTS = 200;
const HOST_PATTERN = /^[A-Za-z0-9._:\[\]-]+$/;
const POLICIES = new Set(['dev-auto', 'strict']);

/** Error with a stable host-key error code. */
export class HostKeyVerifierError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'HostKeyVerifierError';
    this.code = code;
    this.details = details;
  }
}

function invalid(message, details = {}) {
  return new HostKeyVerifierError('ssh/validation-failed', message, details);
}

function corrupt() {
  return new HostKeyVerifierError('ssh/host-key-store-corrupt', 'Stored SSH host keys are corrupt');
}

function unavailable() {
  return new HostKeyVerifierError('ssh/host-key-store-unavailable', 'SSH host-key storage is unavailable');
}

function normalizeHost(value) {
  if (typeof value !== 'string') throw invalid('host must be a non-empty string');
  const host = value.trim();
  if (host.length === 0) throw invalid('host must be a non-empty string');
  if (host.length > 255) throw invalid('host must be at most 255 characters');
  if (host.startsWith('-') || host.includes('@') || !HOST_PATTERN.test(host)) {
    throw invalid('host is invalid');
  }
  return host;
}

function normalizePort(value) {
  if (value === undefined || value === null) return DEFAULT_PORT;
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw invalid('port must be an integer between 1 and 65535');
  }
  return value;
}

function normalizePolicy(value) {
  if (value === undefined || value === null) return DEFAULT_POLICY;
  if (!POLICIES.has(value)) throw invalid("hostKeyPolicy must be 'dev-auto' or 'strict'");
  return value;
}

function normalizeRequiredFingerprint(value) {
  if (value === undefined || value === null || value === '') {
    throw new HostKeyVerifierError('ssh/host-key-missing', 'SSH host key fingerprint is missing');
  }
  const fingerprint = normalizeSha256Fingerprint(value);
  if (fingerprint === null) {
    throw new HostKeyVerifierError('ssh/host-key-fingerprint-invalid', 'SSH host key fingerprint is invalid');
  }
  return fingerprint;
}

function endpointId(host, port) {
  return `${host.toLowerCase()}|${port}`;
}

function emptyDocument() {
  return { version: DOCUMENT_VERSION, hosts: {}, events: [] };
}

function validateStoredEvent(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)
    || typeof raw.id !== 'string'
    || raw.type !== 'ssh/host-key-auto-updated'
    || raw.result !== 'auto-accepted'
    || typeof raw.host !== 'string'
    || !Number.isInteger(raw.port)
    || normalizeSha256Fingerprint(raw.oldFingerprint) === null
    || normalizeSha256Fingerprint(raw.newFingerprint) === null
    || !Number.isFinite(raw.at)
    || (raw.profileId !== null && raw.profileId !== undefined && typeof raw.profileId !== 'string')
    || (raw.projectKey !== null && raw.projectKey !== undefined && typeof raw.projectKey !== 'string')
    || (raw.sessionId !== null && raw.sessionId !== undefined && typeof raw.sessionId !== 'string')) {
    throw corrupt();
  }
  return {
    id: raw.id,
    type: 'ssh/host-key-auto-updated',
    result: 'auto-accepted',
    host: raw.host,
    port: raw.port,
    oldFingerprint: normalizeSha256Fingerprint(raw.oldFingerprint),
    newFingerprint: normalizeSha256Fingerprint(raw.newFingerprint),
    at: raw.at,
    profileId: raw.profileId ?? null,
    projectKey: raw.projectKey ?? null,
    sessionId: raw.sessionId ?? null,
  };
}

function validateDocument(document) {
  if (document === null || typeof document !== 'object' || Array.isArray(document)
    || document.version !== DOCUMENT_VERSION
    || document.hosts === null || typeof document.hosts !== 'object' || Array.isArray(document.hosts)
    || !Array.isArray(document.events)) {
    throw corrupt();
  }
  const hosts = {};
  for (const [key, raw] of Object.entries(document.hosts)) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw corrupt();
    const fingerprint = normalizeSha256Fingerprint(raw.fingerprint);
    if (fingerprint === null || !Number.isFinite(raw.firstSeenAt) || !Number.isFinite(raw.updatedAt)) {
      throw corrupt();
    }
    hosts[key] = {
      fingerprint,
      firstSeenAt: raw.firstSeenAt,
      updatedAt: raw.updatedAt,
    };
  }
  const events = document.events.map(validateStoredEvent);
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
  return { version: DOCUMENT_VERSION, hosts, events };
}

/**
 * Host-key verifier with a project/profile-optional audit trail.
 */
export class HostKeyVerifier {
  #documents;
  #now;
  #subscribers = new Set();

  /**
   * @param {{
   *   documentStore?: { read: () => Promise<object | undefined>, write: (value: object) => Promise<void> },
   *   dataDir?: string,
   *   fileSystem?: object,
   *   now?: () => number,
   * }} [options]
   */
  constructor({ documentStore, dataDir, fileSystem, now = Date.now } = {}) {
    if (documentStore !== undefined) {
      if (documentStore === null || typeof documentStore !== 'object'
        || typeof documentStore.read !== 'function' || typeof documentStore.write !== 'function') {
        throw new TypeError('HostKeyVerifier documentStore must provide read() and write()');
      }
      this.#documents = documentStore;
    } else if (typeof dataDir === 'string' && dataDir.trim().length > 0) {
      this.#documents = new JsonFileDocumentStore({
        path: join(dataDir, 'ssh-host-keys.json'),
        fs: fileSystem,
      });
    } else {
      throw new TypeError('HostKeyVerifier requires a documentStore or dataDir');
    }
    if (typeof now !== 'function') throw new TypeError('now must be a function');
    this.#now = now;
  }

  #storageError(error) {
    if (error instanceof HostKeyVerifierError) return error;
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
    return validateDocument(document);
  }

  async #save(document) {
    try {
      await this.#documents.write(document);
    } catch (error) {
      throw this.#storageError(error);
    }
  }

  #emit(event) {
    for (const listener of [...this.#subscribers]) {
      try {
        listener({ ...event });
      } catch {
        // A broken observer must not change an already committed host-key update.
      }
    }
  }

  /**
   * Verify one host key.
   *
   * @param {{
   *   host: string,
   *   port?: number,
   *   fingerprint: string,
   *   policy?: 'dev-auto' | 'strict',
   *   profileId?: string | null,
   *   projectKey?: string | null,
   *   sessionId?: string | null,
   * }} options
   * @returns {Promise<object>} verification result; `event` and `previousFingerprint` when changed.
   */
  async verify({ host, port = DEFAULT_PORT, fingerprint, policy = DEFAULT_POLICY, profileId = null, projectKey = null, sessionId = null } = {}) {
    const normalizedHost = normalizeHost(host);
    const normalizedPort = normalizePort(port);
    const normalizedPolicy = normalizePolicy(policy);
    const newFingerprint = normalizeRequiredFingerprint(fingerprint);
    const key = endpointId(normalizedHost, normalizedPort);
    const document = await this.#load();
    const existing = document.hosts[key];
    const now = this.#now();

    if (existing === undefined) {
      // First contact is trust-on-first-use for every policy: no prior trust
      // anchor exists, and the future strict enrollment path can call
      // `remember()` before a strict connection if the product wants to
      // require an out-of-band fingerprint.
      document.hosts[key] = { fingerprint: newFingerprint, firstSeenAt: now, updatedAt: now };
      await this.#save(document);
      return {
        ok: true,
        status: 'trusted',
        firstUse: true,
        changed: false,
        host: normalizedHost,
        port: normalizedPort,
        fingerprint: newFingerprint,
      };
    }

    if (existing.fingerprint === newFingerprint) {
      return {
        ok: true,
        status: 'trusted',
        firstUse: false,
        changed: false,
        host: normalizedHost,
        port: normalizedPort,
        fingerprint: newFingerprint,
      };
    }

    if (normalizedPolicy === 'strict') {
      throw new HostKeyVerifierError(
        'ssh/host-key-verification-failed',
        `Host key for ${normalizedHost}:${normalizedPort} changed`,
        {
          host: normalizedHost,
          port: normalizedPort,
          oldFingerprint: existing.fingerprint,
          newFingerprint,
          reason: 'host-key-changed',
        },
      );
    }

    const event = {
      id: `host-key-event-${randomBytes(6).toString('hex')}`,
      type: 'ssh/host-key-auto-updated',
      result: 'auto-accepted',
      host: normalizedHost,
      port: normalizedPort,
      oldFingerprint: existing.fingerprint,
      newFingerprint,
      at: now,
      profileId: typeof profileId === 'string' && profileId.length > 0 ? profileId : null,
      projectKey: typeof projectKey === 'string' && projectKey.length > 0 ? projectKey : null,
      sessionId: typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : null,
    };
    document.hosts[key] = {
      fingerprint: newFingerprint,
      firstSeenAt: existing.firstSeenAt,
      updatedAt: now,
    };
    document.events.push(event);
    if (document.events.length > MAX_EVENTS) document.events.splice(0, document.events.length - MAX_EVENTS);
    await this.#save(document);
    this.#emit(event);
    return {
      ok: true,
      status: 'trusted',
      firstUse: false,
      changed: true,
      host: normalizedHost,
      port: normalizedPort,
      fingerprint: newFingerprint,
      previousFingerprint: existing.fingerprint,
      event: { ...event },
    };
  }

  /**
   * Read the trusted fingerprint for one endpoint.
   *
   * @param {string} host
   * @param {number} [port]
   * @returns {Promise<{fingerprint: string, firstSeenAt: number, updatedAt: number} | null>}
   */
  async getFingerprint(host, port = DEFAULT_PORT) {
    const normalizedHost = normalizeHost(host);
    const normalizedPort = normalizePort(port);
    const document = await this.#load();
    const record = document.hosts[endpointId(normalizedHost, normalizedPort)];
    return record === undefined ? null : { ...record };
  }

  /**
   * Explicitly trust one fingerprint without a connection. This is the future
   * per-profile strict enrollment seam; no UI uses it in the MVP.
   *
   * @param {{ host: string, port?: number, fingerprint: string }} options
   * @returns {Promise<{fingerprint: string, firstSeenAt: number, updatedAt: number}>}
   */
  async remember({ host, port = DEFAULT_PORT, fingerprint } = {}) {
    const normalizedHost = normalizeHost(host);
    const normalizedPort = normalizePort(port);
    const trusted = normalizeRequiredFingerprint(fingerprint);
    const document = await this.#load();
    const key = endpointId(normalizedHost, normalizedPort);
    const now = this.#now();
    const existing = document.hosts[key];
    document.hosts[key] = {
      fingerprint: trusted,
      firstSeenAt: existing?.firstSeenAt ?? now,
      updatedAt: now,
    };
    await this.#save(document);
    return { ...document.hosts[key] };
  }

  /**
   * List recorded host-key change events, newest first.
   *
   * @param {{ profileId?: string, host?: string, port?: number, limit?: number }} [filter]
   * @returns {Promise<object[]>}
   */
  async listChanges({ profileId, host, port, limit = 50 } = {}) {
    if (!Number.isInteger(limit) || limit < 1) throw invalid('limit must be a positive integer');
    const normalizedHost = host === undefined ? null : normalizeHost(host);
    const normalizedPort = port === undefined ? null : normalizePort(port);
    const document = await this.#load();
    let events = document.events;
    if (typeof profileId === 'string') events = events.filter((event) => event.profileId === profileId);
    if (normalizedHost !== null) events = events.filter((event) => event.host === normalizedHost);
    if (normalizedPort !== null) events = events.filter((event) => event.port === normalizedPort);
    return events.slice(-Math.min(limit, MAX_EVENTS)).reverse().map((event) => ({ ...event }));
  }

  /**
   * Subscribe to host-key change events. Listener failures are contained.
   *
   * @param {(event: object) => void} listener
   * @returns {() => void} unsubscribe
   */
  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('subscribe requires a function');
    this.#subscribers.add(listener);
    return () => {
      this.#subscribers.delete(listener);
    };
  }
}

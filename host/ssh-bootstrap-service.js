import { Client } from 'ssh2';
import { normalizeSshOptions } from './ssh-session.js';
import { computeHostKeyFingerprint } from './ssh-pty.js';

/**
 * First-connection and recovery flows for managed SSH keys.
 *
 * The bootstrap service owns the only path that accepts a password:
 *  - generate an Ed25519 key through `SshKeyStore`;
 *  - install its public key into the remote `~/.ssh/authorized_keys` through a
 *    short-lived command connection (append-only, never overwrite);
 *  - reconnect with the new private key and run a trivial command to prove the
 *    key works;
 *  - persist the profile last, so a failed bootstrap leaves no profile/key.
 *
 * Passwords live only in local variables for the duration of one flow. They are
 * never written to the profile store, key store, audit log, session info, or an
 * error message. The command runner is injectable so tests can use a fake SSH
 * target without a real network.
 */

const MAX_PASSWORD_LENGTH = 1024;
const MAX_COMMAND_OUTPUT = 16 * 1024;
const DEFAULT_COMMAND_TIMEOUT_MS = 30_000;

/** Error with a stable SSH bootstrap error code. */
export class SshBootstrapError extends Error {
  constructor(code, message, details = {}, { blocked = false } = {}) {
    super(message);
    this.name = 'SshBootstrapError';
    this.code = code;
    this.details = details;
    this.blocked = blocked === true;
  }
}

function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message;
  return String(error);
}

function blocked(reason, message) {
  return new SshBootstrapError('ssh/bootstrap-blocked', message, { reason, blocked: true }, { blocked: true });
}

function invalid(message) {
  return new SshBootstrapError('ssh/profile-invalid', message);
}

function normalizeProjectKey(value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalid('projectKey must be a non-empty string');
  }
  return value.trim();
}

function normalizeConnection({ host, user, port }) {
  try {
    const normalized = normalizeSshOptions({ host, user, port });
    return { host: normalized.host, user: normalized.user, port: normalized.port };
  } catch (error) {
    throw invalid(errorMessage(error));
  }
}

function requirePassword(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw blocked('password-required', 'First-connection key installation requires a one-time password');
  }
  if (value.length > MAX_PASSWORD_LENGTH) {
    throw invalid(`password must be at most ${MAX_PASSWORD_LENGTH} characters`);
  }
  if (value.includes('\u0000')) {
    throw invalid('password must not contain NUL');
  }
  return value;
}

function shellQuote(value) {
  return `'${String(value).replace(/'/gu, `'\\''`)}'`;
}

/**
 * POSIX shell command that appends `publicKey` to `~/.ssh/authorized_keys`
 * without replacing or rewriting existing entries. Safe for keys containing
 * spaces in the comment because the whole line is single-quoted.
 *
 * @param {string} publicKey
 * @returns {string}
 */
export function buildAuthorizedKeysInstallCommand(publicKey) {
  if (typeof publicKey !== 'string' || publicKey.trim().length === 0 || /[\r\n]/u.test(publicKey)) {
    throw invalid('publicKey must be one non-empty OpenSSH authorized_keys line');
  }
  const key = shellQuote(publicKey.trim());
  return [
    'umask 077',
    'mkdir -p "$HOME/.ssh"',
    'chmod 700 "$HOME/.ssh"',
    'touch "$HOME/.ssh/authorized_keys"',
    'chmod 600 "$HOME/.ssh/authorized_keys"',
    `if ! grep -qxF ${key} "$HOME/.ssh/authorized_keys" 2>/dev/null; then printf '%s\\n' ${key} >> "$HOME/.ssh/authorized_keys"; fi`,
  ].join(' && ');
}

/**
 * POSIX shell command that removes one exact authorized_keys line. Used only
 * for best-effort cleanup after a failed bootstrap; a failure is audited and
 * reported, never hidden.
 *
 * @param {string} publicKey
 * @returns {string}
 */
export function buildAuthorizedKeysRemoveCommand(publicKey) {
  if (typeof publicKey !== 'string' || publicKey.trim().length === 0 || /[\r\n]/u.test(publicKey)) {
    throw invalid('publicKey must be one non-empty OpenSSH authorized_keys line');
  }
  const key = shellQuote(publicKey.trim());
  return [
    'if [ -f "$HOME/.ssh/authorized_keys" ]',
    'then tmp="$HOME/.ssh/authorized_keys.io-workbench.$$"',
    `grep -vxF ${key} "$HOME/.ssh/authorized_keys" > "$tmp" 2>/dev/null`,
    'mv -f "$tmp" "$HOME/.ssh/authorized_keys"',
    'chmod 600 "$HOME/.ssh/authorized_keys"',
    'fi',
  ].join('; ');
}

function truncateOutput(value) {
  if (typeof value !== 'string') return '';
  return value.length <= MAX_COMMAND_OUTPUT ? value : value.slice(-MAX_COMMAND_OUTPUT);
}

function connectErrorCode(error) {
  const level = typeof error?.level === 'string' ? error.level : '';
  const code = typeof error?.code === 'string' ? error.code : '';
  const message = errorMessage(error);
  if (level === 'client-authentication') return 'ssh/authentication-failed';
  if (level === 'handshake' && /host denied|verification failed/iu.test(message)) {
    return 'ssh/host-key-verification-failed';
  }
  if (code === 'ENOTFOUND' || code === 'ECONNREFUSED' || code === 'EHOSTUNREACH' || code === 'ETIMEDOUT') {
    return 'ssh/host-not-found';
  }
  return 'ssh/connect-failed';
}

/**
 * Default command runner backed by the pure-JS `ssh2` client. It is deliberately
 * narrow: connect with either a one-time password or an in-memory private key,
 * run one command, collect output, disconnect. It never prints key material.
 */
export class Ssh2CommandRunner {
  #clientFactory;
  #connectTimeoutMs;

  /**
   * @param {{ clientFactory?: () => object, connectTimeoutMs?: number }} [options]
   */
  constructor({ clientFactory = () => new Client(), connectTimeoutMs = 10_000 } = {}) {
    if (typeof clientFactory !== 'function') throw new TypeError('clientFactory must be a function');
    this.#clientFactory = clientFactory;
    this.#connectTimeoutMs = Number.isInteger(connectTimeoutMs) && connectTimeoutMs > 0
      ? connectTimeoutMs
      : 10_000;
  }

  /**
   * @param {{
   *   host: string,
   *   user: string,
   *   port?: number,
   *   password?: string,
   *   privateKey?: string | Buffer,
   *   hostVerifier?: (fingerprint: string) => boolean | Promise<boolean>,
   * }} auth
   * @param {string} command
   * @param {{ timeoutMs?: number, signal?: AbortSignal | null }} [options]
   * @returns {Promise<{code: number, stdout: string, stderr: string, hostKeyFingerprint: string | null}>}
   */
  async run(auth = {}, command, { timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS, signal = null } = {}) {
    if (typeof command !== 'string' || command.trim().length === 0) {
      throw new SshBootstrapError('ssh/key-install-failed', 'SSH bootstrap command must be non-empty');
    }
    let connection;
    try {
      connection = normalizeSshOptions(auth);
    } catch (error) {
      throw new SshBootstrapError('ssh/profile-invalid', errorMessage(error));
    }
    const client = this.#clientFactory();
    if (client === null || typeof client !== 'object' || typeof client.connect !== 'function') {
      throw new SshBootstrapError('ssh/connect-failed', 'SSH command client is unavailable');
    }
    // A rejected auth attempt may emit a late `error` event during teardown.
    // The structured error path below handles the failure; this sink prevents
    // the whole DSH Host from terminating on the trailing EventEmitter error.
    client.on?.('error', () => {});

    let hostKeyFingerprint = null;
    let hostKeyError = null;
    const config = {
      host: connection.host,
      port: connection.port,
      username: connection.user,
      readyTimeout: this.#connectTimeoutMs,
      keepaliveInterval: 15_000,
      keepaliveCountMax: 3,
    };
    if (typeof auth.password === 'string' && auth.password.length > 0) {
      config.password = auth.password;
      config.tryKeyboard = true;
      // Some embedded sshd configurations expose password auth only through
      // keyboard-interactive. Without this handler ssh2 waits for the prompt
      // to be answered until the handshake timeout, which looks like a stuck
      // "logging in" state in the UI.
      client.on?.('keyboard-interactive', (_name, _instructions, _language, prompts, finish) => {
        const answers = Array.isArray(prompts) ? prompts.map(() => auth.password) : [];
        finish(answers);
      });
    } else if (auth.privateKey !== undefined && auth.privateKey !== null) {
      config.privateKey = Buffer.isBuffer(auth.privateKey)
        ? Buffer.from(auth.privateKey)
        : Buffer.from(String(auth.privateKey), 'utf8');
    } else {
      throw new SshBootstrapError('ssh/authentication-failed', 'SSH bootstrap requires a password or private key');
    }
    if (typeof auth.hostVerifier === 'function') {
      config.hostVerifier = (keyBlob, verify) => {
        let fingerprint;
        try {
          fingerprint = computeHostKeyFingerprint(keyBlob);
        } catch {
          return false;
        }
        hostKeyFingerprint = fingerprint;
        let outcome;
        try {
          outcome = auth.hostVerifier(fingerprint);
        } catch (error) {
          hostKeyError = error;
          return false;
        }
        if (outcome !== null && typeof outcome === 'object' && typeof outcome.then === 'function') {
          outcome.then(
            (permitted) => verify(permitted !== false),
            (error) => {
              hostKeyError = error;
              verify(false);
            },
          );
          return undefined;
        }
        return outcome !== false;
      };
    }

    let aborted = false;
    const onAbort = () => {
      aborted = true;
      try {
        client.end?.();
      } catch {
        // A not-yet-connected client ignores end().
      }
    };
    if (signal !== null && signal !== undefined && typeof signal.addEventListener === 'function') {
      if (signal.aborted === true) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = () => {
      signal?.removeEventListener?.('abort', onAbort);
    };

    try {
      await new Promise((resolve, reject) => {
        let settled = false;
        let timer = null;
        const finish = (error) => {
          if (settled) return;
          settled = true;
          if (timer !== null) clearTimeout(timer);
          cleanup();
          try {
            client.off?.('ready', onReady);
            client.off?.('error', onError);
          } catch {
            // Fake clients may not implement off().
          }
          if (error === null) resolve();
          else reject(error);
        };
        const onReady = () => finish(null);
        const onError = (error) => {
          try {
            client.end?.();
          } catch {
            // The failed connection may already be gone.
          }
          if (hostKeyError !== null) {
            finish(hostKeyError);
            return;
          }
          finish(new SshBootstrapError(
            aborted ? 'ssh/bootstrap-cancelled' : connectErrorCode(error),
            aborted ? 'SSH bootstrap was cancelled' : `SSH connection failed: ${errorMessage(error)}`,
          ));
        };
        client.once?.('ready', onReady);
        client.on?.('error', onError);
        timer = setTimeout(() => {
          try {
            client.end?.();
          } catch {
            // Timeout teardown is best effort.
          }
          finish(new SshBootstrapError('ssh/connect-timeout', 'SSH connection timed out'));
        }, timeoutMs);
        timer.unref?.();
        try {
          client.connect(config);
        } catch (error) {
          finish(new SshBootstrapError('ssh/connect-failed', `SSH connection failed: ${errorMessage(error)}`));
        }
      });

      if (aborted) {
        throw new SshBootstrapError('ssh/bootstrap-cancelled', 'SSH bootstrap was cancelled');
      }

      return await new Promise((resolve, reject) => {
        let settled = false;
        let timer = null;
        const onClientError = (error) => {
          finish(new SshBootstrapError('ssh/connect-failed', `SSH connection failed: ${errorMessage(error)}`));
        };
        const onClientClose = () => {
          if (!settled) {
            finish(new SshBootstrapError('ssh/connect-failed', 'SSH connection closed before the command completed'));
          }
        };
        const finish = (error, value) => {
          if (settled) return;
          settled = true;
          if (timer !== null) clearTimeout(timer);
          try {
            client.off?.('error', onClientError);
            client.off?.('close', onClientClose);
          } catch {
            // Fake clients may not implement off().
          }
          try {
            client.end?.();
          } catch {
            // The connection may already be gone.
          }
          if (error === null) resolve(value);
          else reject(error);
        };
        client.on?.('error', onClientError);
        client.on?.('close', onClientClose);
        timer = setTimeout(() => {
          finish(new SshBootstrapError('ssh/command-timeout', 'SSH bootstrap command timed out'));
        }, timeoutMs);
        timer.unref?.();
        let invocation;
        try {
          invocation = client.exec(command, (error, stream) => {
            if (error !== null && error !== undefined) {
              finish(new SshBootstrapError('ssh/key-install-failed', `SSH command failed: ${errorMessage(error)}`));
              return;
            }
            if (stream === null || typeof stream !== 'object') {
              finish(new SshBootstrapError('ssh/key-install-failed', 'SSH command channel is unavailable'));
              return;
            }
            let stdout = '';
            let stderr = '';
            let exitCode = 0;
            stream.on?.('data', (chunk) => {
              stdout += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
            });
            stream.stderr?.on?.('data', (chunk) => {
              stderr += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
            });
            stream.on?.('exit', (code) => {
              if (Number.isInteger(code)) exitCode = code;
            });
            stream.on?.('close', () => {
              finish(null, {
                code: exitCode,
                stdout: truncateOutput(stdout),
                stderr: truncateOutput(stderr),
                hostKeyFingerprint,
              });
            });
            stream.on?.('error', (streamError) => {
              finish(new SshBootstrapError('ssh/key-install-failed', `SSH command failed: ${errorMessage(streamError)}`));
            });
          });
        } catch (error) {
          finish(new SshBootstrapError('ssh/key-install-failed', `SSH command failed: ${errorMessage(error)}`));
          return;
        }
        if (invocation !== null && typeof invocation === 'object' && typeof invocation.then === 'function') {
          invocation.catch((error) => {
            finish(new SshBootstrapError('ssh/key-install-failed', `SSH command failed: ${errorMessage(error)}`));
          });
        }
      });
    } finally {
      cleanup();
      if (hostKeyFingerprint === null && hostKeyError === null) {
        // No host key was verified; callers decide whether this is acceptable.
      }
    }
  }
}

function assertService(value, methods, name) {
  if (value === null || typeof value !== 'object') throw new TypeError(`${name} must be an object`);
  for (const method of methods) {
    if (typeof value[method] !== 'function') throw new TypeError(`${name} must provide ${method}()`);
  }
}

function publicKeyMetadata(key) {
  return {
    id: key.id,
    algorithm: key.algorithm,
    publicKey: key.publicKey,
    fingerprint: key.fingerprint,
    state: key.state,
    createdAt: key.createdAt,
    comment: key.comment,
  };
}

/**
 * First-connection bootstrap, reinstall, and rotation flows.
 */
export class SshBootstrapService {
  #keyStore;
  #profileStore;
  #hostKeyVerifier;
  #commandRunner;
  #audit;
  #now;

  /**
   * @param {{
   *   keyStore: object,
   *   profileStore: object,
   *   hostKeyVerifier: object,
   *   commandRunner: object,
   *   audit?: object | null,
   *   now?: () => number,
   * }} options
   */
  constructor({ keyStore, profileStore, hostKeyVerifier, commandRunner, audit = null, now = Date.now } = {}) {
    assertService(keyStore, ['generateKey', 'getPublicKey', 'withPrivateKey', 'delete', 'retire'], 'SshBootstrapService keyStore');
    assertService(profileStore, ['create', 'get', 'update'], 'SshBootstrapService profileStore');
    assertService(hostKeyVerifier, ['verify'], 'SshBootstrapService hostKeyVerifier');
    assertService(commandRunner, ['run'], 'SshBootstrapService commandRunner');
    if (audit !== null) assertService(audit, ['record'], 'SshBootstrapService audit');
    if (typeof now !== 'function') throw new TypeError('SshBootstrapService now must be a function');
    this.#keyStore = keyStore;
    this.#profileStore = profileStore;
    this.#hostKeyVerifier = hostKeyVerifier;
    this.#commandRunner = commandRunner;
    this.#audit = audit;
    this.#now = now;
  }

  #record(type, fields = {}) {
    if (this.#audit === null) return;
    try {
      this.#audit.record({ type, at: this.#now(), ...fields });
    } catch {
      // Audit failures must not change the outcome of a committed operation.
    }
  }

  /**
   * Install one public key and verify it with the matching private key.
   *
   * @returns {Promise<{hostKey: object | null, installOutput: string}>}
   */
  async #installAndVerify({
    projectKey,
    profileId = null,
    host,
    user,
    port,
    password,
    key,
    policy = 'dev-auto',
    signal,
  }) {
    const observations = [];
    let hostKeyError = null;
    const hostVerifier = async (fingerprint) => {
      try {
        const outcome = await this.#hostKeyVerifier.verify({
          host,
          port,
          fingerprint,
          policy,
          profileId,
          projectKey,
          sessionId: null,
        });
        observations.push(outcome);
        return true;
      } catch (error) {
        hostKeyError = error;
        return false;
      }
    };

    let installResult;
    try {
      installResult = await this.#commandRunner.run(
        { host, user, port, password, hostVerifier },
        buildAuthorizedKeysInstallCommand(key.publicKey),
        { signal, timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS },
      );
    } catch (error) {
      if (hostKeyError !== null) throw hostKeyError;
      throw error;
    }
    if (!Number.isInteger(installResult?.code) || installResult.code !== 0) {
      throw new SshBootstrapError('ssh/key-install-failed', 'Installing the managed public key failed', {
        stage: 'install',
        exitCode: Number.isInteger(installResult?.code) ? installResult.code : null,
        stderr: truncateOutput(installResult?.stderr),
      });
    }

    let verifyResult;
    try {
      await this.#keyStore.withPrivateKey(key.id, async (privateKeyPem) => {
        verifyResult = await this.#commandRunner.run(
          { host, user, port, privateKey: Buffer.from(privateKeyPem), hostVerifier },
          'true',
          { signal, timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS },
        );
      });
    } catch (error) {
      if (hostKeyError !== null) throw hostKeyError;
      if (error?.code === 'ssh/authentication-failed') {
        throw new SshBootstrapError('ssh/key-not-authorized', 'The installed key could not authenticate to the target', {
          stage: 'verify',
        });
      }
      throw error;
    }
    if (!Number.isInteger(verifyResult?.code) || verifyResult.code !== 0) {
      throw new SshBootstrapError('ssh/key-not-authorized', 'The installed key could not authenticate to the target', {
        stage: 'verify',
        exitCode: Number.isInteger(verifyResult?.code) ? verifyResult.code : null,
      });
    }

    return {
      hostKey: observations.length > 0 ? observations[observations.length - 1] : null,
      installOutput: installResult.stdout ?? '',
    };
  }

  async #cleanupRemote({ host, user, port, password, publicKey, signal }) {
    try {
      const result = await this.#commandRunner.run(
        { host, user, port, password },
        buildAuthorizedKeysRemoveCommand(publicKey),
        { signal, timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS },
      );
      if (Number.isInteger(result?.code) && result.code === 0) return 'removed';
      return 'failed';
    } catch {
      return 'failed';
    }
  }

  async #removeFailedKey({ key, installed, connection, signal }) {
    const result = { local: 'skipped', remote: 'skipped' };
    if (installed && key !== null) {
      result.remote = await this.#cleanupRemote({
        ...connection,
        publicKey: key.publicKey,
        signal,
      });
    }
    if (key !== null) {
      try {
        await this.#keyStore.delete(key.id);
        result.local = 'deleted';
      } catch {
        result.local = 'failed';
      }
    }
    return result;
  }

  /**
   * First-connection bootstrap. Does not open the interactive session; the
   * profile service composes bootstrap + open and rolls back if opening fails.
   *
   * @param {{
   *   projectKey: string,
   *   host: string,
   *   user: string,
   *   port?: number,
   *   alias?: string,
   *   password: string,
   *   signal?: AbortSignal | null,
   * }} options
   * @returns {Promise<{profile: object, key: object, hostKey: object | null}>}
   */
  async bootstrap(options = {}) {
    if (options === null || typeof options !== 'object' || Array.isArray(options)) {
      throw invalid('bootstrap options must be an object');
    }
    const projectKey = normalizeProjectKey(options.projectKey);
    const connection = normalizeConnection(options);
    const password = requirePassword(options.password);
    const signal = options.signal ?? null;
    const comment = `io-workbench:${connection.user}@${connection.host}`.slice(0, 256);
    let key = null;
    let installed = false;
    try {
      key = await this.#keyStore.generateKey({ comment });
      const outcome = await this.#installAndVerify({
        projectKey,
        profileId: null,
        ...connection,
        password,
        key,
        signal,
      });
      installed = true;
      const profile = await this.#profileStore.create(projectKey, {
        ...(typeof options.alias === 'string' && options.alias.trim() !== '' ? { alias: options.alias } : {}),
        ...connection,
        authMode: 'managed',
        keyId: key.id,
        hostKeyFingerprint: outcome.hostKey?.fingerprint ?? null,
        hostKeyPolicy: 'dev-auto',
        keyState: 'ready',
      });
      await this.#record('ssh/key-installed', {
        projectKey,
        profileId: profile.id,
        host: connection.host,
        port: connection.port,
        keyId: key.id,
        keyFingerprint: key.fingerprint,
        result: 'succeeded',
      });
      return { profile, key: publicKeyMetadata(key), hostKey: outcome.hostKey };
    } catch (error) {
      const cleanup = await this.#removeFailedKey({
        key,
        installed,
        connection: { ...connection, password },
        signal,
      });
      await this.#record('ssh/key-install-failed', {
        projectKey,
        host: connection.host,
        port: connection.port,
        keyId: key?.id ?? null,
        result: 'failed',
        code: typeof error?.code === 'string' ? error.code : 'ssh/key-install-failed',
        cleanup,
      });
      if (error instanceof SshBootstrapError) {
        error.details = { ...error.details, cleanup };
        throw error;
      }
      if (typeof error?.code === 'string' && error.code.startsWith('ssh/')) {
        throw new SshBootstrapError(error.code, errorMessage(error), {
          ...(error.details !== null && typeof error.details === 'object' ? error.details : {}),
          cleanup,
        });
      }
      throw new SshBootstrapError('ssh/key-install-failed', 'First-connection key installation failed', {
        stage: 'unknown',
        cleanup,
      });
    }
  }

  /**
   * Best-effort remote removal of one installed public key. Used by the profile
   * service when a first connection must be rolled back after the key install
   * succeeded but opening the interactive session failed.
   *
   * @param {{ host: string, user: string, port?: number, password: string, publicKey: string, signal?: AbortSignal | null }} options
   * @returns {Promise<'removed' | 'failed' | 'skipped'>}
   */
  async cleanupRemoteKey({ host, user, port, password, publicKey, signal = null } = {}) {
    if (typeof password !== 'string' || password.length === 0) return 'skipped';
    if (typeof publicKey !== 'string' || publicKey.length === 0) return 'skipped';
    return this.#cleanupRemote({ host, user, port, password, publicKey, signal });
  }

  /**
   * Reinstall the profile's existing key, or generate a replacement when the
   * stored key is gone. Never deletes the profile on failure.
   *
   * @param {{ projectKey: string, profileId: string, password: string, signal?: AbortSignal | null }} options
   * @returns {Promise<object>} updated profile
   */
  async repair(options = {}) {
    return this.#reinstall({ mode: 'repair', options });
  }

  /**
   * Generate a new key, install and verify it, then switch the profile keyId and
   * retire the old key. On failure the old key/profile stay untouched.
   *
   * @param {{ projectKey: string, profileId: string, password: string, signal?: AbortSignal | null }} options
   * @returns {Promise<object>} updated profile
   */
  async rotate(options = {}) {
    return this.#reinstall({ mode: 'rotate', options });
  }

  async #reinstall({ mode, options }) {
    if (options === null || typeof options !== 'object' || Array.isArray(options)) {
      throw invalid(`${mode} options must be an object`);
    }
    const projectKey = normalizeProjectKey(options.projectKey);
    if (typeof options.profileId !== 'string' || options.profileId.trim().length === 0) {
      throw invalid(`${mode} requires a profileId`);
    }
    const profile = await this.#profileStore.get(projectKey, options.profileId);
    if (profile === null) {
      throw new SshBootstrapError('ssh/profile-not-found', `SSH profile ${options.profileId} does not exist`, {
        profileId: options.profileId,
      });
    }
    if (profile.authMode !== 'managed') {
      throw invalid(`${mode} only applies to managed-key profiles`);
    }
    const password = requirePassword(options.password);
    const signal = options.signal ?? null;
    const connection = { host: profile.host, user: profile.user, port: profile.port };
    const previousKeyId = typeof profile.keyId === 'string' ? profile.keyId : null;
    let key = null;
    let generated = false;
    let installed = false;

    try {
      if (mode === 'rotate') {
        key = await this.#keyStore.generateKey({
          comment: `io-workbench:${connection.user}@${connection.host}`.slice(0, 256),
        });
        generated = true;
      } else if (previousKeyId !== null) {
        try {
          const existing = await this.#keyStore.getPublicKey(previousKeyId);
          if (existing.state === 'active') key = existing;
        } catch (error) {
          if (error?.code !== 'ssh/key-not-found') throw error;
        }
      }
      if (key === null) {
        key = await this.#keyStore.generateKey({
          comment: `io-workbench:${connection.user}@${connection.host}`.slice(0, 256),
        });
        generated = true;
      }

      const outcome = await this.#installAndVerify({
        projectKey,
        profileId: profile.id,
        ...connection,
        password,
        key,
        policy: profile.hostKeyPolicy === 'strict' ? 'strict' : 'dev-auto',
        signal,
      });
      installed = true;

      const patch = {
        keyState: 'ready',
        hostKeyFingerprint: outcome.hostKey?.fingerprint ?? profile.hostKeyFingerprint,
      };
      if (generated) patch.keyId = key.id;
      const updated = await this.#profileStore.update(projectKey, profile.id, patch);
      if (generated && previousKeyId !== null && previousKeyId !== key.id) {
        try {
          await this.#keyStore.retire(previousKeyId);
        } catch {
          // The profile already uses the new key; retirement is an audit cleanup.
        }
      }
      await this.#record(mode === 'rotate' ? 'ssh/key-rotated' : 'ssh/key-reinstalled', {
        projectKey,
        profileId: profile.id,
        host: profile.host,
        port: profile.port,
        keyId: key.id,
        previousKeyId,
        result: 'succeeded',
      });
      return updated;
    } catch (error) {
      const cleanup = await this.#removeFailedKey({
        key,
        installed,
        connection: { ...connection, password },
        signal,
      });
      try {
        await this.#profileStore.update(projectKey, profile.id, { keyState: 'key-missing' });
      } catch {
        // Preserve the original failure; the profile still exists.
      }
      await this.#record(mode === 'rotate' ? 'ssh/key-rotation-failed' : 'ssh/key-reinstall-failed', {
        projectKey,
        profileId: profile.id,
        host: profile.host,
        port: profile.port,
        keyId: key?.id ?? null,
        previousKeyId,
        result: 'failed',
        code: typeof error?.code === 'string' ? error.code : 'ssh/key-install-failed',
        cleanup,
      });
      if (error instanceof SshBootstrapError) {
        error.details = { ...error.details, cleanup };
        throw error;
      }
      if (typeof error?.code === 'string' && error.code.startsWith('ssh/')) {
        throw new SshBootstrapError(error.code, errorMessage(error), {
          ...(error.details !== null && typeof error.details === 'object' ? error.details : {}),
          cleanup,
        });
      }
      throw new SshBootstrapError('ssh/key-install-failed', `${mode === 'rotate' ? 'Key rotation' : 'Key reinstallation'} failed`, {
        stage: 'unknown',
        cleanup,
      });
    }
  }
}

import { createHash } from 'node:crypto';
import { readFile as nodeReadFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { Client } from 'ssh2';
import { normalizeSshOptions } from './ssh-session.js';

/**
 * Replaceable raw SSH PTY transport.
 *
 * The transport owns one SSH connection and one interactive shell channel. It
 * carries raw bytes in both directions and knows nothing about transcripts,
 * screens, panels, or input ownership; `SshTerminalSession` owns those.
 *
 * The default implementation uses the pure-JS `ssh2` client instead of
 * node-pty for the SSH core. node-pty would run the system `ssh.exe` inside a
 * ConPTY, but it is a native addon whose prebuilds are tied to Electron's ABI.
 * `ssh2` has no native build step, ships one JavaScript dependency tree, and
 * still provides a real remote PTY (`shell({ term, cols, rows })`) with raw
 * stdout/stderr, resize, and close. The interface below is deliberately the
 * same shape a node-pty-backed transport would expose, so that adapter can be
 * added later without changing any caller.
 */

const DEFAULT_TERM = 'xterm-256color';
const DEFAULT_CLOSE_TIMEOUT_MS = 1000;
const MIN_DIMENSION = 1;
const MAX_DIMENSION = 1000;

/** Error with a stable SSH PTY error code. */
export class SshPtyError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SshPtyError';
    this.code = code;
    this.details = details;
  }
}

function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message;
  return String(error);
}

function normalizeBytes(data) {
  if (Buffer.isBuffer(data)) return data;
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  if (data instanceof Uint8Array) return Buffer.from(data);
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  if (data !== null && typeof data === 'object' && data.type === 'Buffer' && Array.isArray(data.data)) {
    return Buffer.from(data.data);
  }
  throw new TypeError('SSH PTY write requires a string, Buffer, or Uint8Array');
}

function normalizeDimension(value, name) {
  if (!Number.isInteger(value) || value < MIN_DIMENSION || value > MAX_DIMENSION) {
    throw new SshPtyError('ssh/validation-failed', `${name} must be an integer between ${MIN_DIMENSION} and ${MAX_DIMENSION}`);
  }
  return value;
}

/** Expand the `~` form offered by the SSH login form before reading a key. */
export function expandHomePath(value) {
  if (typeof value !== 'string' || value.length === 0) return value;
  if (value === '~') return homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(homedir(), value.slice(2));
  return value;
}

/**
 * Compute the OpenSSH SHA256 fingerprint of a raw SSH host-key wire blob.
 *
 * `ssh2` hands `hostVerifier` the exact host public-key blob from the key
 * exchange packet; hashing it is the same operation `ssh-keygen -lf` performs.
 * The helper keeps Host-side host-key verification independent from the
 * transport implementation.
 *
 * @param {Buffer | Uint8Array} keyBlob
 * @returns {string} `SHA256:<unpadded base64>`
 */
export function computeHostKeyFingerprint(keyBlob) {
  if (!Buffer.isBuffer(keyBlob) && !(keyBlob instanceof Uint8Array)) {
    throw new TypeError('SSH host key blob must be a Buffer or Uint8Array');
  }
  const buffer = Buffer.isBuffer(keyBlob) ? keyBlob : Buffer.from(keyBlob);
  return `SHA256:${createHash('sha256').update(buffer).digest('base64').replace(/=+$/u, '')}`;
}

/**
 * Transport contract. Concrete implementations own one SSH PTY and expose
 * `open`, `onData`, `onExit`, `write`, `resize`, and `close`. Tests and future
 * node-pty / ssh.exe adapters implement this shape directly.
 */
export class SshPtyTransport {
  async open() {
    throw new Error('SshPtyTransport.open() must be implemented');
  }

  onData() {
    throw new Error('SshPtyTransport.onData() must be implemented');
  }

  onExit() {
    throw new Error('SshPtyTransport.onExit() must be implemented');
  }

  async write() {
    throw new Error('SshPtyTransport.write() must be implemented');
  }

  resize() {
    throw new Error('SshPtyTransport.resize() must be implemented');
  }

  async close() {
    throw new Error('SshPtyTransport.close() must be implemented');
  }
}

/**
 * Default `ssh2`-backed transport. One instance is one SSH shell.
 *
 * Lifecycle: `open()` → `onData`/`onExit` subscriptions → `write`/`resize` →
 * `close()`. `open()` resolves after the remote shell channel is established,
 * not merely after TCP connect, so a caller may treat a resolved open as
 * "prompt can arrive now".
 */
export class Ssh2PtyTransport extends SshPtyTransport {
  #options;
  #clientFactory;
  #readFile;
  #privateKey = null;
  #hostVerifier = null;
  #client = null;
  #stream = null;
  #dataListeners = new Set();
  #exitListeners = new Set();
  #exitEmitted = false;
  #closed = false;
  #closeTimeoutMs;
  #now;

  /**
   * @param {{
   *   host: string,
   *   user: string,
   *   port?: number,
   *   identityFile?: string,
   *   password?: string,
   *   privateKey?: string | Buffer,
   *   hostVerifier?: (fingerprint: string) => boolean | Promise<boolean>,
   *   connectTimeoutMs?: number,
   *   cols?: number,
   *   rows?: number,
   *   term?: string,
   *   closeTimeoutMs?: number,
   *   clientFactory?: () => object,
   *   readFile?: (path: string) => Promise<Buffer | string>,
   *   now?: () => number,
   * }} options
   */
  constructor(options = {}) {
    super();
    const normalized = normalizeSshOptions(options);
    this.#options = normalized;
    if (options.privateKey !== undefined && options.privateKey !== null) {
      if (typeof options.privateKey !== 'string' && !Buffer.isBuffer(options.privateKey)) {
        throw new SshPtyError('ssh/validation-failed', 'privateKey must be an OpenSSH PEM string or Buffer');
      }
      const material = Buffer.isBuffer(options.privateKey) ? options.privateKey : Buffer.from(options.privateKey, 'utf8');
      if (material.length === 0) {
        throw new SshPtyError('ssh/validation-failed', 'privateKey must not be empty');
      }
      this.#privateKey = Buffer.from(material);
    }
    if (options.hostVerifier !== undefined && options.hostVerifier !== null) {
      if (typeof options.hostVerifier !== 'function') {
        throw new SshPtyError('ssh/validation-failed', 'hostVerifier must be a function');
      }
      this.#hostVerifier = options.hostVerifier;
    }
    this.term = typeof options.term === 'string' && options.term.length > 0 ? options.term : DEFAULT_TERM;
    this.cols = normalized.cols;
    this.rows = normalized.rows;
    this.#clientFactory = typeof options.clientFactory === 'function'
      ? options.clientFactory
      : () => new Client();
    this.#readFile = typeof options.readFile === 'function' ? options.readFile : nodeReadFile;
    this.#closeTimeoutMs = typeof options.closeTimeoutMs === 'number'
      && Number.isFinite(options.closeTimeoutMs)
      && options.closeTimeoutMs > 0
      ? options.closeTimeoutMs
      : DEFAULT_CLOSE_TIMEOUT_MS;
    this.#now = typeof options.now === 'function' ? options.now : Date.now;
  }

  getInfo() {
    return {
      host: this.#options.host,
      user: this.#options.user,
      port: this.#options.port,
      cols: this.cols,
      rows: this.rows,
      term: this.term,
    };
  }

  async #connectionConfig() {
    const config = {
      host: this.#options.host,
      port: this.#options.port,
      username: this.#options.user,
      readyTimeout: this.#options.connectTimeoutMs,
      keepaliveInterval: 15000,
      keepaliveCountMax: 3,
    };

    if (this.#hostVerifier !== null) {
      // ssh2 accepts an async host verifier: returning `undefined` and calling
      // `verify` later keeps the key exchange paused until the Host-level
      // verifier (shared by human and AI sessions) has persisted the result.
      config.hostVerifier = (keyBlob, verify) => {
        let fingerprint;
        try {
          fingerprint = computeHostKeyFingerprint(keyBlob);
        } catch {
          return false;
        }
        let outcome;
        try {
          outcome = this.#hostVerifier(fingerprint);
        } catch {
          return false;
        }
        if (outcome !== null && typeof outcome === 'object' && typeof outcome.then === 'function') {
          outcome.then(
            (permitted) => verify(permitted !== false),
            () => verify(false),
          );
          return undefined;
        }
        return outcome !== false;
      };
    }

    if (this.#options.password !== undefined) {
      config.password = this.#options.password;
      config.tryKeyboard = true;
      return config;
    }

    if (this.#privateKey !== null) {
      // Managed/private keys are decrypted only inside the Host and passed as
      // an in-memory Buffer. They never enter argv, session info, or logs.
      config.privateKey = Buffer.from(this.#privateKey);
      return config;
    }

    if (this.#options.identityFile !== undefined) {
      const identityPath = expandHomePath(this.#options.identityFile);
      try {
        const key = await this.#readFile(identityPath);
        config.privateKey = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
      } catch (error) {
        throw new SshPtyError('ssh/identity-file-failed', `Cannot read identity file: ${errorMessage(error)}`, {
          identityFile: identityPath,
        });
      }
      return config;
    }

    const agent = typeof process.env.SSH_AUTH_SOCK === 'string' && process.env.SSH_AUTH_SOCK.length > 0
      ? process.env.SSH_AUTH_SOCK
      : (process.platform === 'win32' ? '\\\\.\\pipe\\openssh-ssh-agent' : null);
    if (agent !== null) config.agent = agent;
    return config;
  }

  /**
   * Connect and establish the remote shell channel.
   *
   * @returns {Promise<this>}
   */
  async open() {
    if (this.#client !== null) {
      throw new SshPtyError('ssh/already-open', 'SSH PTY is already open');
    }
    this.#closed = false;
    this.#exitEmitted = false;

    let client;
    try {
      client = this.#clientFactory();
    } catch (error) {
      throw new SshPtyError('ssh/connect-failed', `SSH connection failed: ${errorMessage(error)}`);
    }
    if (client === null || typeof client !== 'object' || typeof client.connect !== 'function') {
      throw new SshPtyError('ssh/connect-failed', 'SSH client factory did not return a client');
    }
    // Authentication failures can emit a late `error` event while `client.end()`
    // is being torn down. Keep a permanent sink so the Host process never dies
    // from an unhandled EventEmitter error; `onOpenError` below still maps the
    // failure to the structured `ssh/*` error returned to the caller.
    client.on?.('error', () => {});
    this.#client = client;
    const config = await this.#connectionConfig();

    if (this.#options.password !== undefined && typeof client.on === 'function') {
      // Password-based keyboard-interactive (the path some servers use for
      // password auth) receives the same secret as `password`; it never enters
      // argv, transcript, or session info.
      client.on('keyboard-interactive', (_name, _instructions, _language, prompts, finish) => {
        const answers = Array.isArray(prompts) ? prompts.map(() => this.#options.password) : [];
        finish(answers);
      });
    }

    await new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        client.off?.('ready', onReady);
        client.off?.('error', onOpenError);
      };
      const finish = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error === null) resolve();
        else reject(error);
      };
      const onReady = () => finish(null);
      const onOpenError = (error) => {
        try {
          client.end?.();
        } catch {
          // The failed connection may already be gone.
        }
        const message = errorMessage(error);
        let code = 'ssh/connect-failed';
        if (typeof error?.level === 'string' && error.level === 'client-authentication') {
          code = this.#privateKey !== null ? 'ssh/key-not-authorized' : 'ssh/auth-failed';
        } else if (/host denied|verification failed/iu.test(message)) {
          code = 'ssh/host-key-verification-failed';
        }
        finish(new SshPtyError(
          code,
          `SSH connection failed: ${message}`,
          { cause: error?.code },
        ));
      };
      client.once('ready', onReady);
      client.on('error', onOpenError);
      try {
        client.connect(config);
      } catch (error) {
        finish(new SshPtyError('ssh/connect-failed', `SSH connection failed: ${errorMessage(error)}`));
      }
    });

    // Errors after the connection is ready must close the shell without being
    // reported as unhandled EventEmitter errors.
    client.on?.('error', (error) => this.#emitExit({ code: null, signal: null, error }));
    client.on?.('close', () => this.#emitExit({ code: null, signal: null }));

    const stream = await new Promise((resolve, reject) => {
      try {
        client.shell({ term: this.term, cols: this.cols, rows: this.rows }, (error, channel) => {
          if (error !== null && error !== undefined) {
            reject(new SshPtyError('ssh/shell-failed', `Cannot open remote shell: ${errorMessage(error)}`));
            return;
          }
          if (channel === null || typeof channel !== 'object') {
            reject(new SshPtyError('ssh/shell-failed', 'Remote shell channel is unavailable'));
            return;
          }
          resolve(channel);
        });
      } catch (error) {
        reject(new SshPtyError('ssh/shell-failed', `Cannot open remote shell: ${errorMessage(error)}`));
      }
    });

    this.#stream = stream;
    stream.on?.('data', (chunk) => this.#emitData(chunk));
    stream.stderr?.on?.('data', (chunk) => this.#emitData(chunk));
    stream.on?.('close', (code, signal) => this.#emitExit({ code, signal }));
    stream.on?.('error', (error) => this.#emitExit({ code: null, signal: null, error }));
    return this;
  }

  /**
   * Subscribe to raw stdout/stderr bytes (merged in arrival order).
   *
   * @param {(chunk: Buffer) => void} listener
   * @returns {() => void}
   */
  onData(listener) {
    if (typeof listener !== 'function') throw new TypeError('onData requires a function');
    this.#dataListeners.add(listener);
    return () => {
      this.#dataListeners.delete(listener);
    };
  }

  /**
   * Subscribe to shell/connection exit.
   *
   * @param {(event: {code: number | null, signal: string | null, error?: Error}) => void} listener
   * @returns {() => void}
   */
  onExit(listener) {
    if (typeof listener !== 'function') throw new TypeError('onExit requires a function');
    this.#exitListeners.add(listener);
    return () => {
      this.#exitListeners.delete(listener);
    };
  }

  /**
   * Write raw bytes to the remote PTY.
   *
   * @param {string | Buffer | Uint8Array | ArrayBuffer} data
   * @returns {Promise<{bytesWritten: number}>}
   */
  async write(data) {
    if (this.#closed || this.#stream === null) {
      throw new SshPtyError('ssh/not-connected', 'SSH PTY is not connected');
    }
    const buffer = normalizeBytes(data);
    if (buffer.length === 0) return { bytesWritten: 0 };
    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        if (error === null || error === undefined) resolve();
        else reject(new SshPtyError('ssh/write-failed', errorMessage(error), {
          cause: error instanceof Error ? error.name : undefined,
        }));
      };
      try {
        const accepted = this.#stream.write(buffer, finish);
        if (accepted === undefined) finish(null);
      } catch (error) {
        finish(error);
      }
    });
    return { bytesWritten: buffer.length };
  }

  /**
   * Resize the remote PTY window.
   *
   * @param {number} cols
   * @param {number} rows
   */
  resize(cols, rows) {
    if (this.#closed || this.#stream === null) {
      throw new SshPtyError('ssh/not-connected', 'SSH PTY is not connected');
    }
    const nextCols = normalizeDimension(cols, 'cols');
    const nextRows = normalizeDimension(rows, 'rows');
    this.cols = nextCols;
    this.rows = nextRows;
    try {
      // ssh2 exposes setWindow(rows, cols, height, width).
      this.#stream.setWindow?.(nextRows, nextCols, 0, 0);
    } catch (error) {
      throw new SshPtyError('ssh/resize-failed', errorMessage(error));
    }
  }

  /** Close the shell and the SSH connection. Safe to call more than once. */
  async close() {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#privateKey !== null) {
      this.#privateKey.fill(0);
      this.#privateKey = null;
    }
    const stream = this.#stream;
    const client = this.#client;
    this.#stream = null;
    this.#client = null;
    try {
      stream?.end?.();
    } catch {
      // A channel that already closed ignores end().
    }
    try {
      client?.end?.();
    } catch {
      // A connection that already closed ignores end().
    }
    if (client === null) return;

    await new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        try {
          client.off?.('close', finish);
        } catch {
          // The fake client may not expose off().
        }
        resolve();
      };
      client.once?.('close', finish);
      timer = setTimeout(finish, this.#closeTimeoutMs);
      timer.unref?.();
    });
  }

  #emitData(chunk) {
    if (this.#closed) return;
    let buffer;
    try {
      buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    } catch {
      return;
    }
    if (buffer.length === 0) return;
    for (const listener of [...this.#dataListeners]) {
      try {
        listener(buffer);
      } catch {
        // One subscriber must not break the SSH channel reader.
      }
    }
  }

  #emitExit(event) {
    if (this.#exitEmitted) return;
    this.#exitEmitted = true;
    const normalized = {
      code: Number.isInteger(event?.code) ? event.code : null,
      signal: typeof event?.signal === 'string' ? event.signal : null,
      at: this.#now(),
    };
    if (event?.error !== undefined) normalized.error = event.error;
    for (const listener of [...this.#exitListeners]) {
      try {
        listener(normalized);
      } catch {
        // One subscriber must not break the SSH channel reader.
      }
    }
  }
}

export { DEFAULT_TERM };

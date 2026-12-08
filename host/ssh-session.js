import { spawn as nodeSpawn } from 'node:child_process';
import { LineAssembler } from './line-assembler.js';
import { LogRingBuffer } from './log-ring-buffer.js';
import { createSshAskpass } from './ssh-askpass.js';
import { classifySshStderr } from './ssh-failure.js';
import {
  DEFAULT_CONNECT_TIMEOUT_MS,
  DEFAULT_PORT,
  SshSessionError,
  maskControlCharacters,
  normalizeSshOptions,
} from './ssh-options.js';

/**
 * Host-owned SSH terminal session.
 *
 * Scope: SSH remote login only. This module never starts a local shell, local
 * PTY, ConPTY, PowerShell, cmd.exe, or any local command; the only process it
 * owns is the system `ssh.exe` client with a fixed argument array.
 *
 * Authentication defaults to `-o BatchMode=yes`, so key/agent authentication is
 * the only path for AI/agent calls. A human-opened session may supply a
 * password; in that case the session uses `BatchMode=no` with an OpenSSH
 * askpass helper so the password never appears in the transcript or argv.
 * Password and keyboard-interactive prompts are never offered to AI tools.
 *
 * Output is a bounded line transcript, not a full xterm screen: stdout and
 * stderr are merged into one LineAssembler, ANSI sequences are preserved
 * verbatim, and full-screen TUI applications (vim, htop, less) are not
 * rendered faithfully because the transcript has no cursor/screen model.
 * Because both streams feed one assembler, a partial stdout line can be
 * joined by the next stderr line; that is the price of a single merged
 * transcript.
 */

const DEFAULT_MAX_LINES = 100000;
const DEFAULT_MAX_BYTES = 32 * 1024 * 1024;
const DEFAULT_STATS_INTERVAL_MS = 1000;
const DEFAULT_CLOSE_TIMEOUT_MS = 1000;
const MAX_INPUT_MARKER_CHARS = 240;
const MAX_STDERR_BYTES = 8 * 1024;

const DEFAULT_SSH_PATH = process.platform === 'win32'
  ? 'C:\\Windows\\System32\\OpenSSH\\ssh.exe'
  : 'ssh';

function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message;
  return String(error);
}

/**
 * Build the exact ssh.exe argument array. No shell is involved at any point,
 * so host/user/identity values are never interpolated into a command string.
 */
export function buildSshArgs({ host, user, port, identityFile, connectTimeoutMs, passwordAuth = false } = {}) {
  const seconds = Math.max(1, Math.ceil((connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS) / 1000));
  const args = [
    '-tt',
    '-p',
    String(port ?? DEFAULT_PORT),
    '-o',
    `BatchMode=${passwordAuth === true ? 'no' : 'yes'}`,
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    `ConnectTimeout=${seconds}`,
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
  ];
  if (passwordAuth === true) {
    args.push('-o', 'NumberOfPasswordPrompts=1');
  }
  if (typeof identityFile === 'string' && identityFile.length > 0) {
    args.push('-i', identityFile);
  }
  args.push(`${user}@${host}`);
  return args;
}

function inputMarkerText(buffer) {
  // Line endings are transport controls, not part of what the human typed.
  // Keeping them out of the marker avoids `^M^J` noise after every command.
  const masked = maskControlCharacters(buffer.toString('utf8').replace(/[\r\n]+$/, ''));
  if (masked.length <= MAX_INPUT_MARKER_CHARS) return `[input] ${masked}`;
  return `[input] ${masked.slice(0, MAX_INPUT_MARKER_CHARS)}… (${buffer.length} bytes)`;
}

function normalizeWriteData(data) {
  if (Buffer.isBuffer(data)) return data;
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  if (data instanceof Uint8Array) return Buffer.from(data);
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  if (data !== null && typeof data === 'object' && data.type === 'Buffer' && Array.isArray(data.data)) {
    return Buffer.from(data.data);
  }
  throw new TypeError('SshSession.write requires a string, Buffer, or Uint8Array');
}

function normalizeSource(value) {
  return typeof value === 'string' && value.length > 0 ? value : 'human';
}

/**
 * One persistent ssh.exe child process with a shared bounded transcript.
 */
export class SshSession {
  #assembler = new LineAssembler({ crMode: 'overwrite' });
  #buffer;
  #listeners = new Set();
  #state = 'disconnected';
  #child = null;
  #closing = false;
  #manualClose = false;
  #totalBytes = 0;
  #totalLines = 0;
  #statsTimer = null;
  #statsIntervalMs = DEFAULT_STATS_INTERVAL_MS;
  #statsLastAt = 0;
  #statsLastBytes = 0;
  #statsLastLines = 0;
  #lastStderr = '';
  #lastError = null;
  #password = null;
  #askpass = null;
  #spawn;
  #sshPath;
  #now;
  #closeTimeoutMs;

  constructor({
    id,
    host,
    user,
    port,
    identityFile,
    password,
    connectTimeoutMs,
    cols,
    rows,
    maxLines = DEFAULT_MAX_LINES,
    maxBytes = DEFAULT_MAX_BYTES,
    statsIntervalMs = DEFAULT_STATS_INTERVAL_MS,
    closeTimeoutMs = DEFAULT_CLOSE_TIMEOUT_MS,
    sshPath,
    spawn,
    now,
  } = {}) {
    if (typeof id !== 'string' || id.length === 0) {
      throw new TypeError('SshSession requires a non-empty id');
    }
    const normalized = normalizeSshOptions({
      host,
      user,
      port,
      identityFile,
      password,
      connectTimeoutMs,
      cols,
      rows,
    });

    this.id = id;
    this.transport = 'ssh';
    this.host = normalized.host;
    this.user = normalized.user;
    this.port = normalized.port;
    if (normalized.identityFile !== undefined) this.identityFile = normalized.identityFile;
    this.#password = normalized.password ?? null;
    this.connectTimeoutMs = normalized.connectTimeoutMs;
    this.cols = normalized.cols;
    this.rows = normalized.rows;
    this.label = `${this.user}@${this.host}`;
    this.#buffer = new LogRingBuffer({ maxLines, maxBytes });
    this.#statsIntervalMs = typeof statsIntervalMs === 'number' && Number.isFinite(statsIntervalMs) && statsIntervalMs > 0
      ? statsIntervalMs
      : DEFAULT_STATS_INTERVAL_MS;
    this.#closeTimeoutMs = typeof closeTimeoutMs === 'number' && Number.isFinite(closeTimeoutMs) && closeTimeoutMs > 0
      ? closeTimeoutMs
      : DEFAULT_CLOSE_TIMEOUT_MS;
    this.#spawn = typeof spawn === 'function' ? spawn : nodeSpawn;
    this.#sshPath = typeof sshPath === 'string' && sshPath.length > 0 ? sshPath : DEFAULT_SSH_PATH;
    this.#now = typeof now === 'function' ? now : Date.now;
  }

  getInfo() {
    const info = {
      id: this.id,
      transport: 'ssh',
      host: this.host,
      user: this.user,
      port: this.port,
      label: this.label,
      state: this.#state,
    };
    if (typeof this.identityFile === 'string' && this.identityFile.length > 0) {
      info.identityFile = this.identityFile;
    }
    if (this.#lastError !== null) info.error = { ...this.#lastError };
    return info;
  }

  getState() {
    return this.#state;
  }

  getStats() {
    const buffer = this.#buffer.getStats();
    return {
      totalBytes: this.#totalBytes,
      totalLines: this.#totalLines,
      currentBufferLines: buffer.lines,
      currentBufferBytes: buffer.bytes,
      droppedLines: buffer.droppedLines,
    };
  }

  getSnapshot() {
    return this.#snapshotFrame();
  }

  /** Start the persistent ssh.exe process. Returns once the process is spawned. */
  async open() {
    if (this.#state === 'connecting' || this.#state === 'connected') {
      throw new SshSessionError('session/already-open', `SSH session ${this.id} is already open`);
    }
    if (this.#child !== null) {
      await this.close();
    }

    this.#manualClose = false;
    this.#closing = false;
    this.#lastStderr = '';
    this.#lastError = null;
    this.#setState('connecting');

    let child;
    try {
      this.#askpass?.dispose();
      this.#askpass = this.#password !== null
        ? createSshAskpass({ password: this.#password })
        : null;
      child = this.#spawn(this.#sshPath, buildSshArgs({
        host: this.host,
        user: this.user,
        port: this.port,
        identityFile: this.identityFile,
        connectTimeoutMs: this.connectTimeoutMs,
        passwordAuth: this.#askpass !== null,
      }), {
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...process.env,
          TERM: 'xterm-256color',
          COLUMNS: String(this.cols),
          LINES: String(this.rows),
          ...this.#askpass?.env,
        },
      });
    } catch (error) {
      this.#askpass?.dispose();
      this.#askpass = null;
      const message = `Cannot start ${this.#sshPath}: ${errorMessage(error)}`;
      this.#setState('error', message, 'ssh/spawn-failed');
      throw new SshSessionError('ssh/spawn-failed', message, { cause: error?.name });
    }

    this.#child = child;
    this.#attachChild(child);
    this.#setState('connected');
    this.#startStats();
    return this;
  }

  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('subscribe requires a function');
    this.#listeners.add(listener);
    listener(this.#snapshotFrame());
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Send bytes to the remote shell. A compact input marker line is appended to
   * the transcript before the write so the human can distinguish AI input from
   * the remote PTY echo. Empty writes add no marker.
   *
   * @param {string | Buffer | Uint8Array} data
   * @param {{source?: string}} [options]
   * @returns {Promise<{bytesWritten: number}>}
   */
  async write(data, { source = 'human' } = {}) {
    if (this.#state !== 'connected') {
      throw new SshSessionError('session/not-connected', `SSH session ${this.id} is not connected`);
    }
    const child = this.#child;
    const stdin = child?.stdin;
    if (stdin === null || stdin === undefined || typeof stdin.write !== 'function') {
      throw new SshSessionError('session/write-unavailable', `SSH session ${this.id} has no writable stdin`);
    }

    const buffer = normalizeWriteData(data);
    if (buffer.length === 0) return { bytesWritten: 0 };

    const sourceName = normalizeSource(source);
    this.#appendLines([{
      text: inputMarkerText(buffer),
      hostTime: this.#now(),
      source: sourceName,
      kind: 'input',
      direction: 'tx',
    }]);

    await new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        try {
          stdin.off?.('error', onStdinError);
        } catch {
          // A fake or already-destroyed stream may not support off().
        }
      };
      const finish = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error === null || error === undefined) {
          resolve();
          return;
        }
        reject(new SshSessionError('session/write-failed', errorMessage(error), {
          cause: error instanceof Error ? error.name : undefined,
        }));
      };
      const onStdinError = (error) => finish(error);

      if (typeof stdin.once === 'function') stdin.once('error', onStdinError);
      try {
        const accepted = stdin.write(buffer, (error) => finish(error ?? null));
        // A minimal injected stream may not implement the callback; resolving
        // here keeps write() from hanging in that case.
        if (accepted === undefined) finish(null);
      } catch (error) {
        finish(error);
      }
    });

    return { bytesWritten: buffer.length };
  }

  /** Flush the partial line, kill the child, and notify subscribers. */
  async close() {
    this.#manualClose = true;
    this.#closing = true;
    this.#stopStats();
    this.#flush();
    this.#disposeAskpass();
    this.#password = null;

    const child = this.#child;
    if (child === null) {
      this.#closing = false;
      this.#setState('disconnected');
      return;
    }

    await new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        try {
          child.off?.('close', finish);
        } catch {
          // The child may not expose off().
        }
        resolve();
      };

      if (typeof child.once === 'function') child.once('close', finish);
      else if (typeof child.on === 'function') child.on('close', finish);

      try {
        child.stdin?.end?.();
      } catch {
        // Closing stdin is best effort.
      }
      try {
        child.kill?.('SIGTERM');
      } catch {
        // A child that already exited ignores the signal.
      }

      timer = setTimeout(() => {
        try {
          child.kill?.('SIGKILL');
        } catch {
          // A child that already exited ignores the signal.
        }
        finish();
      }, this.#closeTimeoutMs);
      timer.unref?.();
    });

    if (this.#child === child) this.#child = null;
    this.#closing = false;
    this.#setState('disconnected');
  }

  #attachChild(child) {
    child.stdin?.on?.('error', () => {
      // A write callback handles the caller-visible error; a late stdin error
      // during close must not crash the Host process as an unhandled event.
    });
    child.stdout?.on?.('data', (chunk) => this.#handleOutput(child, chunk));
    child.stderr?.on?.('data', (chunk) => {
      this.#rememberStderr(chunk);
      this.#handleOutput(child, chunk);
    });
    child.on?.('error', (error) => this.#handleChildError(child, error));
    child.on?.('close', (code, signal) => this.#handleChildClose(child, code, signal));
  }

  #rememberStderr(chunk) {
    const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    const combined = `${this.#lastStderr}${text}`;
    this.#lastStderr = combined.length > MAX_STDERR_BYTES ? combined.slice(-MAX_STDERR_BYTES) : combined;
  }

  #stderrSummary() {
    const text = this.#lastStderr.trim();
    if (text.length === 0) return '';
    const lines = text.split(/\r\n|\n|\r/).filter((line) => line.trim().length > 0);
    return lines.length === 0 ? '' : lines[lines.length - 1].trim();
  }

  #handleOutput(child, chunk) {
    if (this.#child !== child || this.#state === 'error' || this.#state === 'disconnected') return;
    const lines = this.#assembler.push(chunk, this.#now());
    if (lines.length > 0) {
      this.#appendLines(lines.map((line) => ({ ...line, source: 'device' })));
    }
  }

  #handleChildError(child, error) {
    if (this.#child !== child || this.#manualClose || this.#closing) return;
    this.#stopStats();
    this.#flush();
    const message = `ssh failed: ${errorMessage(error)}`;
    this.#setState('error', message, 'ssh/connection-failed');
  }

  #handleChildClose(child, code, signal) {
    if (this.#child !== child) return;
    this.#child = null;
    this.#disposeAskpass();
    this.#stopStats();
    this.#flush();

    if (this.#manualClose || this.#closing) {
      this.#setState('disconnected');
      return;
    }
    if (this.#state === 'error') return;

    if (code === 0 || code === null || code === undefined) {
      this.#setState('disconnected');
      return;
    }

    const detail = this.#stderrSummary();
    const suffix = signal ? ` (${signal})` : '';
    const message = `ssh exited with code ${String(code)}${suffix}${detail.length > 0 ? `: ${detail}` : ''}`;
    this.#setState('error', message, classifySshStderr(detail || message));
  }

  #disposeAskpass() {
    try {
      this.#askpass?.dispose();
    } catch {
      // Temporary askpass cleanup is best effort.
    }
    this.#askpass = null;
  }

  #flush() {
    const lines = this.#assembler.flush(this.#now());
    if (lines.length > 0) {
      this.#appendLines(lines.map((line) => ({ ...line, source: 'device' })));
    }
  }

  #appendLines(lines) {
    if (!Array.isArray(lines) || lines.length === 0) return;
    let bytes = 0;
    for (const line of lines) bytes += Buffer.byteLength(line.text, 'utf8');
    this.#totalLines += lines.length;
    this.#totalBytes += bytes;

    const dropped = this.#buffer.append(lines);
    this.#emit({ type: 'data', lines });
    if (dropped > 0) {
      this.#emit({
        type: 'dropped',
        count: dropped,
        total: this.#buffer.getStats().droppedLines,
      });
    }
  }

  #snapshotFrame() {
    const snapshot = this.#buffer.snapshot();
    return {
      type: 'snapshot',
      session: this.getInfo(),
      lines: snapshot.lines,
      droppedLines: snapshot.droppedLines,
      stats: this.getStats(),
    };
  }

  #startStats() {
    this.#stopStats();
    this.#statsLastAt = this.#now();
    this.#statsLastBytes = this.#totalBytes;
    this.#statsLastLines = this.#totalLines;
    this.#statsTimer = setInterval(() => this.#emitStats(), this.#statsIntervalMs);
    this.#statsTimer.unref?.();
  }

  #stopStats() {
    if (this.#statsTimer !== null) {
      clearInterval(this.#statsTimer);
      this.#statsTimer = null;
    }
  }

  #emitStats() {
    const now = this.#now();
    const elapsed = Math.max(0, now - this.#statsLastAt) / 1000;
    const bytesPerSecond = elapsed > 0
      ? Math.round((this.#totalBytes - this.#statsLastBytes) / elapsed)
      : 0;
    const linesPerSecond = elapsed > 0
      ? Math.round((this.#totalLines - this.#statsLastLines) / elapsed)
      : 0;

    this.#statsLastAt = now;
    this.#statsLastBytes = this.#totalBytes;
    this.#statsLastLines = this.#totalLines;

    this.#emit({
      type: 'stats',
      bytesPerSecond,
      linesPerSecond,
      totalBytes: this.#totalBytes,
      totalLines: this.#totalLines,
      droppedLines: this.#buffer.getStats().droppedLines,
    });
  }

  #setState(state, message, code) {
    if (this.#state === state && message === undefined) return;
    this.#state = state;
    if (state === 'error') {
      this.#lastError = {
        code: typeof code === 'string' && code.length > 0 ? code : 'ssh/connection-failed',
        message: typeof message === 'string' ? message : '',
      };
    } else {
      this.#lastError = null;
    }
    const frame = { type: 'state', state };
    if (message !== undefined) frame.message = message;
    if (code !== undefined) frame.code = code;
    this.#emit(frame);
  }

  #emit(frame) {
    for (const listener of [...this.#listeners]) {
      try {
        listener(frame);
      } catch {
        // One bad subscriber must not stop the SSH reader or other subscribers.
      }
    }
  }
}

export { DEFAULT_SSH_PATH };
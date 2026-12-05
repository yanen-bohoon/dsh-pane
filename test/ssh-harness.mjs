import { EventEmitter } from 'node:events';

/** Minimal writable stdin used by the fake ssh.exe child. */
export class FakeSshStdin extends EventEmitter {
  constructor({ writeError = null } = {}) {
    super();
    this.writes = [];
    this.ended = false;
    this.writeError = writeError;
  }

  write(data, callback) {
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    this.writes.push(buffer);
    if (this.writeError !== null) {
      queueMicrotask(() => callback?.(this.writeError));
      return false;
    }
    queueMicrotask(() => callback?.(null));
    return true;
  }

  end() {
    this.ended = true;
  }
}

/**
 * Fake child process with stdout/stderr EventEmitters, stdin, and a kill()
 * that emits 'close' on the next microtask unless autoCloseOnKill is disabled.
 */
export class FakeSshChild extends EventEmitter {
  constructor({ autoCloseOnKill = true } = {}) {
    super();
    this.stdin = new FakeSshStdin();
    this.stdout = new EventEmitter();
    this.stderr = new EventEmitter();
    this.killed = [];
    this.autoCloseOnKill = autoCloseOnKill;
  }

  kill(signal = 'SIGTERM') {
    this.killed.push(signal);
    if (this.autoCloseOnKill) {
      queueMicrotask(() => this.emit('close', null, signal));
    }
    return true;
  }

  emitStdout(chunk) {
    this.stdout.emit('data', Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
  }

  emitStderr(chunk) {
    this.stderr.emit('data', Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
  }

  exit(code = 0, signal = null) {
    this.emit('close', code, signal);
  }
}

/**
 * Create a spawn() replacement that never touches the real OpenSSH binary.
 *
 * @param {{ autoCloseOnKill?: boolean }} [options]
 */
export function createFakeSpawn({ autoCloseOnKill = true } = {}) {
  const calls = [];
  const children = [];
  return {
    calls,
    children,
    spawn(command, args, options) {
      const child = new FakeSshChild({ autoCloseOnKill });
      calls.push({ command, args, options, child });
      children.push(child);
      return child;
    },
  };
}

export async function waitFor(predicate, timeoutMs = 500) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}
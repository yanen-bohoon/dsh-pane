/**
 * TerminalInputArbiter — one input ownership gate for a shared PTY.
 *
 * A single SSH terminal is used by both a human xterm.js panel and AI tools.
 * Without arbitration the two producers can interleave bytes in the middle of
 * a human command line. This module is the small, independently testable deep
 * module that owns that policy:
 *
 *  - human input always wins: a keystroke immediately reclaims the terminal;
 *  - agent operations acquire a lease before their first byte and release it
 *    when the whole operation (for example `exec` plus its wait) finishes;
 *  - agent operations that arrive while another agent owns the lease wait in
 *    a bounded FIFO queue and never write concurrently;
 *  - agent operations that arrive while the human is recently active fail
 *    with `terminal/busy` unless the caller explicitly opted into queueing;
 *  - a lease watchdog and queue timeout release stuck owners;
 *  - subscribers see owner/waiting state changes for the UI and transcript.
 *
 * It deliberately knows nothing about SSH, xterm.js, RPC or DOM concepts. The
 * session injects the actual PTY write function through `writeHuman`, lease
 * `write`, or `writeControl`.
 */

export const DEFAULT_HUMAN_IDLE_MS = 750;
export const DEFAULT_AGENT_LEASE_MS = 15 * 60 * 1000;
export const DEFAULT_QUEUE_TIMEOUT_MS = 30 * 1000;
export const DEFAULT_MAX_QUEUE = 32;

/** Error with a stable terminal input error code (notably `terminal/busy`). */
export class TerminalInputError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'TerminalInputError';
    this.code = code;
    this.details = details;
    this.retryable = code === 'terminal/busy';
  }
}

function positiveInteger(value, fallback, name) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
  return value;
}

function normalizeQueuePolicy(value) {
  if (value === true || value === false) return value;
  if (value === undefined || value === 'auto') return 'auto';
  throw new TypeError('queue must be true, false, or "auto"');
}

function stateOfLease(lease) {
  return {
    actor: 'agent',
    operation: lease.operation,
    kind: lease.kind,
    label: lease.label,
    since: lease.since,
  };
}

/**
 * A granted (or queued) agent operation's right to write to the PTY.
 * Callers keep the lease for the whole operation and release it in a
 * `finally` block. When human input preempts an operation the lease is
 * revoked and subsequent `write` calls throw `terminal/busy`.
 */
export class TerminalInputLease {
  #arbiter;
  #revoked = false;
  #released = false;
  #revokedReason = null;
  #onRevoked = new Set();
  #watchdog = null;

  constructor(arbiter, { id, operation, kind, label, since }) {
    this.#arbiter = arbiter;
    this.id = id;
    this.operation = operation;
    this.kind = kind;
    this.label = label;
    this.since = since;
  }

  get actor() {
    return 'agent';
  }

  get revoked() {
    return this.#revoked;
  }

  get revokedReason() {
    return this.#revokedReason;
  }

  get released() {
    return this.#released;
  }

  get active() {
    return this.#arbiter.isCurrent(this);
  }

  toState() {
    return stateOfLease(this);
  }

  /**
   * Subscribe to preemption. If the lease is already revoked the listener is
   * invoked asynchronously once, which keeps `exec` from missing a revocation
   * that happened between acquisition and subscription.
   */
  onRevoked(listener) {
    if (typeof listener !== 'function') throw new TypeError('lease.onRevoked requires a function');
    if (this.#revoked) {
      queueMicrotask(() => listener(this.#revokedReason));
      return () => {};
    }
    this.#onRevoked.add(listener);
    return () => {
      this.#onRevoked.delete(listener);
    };
  }

  /** Write only while this lease still owns the terminal. */
  write(writeFn) {
    if (typeof writeFn !== 'function') throw new TypeError('lease.write requires a function');
    return this.#arbiter.writeLease(this, writeFn);
  }

  /** Release ownership so the next queued agent operation can run. Idempotent. */
  release(outcome = 'completed') {
    this.#arbiter.release(this, outcome);
  }

  _grant() {
    this.#released = false;
  }

  _release() {
    this.#released = true;
    this._clearWatchdog();
  }

  _revoke(reason) {
    if (this.#revoked) return;
    this.#revoked = true;
    this.#revokedReason = typeof reason === 'string' && reason.length > 0 ? reason : 'revoked';
    this._clearWatchdog();
    const listeners = [...this.#onRevoked];
    this.#onRevoked.clear();
    for (const listener of listeners) {
      try {
        listener(this.#revokedReason);
      } catch {
        // A revocation listener must not break the arbiter state machine.
      }
    }
  }

  _armWatchdog(ms, onExpire) {
    this._clearWatchdog();
    this.#watchdog = setTimeout(() => {
      this.#watchdog = null;
      try {
        onExpire();
      } catch {
        // Watchdog cleanup is best effort.
      }
    }, ms);
    this.#watchdog.unref?.();
  }

  _clearWatchdog() {
    if (this.#watchdog !== null) {
      clearTimeout(this.#watchdog);
      this.#watchdog = null;
    }
  }
}

export class TerminalInputArbiter {
  #now;
  #humanIdleMs;
  #agentLeaseMs;
  #queueTimeoutMs;
  #maxQueue;
  #owner = null;
  #humanActive = false;
  #humanAnnounced = false;
  #humanSince = null;
  #humanTimer = null;
  #current = null;
  #queue = [];
  #listeners = new Set();
  #writeChain = Promise.resolve();
  #revision = 0;
  #nextId = 0;
  #disposed = false;

  constructor({
    now = Date.now,
    humanIdleMs = DEFAULT_HUMAN_IDLE_MS,
    agentLeaseMs = DEFAULT_AGENT_LEASE_MS,
    queueTimeoutMs = DEFAULT_QUEUE_TIMEOUT_MS,
    maxQueue = DEFAULT_MAX_QUEUE,
  } = {}) {
    if (typeof now !== 'function') throw new TypeError('now must be a function');
    this.#now = now;
    this.#humanIdleMs = positiveInteger(humanIdleMs, DEFAULT_HUMAN_IDLE_MS, 'humanIdleMs');
    this.#agentLeaseMs = positiveInteger(agentLeaseMs, DEFAULT_AGENT_LEASE_MS, 'agentLeaseMs');
    this.#queueTimeoutMs = positiveInteger(queueTimeoutMs, DEFAULT_QUEUE_TIMEOUT_MS, 'queueTimeoutMs');
    this.#maxQueue = positiveInteger(maxQueue, DEFAULT_MAX_QUEUE, 'maxQueue');
  }

  /**
   * Current ownership snapshot. `owner` is null when nobody holds the
   * terminal, `human` while human activity is fresh, and `agent` while an
   * agent lease is active.
   */
  getState() {
    let active = null;
    if (this.#current !== null) {
      active = stateOfLease(this.#current);
    } else if (this.#humanActive) {
      active = {
        actor: 'human',
        operation: 'input',
        kind: 'key',
        label: 'human input',
        since: this.#humanSince,
      };
    }
    return {
      owner: this.#owner,
      humanActive: this.#humanActive,
      active,
      waiting: this.#queue.map((entry) => entry.lease.toState()),
      queueLength: this.#queue.length,
      revision: this.#revision,
    };
  }

  /** Subscribe to state transitions. Listener receives an `input-state` frame. */
  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('TerminalInputArbiter.subscribe requires a function');
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  isCurrent(lease) {
    return this.#current === lease && !lease.revoked && !lease.released;
  }

  /**
   * Ask for an agent operation lease.
   *
   * `queue` semantics:
   *  - `'auto'` (default): wait in FIFO behind another agent operation, but
   *    return `terminal/busy` when the human is actively typing;
   *  - `true`: wait behind the human too (bounded by `queueTimeoutMs`);
   *  - `false`: return `terminal/busy` whenever blocked.
   *
   * @param {{
   *   operation?: string,
   *   kind?: string,
   *   label?: string,
   *   queue?: boolean | 'auto',
   *   timeoutMs?: number,
   *   signal?: AbortSignal | null,
   * }} [options]
   * @returns {Promise<TerminalInputLease>}
   */
  acquireAgent({
    operation = 'input',
    kind = operation,
    label = '',
    queue = 'auto',
    timeoutMs = undefined,
    signal = null,
  } = {}) {
    if (this.#disposed) {
      return Promise.reject(this.#busy('arbiter-disposed', 'Terminal input arbiter is closed'));
    }
    const policy = normalizeQueuePolicy(queue);
    if (signal !== null && signal !== undefined && signal.aborted === true) {
      return Promise.reject(new TerminalInputError('tool/aborted', 'terminal input request was aborted', {
        reason: 'aborted',
      }));
    }

    const lease = new TerminalInputLease(this, {
      id: `lease-${++this.#nextId}`,
      operation: typeof operation === 'string' && operation.length > 0 ? operation : 'input',
      kind: typeof kind === 'string' && kind.length > 0 ? kind : 'input',
      label: typeof label === 'string' && label.length > 240 ? `${label.slice(0, 240)}…` : (typeof label === 'string' ? label : ''),
      since: this.#now(),
    });

    if (this.#current === null && !this.#humanActive && this.#queue.length === 0) {
      this.#grant(lease);
      return Promise.resolve(lease);
    }

    const blockedByHuman = this.#humanActive;
    if (policy === false || (policy === 'auto' && blockedByHuman)) {
      return Promise.reject(this.#busy(
        blockedByHuman ? 'human-priority' : 'agent-busy',
        blockedByHuman
          ? 'Terminal input is currently owned by the human operator'
          : 'Another agent operation owns terminal input',
      ));
    }
    if (this.#queue.length >= this.#maxQueue) {
      return Promise.reject(this.#busy('queue-full', 'Terminal input queue is full'));
    }

    return new Promise((resolve, reject) => {
      const entry = { lease, resolve, reject, timer: null };
      const waitMs = Number.isInteger(timeoutMs) && timeoutMs > 0 ? timeoutMs : this.#queueTimeoutMs;
      entry.timer = setTimeout(() => {
        const index = this.#queue.indexOf(entry);
        if (index !== -1) this.#queue.splice(index, 1);
        reject(this.#busy('queue-timeout', 'Timed out waiting for terminal input ownership'));
        this.#notify('queue-timeout');
      }, waitMs);
      entry.timer.unref?.();
      this.#queue.push(entry);

      if (signal !== null && signal !== undefined && typeof signal.addEventListener === 'function') {
        const onAbort = () => {
          const index = this.#queue.indexOf(entry);
          if (index === -1) return;
          this.#queue.splice(index, 1);
          if (entry.timer !== null) clearTimeout(entry.timer);
          reject(new TerminalInputError('tool/aborted', 'terminal input request was aborted', {
            reason: 'aborted',
          }));
          this.#notify('queue-aborted');
        };
        signal.addEventListener('abort', onAbort, { once: true });
        entry.signal = signal;
        entry.onAbort = onAbort;
      }

      this.#notify('agent-queued');
    });
  }

  /**
   * Write human keyboard bytes. This is the highest-priority path: a fresh
   * human keystroke revokes any active agent lease immediately.
   *
   * @template T
   * @param {() => Promise<T> | T} writeFn
   * @returns {Promise<T>}
   */
  writeHuman(writeFn) {
    if (this.#disposed) {
      return Promise.reject(this.#busy('arbiter-disposed', 'Terminal input arbiter is closed'));
    }
    if (typeof writeFn !== 'function') throw new TypeError('writeHuman requires a function');
    this.#touchHuman();
    return this.#enqueueWrite(writeFn);
  }

  /**
   * Urgent agent control bytes (for example the `interrupt` action sending
   * Ctrl+C). Control writes do not acquire a lease, so they can cancel the
   * agent's own in-flight `exec`, but they still defer to fresh human input.
   *
   * @template T
   * @param {() => Promise<T> | T} writeFn
   * @returns {Promise<T>}
   */
  writeControl(writeFn) {
    if (this.#disposed) {
      return Promise.reject(this.#busy('arbiter-disposed', 'Terminal input arbiter is closed'));
    }
    if (typeof writeFn !== 'function') throw new TypeError('writeControl requires a function');
    if (this.#humanActive) {
      return Promise.reject(this.#busy('human-priority', 'Terminal input is currently owned by the human operator'));
    }
    return this.#enqueueWrite(writeFn);
  }

  /** Write through a held agent lease. */
  writeLease(lease, writeFn) {
    if (!(lease instanceof TerminalInputLease) || this.#current !== lease || lease.revoked || lease.released) {
      return Promise.reject(this.#busy('stale-lease', 'Terminal input lease is no longer active'));
    }
    if (typeof writeFn !== 'function') throw new TypeError('lease.write requires a function');
    return this.#enqueueWrite(async () => {
      if (this.#current !== lease || lease.revoked || lease.released) {
        throw this.#busy('stale-lease', 'Terminal input lease is no longer active');
      }
      return writeFn();
    });
  }

  /** Release one lease; the next queued agent operation gets ownership. */
  release(lease, outcome = 'completed') {
    if (!(lease instanceof TerminalInputLease)) return false;
    if (this.#current === lease) {
      this.#current = null;
      this.#owner = this.#humanActive ? 'human' : null;
      lease._release();
      this.#notify('agent-released', { outcome });
      this.#drain();
      return true;
    }
    const index = this.#queue.findIndex((entry) => entry.lease === lease);
    if (index !== -1) {
      const [entry] = this.#queue.splice(index, 1);
      if (entry.timer !== null) clearTimeout(entry.timer);
      entry.reject(this.#busy('cancelled', 'Queued terminal input was cancelled'));
      this.#notify('agent-dequeued');
      return true;
    }
    return false;
  }

  /**
   * Revoke everything without permanently closing the arbiter. Used when a
   * terminal session disconnects or is closed; queued callers receive
   * `terminal/busy` instead of hanging.
   */
  cancelAll(reason = 'cancelled') {
    if (this.#humanTimer !== null) {
      clearTimeout(this.#humanTimer);
      this.#humanTimer = null;
    }
    const hadHuman = this.#humanActive;
    this.#humanActive = false;
    this.#humanAnnounced = false;
    const current = this.#current;
    this.#current = null;
    this.#owner = null;
    if (current !== null) current._revoke(reason);
    const queued = this.#queue.splice(0);
    for (const entry of queued) {
      if (entry.timer !== null) clearTimeout(entry.timer);
      if (entry.signal !== undefined && typeof entry.signal.removeEventListener === 'function') {
        entry.signal.removeEventListener('abort', entry.onAbort);
      }
      entry.reject(this.#busy('cancelled', 'Terminal input was cancelled'));
    }
    if (current !== null || queued.length > 0 || hadHuman) {
      this.#notify('cancelled', { reason });
    }
  }

  /** Permanent teardown used when a session is disposed. */
  dispose() {
    if (this.#disposed) return;
    this.cancelAll('closed');
    this.#disposed = true;
    this.#listeners.clear();
  }

  #touchHuman() {
    const wasActive = this.#humanActive;
    this.#humanActive = true;
    this.#humanSince = this.#now();
    this.#resetHumanTimer();

    const hadQueued = this.#queue.length > 0;
    if (hadQueued) {
      // A human keystroke invalidates every waiting agent operation: they were
      // admitted under an older ownership decision and must re-acquire once
      // the human is idle again. This is what prevents a delayed queued write
      // from landing in the middle of the human's command line.
      this.#rejectQueue('human-priority', 'Terminal input was reclaimed by the human operator');
    }
    if (this.#current !== null) {
      this.#revokeCurrent('human-priority');
      this.#humanAnnounced = true;
      return;
    }
    this.#owner = 'human';
    // Avoid a state frame for every keystroke: only announce human activity
    // when there is a visible consequence (waiting agent work or a reclaim).
    if (!wasActive && hadQueued) {
      this.#humanAnnounced = true;
      this.#notify('human-activity');
    }
  }

  #resetHumanTimer() {
    if (this.#humanTimer !== null) clearTimeout(this.#humanTimer);
    this.#humanTimer = setTimeout(() => {
      this.#humanTimer = null;
      if (!this.#humanActive) return;
      this.#humanActive = false;
      if (this.#owner === 'human') this.#owner = null;
      if (this.#humanAnnounced) {
        this.#humanAnnounced = false;
        this.#notify('human-idle');
      }
      this.#drain();
    }, this.#humanIdleMs);
    this.#humanTimer.unref?.();
  }

  #revokeCurrent(reason) {
    const lease = this.#current;
    if (lease === null) return;
    this.#current = null;
    this.#owner = this.#humanActive ? 'human' : null;
    lease._revoke(reason);
    this.#notify('agent-revoked', { reason });
  }

  #rejectQueue(reason, message) {
    const queued = this.#queue.splice(0);
    for (const entry of queued) {
      if (entry.timer !== null) clearTimeout(entry.timer);
      if (entry.signal !== undefined && typeof entry.signal.removeEventListener === 'function') {
        entry.signal.removeEventListener('abort', entry.onAbort);
      }
      entry.reject(this.#busy(reason, message));
    }
    return queued.length;
  }

  #grant(lease) {
    this.#owner = 'agent';
    this.#current = lease;
    lease._grant();
    lease._armWatchdog(this.#agentLeaseMs, () => {
      if (this.#current !== lease) return;
      this.#revokeCurrent('lease-expired');
      this.#drain();
    });
    this.#notify('agent-acquired');
  }

  #drain() {
    if (this.#disposed || this.#current !== null || this.#humanActive || this.#queue.length === 0) return;
    const entry = this.#queue.shift();
    if (entry.timer !== null) clearTimeout(entry.timer);
    if (entry.signal !== undefined && typeof entry.signal.removeEventListener === 'function') {
      entry.signal.removeEventListener('abort', entry.onAbort);
    }
    this.#grant(entry.lease);
    entry.resolve(entry.lease);
  }

  #enqueueWrite(writeFn) {
    const run = this.#writeChain.then(() => writeFn());
    this.#writeChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  #busy(reason, message) {
    return new TerminalInputError('terminal/busy', message, {
      ...this.getState(),
      reason,
    });
  }

  #notify(event, extra = {}) {
    this.#revision += 1;
    const frame = { type: 'input-state', ...this.getState(), event, ...extra };
    for (const listener of [...this.#listeners]) {
      try {
        listener(frame);
      } catch {
        // One bad subscriber must not break input ownership.
      }
    }
  }
}

export default TerminalInputArbiter;

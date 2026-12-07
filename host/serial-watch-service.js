import { randomUUID } from 'node:crypto';

const DEFAULT_COOLDOWN_MS = 5000;
const DEFAULT_MAX_MATCHES = 10;
const DEFAULT_TIMEOUT_MS = 6 * 60 * 60 * 1000;
const MAX_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_WAIT_TIMEOUT_MS = 60 * 1000;
const DEFAULT_WAIT_TIMEOUT_MS = MAX_WAIT_TIMEOUT_MS;
const MAX_WATCHES_PER_DSH_SESSION = 4;
const MATCH_BUFFER_LIMIT = 50;

/** Error type with a stable code for tool-level error mapping. */
export class SerialWatchError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SerialWatchError';
    this.code = code;
  }
}

function positiveInteger(value, fallback, name) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 0) {
    throw new SerialWatchError('watch/invalid-argument', `${name} must be a non-negative integer`);
  }
  return value;
}

/**
 * A watch must have a bounded lifetime: 0, negative or non-integer values are
 * rejected, and the upper bound caps a hung session at seven days.
 *
 * @param {unknown} value
 * @returns {number}
 */
function watchTimeout(value) {
  if (value === undefined) return DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(value) || value <= 0) {
    throw new SerialWatchError(
      'watch/invalid-timeout',
      'timeoutMs must be a positive integer; permanent watches are not allowed',
    );
  }
  if (value > MAX_TIMEOUT_MS) {
    throw new SerialWatchError(
      'watch/invalid-timeout',
      `timeoutMs must not exceed ${MAX_TIMEOUT_MS} (7 days)`,
    );
  }
  return value;
}

function compileMatcher(pattern, matchMode) {
  const text = typeof pattern === 'string' ? pattern : '';
  if (text.trim() === '') {
    throw new SerialWatchError('watch/invalid-pattern', 'pattern must be a non-empty string');
  }
  if (matchMode === 'regex') {
    try {
      return { mode: 'regex', regex: new RegExp(text, 'u') };
    } catch (error) {
      throw new SerialWatchError('watch/invalid-pattern', `invalid regex: ${error.message}`);
    }
  }
  return { mode: 'substring', text };
}

function matches(matcher, text) {
  if (typeof text !== 'string' || text === '') return false;
  return matcher.mode === 'regex' ? matcher.regex.test(text) : text.includes(matcher.text);
}

/**
 * Owns long-lived pattern watches over a serial service's line stream.
 *
 * A watch never opens or owns a port: it subscribes to lines emitted by
 * `SerialLogService` so the agent observes the plugin stream rather than the
 * operating-system COM port. `notify` is an injectable seam used later to
 * deliver matches/timeouts as DSH follow-up messages.
 */
export class SerialWatchService {
  #serial;
  #watches = new Map();
  #now;
  #setTimer;
  #clearTimer;
  #notify;
  #offLine = null;
  #offSessionEnd = null;

  constructor({
    serial,
    now = Date.now,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
    notify = null,
  } = {}) {
    if (serial === null || typeof serial !== 'object' || typeof serial.onLine !== 'function') {
      throw new TypeError('SerialWatchService requires a serial service with onLine');
    }
    this.#serial = serial;
    this.#now = typeof now === 'function' ? now : Date.now;
    this.#setTimer = typeof setTimer === 'function' ? setTimer : setTimeout;
    this.#clearTimer = typeof clearTimer === 'function' ? clearTimer : clearTimeout;
    this.#notify = typeof notify === 'function' ? notify : null;
    this.#offLine = serial.onLine(({ sessionId, line }) => this.#onLine(sessionId, line));
    if (typeof serial.onSessionEnd === 'function') {
      this.#offSessionEnd = serial.onSessionEnd(({ sessionId }) => this.cancelForSession(sessionId));
    }
  }

  /**
   * @param {{
   *   sessionId: string,
   *   pattern: string,
   *   matchMode?: 'substring' | 'regex',
   *   timeoutMs?: number,
   *   maxMatches?: number,
   *   cooldownMs?: number,
   *   notify?: 'none' | 'followup',
   *   dshSessionId?: string | null,
   * }} options
   */
  create(options = {}) {
    const sessionId = typeof options.sessionId === 'string' ? options.sessionId.trim() : '';
    if (sessionId === '') {
      throw new SerialWatchError('watch/invalid-argument', 'sessionId is required');
    }
    if (typeof this.#serial.getSession === 'function' && this.#serial.getSession(sessionId) === null) {
      throw new SerialWatchError('watch/session-not-found', `serial session ${sessionId} is not open`);
    }
    const matcher = compileMatcher(options.pattern, options.matchMode === 'regex' ? 'regex' : 'substring');
    const timeoutMs = watchTimeout(options.timeoutMs);
    const maxMatches = positiveInteger(options.maxMatches, DEFAULT_MAX_MATCHES, 'maxMatches') || DEFAULT_MAX_MATCHES;
    const cooldownMs = positiveInteger(options.cooldownMs, DEFAULT_COOLDOWN_MS, 'cooldownMs');
    const dshSessionId = typeof options.dshSessionId === 'string' && options.dshSessionId !== '' ? options.dshSessionId : null;
    for (const existing of this.#watches.values()) {
      if (existing.sessionId === sessionId && existing.state === 'watching') {
        throw new SerialWatchError(
          'watch/session-busy',
          `serial session ${sessionId} already has an active watch ${existing.id}`,
        );
      }
    }
    if (dshSessionId !== null) {
      const owned = [...this.#watches.values()]
        .filter((existing) => existing.dshSessionId === dshSessionId && existing.state === 'watching').length;
      if (owned >= MAX_WATCHES_PER_DSH_SESSION) {
        throw new SerialWatchError(
          'watch/dsh-session-limit',
          `DSH session ${dshSessionId} already has ${owned} active watches; at most ${MAX_WATCHES_PER_DSH_SESSION} are allowed`,
        );
      }
    }

    const watch = {
      id: `watch-${randomUUID()}`,
      sessionId,
      dshSessionId,
      pattern: options.pattern,
      matchMode: matcher.mode,
      matcher,
      timeoutMs,
      maxMatches,
      cooldownMs,
      notifyMode: options.notify === 'none'
        ? 'none'
        : (options.notify === 'followup' ? 'followup' : (dshSessionId !== null ? 'followup' : 'none')),
      state: 'watching',
      matches: [],
      lastMatchAt: null,
      createdAt: this.#now(),
      timer: null,
      waiters: [],
    };

    if (timeoutMs > 0) {
      watch.timer = this.#setTimer(() => {
        watch.timer = null;
        this.#finish(watch, 'timeout');
      }, timeoutMs);
      watch.timer?.unref?.();
    }

    this.#watches.set(watch.id, watch);
    return this.#summary(watch);
  }

  cancel(watchId) {
    const watch = this.#watches.get(watchId);
    if (watch === undefined) {
      throw new SerialWatchError('watch/not-found', `watch ${watchId} was not found`);
    }
    this.#finish(watch, 'cancelled');
    return this.#summary(watch);
  }

  cancelForSession(sessionId) {
    for (const watch of this.#watches.values()) {
      if (watch.sessionId === sessionId && watch.state === 'watching') this.#finish(watch, 'cancelled');
    }
  }

  list() {
    return [...this.#watches.values()].map((watch) => this.#summary(watch));
  }

  wait(watchId, { timeoutMs } = {}) {
    const watch = this.#watches.get(watchId);
    if (watch === undefined) {
      throw new SerialWatchError('watch/not-found', `watch ${watchId} was not found`);
    }
    if (watch.state !== 'watching' || watch.matches.length > 0) return Promise.resolve(this.#summary(watch));
    const bounded = Number.isInteger(timeoutMs) && timeoutMs > 0
      ? Math.min(timeoutMs, MAX_WAIT_TIMEOUT_MS)
      : DEFAULT_WAIT_TIMEOUT_MS;
    return new Promise((resolve) => {
      const waiter = {
        resolve,
        timer: null,
      };
      watch.waiters.push(waiter);
      waiter.timer = this.#setTimer(() => {
        watch.waiters = watch.waiters.filter((item) => item !== waiter);
        resolve({ ...this.#summary(watch), waited: true });
      }, bounded);
      waiter.timer?.unref?.();
    });
  }

  dispose() {
    for (const watch of this.#watches.values()) this.#finish(watch, 'cancelled');
    this.#watches.clear();
    try {
      this.#offLine?.();
    } catch {
      // Listener cleanup is best effort.
    }
    try {
      this.#offSessionEnd?.();
    } catch {
      // Listener cleanup is best effort.
    }
    this.#offLine = null;
    this.#offSessionEnd = null;
  }

  #onLine(sessionId, line) {
    const text = typeof line?.text === 'string' ? line.text : '';
    for (const watch of this.#watches.values()) {
      if (watch.state !== 'watching' || watch.sessionId !== sessionId) continue;
      if (watch.lastMatchAt !== null && this.#now() - watch.lastMatchAt < watch.cooldownMs) continue;
      if (!matches(watch.matcher, text)) continue;
      watch.lastMatchAt = this.#now();
      watch.matches.push({
        text,
        hostTime: line?.hostTime ?? null,
        source: line?.source ?? null,
      });
      if (watch.matches.length > MATCH_BUFFER_LIMIT) watch.matches.shift();
      if (watch.matches.length >= watch.maxMatches) {
        this.#finish(watch, 'matched');
      } else {
        this.#settleWaiters(watch);
        this.#emitNotify(watch, 'match');
      }
    }
  }

  #finish(watch, state) {
    if (watch.state !== 'watching') return;
    watch.state = state;
    if (watch.timer !== null) {
      this.#clearTimer(watch.timer);
      watch.timer = null;
    }
    this.#settleWaiters(watch);
    if (state === 'matched' || state === 'timeout') this.#emitNotify(watch, state);
  }

  #settleWaiters(watch) {
    const waiters = watch.waiters.splice(0);
    for (const waiter of waiters) {
      if (waiter.timer !== null) this.#clearTimer(waiter.timer);
      waiter.resolve(this.#summary(watch));
    }
  }

  #emitNotify(watch, kind) {
    if (this.#notify === null || watch.notifyMode !== 'followup') return;
    try {
      this.#notify({ watch: this.#summary(watch), kind });
    } catch {
      // Notification must never break the line stream.
    }
  }

  #summary(watch) {
    const last = watch.matches.length > 0 ? watch.matches[watch.matches.length - 1].text : null;
    return {
      watchId: watch.id,
      sessionId: watch.sessionId,
      state: watch.state,
      pattern: watch.pattern,
      matchMode: watch.matchMode,
      matchCount: watch.matches.length,
      matches: watch.matches.slice(),
      lastMatch: last,
      timeoutMs: watch.timeoutMs,
      maxMatches: watch.maxMatches,
      cooldownMs: watch.cooldownMs,
      createdAt: watch.createdAt,
      dshSessionId: watch.dshSessionId ?? null,
    };
  }
}

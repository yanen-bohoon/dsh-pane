import { SerialSession, SerialSessionError } from './serial-session.js';
import { ChildProcessSerialTransport } from './serial-transport.js';

/**
 * Owns the single active serial session for the Host plugin.
 */
export class SerialLogService {
  #session = null;
  #nextId = 0;
  #nextApprovalToken = 0;
  #pendingApprovals = new Map();
  #tokenFactory;
  #now;

  constructor({ createSession, sessionFactory, idFactory, transportFactory, catalog, tokenFactory, now } = {}) {
    if (createSession !== undefined && typeof createSession !== 'function') {
      throw new TypeError('createSession must be a function');
    }
    if (sessionFactory !== undefined && typeof sessionFactory !== 'function') {
      throw new TypeError('sessionFactory must be a function');
    }
    if (idFactory !== undefined && typeof idFactory !== 'function') {
      throw new TypeError('idFactory must be a function');
    }
    if (tokenFactory !== undefined && typeof tokenFactory !== 'function') {
      throw new TypeError('tokenFactory must be a function');
    }
    if (catalog !== undefined && (catalog === null || typeof catalog.list !== 'function')) {
      throw new TypeError('catalog must provide a list function');
    }

    this.catalog = catalog ?? null;
    this.createSession = createSession ?? sessionFactory ?? ((options) => new SerialSession({
      ...options,
      transportFactory: transportFactory ?? ((transportOptions) => new ChildProcessSerialTransport(transportOptions)),
    }));
    this.idFactory = idFactory ?? (() => `serial-log-${++this.#nextId}`);
    this.#tokenFactory = tokenFactory ?? (() => `approval-${++this.#nextApprovalToken}`);
    this.#now = typeof now === 'function' ? now : Date.now;
  }

  getActiveSession() {
    return this.#session;
  }

  /**
   * Open the single active session. Any existing session is closed first.
   *
   * @param {{ path: string, baudRate: number, kind?: string, stableId?: string, autoReconnect?: boolean, maxLines?: number, maxBytes?: number }} options
   * @returns {Promise<SerialSession>}
   */
  async open({ path, baudRate, kind, stableId, autoReconnect, maxLines, maxBytes } = {}) {
    const previous = this.#session;
    if (previous !== null) {
      await this.close(previous.getInfo().id);
      if (this.#session !== null) {
        throw new SerialSessionError('session/already-active', 'Another serial session opened while closing the previous session');
      }
    }

    const sessionOptions = {
      id: String(this.idFactory()),
      path,
      baudRate,
      kind,
    };

    if (typeof stableId === 'string' && stableId.length > 0) {
      sessionOptions.stableId = stableId;
      sessionOptions.resolvePort = async () => {
        if (this.catalog === null) return null;
        const ports = await this.catalog.list();
        if (!Array.isArray(ports)) return null;
        const match = ports.find((port) => port !== null && typeof port === 'object' && port.stableId === stableId);
        return match !== undefined && typeof match.path === 'string' && match.path.length > 0
          ? { path: match.path }
          : null;
      };
    }
    if (autoReconnect !== undefined) sessionOptions.autoReconnect = autoReconnect === true;
    if (maxLines !== undefined) sessionOptions.maxLines = maxLines;
    if (maxBytes !== undefined) sessionOptions.maxBytes = maxBytes;

    const session = this.createSession(sessionOptions);
    this.#session = session;

    try {
      await session.open();
      return session;
    } catch (error) {
      if (this.#session === session) this.#session = null;
      throw error;
    }
  }

  /**
   * Close the session with `sessionId`. Returns false when it is not active.
   *
   * @param {string} sessionId
   * @returns {Promise<boolean>}
   */
  async close(sessionId) {
    const session = this.#session;
    if (session === null || session.getInfo().id !== sessionId) return false;

    this.#cancelPendingApprovals(sessionId, 'cancelled');
    await session.close();
    if (this.#session === session) this.#session = null;
    return true;
  }

  /**
   * Subscribe to the active session. The session emits its snapshot before
   * any subsequent data/state frames.
   *
   * @param {string} sessionId
   * @param {(frame: object) => void} listener
   * @returns {() => void}
   */
  subscribe(sessionId, listener) {
    const session = this.#session;
    if (session === null || session.getInfo().id !== sessionId) {
      throw new SerialSessionError('session/not-found', `No active session ${sessionId}`);
    }
    return session.subscribe(listener);
  }

  /**
   * Ask the panel for a one-time approval. The pending approval is published
   * on the active session (snapshot and approval frame), so the Client can
   * render Approve/Reject controls even when DSH approval prompts are off.
   *
   * @param {{sessionId?: string, action?: string, reason?: string, timeoutMs?: number, signal?: AbortSignal}} options
   * @returns {Promise<'allowed-once'|'rejected'|'cancelled'|'timeout'|'unavailable'>}
   */
  async requestApproval({ sessionId, action = 'flash', reason = '', timeoutMs = 60000, signal } = {}) {
    const session = this.#session;
    if (session === null || (sessionId !== undefined && session.getInfo().id !== sessionId)) {
      return 'unavailable';
    }
    if (this.#pendingApprovals.size > 0 || typeof session.setPendingApproval !== 'function') {
      return 'unavailable';
    }

    const duration = typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : 60000;
    const token = String(this.#tokenFactory());
    const expiresAt = this.#now() + duration;
    const pending = {
      token,
      action: typeof action === 'string' && action.length > 0 ? action : 'flash',
      reason: typeof reason === 'string' ? reason : '',
      expiresAt,
    };

    let resolveApprovalPromise;
    const approvalPromise = new Promise((resolve) => {
      resolveApprovalPromise = resolve;
    });
    let settled = false;
    let timer = null;
    const cleanup = () => {
      if (timer !== null) clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    };
    const finish = (decision) => {
      if (settled) return;
      settled = true;
      cleanup();
      this.#pendingApprovals.delete(token);
      if (session.getPendingApproval?.()?.token === token) {
        session.clearPendingApproval?.(token, decision);
      }
      this.#appendWorkflow(session, `Approval ${decision}.`, 'approval');
      resolveApprovalPromise(decision);
    };
    const onAbort = () => finish('cancelled');

    this.#pendingApprovals.set(token, {
      sessionId: session.getInfo().id,
      finish,
    });

    try {
      session.setPendingApproval(pending);
    } catch {
      this.#pendingApprovals.delete(token);
      return 'unavailable';
    }
    this.#appendWorkflow(session, `Approval requested: ${pending.reason}`, 'approval');

    if (settled) return approvalPromise;
    if (signal?.aborted === true) {
      finish('cancelled');
      return approvalPromise;
    }
    signal?.addEventListener?.('abort', onAbort, { once: true });
    timer = setTimeout(() => finish('timeout'), duration);
    timer.unref?.();
    return approvalPromise;
  }

  /**
   * Resolve a pending panel approval. `decision` is `allow-once` or `reject`;
   * the token is consumed on the first call.
   *
   * @param {string} token
   * @param {'allow-once'|'reject'} decision
   * @returns {boolean}
   */
  resolveApproval(token, decision) {
    if (decision !== 'allow-once' && decision !== 'reject') return false;
    const pending = this.#pendingApprovals.get(token);
    if (pending === undefined) return false;
    pending.finish(decision === 'allow-once' ? 'allowed-once' : 'rejected');
    return true;
  }

  #cancelPendingApprovals(sessionId, decision) {
    for (const [token, pending] of [...this.#pendingApprovals]) {
      if (pending.sessionId === sessionId) {
        this.#pendingApprovals.delete(token);
        pending.finish(decision);
      }
    }
  }

  #appendWorkflow(session, text, kind) {
    try {
      session.appendWorkflowEvent?.(text, kind);
    } catch {
      // Approval visibility must not break the approval state machine.
    }
  }

  /** Suspend the active serial session for a controlled flash operation. */
  async suspendForFlash() {
    if (this.#session === null) return null;
    return this.#session.suspendForFlash();
  }

  /** Append bounded esptool output to the active session's shared buffer. */
  appendFlashOutput(text) {
    if (this.#session === null) return;
    this.#session.appendFlashOutput(text);
  }

  /** Append an AI workflow event to the active session's shared buffer. */
  appendWorkflowEvent(text, kind) {
    if (this.#session === null) return;
    this.#session.appendWorkflowEvent(text, kind);
  }

  /** Resume the active serial session after a flash operation. */
  async resumeAfterFlash() {
    if (this.#session === null) return null;
    return this.#session.resumeAfterFlash();
  }

  /** Close any active session during plugin unload. */
  async dispose() {
    const session = this.#session;
    for (const pending of [...this.#pendingApprovals.values()]) {
      pending.finish('cancelled');
    }
    this.#pendingApprovals.clear();
    this.#session = null;
    if (session !== null) {
      try {
        await session.close();
      } catch {
        // Disposal should not reject plugin teardown.
      }
    }
  }
}

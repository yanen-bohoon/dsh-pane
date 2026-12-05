import { SerialSession, SerialSessionError } from './serial-session.js';
import { ChildProcessSerialTransport } from './serial-transport.js';

/**
 * Owns every open serial session for the Host plugin. Sessions are kept in
 * open order; `getActiveSession()` returns the most recently opened one.
 */
export class SerialLogService {
  #sessions = new Map();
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

  /** The most recently opened session, or null when none is open. */
  getActiveSession() {
    let active = null;
    for (const session of this.#sessions.values()) active = session;
    return active;
  }

  /**
   * Describe every open session in open order.
   *
   * @returns {{
   *   id: string,
   *   path: string,
   *   baudRate: number,
   *   kind: string,
   *   state?: string | null,
   *   dataBits: number,
   *   parity: string,
   *   stopBits: number,
   *   flow: string,
   *   rts: boolean,
   *   dtr: boolean,
   *   stableId?: string,
   * }[]}
   */
  listSessions() {
    const sessions = [];
    for (const session of this.#sessions.values()) {
      const info = typeof session?.getInfo === 'function' ? session.getInfo() : {};
      const kind = info.kind ?? session?.kind ?? 'unknown';
      const state = typeof session?.getState === 'function' ? session.getState() : null;
      sessions.push({
        id: info.id,
        path: info.path,
        baudRate: info.baudRate,
        kind,
        state,
        dataBits: [5, 6, 7, 8].includes(info.dataBits) ? info.dataBits : 8,
        parity: info.parity === 'even' || info.parity === 'odd' ? info.parity : 'none',
        stopBits: info.stopBits === 2 ? 2 : 1,
        flow: info.flow === 'rtscts' ? 'rtscts' : 'none',
        rts: info.rts === true,
        dtr: info.dtr === true,
        ...typeof info.stableId === 'string' && info.stableId.length > 0 ? { stableId: info.stableId } : {},
      });
    }
    return sessions;
  }

  /**
   * @param {string} sessionId
   * @returns {SerialSession | null}
   */
  getSession(sessionId) {
    return this.#sessions.get(sessionId) ?? null;
  }

  #uniqueSessionId() {
    let id = String(this.idFactory());
    while (this.#sessions.has(id)) {
      id = `${id}-${++this.#nextId}`;
    }
    return id;
  }

  /**
   * Open a new session while keeping every existing session open. Session ids
   * are unique; the new session becomes the active one.
   *
   * @param {{
   *   path: string,
   *   baudRate: number,
   *   kind?: string,
   *   stableId?: string,
   *   autoReconnect?: boolean,
   *   maxLines?: number,
   *   maxBytes?: number,
   *   dataBits?: 5 | 6 | 7 | 8,
   *   parity?: 'none' | 'even' | 'odd',
   *   stopBits?: 1 | 2,
   *   flow?: 'none' | 'rtscts',
   *   rts?: boolean,
   *   dtr?: boolean,
   * }} options
   * @returns {Promise<SerialSession>}
   */
  async open({
    path,
    baudRate,
    kind,
    stableId,
    autoReconnect,
    maxLines,
    maxBytes,
    dataBits,
    parity,
    stopBits,
    flow,
    rts,
    dtr,
  } = {}) {
    const sessionId = this.#uniqueSessionId();
    const sessionOptions = {
      id: sessionId,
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
    if (dataBits !== undefined) sessionOptions.dataBits = dataBits;
    if (parity !== undefined) sessionOptions.parity = parity;
    if (stopBits !== undefined) sessionOptions.stopBits = stopBits;
    if (flow !== undefined) sessionOptions.flow = flow;
    if (rts !== undefined) sessionOptions.rts = rts === true;
    if (dtr !== undefined) sessionOptions.dtr = dtr === true;

    const session = this.createSession(sessionOptions);
    this.#sessions.set(sessionId, session);

    try {
      await session.open();
      return session;
    } catch (error) {
      if (this.#sessions.get(sessionId) === session) this.#sessions.delete(sessionId);
      throw error;
    }
  }

  /**
   * Close the session with `sessionId`. Other sessions stay open. Returns
   * false when the id is unknown.
   *
   * @param {string} sessionId
   * @returns {Promise<boolean>}
   */
  async close(sessionId) {
    const session = this.#sessions.get(sessionId);
    if (session === undefined) return false;

    this.#cancelPendingApprovals(sessionId, 'cancelled');
    await session.close();
    if (this.#sessions.get(sessionId) === session) this.#sessions.delete(sessionId);
    return true;
  }

  /**
   * Subscribe to one open session. The session emits its snapshot before any
   * subsequent data/state frames.
   *
   * @param {string} sessionId
   * @param {(frame: object) => void} listener
   * @returns {() => void}
   */
  subscribe(sessionId, listener) {
    const session = this.#sessions.get(sessionId);
    if (session === undefined) {
      throw new SerialSessionError('session/not-found', `No active session ${sessionId}`);
    }
    return session.subscribe(listener);
  }

  /**
   * Write bytes to one open session.
   *
   * @param {string} sessionId
   * @param {string | Buffer | Uint8Array} data
   * @param {{source?: string}} [options]
   * @returns {Promise<{bytesWritten: number}>}
   */
  async write(sessionId, data, { source = 'human' } = {}) {
    const session = this.#sessions.get(sessionId);
    if (session === undefined) {
      throw new SerialSessionError('session/not-found', `No active session ${sessionId}`);
    }
    return session.write(data, { source });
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
    const session = sessionId === undefined ? this.getActiveSession() : this.getSession(sessionId);
    if (session === null || typeof session.getInfo !== 'function') {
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
    const session = this.getActiveSession();
    if (session === null) return null;
    return session.suspendForFlash();
  }

  /** Append bounded esptool output to the active session's shared buffer. */
  appendFlashOutput(text) {
    const session = this.getActiveSession();
    if (session === null) return;
    session.appendFlashOutput(text);
  }

  /** Append an AI workflow event to the active session's shared buffer. */
  appendWorkflowEvent(text, kind) {
    const session = this.getActiveSession();
    if (session === null) return;
    session.appendWorkflowEvent(text, kind);
  }

  /** Resume the active serial session after a flash operation. */
  async resumeAfterFlash() {
    const session = this.getActiveSession();
    if (session === null) return null;
    return session.resumeAfterFlash();
  }

  /** Close every open session during plugin unload. */
  async dispose() {
    for (const pending of [...this.#pendingApprovals.values()]) {
      pending.finish('cancelled');
    }
    this.#pendingApprovals.clear();
    const sessions = [...this.#sessions.values()];
    this.#sessions.clear();
    for (const session of sessions) {
      try {
        await session.close();
      } catch {
        // Disposal should not reject plugin teardown.
      }
    }
  }
}

import { SerialSession, SerialSessionError } from './serial-session.js';
import { ChildProcessSerialTransport } from './serial-transport.js';
import { SshSession, SshSessionError, normalizeSshOptions } from './ssh-session.js';

/**
 * Owns every open serial or SSH session for the Host plugin. Sessions are kept
 * in open order. `getActiveSession()` deliberately returns the most recently
 * opened SERIAL session so every existing serial tool and flash workflow keeps
 * its meaning; SSH sessions are addressed by id or through
 * `getActiveSshSession()`.
 */
export class SerialLogService {
  #sessions = new Map();
  #nextId = 0;
  #nextSshId = 0;
  #nextApprovalToken = 0;
  #pendingApprovals = new Map();
  #tokenFactory;
  #now;

  constructor({
    createSession,
    sessionFactory,
    createSshSession,
    sshSessionFactory,
    idFactory,
    sshIdFactory,
    transportFactory,
    catalog,
    tokenFactory,
    now,
  } = {}) {
    if (createSession !== undefined && typeof createSession !== 'function') {
      throw new TypeError('createSession must be a function');
    }
    if (sessionFactory !== undefined && typeof sessionFactory !== 'function') {
      throw new TypeError('sessionFactory must be a function');
    }
    if (createSshSession !== undefined && typeof createSshSession !== 'function') {
      throw new TypeError('createSshSession must be a function');
    }
    if (sshSessionFactory !== undefined && typeof sshSessionFactory !== 'function') {
      throw new TypeError('sshSessionFactory must be a function');
    }
    if (idFactory !== undefined && typeof idFactory !== 'function') {
      throw new TypeError('idFactory must be a function');
    }
    if (sshIdFactory !== undefined && typeof sshIdFactory !== 'function') {
      throw new TypeError('sshIdFactory must be a function');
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
    this.createSshSession = createSshSession ?? sshSessionFactory ?? ((options) => new SshSession(options));
    this.idFactory = idFactory ?? (() => `serial-log-${++this.#nextId}`);
    this.sshIdFactory = sshIdFactory ?? (() => `ssh-${++this.#nextSshId}`);
    this.#tokenFactory = tokenFactory ?? (() => `approval-${++this.#nextApprovalToken}`);
    this.#now = typeof now === 'function' ? now : Date.now;
  }

  #isSshSession(session) {
    if (session === null || typeof session !== 'object') return false;
    if (session.transport === 'ssh') return true;
    if (typeof session.getInfo !== 'function') return false;
    return session.getInfo()?.transport === 'ssh';
  }

  /** The most recently opened SERIAL session, or null when none is open. */
  getActiveSession() {
    let active = null;
    for (const session of this.#sessions.values()) {
      if (!this.#isSshSession(session)) active = session;
    }
    return active;
  }

  /** The most recently opened SSH session, or null when none is open. */
  getActiveSshSession() {
    let active = null;
    for (const session of this.#sessions.values()) {
      if (this.#isSshSession(session)) active = session;
    }
    return active;
  }

  /**
   * Describe every open session in open order. Serial entries keep their
   * existing framing fields; SSH entries are tagged with `transport: 'ssh'`.
   *
   * @returns {Array<object>}
   */
  listSessions() {
    const sessions = [];
    for (const session of this.#sessions.values()) {
      const info = typeof session?.getInfo === 'function' ? session.getInfo() : {};
      const state = typeof session?.getState === 'function' ? session.getState() : null;
      if (this.#isSshSession(session)) {
        sessions.push({
          id: info.id,
          transport: 'ssh',
          host: info.host,
          user: info.user,
          port: info.port,
          label: info.label ?? `${info.user}@${info.host}`,
          state: state ?? info.state ?? null,
          ...typeof info.identityFile === 'string' && info.identityFile.length > 0
            ? { identityFile: info.identityFile }
            : {},
        });
        continue;
      }
      const kind = info.kind ?? session?.kind ?? 'unknown';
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
        ...info.presencePolicy === 'intermittent' || info.presencePolicy === 'strict'
          ? { presencePolicy: info.presencePolicy }
          : {},
        ...info.presencePolicy === 'intermittent'
          ? {
              lastSeen: Number.isFinite(info.lastSeen) ? info.lastSeen : null,
              offlineSince: Number.isFinite(info.offlineSince) ? info.offlineSince : null,
              reconnectAttempt: Number.isInteger(info.reconnectAttempt) ? info.reconnectAttempt : 0,
            }
          : {},
      });
    }
    return sessions;
  }

  /**
   * @param {string} sessionId
   * @returns {SerialSession | SshSession | null}
   */
  getSession(sessionId) {
    return this.#sessions.get(sessionId) ?? null;
  }

  /**
   * @param {string} sessionId
   * @returns {SshSession | null}
   */
  getSshSession(sessionId) {
    const session = this.#sessions.get(sessionId);
    return session !== undefined && this.#isSshSession(session) ? session : null;
  }

  #uniqueSessionIdFor(factory) {
    let id = String(factory());
    while (this.#sessions.has(id)) {
      id = `${id}-${++this.#nextId}`;
    }
    return id;
  }

  #uniqueSessionId() {
    return this.#uniqueSessionIdFor(this.idFactory);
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
    presencePolicy,
    absenceTimeoutMs,
    reconnectDelaysMs,
    waitForDeviceMs,
  } = {}) {
    if (presencePolicy !== undefined && presencePolicy !== 'strict' && presencePolicy !== 'intermittent') {
      throw new SerialSessionError('session/validation-failed', "presencePolicy must be 'strict' or 'intermittent'");
    }
    const stableIdValue = typeof stableId === 'string' && stableId.trim().length > 0 ? stableId.trim() : null;
    if (presencePolicy === 'intermittent' && stableIdValue === null) {
      throw new SerialSessionError('session/validation-failed', 'intermittent presencePolicy requires a stableId');
    }
    const hasPath = typeof path === 'string' && path.length > 0;
    if (!hasPath && presencePolicy !== 'intermittent') {
      throw new SerialSessionError('session/validation-failed', 'session/open requires a non-empty path');
    }
    for (const [name, value] of [['absenceTimeoutMs', absenceTimeoutMs], ['waitForDeviceMs', waitForDeviceMs]]) {
      if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
        throw new SerialSessionError('session/validation-failed', `${name} must be a non-negative integer`);
      }
    }
    if (reconnectDelaysMs !== undefined) {
      if (!Array.isArray(reconnectDelaysMs) || reconnectDelaysMs.length === 0
        || reconnectDelaysMs.some((delay) => typeof delay !== 'number' || !Number.isFinite(delay) || delay < 0)) {
        throw new SerialSessionError('session/validation-failed', 'reconnectDelaysMs must be a non-empty array of non-negative numbers');
      }
    }

    if (hasPath) {
      const normalizedPath = path.trim().toUpperCase();
      for (const existing of this.#sessions.values()) {
        if (this.#isSshSession(existing)) continue;
        const info = typeof existing.getInfo === 'function' ? existing.getInfo() : null;
        if (info === null || typeof info.path !== 'string' || info.path.length === 0) continue;
        if (info.path.trim().toUpperCase() !== normalizedPath) continue;
        throw new SerialSessionError(
          'session/already-active',
          `Serial port ${path} is already open in session ${info.id}; close it before opening it again`,
          { sessionId: info.id, path: info.path },
        );
      }
    }

    const sessionId = this.#uniqueSessionId();
    const sessionOptions = {
      id: sessionId,
      path: hasPath ? path : '',
      baudRate,
      kind,
    };

    if (stableIdValue !== null) {
      sessionOptions.stableId = stableIdValue;
      // Discovery is keyed by the stable id, never by the old COM path. More
      // than one match is reported as ambiguous so the session never guesses.
      sessionOptions.resolvePort = async () => {
        if (this.catalog === null) return null;
        const ports = await this.catalog.list();
        if (!Array.isArray(ports)) return null;
        const matches = ports.filter((port) => port !== null
          && typeof port === 'object'
          && port.stableId === stableIdValue
          && typeof port.path === 'string'
          && port.path.length > 0);
        if (matches.length === 0) return null;
        if (matches.length > 1) {
          return {
            ambiguous: true,
            matches: matches.map((port) => ({
              path: port.path,
              ...typeof port.stableId === 'string' ? { stableId: port.stableId } : {},
            })),
          };
        }
        return { path: matches[0].path };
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
    if (presencePolicy !== undefined) sessionOptions.presencePolicy = presencePolicy;
    if (absenceTimeoutMs !== undefined) sessionOptions.absenceTimeoutMs = absenceTimeoutMs;
    if (reconnectDelaysMs !== undefined) sessionOptions.reconnectDelaysMs = [...reconnectDelaysMs];
    if (waitForDeviceMs !== undefined) sessionOptions.waitForDeviceMs = waitForDeviceMs;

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
   * Find a serial session by id, stable id, or fall back to the active one.
   * Used by `serial_session wait-online` to prefer an existing session.
   */
  findSerialSession({ sessionId, stableId } = {}) {
    if (typeof sessionId === 'string' && sessionId.length > 0) {
      const session = this.#sessions.get(sessionId);
      return session !== undefined && !this.#isSshSession(session) ? session : null;
    }
    if (typeof stableId === 'string' && stableId.length > 0) {
      for (const session of this.#sessions.values()) {
        if (this.#isSshSession(session)) continue;
        const info = typeof session.getInfo === 'function' ? session.getInfo() : null;
        if (info?.stableId === stableId) return session;
      }
      return null;
    }
    return this.getActiveSession();
  }

  /**
   * Report a device loss that happened during a flash operation so an
   * intermittent session can move to waiting-device instead of tearing down.
   */
  async noteDeviceLost(reason) {
    const session = this.getActiveSession();
    if (session === null) return null;
    if (typeof session.noteDeviceLost === 'function') await session.noteDeviceLost(reason);
    return session;
  }

  /**
   * Open a new SSH remote-login session while keeping every existing session
   * open. The session is stored in the same map as serial sessions, but it
   * never becomes the "active serial" session.
   *
   * @param {{
   *   host: string,
   *   user: string,
   *   port?: number,
   *   identityFile?: string,
   *   connectTimeoutMs?: number,
   *   cols?: number,
   *   rows?: number,
   *   maxLines?: number,
   *   maxBytes?: number,
   * }} options
   * @returns {Promise<SshSession>}
   */
  async openSsh(options = {}) {
    if (options === null || typeof options !== 'object' || Array.isArray(options)) {
      throw new SshSessionError('ssh/validation-failed', 'ssh open options must be an object');
    }
    const normalized = normalizeSshOptions(options);
    for (const name of ['maxLines', 'maxBytes']) {
      const value = options[name];
      if (value !== undefined && (!Number.isInteger(value) || value <= 0)) {
        throw new SshSessionError('ssh/validation-failed', `${name} must be a positive integer`);
      }
    }

    const sessionId = this.#uniqueSessionIdFor(this.sshIdFactory);
    const sessionOptions = { id: sessionId, ...normalized };
    if (options.maxLines !== undefined) sessionOptions.maxLines = options.maxLines;
    if (options.maxBytes !== undefined) sessionOptions.maxBytes = options.maxBytes;

    const session = this.createSshSession(sessionOptions);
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

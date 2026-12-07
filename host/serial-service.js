import { SerialSession, SerialSessionError } from './serial-session.js';
import { ChildProcessSerialTransport } from './serial-transport.js';
import { SshSession, SshSessionError, normalizeSshOptions } from './ssh-session.js';
import { SshTerminalSession, SshTerminalError } from './ssh-terminal-session.js';
import { Ssh2PtyTransport } from './ssh-pty.js';

/**
 * Owns every open serial or SSH session for the Host plugin. Sessions are kept
 * in open order. `getActiveSession()` deliberately returns the most recently
 * opened SERIAL session so every existing serial tool and flash workflow keeps
 * its meaning; SSH sessions are addressed by id or through
 * `getActiveSshSession()`.
 */
function normalizeSessionMeta({ origin, dshSessionId, projectKey, createdAt } = {}, now = Date.now()) {
  const meta = {};
  if (origin === 'ai' || origin === 'human') meta.origin = origin;
  if (typeof dshSessionId === 'string' && dshSessionId.trim() !== '') meta.dshSessionId = dshSessionId.trim();
  if (typeof projectKey === 'string' && projectKey.trim() !== '') meta.projectKey = projectKey.trim();
  if (Number.isFinite(createdAt)) meta.createdAt = createdAt;
  return meta;
}

export class SerialLogService {
  #sessions = new Map();
  #sessionMeta = new Map();
  #nextId = 0;
  #nextSshId = 0;
  #nextApprovalToken = 0;
  #pendingApprovals = new Map();
  #writeQueues = new Map();
  #tokenFactory;
  #now;
  #sshArchiveStore = null;
  #lineListeners = new Set();
  #sessionEndListeners = new Set();
  #lineTaps = new Map();
  #presenceTimer = null;

  constructor({
    createSession,
    sessionFactory,
    createSshSession,
    sshSessionFactory,
    createSshTerminalSession,
    sshTerminalSessionFactory,
    idFactory,
    sshIdFactory,
    transportFactory,
    catalog,
    tokenFactory,
    now,
    sshArchiveStore,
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
    if (createSshTerminalSession !== undefined && typeof createSshTerminalSession !== 'function') {
      throw new TypeError('createSshTerminalSession must be a function');
    }
    if (sshTerminalSessionFactory !== undefined && typeof sshTerminalSessionFactory !== 'function') {
      throw new TypeError('sshTerminalSessionFactory must be a function');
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
    if (sshArchiveStore !== undefined && sshArchiveStore !== null
      && (typeof sshArchiveStore !== 'object'
        || typeof sshArchiveStore.record !== 'function'
        || typeof sshArchiveStore.get !== 'function')) {
      throw new TypeError('sshArchiveStore must provide record() and get()');
    }

    this.catalog = catalog ?? null;
    this.createSession = createSession ?? sessionFactory ?? ((options) => new SerialSession({
      ...options,
      transportFactory: transportFactory ?? ((transportOptions) => new ChildProcessSerialTransport(transportOptions)),
    }));
    this.createSshSession = createSshSession ?? sshSessionFactory ?? ((options) => new SshSession(options));
    this.createSshTerminalSession = createSshTerminalSession
      ?? sshTerminalSessionFactory
      ?? ((options) => new SshTerminalSession({
        ...options,
        transportFactory: options.transportFactory
          ?? ((transportOptions) => new Ssh2PtyTransport(transportOptions)),
      }));
    this.idFactory = idFactory ?? (() => `serial-log-${++this.#nextId}`);
    this.sshIdFactory = sshIdFactory ?? (() => `ssh-${++this.#nextSshId}`);
    this.#tokenFactory = tokenFactory ?? (() => `approval-${++this.#nextApprovalToken}`);
    this.#now = typeof now === 'function' ? now : Date.now;
    /** Optional `SshProfileService`; wired by the Host plugin after construction. */
    this.sshProfileService = null;
    this.#sshArchiveStore = sshArchiveStore ?? null;
  }

  /** Attach the persistent archive used when a terminal session closes. */
  setSshArchiveStore(store) {
    if (store !== null && (typeof store !== 'object'
      || typeof store.record !== 'function'
      || typeof store.get !== 'function')) {
      throw new TypeError('sshArchiveStore must provide record() and get()');
    }
    this.#sshArchiveStore = store;
  }

  /**
   * Attach the profile/key service used by `profileId` and `managedKey`
   * connection requests.
   *
   * @param {object | null} sshProfileService
   */
  setSshProfileService(sshProfileService) {
    if (sshProfileService !== null && typeof sshProfileService !== 'object') {
      throw new TypeError('sshProfileService must be an object or null');
    }
    this.sshProfileService = sshProfileService;
  }

  #isSshSession(session) {
    if (session === null || typeof session !== 'object') return false;
    if (session.transport === 'ssh') return true;
    if (typeof session.getInfo !== 'function') return false;
    return session.getInfo()?.transport === 'ssh';
  }

  #isSshTerminalSession(session) {
    if (session === null || typeof session !== 'object') return false;
    if (session.terminal === true) return true;
    if (typeof session.getInfo !== 'function') return false;
    return session.getInfo()?.terminal === true;
  }

  #isProfileSshRequest(options) {
    return (typeof options.profileId === 'string' && options.profileId.trim() !== '')
      || options.managedKey === true;
  }

  /** The most recently opened SERIAL session, or null when none is open. */
  getActiveSession() {
    let active = null;
    for (const session of this.#sessions.values()) {
      if (!this.#isSshSession(session)) active = session;
    }
    return active;
  }

  /** The most recently opened SSH line-log session, or null when none is open. */
  getActiveSshSession() {
    let active = null;
    for (const session of this.#sessions.values()) {
      if (this.#isSshSession(session) && !this.#isSshTerminalSession(session)) active = session;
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
      const meta = this.#sessionMeta.get(info.id) ?? {};
      if (this.#isSshSession(session)) {
        sessions.push({
          id: info.id,
          ...meta,
          transport: 'ssh',
          host: info.host,
          user: info.user,
          port: info.port,
          ...typeof info.name === 'string' && info.name !== '' ? { name: info.name } : {},
          label: info.label ?? `${info.user}@${info.host}`,
          state: state ?? info.state ?? null,
          ...info.terminal === true ? { terminal: true } : {},
          ...info.terminal === true && Number.isInteger(info.cols) ? { cols: info.cols } : {},
          ...info.terminal === true && Number.isInteger(info.rows) ? { rows: info.rows } : {},
          ...info.terminal === true && typeof info.altScreen === 'boolean' ? { altScreen: info.altScreen } : {},
          ...info.terminal === true && typeof info.title === 'string' ? { title: info.title } : {},
          ...info.terminal === true && info.cursor !== null && typeof info.cursor === 'object'
            && Number.isInteger(info.cursor.x) && Number.isInteger(info.cursor.y)
            ? { cursor: { x: info.cursor.x, y: info.cursor.y } }
            : {},
          ...info.terminal === true && info.input !== null && typeof info.input === 'object'
            ? { input: info.input }
            : {},
          ...info.terminal === true && (info.inputOwner === 'human' || info.inputOwner === 'agent')
            ? { inputOwner: info.inputOwner }
            : {},
          ...info.terminal === true && Number.isInteger(info.inputWaiting)
            ? { inputWaiting: info.inputWaiting }
            : {},
          // Bounded-buffer evidence is part of the public session description:
          // replay limits, cumulative replay drops and slow-client drops.
          ...info.terminal === true && info.stats !== null && typeof info.stats === 'object'
            ? { stats: { ...info.stats } }
            : {},
          ...info.error !== undefined ? { error: info.error } : {},
          ...typeof info.identityFile === 'string' && info.identityFile.length > 0
            ? { identityFile: info.identityFile }
            : {},
          ...typeof info.profileId === 'string' && info.profileId.length > 0
            ? { profileId: info.profileId }
            : {},
        });
        continue;
      }
      const kind = info.kind ?? session?.kind ?? 'unknown';
      sessions.push({
        id: info.id,
        ...meta,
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
    return session !== undefined && this.#isSshSession(session) && !this.#isSshTerminalSession(session)
      ? session
      : null;
  }

  /**
   * @param {string} sessionId
   * @returns {SshTerminalSession | null}
   */
  getSshTerminalSession(sessionId) {
    const session = this.#sessions.get(sessionId);
    return session !== undefined && this.#isSshTerminalSession(session) ? session : null;
  }

  /** The most recently opened SSH terminal session, or null when none is open. */
  getActiveSshTerminalSession() {
    let active = null;
    for (const session of this.#sessions.values()) {
      if (this.#isSshTerminalSession(session)) active = session;
    }
    return active;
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
    origin,
    dshSessionId,
    projectKey,
    createdAt,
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
    // Resolve the device identity from the port catalog at creation time so the
    // session knows whether it is a native USB CDC, a bridge, etc. Callers such
    // as the CLI may not pass kind; discovery already knows it.
    let resolvedKind = kind;
    let resolvedChip;
    let resolvedVendorId;
    let resolvedProductId;
    if (hasPath && this.catalog !== null) {
      try {
        const ports = await this.catalog.list();
        const match = Array.isArray(ports)
          ? ports.find((port) => port !== null && typeof port === 'object'
            && typeof port.path === 'string'
            && port.path.trim().toUpperCase() === path.trim().toUpperCase())
          : null;
        if (match !== null && match !== undefined) {
          if ((resolvedKind === undefined || resolvedKind === 'unknown')
            && typeof match.kind === 'string' && match.kind !== '') resolvedKind = match.kind;
          if (typeof match.chip === 'string' && match.chip !== '') resolvedChip = match.chip;
          if (typeof match.vendorId === 'string' && match.vendorId !== '') resolvedVendorId = match.vendorId;
          if (typeof match.productId === 'string' && match.productId !== '') resolvedProductId = match.productId;
        }
      } catch {
        // Catalog failure must not block opening a port; identity stays unknown.
      }
    }
    const sessionOptions = {
      id: sessionId,
      path: hasPath ? path : '',
      baudRate,
      kind: resolvedKind,
      ...resolvedChip === undefined ? {} : { chip: resolvedChip },
      ...resolvedVendorId === undefined ? {} : { vendorId: resolvedVendorId },
      ...resolvedProductId === undefined ? {} : { productId: resolvedProductId },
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
        // ESP32 USB Serial/JTAG has no serial number, so Windows assigns a new
        // PnP instance id on every power cycle. Fall back to VID/PID so the
        // same physical device is found on its new COM path.
        if (matches.length === 0 && resolvedVendorId !== undefined && resolvedProductId !== undefined) {
          for (const port of ports) {
            if (port === null || typeof port !== 'object') continue;
            if (port.vendorId !== resolvedVendorId || port.productId !== resolvedProductId) continue;
            if (typeof port.path !== 'string' || port.path.length === 0) continue;
            matches.push(port);
          }
        }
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
    this.#sessionMeta.set(sessionId, normalizeSessionMeta({ origin, dshSessionId, projectKey, createdAt }, this.#now));

    try {
      await session.open();
      this.#attachLineTap(sessionId, session);
      this.#startPresenceWatch();
      return session;
    } catch (error) {
      if (this.#sessions.get(sessionId) === session) this.#sessions.delete(sessionId);
      this.#sessionMeta.delete(sessionId);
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
    // Profile/managed-key requests always need the real PTY path: the legacy
    // line-log transport only knows identity files, while managed private keys
    // exist solely in Host memory and are never written as a temp file.
    if (this.#isProfileSshRequest(options)) {
      return this.openSshTerminal(options);
    }
    // Compatibility extension: an explicit terminal request uses the real PTY
    // session, while the default remains the legacy line-log session.
    if (options.terminal === true) {
      return this.openSshTerminal(options);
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
    this.#sessionMeta.set(sessionId, normalizeSessionMeta({
      origin: options.origin,
      dshSessionId: options.dshSessionId,
      projectKey: options.projectKey,
      createdAt: options.createdAt,
    }, this.#now));

    try {
      await session.open();
      return session;
    } catch (error) {
      if (this.#sessions.get(sessionId) === session) this.#sessions.delete(sessionId);
      this.#sessionMeta.delete(sessionId);
      throw error;
    }
  }

  /**
   * Open a real SSH terminal session (raw PTY + xterm.js) without changing the
   * legacy line-log `openSsh` path. Both kinds live in the same session map so
   * session/list, close, and transcript readers keep one id space.
   *
   * @param {{
   *   host: string,
   *   user: string,
   *   port?: number,
   *   identityFile?: string,
   *   password?: string,
   *   connectTimeoutMs?: number,
   *   cols?: number,
   *   rows?: number,
   *   maxLines?: number,
   *   maxBytes?: number,
   *   maxRawBytes?: number,
   *   maxRawChunks?: number,
   *   origin?: 'human' | 'ai',
   *   dshSessionId?: string,
   *   projectKey?: string,
   * }} options
   * @returns {Promise<SshTerminalSession>}
   */
  async openSshTerminal(options = {}) {
    if (options === null || typeof options !== 'object' || Array.isArray(options)) {
      throw new SshTerminalError('ssh/validation-failed', 'ssh terminal open options must be an object');
    }
    for (const name of ['maxLines', 'maxBytes', 'maxRawBytes', 'maxRawChunks']) {
      const value = options[name];
      if (value !== undefined && (!Number.isInteger(value) || value <= 0)) {
        throw new SshTerminalError('ssh/validation-failed', `${name} must be a positive integer`);
      }
    }
    if (this.#isProfileSshRequest(options) && options.profileResolved !== true) {
      if (this.sshProfileService === null) {
        throw new SshTerminalError('ssh/profile-service-unavailable', 'SSH profile service is unavailable');
      }
      if (options.managedKey === true && (typeof options.profileId !== 'string' || options.profileId.trim() === '')) {
        if (typeof options.password !== 'string' || options.password.length === 0) {
          throw new SshTerminalError('ssh/bootstrap-blocked', 'First-connection key installation requires a one-time password', {
            reason: 'password-required',
            blocked: true,
          });
        }
        const bootstrapped = await this.sshProfileService.bootstrapAndOpen({
          ...options,
          origin: options.origin ?? 'human',
        });
        if (bootstrapped.session !== null && typeof bootstrapped.session === 'object') {
          bootstrapped.session.profile = bootstrapped.profile;
        }
        return bootstrapped.session;
      }
      if (typeof options.password === 'string' && options.password.length > 0 && options.reinstall !== true) {
        // A profile connection never accepts a password unless the caller
        // explicitly requested a reinstallation flow.
        throw new SshTerminalError('ssh/validation-failed', 'profile connections do not accept a password');
      }
      if (options.reinstall === true) {
        const repaired = await this.sshProfileService.repair({
          ...options,
          origin: options.origin ?? 'human',
        });
        const session = await this.sshProfileService.openTerminal({
          profileId: options.profileId,
          projectKey: options.projectKey,
          origin: options.origin ?? 'human',
          dshSessionId: options.dshSessionId,
          cols: options.cols,
          rows: options.rows,
          term: options.term,
          connectTimeoutMs: options.connectTimeoutMs,
        });
        session.profile = repaired;
        return session;
      }
      const session = await this.sshProfileService.openTerminal({
        ...options,
        origin: options.origin ?? 'human',
      });
      return session;
    }
    const normalized = normalizeSshOptions(options);
    const sessionId = this.#uniqueSessionIdFor(this.sshIdFactory);
    const sessionOptions = { id: sessionId, ...normalized };
    if (typeof options.name === 'string' && options.name.trim() !== '') {
      sessionOptions.name = options.name.trim();
    } else {
      sessionOptions.name = `${normalized.user}@${normalized.host} · ${sessionId}`;
    }
    for (const name of ['maxLines', 'maxBytes', 'maxRawBytes', 'maxRawChunks']) {
      if (options[name] !== undefined) sessionOptions[name] = options[name];
    }
    if (options.privateKey !== undefined) sessionOptions.privateKey = options.privateKey;
    if (options.hostVerifier !== undefined) sessionOptions.hostVerifier = options.hostVerifier;
    if (typeof options.profileId === 'string' && options.profileId.length > 0) {
      sessionOptions.profileId = options.profileId;
    }
    const session = this.createSshTerminalSession(sessionOptions);
    this.#sessions.set(sessionId, session);
    this.#sessionMeta.set(sessionId, normalizeSessionMeta({
      origin: options.origin,
      dshSessionId: options.dshSessionId,
      projectKey: options.projectKey,
      createdAt: options.createdAt,
    }, this.#now));

    try {
      await session.open();
      return session;
    } catch (error) {
      if (this.#sessions.get(sessionId) === session) this.#sessions.delete(sessionId);
      this.#sessionMeta.delete(sessionId);
      throw error;
    }
  }

  /**
   * Subscribe to the raw terminal output stream of one SSH terminal session.
   *
   * @param {string} sessionId
   * @param {(frame: object) => void} listener
   * @param {{screen?: boolean}} [options] `screen: true` asks for the
   *   serialized screen frame before live output and skips raw replay.
   * @returns {() => void}
   */
  subscribeTerminal(sessionId, listener, options = {}) {
    const session = this.#sessions.get(sessionId);
    if (session === undefined || !this.#isSshTerminalSession(session)
      || typeof session.subscribeOutput !== 'function') {
      throw new SshTerminalError('session/not-found', `No active SSH terminal session ${sessionId}`);
    }
    return session.subscribeOutput(listener, options);
  }

  /**
   * Read bounded-memory/backpressure counters for one SSH terminal session.
   * The values are cumulative for the session lifetime and include replay
   * limits/drops and live output skipped for slow WebSocket consumers.
   *
   * @param {string} sessionId
   * @returns {object}
   */
  getTerminalStats(sessionId) {
    const session = this.#sessions.get(sessionId);
    if (session === undefined || !this.#isSshTerminalSession(session)) {
      throw new SshTerminalError('session/not-found', `No active SSH terminal session ${sessionId}`);
    }
    return typeof session.getStats === 'function' ? session.getStats() : null;
  }

  /**
   * Record live output skipped for one slow terminal WebSocket consumer on the
   * owning session. Other sessions keep independent counters and buffers.
   *
   * @param {string} sessionId
   * @param {number} bytes
   * @returns {boolean}
   */
  noteTerminalOutputDropped(sessionId, bytes) {
    const session = this.#sessions.get(sessionId);
    if (session === undefined || !this.#isSshTerminalSession(session)
      || typeof session.noteOutputDropped !== 'function') {
      return false;
    }
    return session.noteOutputDropped(bytes);
  }

  /**
   * Read a bounded headless-screen snapshot from one SSH terminal session.
   *
   * @param {string} sessionId
   * @param {{maxRows?: number, maxChars?: number}} [options]
   * @returns {Promise<object>}
   */
  async getTerminalSnapshot(sessionId, options = {}) {
    const session = this.#sessions.get(sessionId);
    if (session === undefined || !this.#isSshTerminalSession(session)) {
      throw new SshTerminalError(
        'session/not-found',
        `No active SSH terminal session ${String(sessionId)}; a line-log session has no screen snapshot`,
      );
    }
    if (typeof session.getScreenSnapshot !== 'function') {
      throw new SshTerminalError('ssh/screen-unavailable', `Session ${String(sessionId)} does not expose a terminal screen`);
    }
    return session.getScreenSnapshot(options);
  }

  /**
   * Write raw input bytes to one SSH terminal session. No marker is added.
   * Extra options (for example `source`, `actor`, `keys` or `sensitive`) pass
   * through to `SshTerminalSession.write`; the human RPC path keeps its default
   * `source: 'human'`.
   *
   * @param {string} sessionId
   * @param {string | Buffer | Uint8Array} data
   * @param {{source?: string, actor?: string, kind?: string, transcriptText?: string, keys?: string[], sensitive?: boolean}} [options]
   * @returns {Promise<{bytesWritten: number}>}
   */
  async writeTerminalInput(sessionId, data, options = {}) {
    const session = this.#sessions.get(sessionId);
    if (session === undefined || !this.#isSshTerminalSession(session)) {
      throw new SshTerminalError('session/not-found', `No active SSH terminal session ${sessionId}`);
    }
    // This service method is the human panel's raw input RPC. It can never be
    // an AI write, so the actor is always human even if a caller passes stray
    // options. AI tools call `SshTerminalSession.write` with source:'agent'.
    const extras = options !== null && typeof options === 'object' ? options : {};
    return session.write(data, { ...extras, source: 'human', actor: 'human' });
  }

  /**
   * Resize one SSH terminal session.
   *
   * @param {string} sessionId
   * @param {number} cols
   * @param {number} rows
   * @returns {{cols: number, rows: number, changed: boolean}}
   */
  resizeTerminal(sessionId, cols, rows) {
    const session = this.#sessions.get(sessionId);
    if (session === undefined || !this.#isSshTerminalSession(session)) {
      throw new SshTerminalError('session/not-found', `No active SSH terminal session ${sessionId}`);
    }
    return session.resize(cols, rows);
  }

  /**
   * Build a bounded archive of a terminal session before it is torn down.
   * A record failure must never keep the connection open.
   */
  async #buildSshTerminalArchive(session) {
    const info = typeof session.getInfo === 'function' ? (session.getInfo() ?? {}) : {};
    const meta = this.#sessionMeta.get(info.id) ?? {};
    let snapshot = null;
    let ansi = '';
    try {
      if (typeof session.getScreenSnapshot === 'function') {
        snapshot = await session.getScreenSnapshot({ maxRows: 2000, maxChars: 200000 });
      }
    } catch {
      snapshot = null;
    }
    try {
      if (typeof session.getSerializedScreen === 'function') {
        const serialized = await session.getSerializedScreen({ scrollback: 1000 });
        ansi = typeof serialized === 'string'
          ? serialized
          : (typeof serialized?.snapshot === 'string' ? serialized.snapshot : '');
      }
    } catch {
      ansi = '';
    }
    let transcriptLines = [];
    try {
      if (typeof session.getTranscriptLines === 'function') {
        transcriptLines = session.getTranscriptLines({ limit: 4000 });
      }
    } catch {
      transcriptLines = [];
    }
    let inputEvents = [];
    try {
      if (typeof session.getInputEvents === 'function') {
        inputEvents = session.getInputEvents({ limit: 2000 });
      }
    } catch {
      inputEvents = [];
    }
    const lines = Array.isArray(transcriptLines) && transcriptLines.length > 0
      ? transcriptLines
      : (Array.isArray(snapshot?.lines) ? snapshot.lines : []);
    return {
      sessionId: info.id,
      host: info.host,
      user: info.user,
      port: info.port,
      name: info.name,
      label: info.label,
      profileId: info.profileId,
      identityFile: info.identityFile,
      origin: meta.origin ?? info.origin ?? 'human',
      dshSessionId: meta.dshSessionId,
      projectKey: meta.projectKey,
      createdAt: meta.createdAt,
      closedAt: this.#now(),
      cols: snapshot?.cols ?? info.cols ?? 80,
      rows: snapshot?.rows ?? info.rows ?? 24,
      title: snapshot?.title ?? info.title ?? '',
      ansi,
      lines,
      inputEvents,
    };
  }

  /** Archive the current terminal session without closing it. */
  async archiveSshTerminal(sessionId) {
    const session = this.#sessions.get(sessionId);
    if (session === undefined || !this.#isSshTerminalSession(session)) {
      throw new SshTerminalError('session/not-found', `No active SSH terminal session ${sessionId}`);
    }
    const archive = await this.#buildSshTerminalArchive(session);
    if (this.#sshArchiveStore === null) {
      throw new SshTerminalError('ssh/archive-unavailable', 'SSH terminal archive storage is unavailable');
    }
    await this.#sshArchiveStore.record(archive);
    return archive;
  }

  /** Read one closed terminal session record, or null when unavailable. */
  async getSshTerminalArchive(sessionId) {
    if (this.#sshArchiveStore === null) return null;
    if (typeof sessionId !== 'string' || sessionId.trim() === '') return null;
    return this.#sshArchiveStore.get(sessionId.trim());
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

    let archive = null;
    if (this.#isSshTerminalSession(session)) {
      try {
        archive = await this.#buildSshTerminalArchive(session);
      } catch {
        archive = null;
      }
    }
    this.#cancelPendingApprovals(sessionId, 'cancelled');
    await session.close();
    if (archive !== null && this.#sshArchiveStore !== null) {
      try {
        await this.#sshArchiveStore.record(archive);
      } catch {
        // Archiving is best effort; closing the live session must still succeed.
      }
    }
    if (this.#sessions.get(sessionId) === session) this.#sessions.delete(sessionId);
    this.#sessionMeta.delete(sessionId);
    this.#detachLineTap(sessionId);
    this.#emitSessionEnd(sessionId);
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
    // Writes to one port are serialised: several CLI readers/scripts may target
    // the same session, but only one write reaches the transport at a time.
    const previous = this.#writeQueues.get(sessionId) ?? Promise.resolve();
    const run = previous.then(
      () => session.write(data, { source }),
      () => session.write(data, { source }),
    );
    this.#writeQueues.set(sessionId, run.then(() => undefined, () => undefined));
    return run;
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

  /** Append an AI workflow event to the active session's shared buffer. */
  appendWorkflowEvent(text, kind) {
    const session = this.getActiveSession();
    if (session === null) return;
    session.appendWorkflowEvent(text, kind);
  }

  /**
   * Run `work` inside an exclusive esptool window on the active serial session.
   *
   * The session's transport is released for the duration while its id, log
   * buffer and subscribers stay intact. It is always resumed afterwards unless
   * `work` reported device loss, in which case the session is parked instead:
   * an intermittent one waits for the device to come back, a strict one reports
   * an error. Timeline events for the window itself (`start` / `resume` /
   * `offline`) are emitted here so callers never have to remember the ordering;
   * the caller owns the operation's own `plan`, `success` and `failure` events.
   *
   * @param {string} label action name used in the timeline text
   * @param {(flash: {
   *   output: (text: string) => void,
   *   event: (text: string, kind?: string) => void,
   *   markDeviceLost: (reason?: string) => void,
   * }) => Promise<any>} work
   * @returns {Promise<any>} `work`'s result, rewritten to a `flash/resume-failed`
   *   failure when the work succeeded but the session could not be resumed.
   */
  async withFlashSuspended(label, work) {
    const action = typeof label === 'string' && label.trim() !== '' ? label.trim() : 'flash';
    if (typeof work !== 'function') throw new TypeError('withFlashSuspended needs a function to run');

    const session = this.getActiveSession();
    if (session === null) {
      throw new SerialSessionError('session/not-found', '请先在 Serial Log 面板连接设备');
    }

    const suspended = await session.suspendForFlash();
    this.#appendWorkflow(suspended, `${action} started; serial session suspended for esptool.`, 'start');

    let deviceLostReason = null;
    let resumeError = null;
    let result;
    try {
      result = await work({
        output: (text) => {
          suspended.appendFlashOutput(text);
        },
        event: (text, kind = 'event') => {
          this.#appendWorkflow(suspended, text, kind);
        },
        markDeviceLost: (reason) => {
          deviceLostReason = typeof reason === 'string' && reason !== '' ? reason : '烧录期间设备离线';
        },
      });
    } finally {
      if (deviceLostReason !== null) {
        try {
          await suspended.noteDeviceLost(deviceLostReason);
          this.#appendWorkflow(suspended, deviceLostReason, 'offline');
        } catch (error) {
          this.#appendWorkflow(
            suspended,
            `Serial session device-loss handling failed: ${error instanceof Error ? error.message : String(error)}`,
            'failure',
          );
        }
      } else {
        try {
          await suspended.resumeAfterFlash();
          this.#appendWorkflow(suspended, `Serial session resumed after ${action}.`, 'resume');
        } catch (error) {
          resumeError = error instanceof Error ? error.message : String(error);
          this.#appendWorkflow(suspended, `Serial session resume failed: ${resumeError}`, 'failure');
        }
      }
    }

    if (resumeError !== null && result !== null && typeof result === 'object' && result.ok === true) {
      return { ok: false, error: { code: 'flash/resume-failed', message: resumeError } };
    }
    return result;
  }

  /**
   * Subscribe to every line emitted by any serial session.
   *
   * @param {(event: { sessionId: string, line: object }) => void} listener
   * @returns {() => void}
   */
  onLine(listener) {
    if (typeof listener !== 'function') throw new TypeError('onLine requires a function');
    this.#lineListeners.add(listener);
    return () => {
      this.#lineListeners.delete(listener);
    };
  }

  /**
   * Subscribe to session-end events (explicit close or plugin dispose).
   *
   * @param {(event: { sessionId: string }) => void} listener
   * @returns {() => void}
   */
  onSessionEnd(listener) {
    if (typeof listener !== 'function') throw new TypeError('onSessionEnd requires a function');
    this.#sessionEndListeners.add(listener);
    return () => {
      this.#sessionEndListeners.delete(listener);
    };
  }

  #emitLine(sessionId, line) {
    if (this.#lineListeners.size === 0) return;
    for (const listener of [...this.#lineListeners]) {
      try {
        listener({ sessionId, line });
      } catch {
        // A watch listener must never break the serial pipeline.
      }
    }
  }

  #emitSessionEnd(sessionId) {
    if (this.#sessionEndListeners.size === 0) return;
    for (const listener of [...this.#sessionEndListeners]) {
      try {
        listener({ sessionId });
      } catch {
        // Session-end listeners are best effort.
      }
    }
  }

  #attachLineTap(sessionId, session) {
    if (typeof session.subscribe !== 'function') return;
    const off = session.subscribe((frame) => {
      if (frame === null || typeof frame !== 'object') return;
      if (frame.type !== 'data') return;
      const lines = Array.isArray(frame.lines) ? frame.lines : [];
      for (const line of lines) this.#emitLine(sessionId, line);
    });
    if (typeof off === 'function') this.#lineTaps.set(sessionId, off);
  }

  #detachLineTap(sessionId) {
    const off = this.#lineTaps.get(sessionId);
    if (off === undefined) return;
    this.#lineTaps.delete(sessionId);
    try {
      off();
    } catch {
      // Detaching a gone subscriber is harmless.
    }
  }

  /**
   * Some USB CDC devices (notably ESP32 USB Serial/JTAG) disappear without
   * emitting a port `close` event. Poll the catalog so an intermittent session
   * still enters waiting-device and can reconnect when the device returns.
   */
  #startPresenceWatch() {
    if (this.#presenceTimer !== null || this.catalog === null || typeof setInterval !== 'function') return;
    const timer = setInterval(() => { void this.#checkPresence(); }, 500);
    timer.unref?.();
    this.#presenceTimer = timer;
  }

  async #checkPresence() {
    if (this.catalog === null) return;
    let ports;
    try {
      ports = await this.catalog.list();
    } catch {
      return;
    }
    if (!Array.isArray(ports)) return;
    const paths = new Set(ports
      .filter(port => port !== null && typeof port === 'object' && typeof port.path === 'string')
      .map(port => port.path.toUpperCase()));
    const stableIds = new Set(ports
      .filter(port => port !== null && typeof port === 'object' && typeof port.stableId === 'string')
      .map(port => port.stableId));
    for (const session of [...this.#sessions.values()]) {
      if (this.#isSshSession(session) || typeof session.noteDeviceLost !== 'function') continue;
      const info = typeof session.getInfo === 'function' ? session.getInfo() : null;
      if (info === null || (info.state !== 'connected' && info.state !== 'connecting')) continue;
      // The open handle belongs to one COM path; if that path is gone the
      // transport is dead even when the same device re-enumerated elsewhere.
      const present = paths.has(String(info.path ?? '').toUpperCase());
      if (present) continue;
      try {
        await session.noteDeviceLost('设备已断开');
      } catch {
        // Presence checking must never break the serial pipeline.
      }
    }
  }

  /** Close every open session during plugin unload. */
  async dispose() {
    if (this.#presenceTimer !== null) {
      clearInterval(this.#presenceTimer);
      this.#presenceTimer = null;
    }
    for (const pending of [...this.#pendingApprovals.values()]) {
      pending.finish('cancelled');
    }
    this.#pendingApprovals.clear();
    const sessions = [...this.#sessions.values()];
    this.#sessions.clear();
    this.#sessionMeta.clear();
    for (const session of sessions) {
      const sessionId = typeof session.getInfo === 'function' ? session.getInfo()?.id : null;
      if (typeof sessionId === 'string') {
        this.#detachLineTap(sessionId);
        this.#emitSessionEnd(sessionId);
      }
      try {
        if (typeof session.dispose === 'function') await session.dispose();
        else await session.close();
      } catch {
        // Disposal should not reject plugin teardown.
      }
    }
  }
}

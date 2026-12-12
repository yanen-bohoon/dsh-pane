import { SerialSession, SerialSessionError } from './serial-session.js';
import { resolveProjectKey } from './project-scope.js';
import { ChildProcessSerialTransport } from './serial-transport.js';
import { SessionRegistry, SESSION_KINDS } from './session-registry.js';
import { normalizeSshOptions } from './ssh-options.js';
import { SshTerminalSession, SshTerminalError } from './ssh-terminal-session.js';
import { Ssh2PtyTransport } from './ssh-pty.js';

/**
 * Owns every open serial or SSH session for the Host plugin. Sessions are kept
 * in open order. `getActiveSession()` deliberately returns the most recently
 * opened SERIAL session so every existing serial tool and flash workflow keeps
 * its meaning; SSH sessions are addressed by id or through
 * `getActiveSshTerminalSession()`.
 */
import { originForChannel, resolveSessionOrigin } from './session-origin.js';

function normalizeSessionMeta({ channel, origin, dshSessionId, projectKey, createdAt } = {}, now = Date.now()) {
  const meta = {};
  if (channel === 'panel' || channel === 'cli' || channel === 'tool') {
    meta.origin = originForChannel(channel);
  } else if (origin === 'ai' || origin === 'human') {
    meta.origin = origin;
  }
  if (typeof dshSessionId === 'string' && dshSessionId.trim() !== '') meta.dshSessionId = dshSessionId.trim();
  if (typeof projectKey === 'string' && projectKey.trim() !== '') meta.projectKey = projectKey.trim();
  if (Number.isFinite(createdAt)) meta.createdAt = createdAt;
  return meta;
}

export class SerialLogService {
  #registry = new SessionRegistry();
  /**
   * Turns a caller session id into the project it belongs to. Injected so the
   * record carries a key whichever transport created it: the RPC funnel, the
   * CLI bridge and the agent tools all end up here.
   */
  #callerScope = null;
  #commandGuard = null;
  #activeSshByProject = new Map();
  #nextId = 0;
  #nextSshId = 0;
  #writeQueues = new Map();
  #now;
  #sshArchiveStore = null;
  #lineListeners = new Set();
  #sessionEndListeners = new Set();
  #lineTaps = new Map();
  #presenceTimer = null;
  // 落盘归档：行在装配出来的那一刻就进它的写队列，和界面订阅无关。
  #logArchive = null;

  constructor({
    createSession,
    sessionFactory,
    createSshTerminalSession,
    sshTerminalSessionFactory,
    idFactory,
    sshIdFactory,
    transportFactory,
    catalog,
    now,
    sshArchiveStore,
  } = {}) {
    if (createSession !== undefined && typeof createSession !== 'function') {
      throw new TypeError('createSession must be a function');
    }
    if (sessionFactory !== undefined && typeof sessionFactory !== 'function') {
      throw new TypeError('sessionFactory must be a function');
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
    this.createSshTerminalSession = createSshTerminalSession
      ?? sshTerminalSessionFactory
      ?? ((options) => new SshTerminalSession({
        ...options,
        transportFactory: options.transportFactory
          ?? ((transportOptions) => new Ssh2PtyTransport(transportOptions)),
      }));
    this.idFactory = idFactory ?? (() => `serial-log-${++this.#nextId}`);
    this.sshIdFactory = sshIdFactory ?? (() => `ssh-${++this.#nextSshId}`);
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
  setCallerScopeResolver(resolve) {
    this.#callerScope = typeof resolve === 'function' ? resolve : null;
  }

  /** Attach the agent-command guard used by every new SSH terminal session. */
  setCommandGuard(guard) {
    this.#commandGuard = guard !== null && typeof guard === 'object' && typeof guard.inspect === 'function'
      ? guard
      : null;
  }

  /**
   * 挂上日志归档。归档模块管文件格式与保留期，服务只管「会话开/关时叫它」。
   *
   * @param {object | null} archive
   */
  setLogArchive(archive) {
    if (archive !== null && archive !== undefined && (typeof archive !== 'object'
      || typeof archive.openSession !== 'function'
      || typeof archive.closeSession !== 'function')) {
      throw new TypeError('logArchive must provide openSession() and closeSession()');
    }
    this.#logArchive = archive ?? null;
  }

  /** 落盘归档（未挂时是 null）；RPC 的 prune/read 直接用它。 */
  get logArchive() {
    return this.#logArchive;
  }

  /** 当前打开着写入器的会话 id：清理时绝不删。 */
  listOpenSessionIds() {
    return this.#registry.entries().map((entry) => entry.id);
  }

  /**
   * 给一条会话挂写入器。
   *
   * **在 `session.open()` 之前挂**：端口一打开设备就会吐 boot log，那时候写队列
   * 必须已经在（否则「最想留住的几十行」落在窗口外，而且还静默）。写入器只知道
   * 打开前的端口参数，open 成功后再用它解析出的真实路径补一次 meta。
   *
   * 打不开日志文件同样是「落盘失败」，必须如实上报；但会话本身照常可用——这条
   * 选择与理由写在 `SerialSession.notePersistFailure` 和自测记录里。
   */
  async #attachLogPersister(sessionId, session, { path, baudRate }) {
    if (this.#logArchive === null || typeof session.setLinePersister !== 'function') return null;
    const meta = this.#registry.get(sessionId)?.meta ?? {};
    const persistToken = 'log-persist';
    let writer;
    try {
      writer = await this.#logArchive.openSession({
        sessionId,
        projectKey: resolveProjectKey(meta.projectKey),
        kind: 'serial',
        path: typeof path === 'string' ? path : '',
        baudRate,
        createdAt: Number.isFinite(meta.createdAt) ? meta.createdAt : this.#now(),
        // 队列满时按住串口读（复用既有源头回压），一行不丢；排空后放开。
        onBackpressure: (stalled) => {
          if (stalled === true) session.holdReading?.(persistToken);
          else session.releaseReading?.(persistToken);
        },
        onFailure: (failure) => {
          session.notePersistFailure?.(failure, failure?.lostLines ?? 0);
        },
      });
    } catch (error) {
      session.notePersistFailure?.({
        code: 'logs/open-failed',
        message: error instanceof Error ? error.message : String(error),
      }, 0);
      return null;
    }
    session.setLinePersister({
      appendLines: (lines) => writer.appendLines(lines),
      stats: () => writer.stats(),
    });
    return writer;
  }

  /** The project to record for a session, or undefined when it cannot be known. */
  #projectKeyOf(projectKey, dshSessionId) {
    if (typeof projectKey === 'string' && projectKey.trim() !== '') return projectKey.trim();
    if (this.#callerScope === null) return projectKey;
    const derived = this.#callerScope(dshSessionId);
    return typeof derived === 'string' && derived !== '' ? derived : projectKey;
  }

  setSshProfileService(sshProfileService) {
    if (sshProfileService !== null && typeof sshProfileService !== 'object') {
      throw new TypeError('sshProfileService must be an object or null');
    }
    this.sshProfileService = sshProfileService;
  }

  #isProfileSshRequest(options) {
    return (typeof options.profileId === 'string' && options.profileId.trim() !== '')
      || options.managedKey === true;
  }

  /** The most recently opened SERIAL session, or null when none is open. */
  getActiveSession() {
    return this.#registry.active(SESSION_KINDS.SERIAL)?.session ?? null;
  }

  /**
   * Describe every open session in open order. Serial entries keep their
   * existing framing fields; SSH entries are tagged with `transport: 'ssh'`.
   *
   * @returns {Array<object>}
   */
  listSessions({ projectKey, scope } = {}) {
    const sessions = [];
    for (const { kind: sessionKind, session, meta } of this.#registry.entries({ scope: scope ?? projectKey })) {
      const info = typeof session?.getInfo === 'function' ? session.getInfo() : {};
      const state = typeof session?.getState === 'function' ? session.getState() : null;
      if (sessionKind === SESSION_KINDS.SSH_TERMINAL) {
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
   * @returns {SerialSession | SshTerminalSession | null}
   */
  getSession(sessionId, { projectKey, scope } = {}) {
    return this.#registry.session(sessionId, { scope: scope ?? projectKey });
  }

  /**
   * @param {string} sessionId
   * @returns {SshTerminalSession | null}
   */
  getSshTerminalSession(sessionId, { projectKey, scope } = {}) {
    return this.#registry.sessionOfKind(sessionId, SESSION_KINDS.SSH_TERMINAL, { scope: scope ?? projectKey });
  }

  /** The most recently opened SSH terminal session, or null when none is open. */
  getActiveSshTerminalSession({ projectKey, scope } = {}) {
    const key = typeof projectKey === 'string' ? projectKey : '';
    const preferred = this.#activeSshByProject.get(key);
    if (preferred !== undefined) {
      const session = this.#registry.sessionOfKind(preferred, SESSION_KINDS.SSH_TERMINAL, { scope: scope ?? projectKey });
      if (session !== null) return session;
      this.#activeSshByProject.delete(key);
    }
    return this.#registry.active(SESSION_KINDS.SSH_TERMINAL, { scope: scope ?? projectKey })?.session ?? null;
  }

  /**
   * Remember which SSH terminal the panel is currently showing, so an Agent
   * that omits `sessionId` attaches to the session the human is looking at
   * rather than whichever one happened to open last.
   *
   * @param {string} sessionId
   * @param {{ projectKey?: string }} [options]
   * @returns {boolean}
   */
  setActiveSshTerminal(sessionId, { projectKey } = {}) {
    if (typeof sessionId !== 'string' || sessionId === '') return false;
    const session = this.#registry.sessionOfKind(sessionId, SESSION_KINDS.SSH_TERMINAL, { scope: projectKey });
    if (session === null) return false;
    this.#activeSshByProject.set(typeof projectKey === 'string' ? projectKey : '', sessionId);
    return true;
  }

  #uniqueSessionIdFor(factory) {
    return this.#registry.uniqueId(factory);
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
    channel,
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
      for (const { session: existing } of this.#registry.byKind(SESSION_KINDS.SERIAL)) {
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
        // Never guess by VID/PID: several ESP32 boards share 303A:1001, so a
        // missing COM19 must stay waiting rather than hijack COM18's device.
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
    this.#registry.add({
      id: sessionId,
      kind: SESSION_KINDS.SERIAL,
      session,
      meta: normalizeSessionMeta({
        channel,
        origin,
        dshSessionId,
        projectKey: this.#projectKeyOf(projectKey, dshSessionId),
        createdAt,
      }, this.#now),
    });

    try {
      // 先挂落盘，再开端口：打开瞬间的 boot log 也必须进文件。
      const writer = await this.#attachLogPersister(sessionId, session, {
        path: sessionOptions.path,
        baudRate,
      });
      await session.open();
      this.#attachLineTap(sessionId, session);
      this.#startPresenceWatch();
      const info = typeof session.getInfo === 'function' ? session.getInfo() : {};
      // intermittent 会话在 open 里才解析出真实端口；补一次 meta，不拖慢落盘。
      if (writer !== null && typeof writer.updateMeta === 'function') {
        await writer.updateMeta({ path: info.path ?? sessionOptions.path, baudRate: info.baudRate ?? baudRate });
      }
      return session;
    } catch (error) {
      this.#registry.remove(sessionId);
      // 打开失败：写入器要收尾，否则它会留在活动表里、永远挡着清理。
      await this.#closeLogPersister(sessionId);
      throw error;
    }
  }

  /**
   * Find a serial session by id, stable id, or fall back to the active one.
   * Used by `serial_session wait-online` to prefer an existing session.
   */
  findSerialSession({ sessionId, stableId } = {}) {
    if (typeof sessionId === 'string' && sessionId.length > 0) {
      return this.#registry.sessionOfKind(sessionId, SESSION_KINDS.SERIAL);
    }
    if (typeof stableId === 'string' && stableId.length > 0) {
      for (const { session } of this.#registry.byKind(SESSION_KINDS.SERIAL)) {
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
   * Open a real SSH terminal session (raw PTY + xterm.js). Sessions live in the
   * same map as serial sessions so session/list, close, and transcript readers
   * keep one id space.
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
          origin: resolveSessionOrigin(options),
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
          origin: resolveSessionOrigin(options),
        });
        const session = await this.sshProfileService.openTerminal({
          profileId: options.profileId,
          projectKey: this.#projectKeyOf(options.projectKey, options.dshSessionId),
          origin: resolveSessionOrigin(options),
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
        origin: resolveSessionOrigin(options),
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
    if (this.#commandGuard !== null) sessionOptions.commandGuard = this.#commandGuard;
    const session = this.createSshTerminalSession(sessionOptions);
    this.#registry.add({
      id: sessionId,
      kind: SESSION_KINDS.SSH_TERMINAL,
      session,
      meta: normalizeSessionMeta({
        channel: options.channel,
        origin: options.origin,
        dshSessionId: options.dshSessionId,
        projectKey: this.#projectKeyOf(options.projectKey, options.dshSessionId),
        createdAt: options.createdAt,
      }, this.#now),
    });

    try {
      await session.open();
      return session;
    } catch (error) {
      this.#registry.remove(sessionId);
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
    // A stream is a read: the same scope that hides a session from the list must
    // keep its output from being streamed to a caller who guessed the id.
    const session = this.#registry.sessionOfKind(sessionId, SESSION_KINDS.SSH_TERMINAL, { scope: options.scope ?? options.projectKey });
    if (session === null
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
    const session = this.#registry.sessionOfKind(sessionId, SESSION_KINDS.SSH_TERMINAL);
    if (session === null) {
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
    const session = this.#registry.sessionOfKind(sessionId, SESSION_KINDS.SSH_TERMINAL);
    if (session === null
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
    const session = this.#registry.sessionOfKind(sessionId, SESSION_KINDS.SSH_TERMINAL);
    if (session === null) {
      throw new SshTerminalError(
        'session/not-found',
        `No active SSH terminal session ${String(sessionId)}; a line-log session has no screen snapshot`,
      );
    }
    if (typeof session.getScreenSnapshot !== 'function') {
      // Unreachable for a real SshTerminalSession, which always has a screen.
      // Kept because test doubles use it to stand in for a session without one;
      // removing it would mean rewriting those tests to fake a whole PTY.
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
    const session = this.#registry.sessionOfKind(sessionId, SESSION_KINDS.SSH_TERMINAL);
    if (session === null) {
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
    const session = this.#registry.sessionOfKind(sessionId, SESSION_KINDS.SSH_TERMINAL);
    if (session === null) {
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
    const meta = this.#registry.get(info.id)?.meta ?? {};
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
    const session = this.#registry.sessionOfKind(sessionId, SESSION_KINDS.SSH_TERMINAL);
    if (session === null) {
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
    const entry = this.#registry.get(sessionId);
    if (entry === null) return false;
    const { kind, session } = entry;

    let archive = null;
    if (kind === SESSION_KINDS.SSH_TERMINAL) {
      try {
        archive = await this.#buildSshTerminalArchive(session);
      } catch {
        archive = null;
      }
    }
    await session.close();
    // 关闭顺序是硬要求：先让会话把尾巴行刷进写队列（session.close 里的 #flush），
    // 再排空队列 + fsync + 关文件，最后才记 closedAt。
    await this.#closeLogPersister(sessionId);
    if (archive !== null && this.#sshArchiveStore !== null) {
      try {
        await this.#sshArchiveStore.record(archive);
      } catch {
        // Archiving is best effort; closing the live session must still succeed.
      }
    }
    this.#registry.remove(sessionId);
    for (const [key, activeId] of this.#activeSshByProject) {
      if (activeId === sessionId) this.#activeSshByProject.delete(key);
    }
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
  subscribe(sessionId, listener, { projectKey, scope } = {}) {
    // A stream is a session's data, so it is scoped like every other read:
    // omitting the key means the default project, never every project.
    const resolved = scope ?? resolveProjectKey(projectKey);
    const session = this.#registry.session(sessionId, { scope: resolved });
    if (session === null) {
      throw new SerialSessionError('session/not-found', `No active session ${sessionId}`);
    }
    return session.subscribe(listener);
  }

  /**
   * 源头回压：一条流连接的消费者收不动时，按住它订阅的那个会话的串口读取。
   *
   * `consumerToken` 区分消费者，所以慢消费者只影响自己的会话：另一个会话的
   * 按名是另一套，照常读。会话已经关掉时返回 false——没有可暂停的读取，
   * 也不是错误：客户端断开和会话关闭本来就并行发生。
   *
   * @param {string} sessionId
   * @param {string} consumerToken
   * @param {boolean} stalled
   * @returns {boolean} 这一次调用是否真的改变了读取状态
   */
  setConsumerBackpressure(sessionId, consumerToken, stalled, { projectKey, scope } = {}) {
    const resolved = scope ?? resolveProjectKey(projectKey);
    const session = this.#registry.session(sessionId, { scope: resolved });
    if (session === null) return false;
    if (stalled === true) return session.holdReading?.(consumerToken) === true;
    return session.releaseReading?.(consumerToken) === true;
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
    const session = this.#registry.session(sessionId);
    if (session === null) {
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

  #appendWorkflow(session, text, kind) {
    try {
      session.appendWorkflowEvent?.(text, kind);
    } catch {
      // Workflow visibility must never break the operation that reported it.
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
    for (const { session } of this.#registry.byKind(SESSION_KINDS.SERIAL)) {
      if (typeof session.noteDeviceLost !== 'function') continue;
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
    const entries = this.#registry.entries();
    this.#registry.clear();
    for (const { id: sessionId, session } of entries) {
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
      if (typeof sessionId === 'string') await this.#closeLogPersister(sessionId);
    }
    // 兜底：还有没被会话关掉的写入器（例如打开失败中途）一起退役。
    this.#logArchive?.dispose?.();
  }

  /**
   * 会话收尾时关写入器：等队列写完 → fsync → 关句柄 → 记 closedAt。
   *
   * 这里吞掉异常是刻意的：会话已经真的断了，把「写日志收尾失败」变成一个失败的
   * 断开会让用户以为端口还占着。失败原因在写入器里已经按 `persist-failed` 上报过。
   */
  async #closeLogPersister(sessionId) {
    if (this.#logArchive === null) return null;
    try {
      return await this.#logArchive.closeSession(sessionId);
    } catch {
      return null;
    }
  }
}

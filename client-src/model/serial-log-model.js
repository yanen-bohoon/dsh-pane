import { normalizeLevel, parseEspLogLine, ESP_LEVELS } from '../../host/esp-log.js';
import { textValue } from '../lib/values.js';
import { normalizeError, errorFromResult, errorFromThrow, normalizePorts } from '../lib/errors.js';
import { errorMessage, defaultSshDraftStorage } from '../lib/settings-helpers.js';
import { DEFAULT_BAUD_RATE, EMPTY_LINES, HISTORY_LINES_PER_SESSION, SETTINGS_DEFAULTS, SETTINGS_KEYS } from '../lib/settings-constants.js';
import { EMPTY_SERIAL_SNAPSHOT } from '../lib/snapshots.js';
import {
  COPY_TTL_MS, DEFAULT_PRESENCE_POLICY, DEFAULT_RECONNECT_DELAYS_MS, DRAFT_CARD_PREFIX, LINE_ENDINGS,
  NEW_SESSION_CARD_ID, RESTORED_BANNER_TTL_MS, SEND_MODES, SSH_AUTH_MODES, SSH_DEFAULT_PORT, SSH_DRAFT_CARD_ID,
  SSH_DRAFT_STORAGE_KEY, SSH_LOGIN_DRAFT, SSH_PORT_MAX, SSH_PORT_MIN, SSH_TERMINAL_DEFAULT_COLS,
  SSH_TERMINAL_DEFAULT_ROWS, SSH_TERMINAL_STREAM_PATH,
} from '../lib/model-constants.js';
import {
  capLines, filterLogLines, formatHostTime, hostTimeDate, isAsciiText, normalizeApproval, normalizeLine,
  normalizeLines, normalizeSshTerminalMode, plainText, terminalRouteUnavailable,
} from '../lib/model-helpers.js';
import {
  normalizeSessionState, normalizePresencePolicy, presenceTimestamp, presenceAttempt, isPresenceState,
  isWriteBlockedState, normalizeTerminalInputState, normalizeSshProfile, normalizeSessionInfo, sessionInfoOf,
  draftSendState, sessionFilterCount, approvalCountdown,
} from '../lib/model-normalizers.js';

export class SerialLogModel {
  #portModel;
  #openSession;
  #closeSession;
  #writeSession = null;
  #sshOpen = null;
  #sshTerminalOpen = null;
  #terminalInput = null;
  #terminalResize = null;
  #openWebSocket;
  #listSessions = null;
  #getCurrentSession = null;
  #resolveApprovalRpc = null;
  #settingsStore;
  #settings = SETTINGS_DEFAULTS;
  #settingsDraft = SETTINGS_DEFAULTS;
  #settingsStatus = Object.freeze({ type: 'idle', message: '' });
  #settingsError = '';
  #settingsLoadErrors = EMPTY_LINES;
  #disposed = false;
  #listeners = new Set();
  #snapshot = EMPTY_SERIAL_SNAPSHOT;
  #portUnsubscribe = null;
  #listRequest = null;
  #listController = null;
  #sessions = new Map();
  #drafts = new Map();
  #draftStates = new Map();
  #opening = new Map();
  #closing = new Map();
  #openControllers = new Map();
  #closeControllers = new Map();
  #tabs = [];
  #closedTabIds = new Set();
  #activeSessionId = null;
  #activeCardId = null;
  #expandedCardId = null;
  #expandedTouched = false;
  #layout = 'single';
  #splitSessionId = null;
  #sendMode = 'composer';
  #railCollapsed = false;
  #settingsOpen = false;
  #filterSessionId = null;
  #sessionListAvailable = null;
  #sshFormOpen = false;
  #sshForm = SSH_LOGIN_DRAFT;
  #sshStatus = 'idle';
  #sshError = null;
  #sshAvailable = null;
  #sshController = null;
  #sshProfiles = [];
  #sshProfilesStatus = 'idle';
  #sshProfilesError = null;
  #sshProfilesRequest = null;
  #sshHostKeyChanges = [];
  #sshHostKeyNotice = null;
  #sshProfilesList = null;
  #sshProfileRepair = null;
  #sshProfileRotate = null;
  #sshProfileUpdate = null;
  #sshProfileDelete = null;
  #draftStorage = null;
  #dshSessionId = null;
  #projectKey = null;
  #historyStore = null;
  #history = [];
  #historyOpen = false;
  #historyBrowser = { open: false, selectedKey: null, archive: null, loading: false, error: null, archiveKey: null };
  #overflowTabIds = [];
  #sshScopeOverride = null;
  #archiveView = null;
  #terminalArchive = null;
  #terminalArchiveNow = null;
  #newSessionOpen = false;
  #newSessionStep = 'choose';
  #newSessionDraft = null;
  #lineSeq = 1_000_000;
  #pollTimer = null;
  #presenceTimer = null;
  #now;

  constructor(options = {}) {
    const portModel = options.portModel;
    if (!portModel
      || typeof portModel.getSnapshot !== 'function'
      || typeof portModel.subscribe !== 'function') {
      throw new TypeError('SerialLogModel needs a port model');
    }
    if (typeof options.openSession !== 'function'
      || typeof options.closeSession !== 'function'
      || typeof options.openWebSocket !== 'function') {
      throw new TypeError('SerialLogModel needs session and stream callbacks');
    }
    this.#portModel = portModel;
    this.#openSession = options.openSession;
    this.#closeSession = options.closeSession;
    this.#openWebSocket = options.openWebSocket;
    this.#writeSession = typeof options.writeSession === 'function' ? options.writeSession : null;
    this.#sshOpen = typeof options.sshOpen === 'function'
      ? options.sshOpen
      : (typeof options.openSsh === 'function' ? options.openSsh : null);
    this.#sshTerminalOpen = typeof options.sshTerminalOpen === 'function'
      ? options.sshTerminalOpen
      : (typeof options.openSshTerminal === 'function' ? options.openSshTerminal : null);
    this.#terminalInput = typeof options.terminalInput === 'function' ? options.terminalInput : null;
    this.#terminalResize = typeof options.terminalResize === 'function' ? options.terminalResize : null;
    this.#terminalArchive = typeof options.terminalArchive === 'function' ? options.terminalArchive : null;
    this.#terminalArchiveNow = typeof options.terminalArchiveNow === 'function' ? options.terminalArchiveNow : null;
    this.#sshProfilesList = typeof options.sshProfilesList === 'function' ? options.sshProfilesList : null;
    this.#sshProfileRepair = typeof options.sshProfileRepair === 'function' ? options.sshProfileRepair : null;
    this.#sshProfileRotate = typeof options.sshProfileRotate === 'function' ? options.sshProfileRotate : null;
    this.#sshProfileUpdate = typeof options.sshProfileUpdate === 'function' ? options.sshProfileUpdate : null;
    this.#sshProfileDelete = typeof options.sshProfileDelete === 'function' ? options.sshProfileDelete : null;
    this.#listSessions = typeof options.listSessions === 'function' ? options.listSessions : null;
    this.#getCurrentSession = typeof options.getCurrentSession === 'function' ? options.getCurrentSession : null;
    this.#resolveApprovalRpc = typeof options.resolveApproval === 'function' ? options.resolveApproval : null;
    this.#now = typeof options.now === 'function' ? options.now : Date.now;
    this.#settingsStore = options.settingsStore ?? new SerialLogSettingsStore(null);
    if (!this.#settingsStore || typeof this.#settingsStore.get !== 'function') {
      throw new TypeError('SerialLogModel needs a settings store');
    }
    this.#dshSessionId = typeof options.dshSessionId === 'string' && options.dshSessionId.trim() !== ''
      ? options.dshSessionId.trim()
      : null;
    this.#projectKey = typeof options.projectKey === 'string' && options.projectKey.trim() !== ''
      ? options.projectKey.trim()
      : null;
    this.#historyStore = options.historyStore ?? new SerialLogHistoryStore(null);
    this.#history = typeof this.#historyStore.list === 'function' ? this.#historyStore.list() : [];
    if (typeof this.#settingsStore.load === 'function') this.#settingsStore.load();
    const stored = this.#settingsStore.get() || {};
    const settings = Object.freeze({
      ...SETTINGS_DEFAULTS,
      ...stored,
      sendMode: stored.sendMode === 'cli' ? 'cli' : 'composer',
      // A custom store or a stale in-memory value must never leave the
      // route switch in an unknown state.
      sshTerminalMode: normalizeSshTerminalMode(stored.sshTerminalMode),
    });
    this.#settings = settings;
    this.#settingsDraft = Object.freeze({ ...settings });
    const loadErrors = typeof this.#settingsStore.getErrors === 'function'
      ? this.#settingsStore.getErrors()
      : EMPTY_LINES;
    this.#settingsLoadErrors = Array.isArray(loadErrors) ? loadErrors : EMPTY_LINES;
    this.#draftStorage = options.draftStorage ?? defaultSshDraftStorage();
    this.#restoreSshDraft();
    this.#sendMode = settings.sendMode;
    this.#snapshot = Object.freeze(this.#buildSnapshot());
  }

  getSnapshot = () => this.#snapshot;

  subscribe = (listener) => {
    if (this.#disposed || typeof listener !== 'function') return () => {};
    const first = this.#listeners.size === 0;
    this.#listeners.add(listener);
    if (first) {
      this.#portUnsubscribe = this.#portModel.subscribe(() => {
        this.#syncPortDrafts();
        this.#ensureExpanded();
        this.#publish();
      });
      this.#syncPortDrafts();
      this.#ensureExpanded();
      if (this.#portModel.getSnapshot().status === 'idle') void this.#portModel.refresh();
      if (this.#listSessions !== null || this.#getCurrentSession !== null) void this.refreshSessions();
      if (this.#sshProfilesList !== null) void this.refreshSshProfiles();
      this.#startSessionPolling();
      this.#startPresenceTicker();
      this.#publish();
    }
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size === 0) {
        this.#stopSessionPolling();
        this.#stopPresenceTicker();
        if (this.#portUnsubscribe !== null) {
          this.#portUnsubscribe();
          this.#portUnsubscribe = null;
        }
      }
    };
  };

  refreshPorts = async () => {
    if (this.#disposed) return;
    await this.#portModel.refresh();
    if (this.#disposed) return;
    this.#syncPortDrafts();
    this.#ensureExpanded();
    this.#publish();
  };

  refreshSessions = () => {
    if (this.#disposed) return Promise.resolve(null);
    if (this.#listRequest !== null) return this.#listRequest;
    if (this.#listSessions === null && this.#getCurrentSession === null) {
      return Promise.resolve(null);
    }
    this.#syncPortDrafts();
    this.#ensureExpanded();
    const controller = new AbortController();
    this.#listController = controller;
    const request = (async () => {
      try {
        let result = null;
        if (this.#listSessions !== null) {
          try {
            result = await Promise.resolve().then(() => this.#listSessions(controller.signal));
          } catch (error) {
            result = { ok: false, error: errorFromThrow(error) };
          }
        }
        if (result !== null && result.ok === true) {
          this.#sessionListAvailable = true;
          const value = result.value ?? {};
          const sessions = Array.isArray(value.sessions)
            ? value.sessions
            : (value.session === null || value.session === undefined ? [] : [value.session]);
          let adopted = false;
          const serverIds = new Set();
          for (const raw of sessions) {
            if (raw !== null && typeof raw === 'object' && raw.transport === 'ssh') {
              this.#sshAvailable = true;
            }
            const info = normalizeSessionInfo(raw);
            if (info !== null) serverIds.add(info.id);
            if (this.#adopt(raw, { external: true, activateOnFirst: true }) !== null) adopted = true;
          }
          // session/list is authoritative. Remove records that the Host no
          // longer reports, otherwise AI-closed / externally-closed
          // sessions and repeated opens of the same COM port accumulate in
          // the rail and tab strip for the life of the panel.
          this.#reconcileSessions(serverIds);
          if (adopted) this.#ensureExpanded();
          this.#publish();
          return result;
        }

        const code = result && result.error && typeof result.error.code === 'string'
          ? result.error.code
          : '';
        if (this.#listSessions !== null
          && (code === '' || /unknown|unsupported|not-impl|unavailable|not-found/i.test(code))) {
          this.#sessionListAvailable = false;
        }
        let currentResult = null;
        if (this.#getCurrentSession !== null) {
          try {
            currentResult = await Promise.resolve().then(() => this.#getCurrentSession(controller.signal));
          } catch (error) {
            currentResult = { ok: false, error: errorFromThrow(error) };
          }
        }
        if (currentResult !== null && currentResult.ok === true) {
          const value = currentResult.value ?? {};
          const raw = value.session === undefined ? value.activeSession : value.session;
          if (raw !== null && raw !== undefined) {
            this.#adopt(raw, { external: true, activateOnFirst: true });
            this.#ensureExpanded();
          }
          this.#publish();
          return currentResult;
        }
        this.#publish();
        return result ?? currentResult;
      } finally {
        if (this.#listController === controller) this.#listController = null;
        if (this.#listRequest === request) this.#listRequest = null;
      }
    })();
    this.#listRequest = request;
    return request;
  };

  getCurrentSession = (signal) => (this.#getCurrentSession === null
    ? Promise.resolve(null)
    : this.#getCurrentSession(signal));

  setDshSessionId = (sessionId) => {
    if (this.#disposed) return;
    const next = typeof sessionId === 'string' && sessionId.trim() !== '' ? sessionId.trim() : null;
    if (next === this.#dshSessionId) return;
    this.#dshSessionId = next;
    this.#publish();
  };

  setProjectKey = (projectKey) => {
    if (this.#disposed) return;
    const next = typeof projectKey === 'string' && projectKey.trim() !== '' ? projectKey.trim() : null;
    if (next === this.#projectKey) return;
    this.#projectKey = next;
    this.#publish();
  };

  attachSession = (info) => {
    if (this.#disposed) return false;
    const raw = info && typeof info === 'object'
      ? (Object.prototype.hasOwnProperty.call(info, 'session')
        ? info.session
        : (Object.prototype.hasOwnProperty.call(info, 'activeSession') ? info.activeSession : info))
      : info;
    const normalized = normalizeSessionInfo(raw);
    if (normalized === null) return false;
    const record = this.#adopt({ ...normalized, external: true }, {
      external: true,
      tab: true,
      activate: true,
    });
    if (record === null) return false;
    if (info && typeof info === 'object'
      && Object.prototype.hasOwnProperty.call(info, 'pendingApproval')) {
      this.#setPendingApproval(record, info.pendingApproval);
    }
    this.#publish();
    return true;
  };

  pollCurrentSession = () => this.refreshSessions();

  #startSessionPolling() {
    if (this.#disposed || typeof setInterval !== 'function') return;
    if (this.#listSessions === null && this.#getCurrentSession === null) return;
    if (this.#pollTimer !== null) return;
    this.#pollTimer = setInterval(() => {
      if (this.#disposed || this.#listeners.size === 0) return;
      void this.refreshSessions();
    }, 2000);
    this.#pollTimer.unref?.();
  }

  #stopSessionPolling() {
    if (this.#pollTimer !== null && typeof clearInterval === 'function') {
      clearInterval(this.#pollTimer);
    }
    this.#pollTimer = null;
  }

  #startPresenceTicker() {
    if (this.#disposed || typeof setInterval !== 'function') return;
    if (this.#presenceTimer !== null) return;
    this.#presenceTimer = setInterval(() => {
      if (this.#disposed || this.#listeners.size === 0) return;
      let offline = false;
      for (const record of this.#sessions.values()) {
        if (isPresenceState(record.state) || record.state === 'reconnecting') {
          offline = true;
          break;
        }
      }
      if (offline) this.#publish();
    }, 1000);
    this.#presenceTimer.unref?.();
  }

  #stopPresenceTicker() {
    if (this.#presenceTimer !== null && typeof clearInterval === 'function') {
      clearInterval(this.#presenceTimer);
    }
    this.#presenceTimer = null;
  }

  #reconcileSessions(serverIds) {
    if (!(serverIds instanceof Set)) return;
    for (const record of [...this.#sessions.values()]) {
      if (serverIds.has(record.id)) continue;
      // A local open RPC can be in flight while the list poll runs; keep
      // its transient record until the next authoritative list.
      if (record.state === 'connecting') continue;
      this.#removeSession(record);
    }
  }

  #historyKeyOf(record) {
    return record.transport === 'ssh'
      ? `ssh:${record.id}`
      : `serial:${record.id || record.stableId || record.path}`;
  }

  #scopeAllows(entry) {
    if (entry === null || typeof entry !== 'object') return false;
    if ((this.#settings.sessionScope ?? 'all') !== 'project') return true;
    if (this.#projectKey === null && this.#dshSessionId === null) return true;
    return (this.#projectKey !== null && entry.projectKey !== '' && entry.projectKey === this.#projectKey)
      || (this.#dshSessionId !== null && entry.dshSessionId !== '' && entry.dshSessionId === this.#dshSessionId);
  }

  #visibleHistory() {
    return this.#history.filter(entry => this.#scopeAllows(entry));
  }

  #visibleArchivedHistory() {
    return this.#visibleHistory().filter(entry => entry.archivedAt !== null);
  }

  /** History browser shows closed sessions only; a live session is not history. */
  #historyBrowserEntries() {
    return this.#visibleHistory().filter(entry =>
      entry.archivedAt !== null
      || (entry.lastSessionId !== '' && !this.#sessions.has(entry.lastSessionId)));
  }

  #reusableDevices() {
    const devices = new Map();
    for (const entry of this.#visibleHistory()) {
      const key = entry.transport === 'ssh'
        ? `ssh:${entry.profileId || entry.identityFile || 'legacy'}:${entry.user}@${entry.host}:${entry.port}`
        : `serial:${entry.stableId || entry.path}`;
      const current = devices.get(key);
      if (current === undefined
        || (entry.lastUsedAt ?? 0) > (current.lastUsedAt ?? 0)) {
        devices.set(key, entry);
      }
    }
    return [...devices.values()]
      .map((entry) => {
        const ports = Array.isArray(this.#portModel?.getSnapshot?.()?.ports)
          ? this.#portModel.getSnapshot().ports
          : [];
        const port = ports.find((item) => (entry.stableId && item.stableId === entry.stableId)
          || (entry.path && item.path === entry.path)) ?? null;
        return Object.freeze({
          ...entry,
          currentPath: port?.path ?? entry.path,
          inUse: port?.inUse === true,
        });
      })
      .sort((left, right) => (right.lastUsedAt ?? 0) - (left.lastUsedAt ?? 0));
  }

  #markArchived(key, at = this.#now()) {
    if (this.#historyStore === null || typeof this.#historyStore.markArchived !== 'function') return;
    this.#historyStore.markArchived(key, at);
    this.#history = this.#historyStore.list();
  }

  #deviceLabelFor(record) {
    if (record.transport !== 'ssh') return record.name || record.path || record.stableId || '';
    const profile = this.#sshProfiles.find(entry => entry.id === record.profileId) ?? null;
    if (profile !== null) {
      const alias = textValue(profile.alias);
      if (alias !== '') return alias;
    }
    return `${record.user}@${record.host}:${record.port}`;
  }

  /** Resolve a history record's current COM path by stable id when it is empty. */
  #resolveHistoryPath(entry) {
    const stored = textValue(entry.path);
    if (stored !== '') return stored;
    const stableId = textValue(entry.stableId);
    if (stableId === '') return '';
    const snapshot = this.#portModel?.getSnapshot?.();
    const ports = Array.isArray(snapshot?.ports) ? snapshot.ports : [];
    const match = ports.find((port) => port.stableId === stableId);
    return textValue(match?.path);
  }

  #rememberRecord(record) {
    if (record === null || typeof record !== 'object' || this.#historyStore === null) return;
    const historyLines = Array.isArray(record.lines)
      ? record.lines.slice(-HISTORY_LINES_PER_SESSION).map(line => {
        const text = String(line.text ?? '')
          .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
          .replace(/\[[0-9;?]*[A-Za-z]/g, '')
          .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
          .replace(/[\r\n]/g, ' ');
        return {
          text: text.slice(0, 512),
          hostTime: Number.isFinite(line.hostTime) ? line.hostTime : null,
          source: typeof line.source === 'string' ? line.source : null,
          kind: typeof line.kind === 'string' ? line.kind : null,
        };
      })
      : [];
    const entry = {
      key: this.#historyKeyOf(record),
      transport: record.transport,
      origin: record.origin ?? 'unknown',
      label: record.transport === 'ssh'
        ? (record.name || record.label || `${record.user}@${record.host}`)
        : (record.path || record.stableId),
      name: record.name ?? '',
      deviceLabel: this.#deviceLabelFor(record),
      dshSessionId: record.dshSessionId ?? '',
      projectKey: record.projectKey ?? '',
      lastSessionId: record.id ?? '',
      createdAt: record.createdAt ?? null,
      lastUsedAt: this.#now(),
      archivedAt: null,
      lines: historyLines,
      ...record.transport === 'ssh'
        ? {
          host: record.host,
          user: record.user,
          port: record.port,
          identityFile: record.identityFile ?? '',
          profileId: record.profileId ?? '',
          authMode: record.profileId
            ? 'managed'
            : (record.identityFile ? 'external' : 'legacy'),
          terminal: record.terminal === true,
        }
        : {
          path: record.path,
          stableId: record.stableId,
          baudRate: record.baudRate,
          kind: record.kind,
          presencePolicy: record.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
          dataBits: record.dataBits,
          parity: record.parity,
          stopBits: record.stopBits,
          flow: record.flow,
          rts: record.rts === true,
          dtr: record.dtr === true,
          autoReconnect: record.autoReconnect === true,
        },
    };
    const saved = this.#historyStore.remember(entry);
    if (saved !== null) this.#history = this.#historyStore.list();
  }

  #adopt(raw, options = {}) {
    const info = normalizeSessionInfo(raw);
    if (info === null) return null;
    const external = options.external === true;
    let record = this.#sessions.get(info.id) ?? null;
    let created = false;
    if (record === null) {
      record = this.#createRecord(info, external);
      this.#sessions.set(record.id, record);
      created = true;
    } else {
      this.#mergeRecordInfo(record, info);
    }
    if (created) this.#rememberRecord(record);
    if (options.tab !== false
      && !this.#tabs.includes(record.id)
      && !this.#closedTabIds.has(record.id)) {
      this.#tabs.push(record.id);
    }
    if (options.activate === true
      || (options.activateOnFirst === true && this.#activeSessionId === null)) {
      this.#activeSessionId = record.id;
      this.#activeCardId = record.id;
      this.#expandedCardId = record.id;
      this.#expandedTouched = true;
    }
    // Auto-expand only the first card of a fresh model. Once the user has
    // touched the rail, stream frames must never re-open a collapsed card.
    if (created && !this.#expandedTouched && this.#expandedCardId === null) {
      this.#expandedCardId = record.id;
    }
    this.#recomputeSplit();
    if (record.socket === null) this.#openSocket(record);
    return record;
  }

  #createRecord(info, external) {
    const maxLines = Number.isInteger(this.#settings.maxLines)
      ? this.#settings.maxLines
      : SETTINGS_DEFAULTS.maxLines;
    const transport = info.transport === 'ssh' ? 'ssh' : 'serial';
    const state = info.state ?? 'connected';
    return {
      id: info.id,
      transport,
      path: transport === 'ssh' ? '' : info.path,
      baudRate: info.baudRate,
      kind: transport === 'ssh' ? 'ssh' : info.kind,
      stableId: transport === 'ssh' ? '' : info.stableId,
      host: transport === 'ssh' ? info.host : '',
      user: transport === 'ssh' ? info.user : '',
      port: transport === 'ssh' ? info.port : 0,
      name: transport === 'ssh' ? info.name ?? '' : '',
      label: transport === 'ssh' ? info.label : '',
      identityFile: transport === 'ssh' ? info.identityFile ?? '' : '',
      profileId: transport === 'ssh' ? info.profileId ?? '' : '',
      terminal: transport === 'ssh' && info.terminal === true,
      cols: transport === 'ssh' && Number.isInteger(info.cols) ? info.cols : SSH_TERMINAL_DEFAULT_COLS,
      rows: transport === 'ssh' && Number.isInteger(info.rows) ? info.rows : SSH_TERMINAL_DEFAULT_ROWS,
      input: transport === 'ssh' ? normalizeTerminalInputState(info.input) : null,
      sshPassword: '',
      presencePolicy: info.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
      lastSeen: info.lastSeen ?? null,
      offlineSince: info.offlineSince ?? (isPresenceState(state) ? this.#now() : null),
      reconnectAttempt: info.reconnectAttempt ?? null,
      restoredAt: null,
      restoredFromPath: '',
      restoredTimer: null,
      state,
      statusMessage: '',
      error: info.error ?? null,
      external,
      origin: info.origin ?? 'unknown',
      dshSessionId: info.dshSessionId ?? '',
      projectKey: info.projectKey ?? '',
      createdAt: info.createdAt ?? null,
      socket: null,
      lines: EMPTY_LINES,
      pendingLineCount: 0,
      paused: false,
      autoScroll: true,
      droppedLines: 0,
      bytesPerSecond: 0,
      linesPerSecond: 0,
      rawMode: this.#settings.defaultRawMode === true,
      levelFilter: new Set(),
      tagFilter: '',
      tagMode: 'prefix',
      includeFilter: '',
      excludeFilter: '',
      search: '',
      selected: new Set(),
      copyStatus: '',
      copyTimer: null,
      pendingApproval: null,
      approvalError: '',
      approvalResolving: false,
      approvalExpired: false,
      approvalSecondsRemaining: null,
      approvalTimer: null,
      approvalController: null,
      sendDraft: draftSendState(),
      sendStatus: '',
      sendError: '',
      searchOpen: false,
      filtersOpen: false,
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
      flow: 'none',
      rts: false,
      dtr: false,
      autoReconnect: this.#settings.autoReconnect !== false,
      maxLines,
    };
  }

  #mergeRecordInfo(record, info) {
    if (info.origin && info.origin !== 'unknown') record.origin = info.origin;
    if (info.dshSessionId !== '') record.dshSessionId = info.dshSessionId;
    if (info.projectKey !== '') record.projectKey = info.projectKey;
    if (info.createdAt !== null) record.createdAt = info.createdAt;
    if (info.transport === 'ssh' && record.transport === 'ssh') {
      if (info.host !== '') record.host = info.host;
      if (info.user !== '') record.user = info.user;
      if (Number.isInteger(info.port) && info.port > 0) record.port = info.port;
      if (info.label !== '') record.label = info.label;
      if (info.identityFile !== '') record.identityFile = info.identityFile;
      if (info.profileId !== '') record.profileId = info.profileId;
      if (info.terminal === true) record.terminal = true;
      if (Number.isInteger(info.cols) && info.cols > 0) record.cols = info.cols;
      if (Number.isInteger(info.rows) && info.rows > 0) record.rows = info.rows;
      if (info.input !== null && info.input !== undefined) record.input = normalizeTerminalInputState(info.input);
      if (info.state !== null) record.state = info.state;
      if (info.error !== null) record.error = info.error;
      else if (info.state === 'connected') record.error = null;
      return;
    }
    if (record.transport === 'ssh') return;
    const previousState = record.state;
    const previousPath = record.path;
    if (info.path !== '') record.path = info.path;
    if (Number.isInteger(info.baudRate) && info.baudRate > 0) record.baudRate = info.baudRate;
    if (info.kind !== 'unknown') record.kind = info.kind;
    if (info.stableId !== '') record.stableId = info.stableId;
    // Presence fields are only replaced when the Host actually reports them,
    // so a sparse session/list poll never erases a reconnect attempt, the
    // offline window or the policy chosen when the session was opened.
    if (info.presencePolicy !== null) record.presencePolicy = info.presencePolicy;
    if (info.lastSeen !== null) {
      record.lastSeen = record.lastSeen === null ? info.lastSeen : Math.max(record.lastSeen, info.lastSeen);
    }
    if (info.offlineSince !== null) {
      record.offlineSince = record.offlineSince === null
        ? info.offlineSince
        : Math.min(record.offlineSince, info.offlineSince);
    }
    if (info.reconnectAttempt !== null) {
      // Live stream frames can be ahead of a poll; never roll the attempt
      // counter back while the device is still expected to be offline.
      record.reconnectAttempt = isPresenceState(record.state) && record.reconnectAttempt !== null
        ? Math.max(record.reconnectAttempt, info.reconnectAttempt)
        : info.reconnectAttempt;
    }
    if (info.state !== null) {
      record.state = info.state;
      if (isPresenceState(info.state)) {
        if (record.offlineSince === null) record.offlineSince = this.#now();
        if (!isPresenceState(previousState)) record.error = null;
      } else if (info.state === 'connected') {
        record.offlineSince = null;
        if (isPresenceState(previousState)) {
          record.restoredAt = this.#now();
          record.restoredFromPath = previousPath;
          record.reconnectAttempt = 0;
          this.#scheduleRestoredClear(record);
        }
      }
    }
  }

  #openSocket(record) {
    if (this.#disposed || record === null || record.socket !== null) return;
    let socket;
    try {
      socket = this.#openWebSocket('/serialLog/stream?sessionId=' + encodeURIComponent(record.id));
    } catch (error) {
      record.error = normalizeError({
        code: 'serialLog/stream-open-failed',
        message: errorMessage(error),
      }, 'serialLog/stream-open-failed');
      record.state = 'error';
      return;
    }
    if (!socket
      || typeof socket.addEventListener !== 'function'
      || typeof socket.close !== 'function') {
      record.error = normalizeError({ code: 'serialLog/stream-invalid' }, 'serialLog/stream-invalid');
      record.state = 'error';
      return;
    }
    record.socket = socket;
    socket.addEventListener('open', () => {
      if (this.#disposed || record.socket !== socket) return;
      if (record.state === 'connecting' || record.state === 'idle' || record.state === 'disconnected') {
        record.state = 'connected';
      }
      record.error = null;
      this.#publish();
    });
    socket.addEventListener('message', (event) => {
      if (this.#disposed || record.socket !== socket) return;
      const data = event !== null && typeof event === 'object' ? event.data : event;
      this.#handleFrame(record, socket, data);
    });
    socket.addEventListener('error', () => {
      if (this.#disposed || record.socket !== socket) return;
      record.socket = null;
      try { socket.close(); } catch { /* the carrier may already be closed */ }
      // An intermittent device's stream can fail while it is expected to be
      // asleep; that is not a connection failure, so keep the offline state.
      if (!isPresenceState(record.state)) {
        record.state = 'error';
        record.error = normalizeError({ code: 'serialLog/stream-error' }, 'serialLog/stream-error');
      }
      this.#publish();
    });
    socket.addEventListener('close', () => {
      if (this.#disposed || record.socket !== socket) return;
      record.socket = null;
      if (record.state !== 'disconnecting' && record.state !== 'error' && !isPresenceState(record.state)) {
        record.state = 'disconnected';
        record.statusMessage = '';
        record.error = null;
      }
      this.#publish();
    });
  }

  #handleFrame(record, socket, data) {
    if (this.#disposed || record.socket !== socket) return;
    let frame = data;
    if (typeof data === 'string') {
      try {
        frame = JSON.parse(data);
      } catch {
        record.error = normalizeError({ code: 'serialLog/invalid-frame' }, 'serialLog/invalid-frame');
        this.#publish();
        return;
      }
    }
    if (frame === null || typeof frame !== 'object' || typeof frame.type !== 'string') return;

    if (frame.type === 'snapshot') {
      const info = normalizeSessionInfo(frame.session);
      const previousState = record.state;
      const previousPath = record.path;
      if (info !== null) {
        if (info.transport === 'ssh') {
          record.transport = 'ssh';
          record.host = info.host === '' ? record.host : info.host;
          record.user = info.user === '' ? record.user : info.user;
          record.port = Number.isInteger(info.port) && info.port > 0 ? info.port : record.port;
          record.label = info.label === '' ? record.label : info.label;
          if (info.identityFile !== '') record.identityFile = info.identityFile;
          if (info.terminal === true) record.terminal = true;
          if (Number.isInteger(info.cols) && info.cols > 0) record.cols = info.cols;
          if (Number.isInteger(info.rows) && info.rows > 0) record.rows = info.rows;
          record.state = info.state ?? record.state;
          if (info.error !== null) record.error = info.error;
          else if (info.state === 'connected') record.error = null;
        } else {
          record.path = info.path === '' ? record.path : info.path;
          record.baudRate = info.baudRate;
          record.kind = info.kind === 'unknown' ? record.kind : info.kind;
          record.stableId = info.stableId === '' ? record.stableId : info.stableId;
          if (info.presencePolicy !== null) record.presencePolicy = info.presencePolicy;
          if (info.lastSeen !== null) record.lastSeen = info.lastSeen;
          if (info.offlineSince !== null) record.offlineSince = info.offlineSince;
          if (info.reconnectAttempt !== null) record.reconnectAttempt = info.reconnectAttempt;
          if (info.state !== null) record.state = info.state;
          if (isPresenceState(record.state)) {
            if (record.offlineSince === null) record.offlineSince = this.#now();
            record.error = null;
          } else if (record.state === 'connected' && isPresenceState(previousState)) {
            record.restoredAt = this.#now();
            record.restoredFromPath = previousPath;
            record.reconnectAttempt = 0;
            this.#scheduleRestoredClear(record);
            record.offlineSince = null;
            record.error = null;
          }
        }
      }
      record.lines = this.#adoptLines(record, normalizeLines(capLines(Array.isArray(frame.lines) ? frame.lines : EMPTY_LINES)), record.selected);
      record.pendingLineCount = record.paused ? record.lines.length : 0;
      const dropped = Number(frame.droppedLines);
      if (Number.isFinite(dropped)) record.droppedLines = Math.max(0, Math.round(dropped));
      if (Object.prototype.hasOwnProperty.call(frame, 'pendingApproval')) {
        this.#setPendingApproval(record, frame.pendingApproval);
      }
      record.error = null;
      this.#publish();
      return;
    }

    if (frame.type === 'data') {
      const incoming = this.#adoptLines(record, normalizeLines(capLines(Array.isArray(frame.lines) ? frame.lines : EMPTY_LINES)));
      if (incoming.length === 0) return;
      record.lines = Object.freeze(capLines([...record.lines, ...incoming]));
      if (record.paused) record.pendingLineCount += incoming.length;
      if (record.state === 'connecting' || record.state === 'idle') record.state = 'connected';
      record.error = null;
      this.#publish();
      return;
    }

    if (frame.type === 'dropped') {
      const count = Number(frame.count);
      const total = Number(frame.total);
      record.droppedLines = Number.isFinite(total)
        ? Math.max(0, Math.round(total))
        : record.droppedLines + (Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0);
      this.#publish();
      return;
    }

    if (frame.type === 'stats') {
      const bytesPerSecond = Number(frame.bytesPerSecond);
      const linesPerSecond = Number(frame.linesPerSecond);
      const droppedLines = Number(frame.droppedLines);
      if (Number.isFinite(bytesPerSecond)) record.bytesPerSecond = Math.max(0, bytesPerSecond);
      if (Number.isFinite(linesPerSecond)) record.linesPerSecond = Math.max(0, linesPerSecond);
      if (Number.isFinite(droppedLines)) record.droppedLines = Math.max(0, Math.round(droppedLines));
      this.#publish();
      return;
    }

    if (frame.type === 'approval') {
      const approval = normalizeApproval(frame);
      if (approval !== null) this.#setPendingApproval(record, approval);
      this.#publish();
      return;
    }

    if (frame.type === 'approval-resolved') {
      const token = textValue(frame.token);
      if (record.pendingApproval !== null
        && (token === '' || record.pendingApproval.token === token)) {
        this.#setPendingApproval(record, null);
        this.#publish();
      }
      return;
    }

    if (frame.type === 'state') {
      const state = normalizeSessionState(frame.state);
      if (state !== null) {
        const previousState = record.state;
        const previousPath = record.path;
        record.state = state;
        record.statusMessage = typeof frame.message === 'string' ? frame.message : '';
        if (typeof frame.path === 'string' && frame.path.trim() !== '') {
          record.path = frame.path.trim();
        }
        const policy = normalizePresencePolicy(frame.presencePolicy);
        if (policy !== null) record.presencePolicy = policy;
        const lastSeen = presenceTimestamp(frame.lastSeen);
        if (lastSeen !== null) record.lastSeen = lastSeen;
        const offlineSince = presenceTimestamp(frame.offlineSince);
        if (offlineSince !== null) record.offlineSince = offlineSince;
        const attempt = presenceAttempt(frame.reconnectAttempt);
        if (attempt !== null) record.reconnectAttempt = attempt;
        if (isPresenceState(state)) {
          if (record.offlineSince === null) record.offlineSince = this.#now();
          record.error = null;
        } else if (state === 'connected' && isPresenceState(previousState)) {
          record.restoredAt = this.#now();
          record.restoredFromPath = previousPath;
          record.reconnectAttempt = 0;
          this.#scheduleRestoredClear(record);
          record.offlineSince = null;
          record.error = null;
        }
        if (state === 'connected' || state === 'connecting') record.error = null;
        if (state === 'error') {
          const code = typeof frame.code === 'string' && frame.code !== ''
            ? frame.code
            : 'serialLog/stream-error';
          record.error = normalizeError({
            code,
            message: typeof frame.message === 'string' ? frame.message : '',
          }, code);
        }
        if (state === 'disconnected') {
          record.pendingLineCount = 0;
          record.error = null;
        }
        this.#publish();
      }
      return;
    }

    if (frame.type === 'event') {
      const event = textValue(frame.event) || textValue(frame.code);
      const line = normalizeLine({
        text: typeof frame.text === 'string' ? frame.text : '',
        hostTime: frame.hostTime === undefined ? this.#now() : frame.hostTime,
        kind: typeof frame.kind === 'string' && frame.kind !== '' ? frame.kind : 'event',
        source: frame.source === 'device' ? 'device' : undefined,
        event,
        fromPath: textValue(frame.fromPath) || textValue(frame.previousPath),
        toPath: textValue(frame.toPath) || textValue(frame.path),
      });
      if (line !== null) {
        record.lines = Object.freeze(capLines([...record.lines, ...this.#adoptLines(record, [line])]));
        if (record.paused) record.pendingLineCount += 1;
        this.#publish();
      }
      return;
    }

    if (frame.type === 'error') {
      const raw = frame.error !== null && typeof frame.error === 'object'
        ? frame.error
        : { code: frame.code, message: frame.message };
      const error = normalizeError(raw, 'serialLog/stream-error');
      if (error.code === 'device/ambiguous') {
        record.state = 'ambiguous';
        record.error = null;
        record.statusMessage = error.message;
        record.reconnectAttempt = record.reconnectAttempt ?? 0;
        if (record.offlineSince === null) record.offlineSince = this.#now();
      } else if (error.code === 'device/offline'
        && (isPresenceState(record.state)
          || (record.presencePolicy === 'intermittent' && record.state !== 'error'))) {
        // Expected absence for an intermittent device: keep (or enter) the
        // non-terminal waiting state and surface only the Host message,
        // never a "connection failed" banner.
        record.statusMessage = error.message;
        record.error = null;
        if (!isPresenceState(record.state)) {
          record.state = 'waiting-device';
          if (record.offlineSince === null) record.offlineSince = this.#now();
        }
      } else {
        record.error = error;
        record.state = 'error';
      }
      this.#publish();
    }
  }

  #adoptLines(record, lines, selected = null) {
    if (!Array.isArray(lines) || lines.length === 0) {
      if (selected !== null) selected.clear();
      return EMPTY_LINES;
    }
    const selectedSignatures = new Set();
    if (selected !== null && selected.size > 0) {
      for (const line of record.lines) {
        if (selected.has(line.id)) selectedSignatures.add(`${line.hostTime}|${line.text}`);
      }
    }
    const adopted = lines.map((line) => {
      const next = { ...line };
      if (line.source === 'flash' || line.source === 'agent' || line.source === 'human' || line.source === 'device') {
        Object.defineProperty(next, 'source', {
          value: line.source,
          enumerable: false,
          configurable: false,
          writable: false,
        });
      }
      Object.defineProperty(next, 'id', {
        value: this.#lineSeq++,
        enumerable: false,
        configurable: false,
        writable: false,
      });
      return Object.freeze(next);
    });
    if (selected !== null) {
      // A reconnect snapshot must not drop the human's row selection.
      selected.clear();
      for (const line of adopted) {
        if (selectedSignatures.has(`${line.hostTime}|${line.text}`)) selected.add(line.id);
      }
    }
    return Object.freeze(adopted);
  }

  openDraft = (cardId) => {
    if (this.#disposed) return Promise.resolve(null);
    const found = this.#findDraftForCard(cardId);
    if (found === null) return Promise.resolve(null);
    return this.#startOpen(found.cardId, found.draft);
  };

  openPort = (portRequest) => {
    if (this.#disposed || portRequest === null || typeof portRequest !== 'object') {
      return Promise.resolve(null);
    }
    const path = textValue(portRequest.path);
    if (path === '') return Promise.resolve(null);
    const requestedStableId = textValue(portRequest.stableId);
    const stableId = requestedStableId || path;
    let draft = this.#drafts.get(stableId) ?? null;
    if (draft === null) {
      draft = this.#makeDraftFromPort(portRequest, stableId);
      this.#drafts.set(stableId, draft);
    }
    draft.visible = true;
    const policy = normalizePresencePolicy(portRequest.presencePolicy);
    if (policy !== null) draft.presencePolicy = policy;
    if (policy === 'intermittent'
      && Object.prototype.hasOwnProperty.call(portRequest, 'stableId')
      && requestedStableId === '') {
      // An explicit empty stable ID must fail rather than silently binding
      // an intermittent session to a COM path.
      draft.stableId = '';
    }
    const absence = Number(portRequest.absenceTimeoutMs);
    if (Number.isInteger(absence) && absence >= 0) draft.absenceTimeoutMs = absence;
    const waitForDevice = Number(portRequest.waitForDeviceMs);
    if (Number.isInteger(waitForDevice) && waitForDevice >= 0) draft.waitForDeviceMs = waitForDevice;
    if (Array.isArray(portRequest.reconnectDelaysMs)) {
      const delays = portRequest.reconnectDelaysMs
        .map(value => Number(value))
        .filter(value => Number.isInteger(value) && value > 0);
      if (delays.length > 0) draft.reconnectDelaysMs = delays;
    }
    return this.#startOpen(DRAFT_CARD_PREFIX + stableId, draft);
  };

  refreshSshProfiles = () => {
    if (this.#disposed || this.#sshProfilesList === null) return Promise.resolve(null);
    if (this.#sshProfilesRequest !== null) return this.#sshProfilesRequest;
    this.#sshProfilesStatus = this.#sshProfiles.length === 0 ? 'loading' : 'ready';
    const request = (async () => {
      try {
        const result = await Promise.resolve().then(() => this.#sshProfilesList({ projectKey: this.#projectKey }));
        if (result === null || typeof result !== 'object' || result.ok !== true) {
          const error = normalizeError(
            errorFromResult(result, 'serialLog/ssh-profiles-failed'),
            'serialLog/ssh-profiles-failed',
          );
          this.#sshProfilesStatus = 'error';
          this.#sshProfilesError = error;
          this.#publish();
          return result;
        }
        const value = result.value ?? {};
        const profiles = Array.isArray(value.profiles) ? value.profiles : [];
        this.#sshProfiles = profiles.map(normalizeSshProfile).filter((profile) => profile !== null);
        const changes = Array.isArray(value.hostKeyChanges)
          ? value.hostKeyChanges.map(normalizeHostKeyChange).filter((change) => change !== null)
          : [];
        this.#sshHostKeyChanges = changes;
        this.#sshHostKeyNotice = changes.length > 0 ? changes[0] : null;
        this.#sshProfilesStatus = 'ready';
        this.#sshProfilesError = null;
        this.#publish();
        return result;
      } catch (error) {
        this.#sshProfilesStatus = 'error';
        this.#sshProfilesError = normalizeError(errorFromThrow(error), 'serialLog/ssh-profiles-failed');
        this.#publish();
        return null;
      } finally {
        if (this.#sshProfilesRequest === request) this.#sshProfilesRequest = null;
      }
    })();
    this.#sshProfilesRequest = request;
    return request;
  };

  #mergeSshProfile(value) {
    const profile = normalizeSshProfile(value);
    if (profile === null) return null;
    const next = this.#sshProfiles.filter((entry) => entry.id !== profile.id);
    next.push(profile);
    next.sort((left, right) => left.alias.localeCompare(right.alias));
    this.#sshProfiles = next;
    return profile;
  }

  #sshProfileById(profileId) {
    if (typeof profileId !== 'string' || profileId === '') return null;
    return this.#sshProfiles.find((profile) => profile.id === profileId) ?? null;
  }

  selectSshProfile = (profileId) => {
    if (this.#disposed) return null;
    const id = textValue(profileId);
    if (id === '') {
      this.#sshForm = Object.freeze({ ...this.#sshForm, profileId: '' });
      this.#saveSshDraft();
      this.#publish();
      return this.#sshForm;
    }
    const profile = this.#sshProfileById(id);
    if (profile === null) return null;
    this.#sshForm = Object.freeze({
      ...this.#sshForm,
      profileId: profile.id,
      host: profile.host,
      user: profile.user,
      port: String(profile.port),
      identityFile: profile.identityFile,
      authMode: profile.authMode === 'external' ? 'external' : 'managed',
      password: '',
    });
    this.#saveSshDraft();
    this.#publish();
    return this.#sshForm;
  };

  /** Reinstall a profile key with one password; the profile is kept on failure. */
  repairSshProfile = async (profileId, password = '') => {
    if (this.#disposed) return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
    if (this.#sshProfileRepair === null) {
      return { ok: false, error: { code: 'serialLog/ssh-profiles-unavailable', message: 'SSH profile service is unavailable' } };
    }
    if (typeof password !== 'string' || password === '') {
      return { ok: false, error: { code: 'ssh/bootstrap-blocked', message: 'a one-time password is required' } };
    }
    const result = await Promise.resolve().then(() => this.#sshProfileRepair({
      projectKey: this.#projectKey,
      profileId,
      password,
    }));
    if (result?.ok === true && result.value?.profile !== undefined) {
      this.#mergeSshProfile(result.value.profile);
      this.#publish();
    }
    return result;
  };

  rotateSshProfile = async (profileId, password = '') => {
    if (this.#disposed) return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
    if (this.#sshProfileRotate === null) {
      return { ok: false, error: { code: 'serialLog/ssh-profiles-unavailable', message: 'SSH profile service is unavailable' } };
    }
    if (typeof password !== 'string' || password === '') {
      return { ok: false, error: { code: 'ssh/bootstrap-blocked', message: 'a one-time password is required' } };
    }
    const result = await Promise.resolve().then(() => this.#sshProfileRotate({
      projectKey: this.#projectKey,
      profileId,
      password,
    }));
    if (result?.ok === true && result.value?.profile !== undefined) {
      this.#mergeSshProfile(result.value.profile);
      this.#publish();
    }
    return result;
  };

  updateSshProfile = async (profileId, patch) => {
    if (this.#disposed) return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
    if (this.#sshProfileUpdate === null) {
      return { ok: false, error: { code: 'serialLog/ssh-profiles-unavailable', message: 'SSH profile service is unavailable' } };
    }
    const result = await Promise.resolve().then(() => this.#sshProfileUpdate({
      projectKey: this.#projectKey,
      profileId,
      patch,
    }));
    if (result?.ok === true && result.value?.profile !== undefined) {
      this.#mergeSshProfile(result.value.profile);
      this.#publish();
    }
    return result;
  };

  deleteDeviceRecord = async (historyKey) => {
    const entry = this.#history.find((item) => item.key === historyKey) ?? null;
    if (entry === null) {
      return { ok: false, error: { code: 'serialLog/history-not-found', message: 'device record not found' } };
    }
    if (entry.transport === 'ssh' && entry.profileId !== '') {
      // A managed profile is a shared credential: several SSH history rows can
      // reference the same profileId. Deleting one row must not delete the
      // profile the others still need.
      const shared = this.#history.some(item => item.key !== historyKey
        && item.transport === 'ssh'
        && item.profileId === entry.profileId);
      if (shared) {
        if (this.#historyStore !== null && typeof this.#historyStore.remove === 'function') {
          this.#historyStore.remove(historyKey);
          this.#history = this.#historyStore.list();
          this.#publish();
        }
        return { ok: true };
      }
      const result = await this.deleteSshProfile(entry.profileId);
      const staleProfile = result?.ok !== true && result?.error?.code === 'ssh/profile-not-found';
      if ((result?.ok === true || staleProfile) && this.#historyStore !== null && typeof this.#historyStore.remove === 'function') {
        this.#historyStore.remove(historyKey);
        this.#history = this.#historyStore.list();
        this.#publish();
      }
      return result;
    }
    if (this.#historyStore !== null && typeof this.#historyStore.remove === 'function') {
      this.#historyStore.remove(historyKey);
      this.#history = this.#historyStore.list();
      this.#publish();
    }
    return { ok: true };
  };

  deleteSshProfile = async (profileId) => {
    if (this.#disposed) return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
    if (this.#sshProfileDelete === null) {
      return { ok: false, error: { code: 'serialLog/ssh-profiles-unavailable', message: 'SSH profile service is unavailable' } };
    }
    const result = await Promise.resolve().then(() => this.#sshProfileDelete({
      projectKey: this.#projectKey,
      profileId,
    }));
    if (result?.ok === true) {
      this.#sshProfiles = this.#sshProfiles.filter((profile) => profile.id !== profileId);
      this.#publish();
    }
    return result;
  };

  openSshLogin = () => {
    if (this.#disposed) return null;
    if (!this.#sshFormOpen) {
      this.#sshStatus = 'idle';
      this.#sshError = null;
    }
    this.#sshFormOpen = true;
    this.#expandedCardId = SSH_DRAFT_CARD_ID;
    this.#expandedTouched = true;
    this.#saveSshDraft();
    this.#publish();
    return this.#sshForm;
  };

  closeSshLogin = () => {
    if (this.#disposed) return;
    if (this.#sshController !== null) {
      this.#sshController.abort();
      this.#sshController = null;
    }
    this.#sshFormOpen = false;
    this.#sshStatus = 'idle';
    this.#sshForm = Object.freeze({ ...this.#sshForm, password: '' });
    this.#clearSshDraft();
    if (this.#expandedCardId === SSH_DRAFT_CARD_ID) {
      this.#expandedCardId = this.#activeSessionId ?? this.#firstCardId();
      this.#expandedTouched = this.#expandedCardId !== null;
    }
    this.#publish();
  };

  toggleSshLogin = () => {
    if (this.#sshFormOpen && this.#expandedCardId === SSH_DRAFT_CARD_ID) {
      this.closeSshLogin();
      return;
    }
    if (this.#sshFormOpen) {
      this.#expandedCardId = SSH_DRAFT_CARD_ID;
      this.#expandedTouched = true;
      this.#publish();
    } else {
      this.openSshLogin();
    }
  };

  updateSshForm = (patch) => {
    if (this.#disposed || patch === null || typeof patch !== 'object') return;
    const next = { ...this.#sshForm };
    for (const key of ['host', 'user', 'port', 'identityFile', 'password', 'authMode', 'profileId', 'alias']) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        next[key] = typeof patch[key] === 'string' ? patch[key] : String(patch[key] ?? '');
      }
    }
    this.#sshForm = Object.freeze(next);
    this.#saveSshDraft();
    if (this.#sshStatus === 'error') {
      this.#sshStatus = 'idle';
      this.#sshError = null;
    }
    this.#publish();
  };

  submitSshLogin = () => {
    if (this.#disposed) {
      return Promise.resolve({ ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } });
    }
    const host = textValue(this.#sshForm.host);
    const user = textValue(this.#sshForm.user);
    const rawPort = textValue(this.#sshForm.port);
    const port = rawPort === '' ? NaN : Number(rawPort);
    if (host === '' || user === '') {
      return this.#failSshValidation('host and user are required');
    }
    if (host.length > 255 || host.startsWith('-') || host.includes('@')
      || !/^[A-Za-z0-9._:[\]-]+$/.test(host)) {
      return this.#failSshValidation('invalid host');
    }
    if (user.length > 128 || user.startsWith('-') || !/^[A-Za-z0-9._-]+$/.test(user)) {
      return this.#failSshValidation('invalid user');
    }
    if (!Number.isInteger(port) || port < SSH_PORT_MIN || port > SSH_PORT_MAX) {
      return this.#failSshValidation(`port must be an integer between ${SSH_PORT_MIN} and ${SSH_PORT_MAX}`);
    }
    if (this.#sshOpen === null && this.#sshTerminalOpen === null) {
      const error = normalizeError({
        code: 'serialLog/ssh-unavailable',
        message: 'SSH login endpoint is unavailable',
      }, 'serialLog/ssh-unavailable');
      this.#sshAvailable = false;
      this.#sshStatus = 'error';
      this.#sshError = error;
      this.#expandedCardId = SSH_DRAFT_CARD_ID;
      this.#expandedTouched = true;
      this.#publish();
      return Promise.resolve({ ok: false, error });
    }
    const identityFile = textValue(this.#sshForm.identityFile);
    const password = typeof this.#sshForm.password === 'string' ? this.#sshForm.password : '';
    const authMode = SSH_AUTH_MODES.includes(this.#sshForm.authMode) ? this.#sshForm.authMode : 'legacy';
    const profileId = textValue(this.#sshForm.profileId);
    if (authMode === 'managed' && profileId === '' && password === '') {
      return this.#failSshValidation('managed-key first connection requires a one-time password');
    }
    const selectedProfile = profileId === '' ? null : this.#sshProfileById(profileId);
    if (authMode === 'managed' && selectedProfile?.keyStatus === 'needs-reauthorization' && password === '') {
      return this.#failSshValidation('re-authorizing this profile requires a one-time password');
    }
    if (authMode === 'external' && identityFile === '') {
      return this.#failSshValidation('existing-key mode requires an identity file');
    }
    const payload = { host, user, port, origin: 'human' };
    const sessionName = textValue(this.#sshForm.name);
    if (sessionName !== '') payload.name = sessionName;
    const scope = this.#sshScopeOverride;
    this.#sshScopeOverride = null;
    const scopeSessionId = scope === null ? this.#dshSessionId : (scope.dshSessionId === '' ? null : scope.dshSessionId);
    const scopeProjectKey = scope === null ? this.#projectKey : (scope.projectKey === '' ? null : scope.projectKey);
    if (scopeSessionId !== null) payload.dshSessionId = scopeSessionId;
    if (scopeProjectKey !== null) payload.projectKey = scopeProjectKey;
    if (authMode === 'managed') {
      if (profileId !== '') {
        payload.profileId = profileId;
      } else {
        payload.managedKey = true;
        payload.password = password;
        const alias = textValue(this.#sshForm.alias);
        if (alias !== '') payload.alias = alias;
      }
    } else {
      if (identityFile !== '') payload.identityFile = identityFile;
      if (password !== '') payload.password = password;
    }
    if (authMode === 'managed' && selectedProfile?.keyStatus === 'needs-reauthorization' && password !== '') {
      return (async () => {
        const repair = await this.repairSshProfile(profileId, password);
        if (repair.ok !== true) {
          const error = normalizeError(
            errorFromResult(repair, 'ssh/key-not-authorized'),
            'ssh/key-not-authorized',
          );
          this.#sshStatus = 'error';
          this.#sshError = error;
          this.#publish();
          return { ok: false, error };
        }
        return this.#startSshOpen(payload, 'terminal');
      })();
    }
    return this.#startSshOpen(payload, authMode === 'managed' ? 'terminal' : null);
  };

  #restoreSshDraft() {
    const storage = this.#draftStorage;
    if (storage === null || typeof storage.getItem !== 'function') return;
    try {
      const raw = storage.getItem(SSH_DRAFT_STORAGE_KEY);
      if (typeof raw !== 'string' || raw === '') return;
      const value = JSON.parse(raw);
      if (value === null || typeof value !== 'object' || value.open !== true) return;
      const host = textValue(value.host);
      const user = textValue(value.user);
      const identityFile = textValue(value.identityFile);
      if (host === '' && user === '' && identityFile === '') return;
      this.#sshForm = Object.freeze({
        host,
        name: textValue(value.name),
        user,
        port: textValue(value.port) || String(SSH_DEFAULT_PORT),
        identityFile,
        password: '',
        authMode: SSH_AUTH_MODES.includes(value.authMode) ? value.authMode : 'legacy',
        profileId: textValue(value.profileId),
        alias: textValue(value.alias),
      });
      this.#sshFormOpen = true;
      this.#expandedCardId = SSH_DRAFT_CARD_ID;
      this.#expandedTouched = true;
    } catch {
      // Corrupt or unavailable draft storage must not block the panel.
    }
  }

  #saveSshDraft() {
    const storage = this.#draftStorage;
    if (storage === null) return;
    try {
      if (!this.#sshFormOpen) {
        storage.removeItem?.(SSH_DRAFT_STORAGE_KEY);
        return;
      }
      const host = textValue(this.#sshForm.host);
      const user = textValue(this.#sshForm.user);
      const identityFile = textValue(this.#sshForm.identityFile);
      if (host === '' && user === '' && identityFile === '') {
        storage.removeItem?.(SSH_DRAFT_STORAGE_KEY);
        return;
      }
      storage.setItem(SSH_DRAFT_STORAGE_KEY, JSON.stringify({
        open: true,
        host,
        name: textValue(this.#sshForm.name),
        user,
        port: textValue(this.#sshForm.port),
        identityFile,
        authMode: SSH_AUTH_MODES.includes(this.#sshForm.authMode) ? this.#sshForm.authMode : 'legacy',
        profileId: textValue(this.#sshForm.profileId),
        alias: textValue(this.#sshForm.alias),
      }));
    } catch {
      // Draft persistence is a convenience; never break typing.
    }
  }

  #clearSshDraft() {
    try {
      this.#draftStorage?.removeItem?.(SSH_DRAFT_STORAGE_KEY);
    } catch {
      // Draft cleanup is best effort.
    }
  }

  #failSshValidation(message) {
    const error = normalizeError({ code: 'serialLog/ssh-invalid', message }, 'serialLog/ssh-invalid');
    this.#sshStatus = 'error';
    this.#sshError = error;
    this.#expandedCardId = SSH_DRAFT_CARD_ID;
    this.#expandedTouched = true;
    this.#publish();
    return Promise.resolve({ ok: false, error });
  }

  #normalizeSshError(error) {
    const code = typeof error?.code === 'string' ? error.code : '';
    const message = typeof error?.message === 'string' ? error.message : '';
    const preserved = new Set([
      'ssh/key-not-authorized',
      'ssh/key-missing',
      'ssh/bootstrap-blocked',
      'ssh/bootstrap-cancelled',
      'ssh/host-key-verification-failed',
      'ssh/profile-not-found',
      'ssh/profile-invalid',
    ]);
    if (preserved.has(code)) return normalizeError({ code, message }, code);
    if (/^(?:ssh\/validation-failed|serialLog\/ssh-invalid)$/.test(code)) {
      return normalizeError({ code: 'serialLog/ssh-invalid', message }, 'serialLog/ssh-invalid');
    }
    if (/unknown|unsupported|not-impl|unavailable|no-route|method-not-found/i.test(code)) {
      return normalizeError({ code: 'serialLog/ssh-unavailable', message }, 'serialLog/ssh-unavailable');
    }
    return normalizeError({ code: 'serialLog/ssh-open-failed', message }, 'serialLog/ssh-open-failed');
  }

  #startSshOpen(options, modeOverride = null) {
    if (this.#sshOpen === null && this.#sshTerminalOpen === null) {
      const error = normalizeError({
        code: 'serialLog/ssh-unavailable',
        message: 'SSH login endpoint is unavailable',
      }, 'serialLog/ssh-unavailable');
      this.#sshAvailable = false;
      this.#sshStatus = 'error';
      this.#sshError = error;
      this.#expandedCardId = SSH_DRAFT_CARD_ID;
      this.#expandedTouched = true;
      this.#publish();
      return Promise.resolve({ ok: false, error });
    }
    // The rollout switch is evaluated for every login/reconnect. Existing
    // sessions are never converted: their recorded `terminal` flag keeps
    // driving the pane view (xterm.js vs. legacy line log) until close.
    const profileRequest = typeof options.profileId === 'string' && options.profileId !== ''
      || options.managedKey === true;
    const mode = profileRequest
      ? 'terminal'
      : (modeOverride === 'terminal' || modeOverride === 'legacy'
        ? modeOverride
        : normalizeSshTerminalMode(this.#settings.sshTerminalMode));
    const controller = new AbortController();
    this.#sshController = controller;
    this.#sshStatus = 'connecting';
    this.#sshError = null;
    this.#expandedCardId = SSH_DRAFT_CARD_ID;
    this.#expandedTouched = true;
    this.#publish();
    const promise = (async () => {
      try {
        let result = null;
        if (mode === 'legacy') {
          if (this.#sshOpen !== null) {
            result = await Promise.resolve().then(() => this.#sshOpen(options, controller.signal));
            // An old Host may expose no legacy route; the terminal route is
            // still a valid fallback in that direction.
            if (terminalRouteUnavailable(result) && this.#sshTerminalOpen !== null) {
              result = await Promise.resolve().then(() => this.#sshTerminalOpen(options, controller.signal));
            }
          } else {
            result = await Promise.resolve().then(() => this.#sshTerminalOpen(options, controller.signal));
          }
        } else if (this.#sshTerminalOpen !== null) {
          try {
            result = await Promise.resolve().then(() => this.#sshTerminalOpen(options, controller.signal));
          } catch (error) {
            result = { ok: false, error: errorFromThrow(error) };
          }
          if (terminalRouteUnavailable(result) && this.#sshOpen !== null) {
            result = await Promise.resolve().then(() => this.#sshOpen(options, controller.signal));
          }
        } else {
          result = await Promise.resolve().then(() => this.#sshOpen(options, controller.signal));
        }
        if (this.#disposed || controller.signal.aborted) return null;
        if (result === null || typeof result !== 'object' || result.ok !== true) {
          const error = this.#normalizeSshError(errorFromResult(result, 'serialLog/ssh-open-failed'));
          this.#sshStatus = 'error';
          this.#sshError = error;
          if (error.code === 'serialLog/ssh-unavailable') this.#sshAvailable = false;
          this.#publish();
          return { ok: false, error };
        }
        const value = result.value ?? {};
        if (value.profile !== undefined && value.profile !== null) this.#mergeSshProfile(value.profile);
        const raw = value.session ?? value;
        const info = normalizeSessionInfo(raw);
        if (info === null || info.transport !== 'ssh') {
          const error = normalizeError({
            code: 'serialLog/ssh-open-failed',
            message: 'ssh/open returned an invalid session',
          }, 'serialLog/ssh-open-failed');
          this.#sshStatus = 'error';
          this.#sshError = error;
          this.#publish();
          return { ok: false, error };
        }
        const record = this.#adopt({
          ...info,
          identityFile: info.identityFile || options.identityFile || '',
          state: 'connected',
        }, { external: false, tab: true, activate: true });
        if (record !== null) {
          record.identityFile = info.identityFile || options.identityFile || '';
          record.profileId = info.profileId || options.profileId || '';
          // A managed-key bootstrap password is one-time only: never keep it
          // for reconnect, memory state, or a later RPC.
          record.sshPassword = options.managedKey === true
            ? ''
            : (typeof options.password === 'string' ? options.password : '');
          record.state = 'connected';
          record.error = null;
          record.origin = info.origin === 'unknown' ? 'human' : info.origin;
          record.dshSessionId = record.dshSessionId || this.#dshSessionId || '';
          record.projectKey = record.projectKey || this.#projectKey || '';
          this.#rememberRecord(record);
          this.#expandedCardId = null;
          this.#expandedTouched = true;
          this.#activeCardId = record.id;
        }
        this.#sshAvailable = true;
        this.#sshStatus = 'idle';
        this.#sshError = null;
        this.#sshForm = Object.freeze({ ...this.#sshForm, password: '' });
        this.#clearSshDraft();
        this.#sshFormOpen = false;
        if (this.#sshProfilesList !== null) void this.refreshSshProfiles();
        this.#publish();
        return result;
      } catch (error) {
        if (this.#disposed || controller.signal.aborted) return null;
        const normalized = this.#normalizeSshError(errorFromThrow(error));
        this.#sshStatus = 'error';
        this.#sshError = normalized;
        this.#publish();
        return { ok: false, error: normalized };
      } finally {
        if (this.#sshController === controller) this.#sshController = null;
        if (this.#sshStatus === 'connecting') {
          this.#sshStatus = 'idle';
          this.#publish();
        }
      }
    })();
    return promise;
  }

  connectCard = (cardId) => {
    if (this.#disposed) return Promise.resolve(null);
    const id = typeof cardId === 'string' && cardId !== ''
      ? cardId
      : (this.#activeCardId ?? this.#expandedCardId);
    if (id === null) return Promise.resolve(null);
    if (this.#sessions.has(id)) {
      this.activateSession(id);
      return Promise.resolve({ ok: true, value: { session: sessionInfoOf(this.#sessions.get(id)) } });
    }
    return this.openDraft(id);
  };

  connect = (target) => {
    if (this.#disposed) return Promise.resolve();
    const cardId = typeof target === 'string' && target !== ''
      ? target
      : (this.#activeCardId ?? this.#expandedCardId);
    if (cardId === null) {
      this.#publish();
      return Promise.resolve();
    }
    if (this.#sessions.has(cardId)) {
      this.activateSession(cardId);
      return Promise.resolve();
    }
    return this.openDraft(cardId);
  };

  #findDraftForCard(cardId) {
    if (typeof cardId !== 'string' || cardId === '') return null;
    if (cardId.startsWith(DRAFT_CARD_PREFIX)) {
      const stableId = cardId.slice(DRAFT_CARD_PREFIX.length);
      const draft = this.#drafts.get(stableId);
      return draft === undefined ? null : { cardId, draft };
    }
    if (this.#drafts.has(cardId)) {
      return { cardId: DRAFT_CARD_PREFIX + cardId, draft: this.#drafts.get(cardId) };
    }
    for (const draft of this.#drafts.values()) {
      if (draft.path === cardId) {
        return { cardId: DRAFT_CARD_PREFIX + draft.stableId, draft };
      }
    }
    return null;
  }

  #startOpen(cardId, draft) {
    if (this.#opening.has(cardId)) return this.#opening.get(cardId);
    const presencePolicy = normalizePresencePolicy(draft.presencePolicy) ?? DEFAULT_PRESENCE_POLICY;
    if (presencePolicy === 'intermittent' && textValue(draft.stableId) === '') {
      const error = normalizeError({
        code: 'device/stable-id-required',
        message: 'intermittent presence requires a stableId',
      }, 'device/stable-id-required');
      this.#draftStates.set(cardId, { state: 'error', error });
      this.#expandedCardId = cardId;
      this.#expandedTouched = true;
      this.#activeCardId = cardId;
      this.#publish();
      return Promise.resolve({ ok: false, error });
    }
    const controller = new AbortController();
    this.#openControllers.set(cardId, controller);
    this.#draftStates.set(cardId, { state: 'connecting', error: null });
    this.#expandedCardId = cardId;
    this.#expandedTouched = true;
    this.#activeCardId = cardId;
    this.#publish();
    const absenceTimeoutMs = Number.isInteger(draft.absenceTimeoutMs) && draft.absenceTimeoutMs >= 0
      ? draft.absenceTimeoutMs
      : 0;
    const reconnectDelaysMs = Array.isArray(draft.reconnectDelaysMs) && draft.reconnectDelaysMs.length > 0
      ? [...draft.reconnectDelaysMs]
      : [...DEFAULT_RECONNECT_DELAYS_MS];
    const waitForDeviceMs = Number.isInteger(draft.waitForDeviceMs) && draft.waitForDeviceMs >= 0
      ? draft.waitForDeviceMs
      : 0;
    const request = {
      path: draft.path,
      baudRate: draft.baudRate,
      kind: draft.kind,
      // A blank draft (the 新建会话 card) has no stable id yet. Omit the field
      // instead of sending an explicit empty string, which the Host rejects.
      ...textValue(draft.stableId) === '' ? {} : { stableId: draft.stableId },
      origin: 'human',
      ...this.#dshSessionId === null ? {} : { dshSessionId: this.#dshSessionId },
      ...this.#projectKey === null ? {} : { projectKey: this.#projectKey },
      presencePolicy,
      ...presencePolicy === 'intermittent'
        ? {
          absenceTimeoutMs,
          reconnectDelaysMs,
          waitForDeviceMs,
        }
        : {},
      autoReconnect: draft.autoReconnect === true,
      maxLines: this.#settings.maxLines ?? SETTINGS_DEFAULTS.maxLines,
      maxBytes: this.#settings.maxBytes ?? SETTINGS_DEFAULTS.maxBytes,
      dataBits: draft.dataBits,
      parity: draft.parity,
      stopBits: draft.stopBits,
      flow: draft.flow,
      rts: draft.rts === true,
      dtr: draft.dtr === true,
    };
    const promise = (async () => {
      try {
        const result = await Promise.resolve().then(() => this.#openSession(request, controller.signal));
        if (this.#disposed || controller.signal.aborted) return null;
        if (result === null || typeof result !== 'object' || result.ok !== true) {
          const error = errorFromResult(result, 'serialLog/session-open-failed');
          this.#draftStates.set(cardId, { state: 'error', error });
          this.#publish();
          return result ?? { ok: false, error };
        }
        const value = result.value ?? {};
        const raw = value.session ?? value.activeSession ?? value;
        const info = normalizeSessionInfo(raw);
        if (info === null) {
          const error = normalizeError({ code: 'serialLog/invalid-open-response' }, 'serialLog/invalid-open-response');
          this.#draftStates.set(cardId, { state: 'error', error });
          this.#publish();
          return { ok: false, error };
        }
        const adoptedState = info.state ?? 'connected';
        const record = this.#adopt({
          ...info,
          path: info.path === '' ? draft.path : info.path,
          baudRate: Number.isInteger(info.baudRate) ? info.baudRate : draft.baudRate,
          stableId: info.stableId === '' ? draft.stableId : info.stableId,
          presencePolicy,
          state: adoptedState,
        }, { external: false, tab: true, activate: true });
        if (record !== null) {
          record.dataBits = draft.dataBits;
          record.parity = draft.parity;
          record.stopBits = draft.stopBits;
          record.flow = draft.flow;
          record.rts = draft.rts === true;
          record.dtr = draft.dtr === true;
          record.autoReconnect = draft.autoReconnect === true;
          record.presencePolicy = presencePolicy;
          record.absenceTimeoutMs = absenceTimeoutMs;
          record.reconnectDelaysMs = reconnectDelaysMs;
          record.waitForDeviceMs = waitForDeviceMs;
          record.state = adoptedState;
          record.lastSeen = info.lastSeen ?? record.lastSeen ?? null;
          record.offlineSince = info.offlineSince
            ?? (isPresenceState(adoptedState) ? this.#now() : null);
          record.reconnectAttempt = info.reconnectAttempt ?? record.reconnectAttempt ?? null;
          record.error = null;
          record.origin = info.origin === 'unknown' ? 'human' : info.origin;
          record.dshSessionId = record.dshSessionId || this.#dshSessionId || '';
          record.projectKey = record.projectKey || this.#projectKey || '';
          this.#rememberRecord(record);
          this.#draftStates.delete(cardId);
          this.#expandedCardId = null;
          this.#expandedTouched = true;
          this.#activeCardId = record.id;
          // Refresh the port catalogue so the device rail sees the new inUse flag.
          void this.refreshPorts();
        }
        this.#persistPreference({ lastPortStableId: draft.stableId, lastBaudRate: draft.baudRate });
        this.#publish();
        return result;
      } catch (error) {
        if (this.#disposed || controller.signal.aborted) return null;
        const normalized = errorFromThrow(error);
        this.#draftStates.set(cardId, { state: 'error', error: normalized });
        this.#publish();
        return { ok: false, error: normalized };
      } finally {
        if (this.#openControllers.get(cardId) === controller) this.#openControllers.delete(cardId);
        if (this.#opening.get(cardId) === promise) this.#opening.delete(cardId);
      }
    })();
    this.#opening.set(cardId, promise);
    return promise;
  }

  closeSession = (sessionId) => {
    if (this.#disposed) return Promise.resolve(null);
    const id = typeof sessionId === 'string' && sessionId !== ''
      ? sessionId
      : this.#activeSessionId;
    const record = id === null ? null : this.#sessions.get(id) ?? null;
    if (record === null) {
      return Promise.resolve({
        ok: false,
        error: { code: 'session/not-found', message: 'No active session' },
      });
    }
    if (this.#closing.has(record.id)) return this.#closing.get(record.id);
    const controller = new AbortController();
    this.#closeControllers.set(record.id, controller);
    record.state = 'disconnecting';
    record.error = null;
    this.#publish();
    const promise = (async () => {
      try {
        const result = await Promise.resolve().then(() =>
          this.#closeSession({ sessionId: record.id }, controller.signal));
        if (this.#disposed || controller.signal.aborted) return null;
        const notFound = result && result.ok === false
          && result.error && result.error.code === 'session/not-found';
        if (result !== null && typeof result === 'object' && result.ok === true) {
          this.#removeSession(record);
          return result;
        }
        if (notFound) {
          this.#removeSession(record);
          return { ok: true, value: { closed: true } };
        }
        record.state = 'error';
        record.error = errorFromResult(result, 'serialLog/session-close-failed');
        this.#publish();
        return result ?? { ok: false, error: record.error };
      } catch (error) {
        if (this.#disposed || controller.signal.aborted) return null;
        record.state = 'error';
        record.error = errorFromThrow(error);
        this.#publish();
        return { ok: false, error: record.error };
      } finally {
        if (this.#closeControllers.get(record.id) === controller) this.#closeControllers.delete(record.id);
        if (this.#closing.get(record.id) === promise) this.#closing.delete(record.id);
      }
    })();
    this.#closing.set(record.id, promise);
    return promise;
  };

  disconnect = (sessionId) => {
    if (this.#disposed) return Promise.resolve();
    const id = typeof sessionId === 'string' && sessionId !== ''
      ? sessionId
      : this.#activeSessionId;
    if (id === null) {
      this.#publish();
      return Promise.resolve();
    }
    if (!this.#sessions.has(id)) return Promise.resolve();
    return this.closeSession(id);
  };

  toggleSessionConnection = (cardId) => {
    if (this.#disposed) return Promise.resolve(null);
    const id = typeof cardId === 'string' && cardId !== '' ? cardId : this.#activeCardId;
    if (id === null) return Promise.resolve(null);
    const record = this.#sessions.get(id);
    if (record !== undefined && record !== null) {
      if (record.state === 'connected'
        || record.state === 'connecting'
        || record.state === 'reconnecting'
        || record.state === 'waiting-device'
        || record.state === 'ambiguous'
        || record.state === 'flashing'
        || record.state === 'resuming') {
        return this.closeSession(record.id);
      }
      if (record.state === 'disconnected' || record.state === 'error') {
        return this.retrySession(record.id);
      }
      return Promise.resolve(null);
    }
    return this.openDraft(id);
  };

  retrySession = async (sessionId) => {
    if (this.#disposed) return null;
    const record = this.#target(sessionId);
    if (record === null) return null;
    if (record.transport === 'ssh') {
      if (record.error !== null && record.error.code === 'ssh/auth-failed') {
        const closed = await this.closeSession(record.id);
        if (!closed || closed.ok !== true) return closed;
        this.#sshForm = Object.freeze({
          host: record.host,
          user: record.user,
          port: String(record.port),
          identityFile: record.identityFile,
          password: '',
        });
        this.#sshFormOpen = true;
        this.#sshStatus = 'idle';
        this.#sshError = null;
        this.#expandedCardId = SSH_DRAFT_CARD_ID;
        this.#expandedTouched = true;
        this.#publish();
        return { ok: false, error: record.error, needsCredentials: true };
      }
      const options = {
        host: record.host,
        user: record.user,
        port: record.port,
      };
      if (record.identityFile !== '') options.identityFile = record.identityFile;
      if (typeof record.sshPassword === 'string' && record.sshPassword !== '') {
        options.password = record.sshPassword;
      }
      const closed = await this.closeSession(record.id);
      if (!closed || closed.ok !== true) return closed;
      // Reconnecting an existing session keeps its original transport: a
      // legacy card must not silently become an xterm.js session (or vice
      // versa) after the rollout setting changed.
      return this.#startSshOpen(options, record.terminal === true ? 'terminal' : 'legacy');
    }
    const payload = {
      path: record.path,
      baudRate: record.baudRate,
      kind: record.kind,
      stableId: record.stableId,
      presencePolicy: record.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
    };
    if (record.presencePolicy === 'intermittent') {
      payload.absenceTimeoutMs = Number.isInteger(record.absenceTimeoutMs) ? record.absenceTimeoutMs : 0;
      payload.reconnectDelaysMs = Array.isArray(record.reconnectDelaysMs)
        ? [...record.reconnectDelaysMs]
        : [...DEFAULT_RECONNECT_DELAYS_MS];
      payload.waitForDeviceMs = Number.isInteger(record.waitForDeviceMs) ? record.waitForDeviceMs : 0;
    }
    const closed = await this.closeSession(record.id);
    if (!closed || closed.ok !== true) return closed;
    return this.openPort(payload);
  };

  /** Clear the restored banner automatically after a short grace period. */
  #scheduleRestoredClear(record) {
    if (record.restoredTimer !== null && typeof clearTimeout === 'function') {
      clearTimeout(record.restoredTimer);
    }
    record.restoredTimer = setTimeout(() => {
      record.restoredTimer = null;
      record.restoredAt = null;
      record.restoredFromPath = '';
      this.#publish();
    }, RESTORED_BANNER_TTL_MS);
    record.restoredTimer?.unref?.();
  }

  #removeSession(record) {
    if (record === null) return;
    this.#rememberRecord(record);
    this.#markArchived(this.#historyKeyOf(record));
    this.#closeSocket(record);
    this.#stopApprovalTimer(record);
    if (record.copyTimer !== null && typeof clearTimeout === 'function') {
      clearTimeout(record.copyTimer);
      record.copyTimer = null;
    }
    if (record.restoredTimer !== null && typeof clearTimeout === 'function') {
      clearTimeout(record.restoredTimer);
      record.restoredTimer = null;
    }
    if (record.approvalController !== null) {
      record.approvalController.abort();
      record.approvalController = null;
    }
    this.#sessions.delete(record.id);
    this.#closedTabIds.delete(record.id);
    const tabIndex = this.#tabs.indexOf(record.id);
    if (tabIndex >= 0) this.#tabs.splice(tabIndex, 1);
    if (this.#activeSessionId === record.id) {
      const next = this.#tabs[Math.min(tabIndex, this.#tabs.length - 1)] ?? null;
      this.#activeSessionId = next;
      this.#activeCardId = next;
      if (next !== null) this.#expandedCardId = next;
    }
    if (this.#expandedCardId === record.id) {
      const draftCard = this.#draftCardFor(record.stableId || record.path);
      this.#expandedCardId = this.#activeSessionId ?? draftCard ?? this.#firstCardId();
    }
    if (this.#filterSessionId === record.id) this.#filterSessionId = null;
    this.#recomputeSplit();
    void this.refreshPorts();
    this.#publish();
  }

  #closeSocket(record) {
    if (record === null) return;
    const socket = record.socket;
    record.socket = null;
    if (socket !== null) {
      try { socket.close(); } catch { /* the carrier may already be closed */ }
    }
  }

  #draftCardFor(value) {
    if (typeof value !== 'string' || value === '') return null;
    if (this.#drafts.has(value)) return DRAFT_CARD_PREFIX + value;
    for (const draft of this.#drafts.values()) {
      if (draft.path === value) return DRAFT_CARD_PREFIX + draft.stableId;
    }
    return null;
  }

  #firstCardId() {
    const firstSession = this.#sessions.keys().next();
    if (!firstSession.done) return firstSession.value;
    const firstDraft = this.#drafts.keys().next();
    if (!firstDraft.done) return DRAFT_CARD_PREFIX + firstDraft.value;
    return null;
  }

  #defaultNewSessionDraft() {
    return {
      key: NEW_SESSION_CARD_ID,
      stableId: '',
      presencePolicy: DEFAULT_PRESENCE_POLICY,
      absenceTimeoutMs: 0,
      reconnectDelaysMs: [...DEFAULT_RECONNECT_DELAYS_MS],
      waitForDeviceMs: 0,
      path: '',
      name: '',
      kind: 'unknown',
      baudRate: this.#settings.defaultBaudRate ?? DEFAULT_BAUD_RATE,
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
      flow: 'none',
      rts: false,
      dtr: false,
      autoReconnect: false,
    };
  }

  #makeDraftFromPort(port, stableId) {
    return {
      key: stableId,
      stableId,
      presencePolicy: normalizePresencePolicy(port.presencePolicy) ?? DEFAULT_PRESENCE_POLICY,
      absenceTimeoutMs: 0,
      reconnectDelaysMs: [...DEFAULT_RECONNECT_DELAYS_MS],
      waitForDeviceMs: 0,
      path: textValue(port.path),
      name: textValue(port.name) || textValue(port.path),
      kind: port.kind === 'native' || port.kind === 'bridge' ? port.kind : 'unknown',
      baudRate: port.kind === 'native'
        ? DEFAULT_BAUD_RATE
        : this.#settings.defaultBaudRate ?? DEFAULT_BAUD_RATE,
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
      flow: 'none',
      rts: false,
      dtr: false,
      autoReconnect: port.kind === 'native'
        ? this.#settings.autoReconnect !== false
        : false,
    };
  }

  #syncPortDrafts() {
    if (this.#disposed) return;
    const portsSnapshot = this.#portModel.getSnapshot();
    const ports = Array.isArray(portsSnapshot.ports) ? portsSnapshot.ports : [];
    const seen = new Set();
    for (const port of ports) {
      const stableId = textValue(port.stableId) || textValue(port.path);
      if (stableId === '') continue;
      seen.add(stableId);
      const current = this.#drafts.get(stableId);
      if (current === undefined) {
        const draft = this.#makeDraftFromPort(port, stableId);
        const savedBaud = this.#settings.lastBaudRate;
        if (Number.isInteger(savedBaud) && savedBaud > 0 && port.kind !== 'native'
          && stableId === this.#settings.lastPortStableId) {
          draft.baudRate = savedBaud;
        }
        this.#drafts.set(stableId, draft);
      } else {
        current.path = textValue(port.path) || current.path;
        current.name = textValue(port.name) || current.name;
        current.kind = port.kind === 'native' || port.kind === 'bridge' ? port.kind : current.kind;
        if (current.kind === 'native') current.baudRate = DEFAULT_BAUD_RATE;
      }
    }
    for (const stableId of [...this.#drafts.keys()]) {
      if (!seen.has(stableId) && !this.#opening.has(DRAFT_CARD_PREFIX + stableId)) {
        this.#drafts.delete(stableId);
        this.#draftStates.delete(DRAFT_CARD_PREFIX + stableId);
      }
    }
    for (const record of this.#sessions.values()) {
      if (record.transport === 'ssh') continue;
      if (record.stableId !== '') continue;
      const match = ports.find(port => port.path === record.path);
      if (match !== undefined) record.stableId = textValue(match.stableId) || match.path;
    }
    const lastPort = textValue(this.#settings.lastPortStableId);
    if (this.#activeSessionId === null && this.#activeCardId === null
      && lastPort !== '' && this.#drafts.has(lastPort)) {
      const draft = this.#drafts.get(lastPort);
      const savedBaud = this.#settings.lastBaudRate;
      if (draft.kind !== 'native' && Number.isInteger(savedBaud) && savedBaud > 0) {
        draft.baudRate = savedBaud;
      }
      this.#activeCardId = DRAFT_CARD_PREFIX + lastPort;
      if (!this.#expandedTouched) this.#expandedCardId = this.#activeCardId;
      if (typeof this.#portModel.select === 'function') this.#portModel.select(lastPort);
    }
  }

  #ensureExpanded() {
    const cardIds = this.#cards().map(card => card.cardId);
    if (this.#expandedCardId !== null && cardIds.includes(this.#expandedCardId)) {
      if (this.#activeCardId === null) this.#activeCardId = this.#expandedCardId;
      return;
    }
    if (this.#expandedTouched && this.#expandedCardId === null) {
      this.#activeCardId = this.#activeSessionId ?? cardIds[0] ?? null;
      return;
    }
    const next = this.#activeSessionId
      ?? (this.#activeCardId !== null && cardIds.includes(this.#activeCardId) ? this.#activeCardId : null)
      ?? cardIds[0]
      ?? null;
    this.#expandedCardId = next;
    if (this.#activeCardId === null) this.#activeCardId = next;
  }

  #cards() {
    const cards = [];
    const matchedStableIds = new Set();
    const matchedPaths = new Set();
    if (this.#newSessionOpen) cards.push(this.#cardForNewSession());
    const orderedIds = [...this.#tabs];
    for (const id of this.#sessions.keys()) {
      if (!orderedIds.includes(id)) orderedIds.push(id);
    }
    for (const id of orderedIds) {
      const record = this.#sessions.get(id);
      if (record === undefined) continue;
      if (record.stableId !== '') matchedStableIds.add(record.stableId);
      if (record.path !== '') matchedPaths.add(record.path);
      if (!this.#scopeAllows({ projectKey: record.projectKey, dshSessionId: record.dshSessionId })) continue;
      cards.push(this.#cardForSession(record));
    }
    for (const draft of this.#drafts.values()) {
      if (draft.visible !== true) continue;
      if (draft.stableId !== '' && matchedStableIds.has(draft.stableId)) continue;
      if (draft.path !== '' && matchedPaths.has(draft.path)) continue;
      cards.push(this.#cardForDraft(draft));
    }
    if (this.#sshFormOpen) cards.push(this.#cardForSshDraft());
    return cards;
  }

  #cardForNewSession() {
    const draft = this.#newSessionDraft ?? this.#defaultNewSessionDraft();
    const status = this.#draftStates.get(NEW_SESSION_CARD_ID) ?? null;
    return {
      cardId: NEW_SESSION_CARD_ID,
      sessionId: null,
      transport: 'new',
      draft: true,
      stage: this.#newSessionStep,
      path: draft.path,
      name: draft.name || draft.path,
      baudRate: draft.baudRate,
      kind: draft.kind,
      stableId: draft.stableId,
      presencePolicy: draft.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
      absenceTimeoutMs: draft.absenceTimeoutMs ?? 0,
      reconnectDelaysMs: draft.reconnectDelaysMs ?? DEFAULT_RECONNECT_DELAYS_MS,
      lastSeen: null,
      offlineSince: null,
      reconnectAttempt: null,
      state: status?.state ?? 'idle',
      external: false,
      expanded: true,
      active: this.#activeCardId === NEW_SESSION_CARD_ID,
      dataBits: draft.dataBits,
      parity: draft.parity,
      stopBits: draft.stopBits,
      flow: draft.flow,
      rts: draft.rts,
      dtr: draft.dtr,
      autoReconnect: draft.autoReconnect,
      error: status?.error ?? null,
    };
  }

  #cardForSshDraft() {
    const form = this.#sshForm;
    const host = textValue(form.host);
    const user = textValue(form.user);
    const rawPort = textValue(form.port);
    const port = Number(rawPort);
    const state = this.#sshStatus === 'connecting'
      ? 'connecting'
      : (this.#sshStatus === 'error' ? 'error' : 'idle');
    return {
      cardId: SSH_DRAFT_CARD_ID,
      sessionId: null,
      transport: 'ssh',
      draft: true,
      host,
      user,
      port: Number.isInteger(port) ? port : 0,
      label: textValue(form.name) || (host === '' && user === '' ? '' : `${user}@${host}`),
      identityFile: textValue(form.identityFile),
      password: typeof form.password === 'string' ? form.password : '',
      authMode: SSH_AUTH_MODES.includes(form.authMode) ? form.authMode : 'legacy',
      profileId: textValue(form.profileId),
      alias: textValue(form.alias),
      sshProfiles: this.#sshProfiles,
      path: '',
      name: textValue(form.name),
      kind: 'ssh',
      state,
      external: false,
      expanded: this.#expandedCardId === SSH_DRAFT_CARD_ID,
      active: this.#activeCardId === SSH_DRAFT_CARD_ID,
      error: this.#sshError,
    };
  }

  #offlineDurationMs(record) {
    if (record === null || record === undefined) return 0;
    if (!isPresenceState(record.state) && record.state !== 'reconnecting') return 0;
    if (record.offlineSince === null || record.offlineSince === undefined) return 0;
    return Math.max(0, this.#now() - record.offlineSince);
  }

  #cardForSession(record) {
    if (record.transport === 'ssh') {
      const profile = this.#sshProfiles.find((entry) => entry.id === record.profileId)
        ?? this.#sshProfiles.find((entry) => entry.host === record.host
          && entry.port === record.port
          && entry.user === record.user)
        ?? null;
      const notice = this.#sshHostKeyNotice !== null
        && ((this.#sshHostKeyNotice.profileId !== ''
          && this.#sshHostKeyNotice.profileId === record.profileId)
          || (this.#sshHostKeyNotice.host === record.host && this.#sshHostKeyNotice.port === record.port))
        ? this.#sshHostKeyNotice
        : null;
      return {
        cardId: record.id,
        sessionId: record.id,
        transport: 'ssh',
        host: record.host,
        user: record.user,
        port: record.port,
        label: record.name || record.label,
        name: record.name || record.label,
        identityFile: record.identityFile,
        profileId: record.profileId ?? '',
        keyStatus: profile?.keyStatus ?? '',
        keyFingerprint: profile?.keyFingerprint ?? '',
        hostKeyNotice: notice,
        path: record.name || record.label,
        kind: 'ssh',
        state: record.state,
        external: record.external,
        origin: record.origin ?? 'unknown',
        dshSessionId: record.dshSessionId ?? '',
        projectKey: record.projectKey ?? '',
        expanded: this.#expandedCardId === record.id,
        active: this.#activeSessionId === record.id,
        error: record.error,
      };
    }
    const port = this.#portFor(record);
    return {
      cardId: record.id,
      sessionId: record.id,
      transport: 'serial',
      portId: record.stableId,
      path: record.path,
      name: port?.name || record.path,
      baudRate: record.baudRate,
      kind: record.kind,
      stableId: record.stableId,
      presencePolicy: record.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
      absenceTimeoutMs: Number.isInteger(record.absenceTimeoutMs) ? record.absenceTimeoutMs : 0,
      reconnectDelaysMs: Array.isArray(record.reconnectDelaysMs)
        ? Object.freeze([...record.reconnectDelaysMs])
        : DEFAULT_RECONNECT_DELAYS_MS,
      lastSeen: record.lastSeen ?? null,
      offlineSince: record.offlineSince ?? null,
      reconnectAttempt: record.reconnectAttempt ?? null,
      offlineDurationMs: this.#offlineDurationMs(record),
      restoredAt: record.restoredAt ?? null,
      restoredFromPath: record.restoredFromPath ?? '',
      state: record.state,
      external: record.external,
      origin: record.origin ?? 'unknown',
      dshSessionId: record.dshSessionId ?? '',
      projectKey: record.projectKey ?? '',
      expanded: this.#expandedCardId === record.id,
      active: this.#activeSessionId === record.id,
      dataBits: record.dataBits,
      parity: record.parity,
      stopBits: record.stopBits,
      flow: record.flow,
      rts: record.rts,
      dtr: record.dtr,
      autoReconnect: record.autoReconnect,
      error: record.error,
    };
  }

  #cardForDraft(draft) {
    const cardId = DRAFT_CARD_PREFIX + (draft.key ?? draft.stableId);
    const status = this.#draftStates.get(cardId) ?? null;
    const state = status?.state ?? 'idle';
    return {
      cardId,
      sessionId: null,
      portId: draft.stableId,
      path: draft.path,
      name: draft.name || draft.path,
      baudRate: draft.baudRate,
      kind: draft.kind,
      stableId: draft.stableId,
      presencePolicy: draft.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
      absenceTimeoutMs: draft.absenceTimeoutMs ?? 0,
      reconnectDelaysMs: draft.reconnectDelaysMs ?? DEFAULT_RECONNECT_DELAYS_MS,
      lastSeen: null,
      offlineSince: null,
      reconnectAttempt: null,
      offlineDurationMs: 0,
      state,
      external: false,
      expanded: this.#expandedCardId === cardId,
      active: this.#activeCardId === cardId,
      dataBits: draft.dataBits,
      parity: draft.parity,
      stopBits: draft.stopBits,
      flow: draft.flow,
      rts: draft.rts,
      dtr: draft.dtr,
      autoReconnect: draft.autoReconnect,
      error: status?.error ?? null,
    };
  }

  #portFor(record) {
    if (record === null || record.transport === 'ssh') return null;
    const portsSnapshot = this.#portModel.getSnapshot();
    const ports = Array.isArray(portsSnapshot.ports) ? portsSnapshot.ports : [];
    return ports.find(port =>
      (record.stableId !== '' && port.stableId === record.stableId)
      || (record.path !== '' && port.path === record.path)) ?? null;
  }

  #portForCard(cardId) {
    if (typeof cardId !== 'string' || cardId === '') return null;
    if (this.#sessions.has(cardId)) return this.#portFor(this.#sessions.get(cardId));
    const stableId = cardId.startsWith(DRAFT_CARD_PREFIX)
      ? cardId.slice(DRAFT_CARD_PREFIX.length)
      : cardId;
    const draft = this.#drafts.get(stableId);
    if (draft === undefined) return null;
    const port = this.#portFor({
      stableId: draft.stableId,
      path: draft.path,
    });
    if (port !== null) return port;
    return Object.freeze({
      path: draft.path,
      name: draft.name || draft.path,
      manufacturer: '',
      serialNumber: '',
      pnpId: '',
      vendorId: '',
      productId: '',
      kind: draft.kind,
      chip: '',
      stableId: draft.stableId,
    });
  }
toggleSession = (cardId) => {
    if (this.#disposed) return;
    const card = this.#cards().find(item => item.cardId === cardId);
    if (card === undefined) return;
    this.#expandedTouched = true;
    if (card.expanded) {
      this.#expandedCardId = null;
      this.#activeCardId = this.#activeSessionId;
      this.#publish();
      return;
    }
    this.#expandedCardId = card.cardId;
    this.#activeCardId = card.cardId;
    if (card.sessionId !== null) {
      this.activateSession(card.sessionId, { publish: false });
    }
    this.#publish();
  };

  setActiveCard = (cardId) => {
    if (this.#disposed) return;
    if (this.#sessions.has(cardId)) {
      this.activateSession(cardId);
      return;
    }
    if (!this.#drafts.has(cardId.startsWith(DRAFT_CARD_PREFIX)
      ? cardId.slice(DRAFT_CARD_PREFIX.length)
      : cardId)) return;
    this.#activeCardId = cardId;
    this.#expandedCardId = cardId;
    this.#expandedTouched = true;
    this.#publish();
  };

  activateSession = (sessionId, options = {}) => {
    if (this.#disposed || typeof sessionId !== 'string') return false;
    const record = this.#sessions.get(sessionId);
    if (record === undefined) return false;
    if (options.ensureTab !== false) {
      this.#closedTabIds.delete(sessionId);
      if (!this.#tabs.includes(sessionId)) this.#tabs.push(sessionId);
    }
    this.#activeSessionId = sessionId;
    this.#activeCardId = sessionId;
    // Switching tabs must not expand the matching rail card; expansion is a
    // card interaction only.
    this.#recomputeSplit();
    if (options.publish !== false) this.#publish();
    return true;
  };

  openTab = (sessionId) => {
    if (this.#disposed) return false;
    const record = this.#sessions.get(sessionId);
    if (record === undefined) return false;
    this.#closedTabIds.delete(sessionId);
    if (!this.#tabs.includes(sessionId)) this.#tabs.push(sessionId);
    this.#activeSessionId = sessionId;
    this.#activeCardId = sessionId;
    this.#expandedCardId = sessionId;
    this.#expandedTouched = true;
    this.#recomputeSplit();
    this.#publish();
    return true;
  };

  closeTab = (sessionId) => {
    if (this.#disposed) return Promise.resolve(null);
    const id = typeof sessionId === 'string' && sessionId !== ''
      ? sessionId
      : this.#activeSessionId;
    if (id === null || !this.#sessions.has(id)) {
      return Promise.resolve({
        ok: false,
        error: { code: 'session/not-found', message: 'No active session' },
      });
    }
    // Closing a terminal closes its Host session/port. The tab stays if the RPC fails.
    return this.closeSession(id);
  };

  newTerminal = () => {
    if (this.#disposed) return null;
    const candidate = this.#activeSessionId
      ?? this.#tabs[0]
      ?? this.#sessions.keys().next().value
      ?? null;
    if (candidate !== null) {
      this.#closedTabIds.delete(candidate);
      if (!this.#tabs.includes(candidate)) this.#tabs.push(candidate);
      this.#activeSessionId = candidate;
      this.#activeCardId = candidate;
      this.#expandedCardId = candidate;
      this.#expandedTouched = true;
      this.#recomputeSplit();
      this.#publish();
      return candidate;
    }
    const draft = this.#firstDraftCard();
    if (draft !== null) {
      this.#activeCardId = draft;
      this.#expandedCardId = draft;
      this.#expandedTouched = true;
      this.#publish();
      return draft;
    }
    void this.refreshPorts();
    return null;
  };

  setOverflowTabIds = (ids) => {
    if (this.#disposed || !Array.isArray(ids)) return;
    const next = ids.filter(id => typeof id === 'string');
    if (next.length === this.#overflowTabIds.length && next.every((id, index) => id === this.#overflowTabIds[index])) return;
    this.#overflowTabIds = next;
    this.#publish();
  };

  moveSessionBefore = (sessionId, targetId) => {
    if (this.#disposed) return;
    if (typeof sessionId !== 'string' || typeof targetId !== 'string' || sessionId === targetId) return;
    const from = this.#tabs.indexOf(sessionId);
    const to = this.#tabs.indexOf(targetId);
    if (from < 0 || to < 0) return;
    this.#tabs.splice(from, 1);
    const insertAt = from < to ? to - 1 : to;
    this.#tabs.splice(insertAt, 0, sessionId);
    this.#publish();
  };

  moveSessionAfter = (sessionId, targetId) => {
    if (this.#disposed) return;
    if (typeof sessionId !== 'string' || typeof targetId !== 'string' || sessionId === targetId) return;
    const from = this.#tabs.indexOf(sessionId);
    const to = this.#tabs.indexOf(targetId);
    if (from < 0 || to < 0) return;
    this.#tabs.splice(from, 1);
    const insertAt = from < to ? to : to + 1;
    this.#tabs.splice(insertAt, 0, sessionId);
    this.#publish();
  };

  toggleHistory = () => {
    if (this.#disposed) return;
    this.#historyOpen = !this.#historyOpen;
    this.#publish();
  };

  openHistoryBrowser = () => {
    if (this.#disposed) return;
    const entries = this.#historyBrowserEntries();
    const selectedKey = entries.some(entry => entry.key === this.#historyBrowser.selectedKey)
      ? this.#historyBrowser.selectedKey
      : (entries[0]?.key ?? null);
    this.#historyBrowser = {
      open: true,
      selectedKey,
      archive: null,
      loading: false,
      error: null,
      archiveKey: null,
    };
    this.#historyOpen = true;
    this.#publish();
    const selected = entries.find(entry => entry.key === selectedKey) ?? null;
    if (selected !== null) void this.#loadHistoryArchive(selected);
  };

  closeHistoryBrowser = () => {
    if (this.#disposed) return;
    this.#historyBrowser = { ...this.#historyBrowser, open: false };
    this.#historyOpen = false;
    this.#publish();
  };

  selectHistoryEntry = (key) => {
    if (this.#disposed) return;
    const entry = this.#history.find(item => item.key === key) ?? null;
    if (entry === null) return;
    this.#historyBrowser = {
      ...this.#historyBrowser,
      selectedKey: key,
      archive: null,
      loading: false,
      error: null,
      archiveKey: null,
    };
    this.#publish();
    void this.#loadHistoryArchive(entry);
  };

  async #loadHistoryArchive(entry) {
    if (entry === null || entry.transport !== 'ssh' || entry.terminal !== true) return;
    const sessionId = textValue(entry.lastSessionId);
    if (sessionId === '' || this.#terminalArchive === null) return;
    const key = entry.key;
    this.#historyBrowser = {
      ...this.#historyBrowser,
      loading: true,
      error: null,
      archive: null,
      archiveKey: key,
    };
    this.#publish();
    try {
      const result = await Promise.resolve(this.#terminalArchive({ sessionId }));
      if (this.#disposed || this.#historyBrowser.selectedKey !== key) return;
      const archive = result?.value?.archive ?? result?.archive ?? null;
      this.#historyBrowser = {
        ...this.#historyBrowser,
        loading: false,
        error: archive === null ? '没有找到这次会话的记录' : null,
        archive,
        archiveKey: key,
      };
      this.#publish();
    } catch {
      if (this.#disposed || this.#historyBrowser.selectedKey !== key) return;
      this.#historyBrowser = {
        ...this.#historyBrowser,
        loading: false,
        error: '没有找到这次会话的记录',
        archive: null,
        archiveKey: key,
      };
      this.#publish();
    }
  }

  deleteHistoryEntry = (key) => {
    if (this.#disposed || this.#historyStore === null || typeof this.#historyStore.remove !== 'function') return;
    if (typeof key !== 'string' || key === '') return;
    this.#historyStore.remove(key);
    this.#history = this.#historyStore.list();
    const entries = this.#historyBrowserEntries();
    const selectedKey = entries.some(entry => entry.key === this.#historyBrowser.selectedKey)
      ? this.#historyBrowser.selectedKey
      : (entries[0]?.key ?? null);
    this.#historyBrowser = {
      ...this.#historyBrowser,
      selectedKey,
      archive: null,
      loading: false,
      error: null,
      archiveKey: null,
    };
    this.#publish();
    const selected = entries.find(entry => entry.key === selectedKey) ?? null;
    if (selected !== null) void this.#loadHistoryArchive(selected);
  };

  closeHistory = () => {
    if (this.#disposed || !this.#historyOpen) return;
    this.#historyOpen = false;
    this.#publish();
  };

  openNewSession = () => {
    if (this.#disposed) return null;
    if (!this.#newSessionOpen) return this.newSession();
    this.#historyOpen = false;
    this.#expandedCardId = NEW_SESSION_CARD_ID;
    this.#expandedTouched = true;
    this.#activeCardId = NEW_SESSION_CARD_ID;
    this.#publish();
    return NEW_SESSION_CARD_ID;
  };

  newSession = () => {
    if (this.#disposed) return null;
    this.#historyOpen = false;
    if (this.#newSessionOpen) {
      this.closeNewSession();
      return null;
    }
    if (this.#sshController !== null) {
      this.#sshController.abort();
      this.#sshController = null;
    }
    this.#sshFormOpen = false;
    this.#sshStatus = 'idle';
    this.#sshError = null;
    this.#clearSshDraft();
    this.#newSessionOpen = true;
    this.#newSessionStep = 'choose';
    this.#newSessionDraft = this.#defaultNewSessionDraft();
    this.#draftStates.delete(NEW_SESSION_CARD_ID);
    this.#expandedCardId = NEW_SESSION_CARD_ID;
    this.#expandedTouched = true;
    this.#activeCardId = NEW_SESSION_CARD_ID;
    this.#publish();
    return NEW_SESSION_CARD_ID;
  };

  closeNewSession = () => {
    if (this.#disposed || !this.#newSessionOpen) return;
    this.#newSessionOpen = false;
    this.#newSessionStep = 'choose';
    this.#newSessionDraft = null;
    this.#draftStates.delete(NEW_SESSION_CARD_ID);
    if (this.#expandedCardId === NEW_SESSION_CARD_ID) {
      this.#expandedCardId = this.#activeSessionId ?? this.#firstCardId();
      this.#expandedTouched = this.#expandedCardId !== null;
    }
    this.#publish();
  };

  chooseNewSessionKind = (kind) => {
    if (this.#disposed || !this.#newSessionOpen) return;
    if (kind === 'ssh') {
      this.#newSessionOpen = false;
      this.#newSessionStep = 'choose';
      this.#newSessionDraft = null;
      this.openSshLogin();
      return;
    }
    if (kind === 'back') {
      this.#newSessionStep = 'choose';
      this.#newSessionDraft = this.#defaultNewSessionDraft();
      this.#draftStates.delete(NEW_SESSION_CARD_ID);
      this.#publish();
      return;
    }
    if (kind !== 'com') return;
    this.#newSessionStep = 'com';
    this.#newSessionDraft = this.#defaultNewSessionDraft();
    this.#draftStates.delete(NEW_SESSION_CARD_ID);
    this.#publish();
  };

  selectNewSessionPort = (value) => {
    if (this.#disposed || !this.#newSessionOpen || this.#newSessionDraft === null) return;
    const choice = textValue(value);
    const draft = this.#newSessionDraft;
    const portsSnapshot = this.#portModel.getSnapshot();
    const ports = Array.isArray(portsSnapshot.ports) ? portsSnapshot.ports : [];
    const port = ports.find(item => item.path === choice || item.stableId === choice) ?? null;
    if (port === null) return;
    draft.path = textValue(port.path);
    draft.name = textValue(port.name) || draft.path;
    draft.stableId = textValue(port.stableId) || draft.path;
    draft.kind = port.kind === 'native' || port.kind === 'bridge' ? port.kind : 'unknown';
    draft.baudRate = draft.kind === 'native'
      ? DEFAULT_BAUD_RATE
      : (this.#settings.defaultBaudRate ?? DEFAULT_BAUD_RATE);
    draft.presencePolicy = 'strict';
    draft.autoReconnect = draft.kind === 'native' ? this.#settings.autoReconnect !== false : false;
    this.#publish();
  };

  updateNewSessionDraft = (patch) => {
    if (this.#disposed || this.#newSessionDraft === null || patch === null || typeof patch !== 'object') return;
    const draft = this.#newSessionDraft;
    if (Object.prototype.hasOwnProperty.call(patch, 'presencePolicy')) {
      const policy = normalizePresencePolicy(patch.presencePolicy);
      if (policy !== null) draft.presencePolicy = policy;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'baudRate')) {
      const baud = Number(patch.baudRate);
      if (Number.isInteger(baud) && baud > 0) draft.baudRate = baud;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'absenceTimeoutMs')) {
      const absence = Number(patch.absenceTimeoutMs);
      if (Number.isInteger(absence) && absence >= 0) draft.absenceTimeoutMs = absence;
    }
    this.#publish();
  };

  submitNewSession = () => {
    if (this.#disposed || !this.#newSessionOpen || this.#newSessionDraft === null) return Promise.resolve(null);
    if (this.#newSessionStep !== 'com') return Promise.resolve(null);
    const draft = this.#newSessionDraft;
    const path = textValue(draft.path);
    const stableId = textValue(draft.stableId);
    const presencePolicy = normalizePresencePolicy(draft.presencePolicy) ?? DEFAULT_PRESENCE_POLICY;
    let error = null;
    if (path === '' && presencePolicy !== 'intermittent') {
      error = normalizeError({ code: 'session/validation-failed', message: 'COM port path is required' }, 'session/validation-failed');
    } else if (presencePolicy === 'intermittent' && stableId === '') {
      error = normalizeError({ code: 'device/stable-id-required', message: 'intermittent presence requires a stableId' }, 'device/stable-id-required');
    }
    if (error !== null) {
      this.#draftStates.set(NEW_SESSION_CARD_ID, { state: 'error', error });
      this.#publish();
      return Promise.resolve({ ok: false, error });
    }
    const requestDraft = {
      ...draft,
      key: NEW_SESSION_CARD_ID,
      presencePolicy,
      path,
      stableId,
      autoReconnect: draft.autoReconnect === true || presencePolicy === 'intermittent',
    };
    const promise = this.#startOpen(NEW_SESSION_CARD_ID, requestDraft);
    return promise.then((result) => {
      if (result !== null && result !== undefined && result.ok === true && this.#newSessionOpen) {
        this.#newSessionOpen = false;
        this.#newSessionStep = 'choose';
        this.#newSessionDraft = null;
        this.#draftStates.delete(NEW_SESSION_CARD_ID);
        this.#publish();
      }
      return result;
    });
  };

  archiveActiveSession = async () => {
    const sessionId = this.#activeSessionId;
    if (this.#disposed || sessionId === null || this.#terminalArchiveNow === null) return null;
    try {
      const result = await Promise.resolve(this.#terminalArchiveNow({ sessionId }));
      const record = this.#sessions.get(sessionId);
      if (record !== undefined) {
        this.#markArchived(this.#historyKeyOf(record));
        this.#publish();
      }
      return result;
    } catch {
      return null;
    }
  };

  openHistoryRecord = async (historyKey) => {
    if (this.#disposed) return null;
    const entry = this.#history.find(item => item.key === historyKey) ?? null;
    if (entry === null) return null;
    const sessionId = textValue(entry.lastSessionId);
    this.#historyOpen = false;
    if (sessionId === '') {
      this.#archiveView = {
        open: true,
        loading: false,
        error: '该历史记录没有可用的会话记录',
        entry,
        archive: null,
      };
      this.#publish();
      return null;
    }
    if (this.#terminalArchive === null) {
      this.#archiveView = {
        open: true,
        loading: false,
        error: '当前 Host 不支持会话记录',
        entry,
        archive: null,
      };
      this.#publish();
      return null;
    }
    this.#archiveView = { open: true, loading: true, error: null, entry, archive: null };
    this.#publish();
    try {
      const result = await Promise.resolve(this.#terminalArchive({ sessionId }));
      const archive = result?.value?.archive ?? result?.archive ?? null;
      if (this.#disposed) return null;
      if (archive === null || typeof archive !== 'object') {
        this.#archiveView = {
          open: true,
          loading: false,
          error: '没有找到这次会话的记录',
          entry,
          archive: null,
        };
      } else {
        this.#archiveView = { open: true, loading: false, error: null, entry, archive };
      }
      this.#publish();
      return archive;
    } catch (error) {
      if (this.#disposed) return null;
      this.#archiveView = {
        open: true,
        loading: false,
        error: errorMessage(error),
        entry,
        archive: null,
      };
      this.#publish();
      return null;
    }
  };

  closeHistoryRecord = () => {
    if (this.#disposed || this.#archiveView === null) return;
    this.#archiveView = null;
    this.#publish();
  };

  openSshDevice = (entry) => {
    if (this.#disposed || entry === null || typeof entry !== 'object') return Promise.resolve(null);
    this.openSshLogin();
    this.updateSshForm({
      host: textValue(entry.host),
      user: textValue(entry.user),
      port: String(Number.isInteger(entry.port) ? entry.port : SSH_DEFAULT_PORT),
      identityFile: textValue(entry.identityFile),
      authMode: textValue(entry.profileId) !== ''
        ? 'managed'
        : (textValue(entry.identityFile) !== '' ? 'external' : 'legacy'),
      profileId: textValue(entry.profileId),
    });
    return this.submitSshLogin();
  };

  startHistorySession = (historyKey) => {
    if (this.#disposed) return Promise.resolve(null);
    const entry = this.#history.find(item => item.key === historyKey) ?? null;
    if (entry === null) return Promise.resolve(null);
    this.#historyOpen = false;
    if (entry.transport === 'ssh') {
      // Device-management SSH rows always open a fresh session; SSH is not
      // exclusive, so reuse would make the button look dead.
      this.openSshLogin();
      // Profiles are scoped; open the one the entry was recorded in instead of
      // the current project, otherwise a valid profile looks missing.
      this.#sshScopeOverride = {
        projectKey: typeof entry.projectKey === 'string' ? entry.projectKey : '',
        dshSessionId: typeof entry.dshSessionId === 'string' ? entry.dshSessionId : '',
      };
      this.updateSshForm({
        host: entry.host,
        user: entry.user,
        port: String(entry.port),
        identityFile: entry.identityFile,
        authMode: entry.profileId !== ''
          ? 'managed'
          : (entry.identityFile !== '' ? 'external' : 'legacy'),
        profileId: entry.profileId ?? '',
      });
      return Promise.resolve(this.submitSshLogin()).then(async (result) => {
        if (result?.ok !== false || result.error?.code !== 'ssh/profile-not-found') return result;
        // The profile may live in a different project scope than the entry
        // recorded; retry once with the current scope before giving up.
        this.openSshLogin();
        this.updateSshForm({
          host: entry.host,
          user: entry.user,
          port: String(entry.port),
          identityFile: entry.identityFile,
          authMode: 'managed',
          profileId: entry.profileId,
        });
        this.#sshScopeOverride = null;
        const scoped = await this.submitSshLogin();
        if (scoped?.ok !== false || scoped.error?.code !== 'ssh/profile-not-found') return scoped;
        // The profile no longer exists anywhere; fall back to the recorded
        // identity file (or the local agent) so the row is not dead.
        this.openSshLogin();
        this.updateSshForm({
          host: entry.host,
          user: entry.user,
          port: String(entry.port),
          identityFile: entry.identityFile,
          authMode: entry.identityFile !== '' ? 'external' : 'legacy',
          profileId: '',
        });
        return this.submitSshLogin();
      });
    }
    const active = [...this.#sessions.values()].find(record => this.#historyKeyOf(record) === entry.key);
    if (active !== undefined) {
      this.activateSession(active.id);
      return Promise.resolve({ ok: true, value: { session: sessionInfoOf(active) } });
    }
    const draft = {
      ...this.#defaultNewSessionDraft(),
      path: this.#resolveHistoryPath(entry),
      name: entry.label || entry.path,
      baudRate: entry.baudRate,
      kind: entry.kind,
      stableId: entry.stableId,
      presencePolicy: entry.presencePolicy,
      dataBits: entry.dataBits,
      parity: entry.parity,
      stopBits: entry.stopBits,
      flow: entry.flow,
      rts: entry.rts,
      dtr: entry.dtr,
      autoReconnect: entry.autoReconnect,
    };
    this.#newSessionOpen = true;
    this.#newSessionStep = 'com';
    this.#newSessionDraft = draft;
    this.#draftStates.delete(NEW_SESSION_CARD_ID);
    this.#expandedCardId = NEW_SESSION_CARD_ID;
    this.#expandedTouched = true;
    this.#activeCardId = NEW_SESSION_CARD_ID;
    this.#publish();
    return this.submitNewSession();
  };

  #firstDraftCard() {
    for (const card of this.#cards()) {
      if (card.sessionId !== null) continue;
      if (card.state === 'connecting') continue;
      return card.cardId;
    }
    return null;
  }

  setRailCollapsed = (value) => {
    if (this.#disposed) return;
    const collapsed = Boolean(value);
    if (collapsed === this.#railCollapsed) return;
    this.#railCollapsed = collapsed;
    this.#publish();
  };

  toggleRail = () => {
    this.setRailCollapsed(!this.#railCollapsed);
  };

  setLayout = (value) => {
    if (this.#disposed) return;
    const layout = LAYOUTS.includes(value) ? value : 'single';
    if (layout === this.#layout) return;
    this.#layout = layout;
    this.#recomputeSplit();
    this.#publish();
  };

  setSplitSession = (sessionId) => {
    if (this.#disposed) return;
    if (sessionId !== null && !this.#tabs.includes(sessionId)) return;
    this.#splitSessionId = sessionId === null ? null : sessionId;
    this.#recomputeSplit();
    this.#publish();
  };

  #recomputeSplit() {
    if (this.#layout === 'single') {
      this.#splitSessionId = null;
      return;
    }
    if (this.#activeSessionId === null && this.#tabs.length > 0) {
      this.#activeSessionId = this.#tabs[0];
    }
    const candidates = this.#tabs.filter(id => id !== this.#activeSessionId);
    if (this.#splitSessionId === this.#activeSessionId
      || this.#splitSessionId === null
      || !candidates.includes(this.#splitSessionId)) {
      this.#splitSessionId = candidates[0] ?? null;
    }
  }

  setSendMode = (value) => {
    if (this.#disposed) return;
    const mode = SEND_MODES.includes(value) ? value : 'composer';
    if (mode === this.#sendMode) return;
    this.#sendMode = mode;
    this.#persistPreference({ sendMode: mode });
    this.#publish();
  };

  toggleSendMode = () => {
    this.setSendMode(this.#sendMode === 'composer' ? 'cli' : 'composer');
  };

  setSettingsOpen = (value) => {
    if (this.#disposed) return;
    const open = Boolean(value);
    if (open === this.#settingsOpen) return;
    this.#settingsOpen = open;
    this.#publish();
  };

  toggleSettings = () => {
    this.setSettingsOpen(!this.#settingsOpen);
  };

  toggleFilters = (sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    if (this.#filterSessionId === record.id && record.filtersOpen) {
      record.filtersOpen = false;
      this.#filterSessionId = null;
    } else {
      for (const other of this.#sessions.values()) other.filtersOpen = false;
      record.filtersOpen = true;
      this.#filterSessionId = record.id;
    }
    this.#publish();
  };

  openFilters = (sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    for (const other of this.#sessions.values()) other.filtersOpen = false;
    record.filtersOpen = true;
    this.#filterSessionId = record.id;
    this.#publish();
  };

  closeFilters = () => {
    if (this.#disposed || this.#filterSessionId === null) return;
    const record = this.#sessions.get(this.#filterSessionId);
    if (record !== undefined) record.filtersOpen = false;
    this.#filterSessionId = null;
    this.#publish();
  };

  updateSessionDraft = (cardId, patch) => {
    if (this.#disposed || patch === null || typeof patch !== 'object') return;
    const found = this.#findDraftForCard(cardId);
    if (found === null) return;
    const draft = found.draft;
    if (Object.prototype.hasOwnProperty.call(patch, 'path')
      || Object.prototype.hasOwnProperty.call(patch, 'portId')) {
      const wanted = textValue(patch.portId) || textValue(patch.path);
      const portsSnapshot = this.#portModel.getSnapshot();
      const ports = Array.isArray(portsSnapshot.ports) ? portsSnapshot.ports : [];
      const port = ports.find(item => item.stableId === wanted || item.path === wanted) ?? null;
      if (port !== null) {
        draft.stableId = textValue(port.stableId) || port.path;
        draft.path = textValue(port.path);
        draft.name = textValue(port.name) || port.path;
        draft.kind = port.kind === 'native' || port.kind === 'bridge' ? port.kind : 'unknown';
        if (draft.kind === 'native') draft.baudRate = DEFAULT_BAUD_RATE;
      } else if (wanted !== '') {
        draft.path = wanted;
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'baudRate')) {
      const baud = Number(patch.baudRate);
      if (Number.isInteger(baud) && baud > 0) draft.baudRate = baud;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'dataBits')) {
      const bits = Number(patch.dataBits);
      if (bits === 5 || bits === 6 || bits === 7 || bits === 8) draft.dataBits = bits;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'parity')) {
      if (patch.parity === 'none' || patch.parity === 'even' || patch.parity === 'odd') {
        draft.parity = patch.parity;
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'stopBits')) {
      const stop = Number(patch.stopBits);
      if (stop === 1 || stop === 2) draft.stopBits = stop;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'flow')
      && (patch.flow === 'none' || patch.flow === 'rtscts')) {
      draft.flow = patch.flow;
    }
    for (const key of ['rts', 'dtr', 'autoReconnect']) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) draft[key] = patch[key] === true;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'presencePolicy')) {
      const policy = normalizePresencePolicy(patch.presencePolicy);
      if (policy !== null) draft.presencePolicy = policy;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'stableId')) {
      // The card identity stays keyed to the original port identity
      // (draft.key), so the stable ID can be edited or cleared freely.
      draft.stableId = textValue(patch.stableId);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'absenceTimeoutMs')) {
      const absence = Number(patch.absenceTimeoutMs);
      if (Number.isInteger(absence) && absence >= 0) draft.absenceTimeoutMs = absence;
    }
    if (Array.isArray(patch.reconnectDelaysMs)) {
      const delays = patch.reconnectDelaysMs
        .map(value => Number(value))
        .filter(value => Number.isInteger(value) && value > 0);
      if (delays.length > 0) draft.reconnectDelaysMs = delays;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'waitForDeviceMs')) {
      const wait = Number(patch.waitForDeviceMs);
      if (Number.isInteger(wait) && wait >= 0) draft.waitForDeviceMs = wait;
    }
    this.#publish();
  };

  setBaudRate = (value, sessionId) => {
    if (this.#disposed) return;
    const target = typeof sessionId === 'string' && sessionId !== ''
      ? sessionId
      : this.#activeCardId;
    if (target !== null) this.updateSessionDraft(target, { baudRate: value });
  };

  selectPort = (stableId) => {
    if (this.#disposed) return;
    const cardId = DRAFT_CARD_PREFIX + stableId;
    if (this.#drafts.has(stableId)) {
      this.setActiveCard(cardId);
    }
    if (typeof this.#portModel.select === 'function') this.#portModel.select(stableId);
  };

  #target(sessionId) {
    const id = typeof sessionId === 'string' && sessionId !== ''
      ? sessionId
      : this.#activeSessionId;
    if (id === null) return null;
    return this.#sessions.get(id) ?? null;
  }

  pause = (sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null || record.paused) return;
    record.paused = true;
    record.pendingLineCount = 0;
    this.#publish();
  };

  resume = (sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null || !record.paused) return;
    record.paused = false;
    record.pendingLineCount = 0;
    this.#publish();
  };

  togglePause = (sessionId) => {
    const record = this.#target(sessionId);
    if (record === null) return;
    if (record.paused) this.resume(record.id);
    else this.pause(record.id);
  };

  clear = (sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    record.lines = EMPTY_LINES;
    record.pendingLineCount = 0;
    record.selected.clear();
    record.copyStatus = '';
    this.#publish();
  };

  setAutoScroll = (value, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const autoScroll = Boolean(value);
    if (autoScroll === record.autoScroll) return;
    record.autoScroll = autoScroll;
    this.#publish();
  };

  toggleAutoScroll = (sessionId) => {
    const record = this.#target(sessionId);
    if (record === null) return;
    this.setAutoScroll(record.autoScroll === false, sessionId);
  };

  setShowTimestamps = (value) => {
    if (this.#disposed) return;
    const showTimestamps = Boolean(value);
    if (showTimestamps === (this.#settings.showTimestamps !== false)) return;
    this.#persistPreference({ showTimestamps });
    this.#publish();
  };

  toggleShowTimestamps = () => {
    this.setShowTimestamps(this.#settings.showTimestamps === false);
  };

  setShowLevel = (value) => {
    if (this.#disposed) return;
    const showLevel = Boolean(value);
    if (showLevel === (this.#settings.showLevel === true)) return;
    this.#persistPreference({ showLevel });
    this.#publish();
  };

  toggleShowLevel = () => {
    this.setShowLevel(this.#settings.showLevel !== true);
  };

  exportText = (sessionId) => {
    const record = this.#target(sessionId);
    if (record === null) return '';
    return record.lines.map(line => line.text).join('\n');
  };

  exportVisibleText = (sessionId) => {
    const record = this.#target(sessionId);
    if (record === null) return '';
    return this.#visibleLines(record).map(line => plainText(line.text)).join('\n');
  };

  setRawMode = (value, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const rawMode = Boolean(value);
    if (rawMode === record.rawMode) return;
    record.rawMode = rawMode;
    this.#persistPreference({ defaultRawMode: rawMode });
    this.#publish();
  };

  setParsedMode = (value, sessionId) => {
    this.setRawMode(!Boolean(value), sessionId);
  };

  setLevels = (levels, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const source = typeof levels === 'string'
      ? [levels]
      : Array.isArray(levels)
        ? levels
        : (levels && typeof levels[Symbol.iterator] === 'function' ? [...levels] : []);
    const normalized = [...new Set(source.map(normalizeLevel).filter(level => level !== null))];
    if (normalized.length === 0 || normalized.length === ESP_LEVELS.length) {
      record.levelFilter.clear();
    } else {
      record.levelFilter = new Set(normalized);
    }
    this.#publish();
  };

  setLevelFilter = (levels, sessionId) => {
    this.setLevels(levels, sessionId);
  };

  toggleLevel = (value, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const level = normalizeLevel(value);
    if (level === null) return;
    const active = record.levelFilter.size === 0
      ? new Set(ESP_LEVELS)
      : new Set(record.levelFilter);
    if (active.has(level)) active.delete(level);
    else active.add(level);
    if (active.size === 0 || active.size === ESP_LEVELS.length) record.levelFilter.clear();
    else record.levelFilter = active;
    this.#publish();
  };

  setTagFilter = (value, mode, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const tagFilter = typeof value === 'string' ? value : '';
    const tagMode = mode === 'exact' || mode === 'prefix' ? mode : record.tagMode;
    if (tagFilter === record.tagFilter && tagMode === record.tagMode) return;
    record.tagFilter = tagFilter;
    record.tagMode = tagMode;
    this.#publish();
  };

  setTagMode = (value, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const tagMode = value === 'exact' ? 'exact' : 'prefix';
    if (tagMode === record.tagMode) return;
    record.tagMode = tagMode;
    this.#publish();
  };

  setIncludeFilter = (value, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const includeFilter = typeof value === 'string' ? value : '';
    if (includeFilter === record.includeFilter) return;
    record.includeFilter = includeFilter;
    this.#publish();
  };

  setExcludeFilter = (value, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const excludeFilter = typeof value === 'string' ? value : '';
    if (excludeFilter === record.excludeFilter) return;
    record.excludeFilter = excludeFilter;
    this.#publish();
  };

  setInclude = (value, sessionId) => {
    this.setIncludeFilter(value, sessionId);
  };

  setExclude = (value, sessionId) => {
    this.setExcludeFilter(value, sessionId);
  };

  setSearch = (value, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const search = typeof value === 'string' ? value : '';
    if (search === record.search) return;
    record.search = search;
    this.#publish();
  };

  clearSearch = (sessionId) => {
    this.setSearch('', sessionId);
  };

  clearFilters = (sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    record.levelFilter.clear();
    record.tagFilter = '';
    record.tagMode = 'prefix';
    record.includeFilter = '';
    record.excludeFilter = '';
    record.search = '';
    this.#publish();
  };

  toggleLine = (target, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const id = this.#lineId(record, target);
    if (id === null) return;
    if (record.selected.has(id)) record.selected.delete(id);
    else record.selected.add(id);
    this.#publish();
  };

  selectLine = (target, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const id = this.#lineId(record, target);
    if (id === null || record.selected.has(id)) return;
    record.selected.add(id);
    this.#publish();
  };

  clearSelection = (sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null || record.selected.size === 0) return;
    record.selected.clear();
    this.#publish();
  };

  selectedText = (sessionId) => {
    const record = this.#target(sessionId);
    if (record === null) return '';
    return record.lines
      .filter(line => record.selected.has(line.id))
      .map(line => plainText(line.text))
      .join('\n');
  };

  copySelectedText = (sessionId) => this.copyText(sessionId);

  copyText = (sessionId) => {
    const record = this.#target(sessionId);
    if (record === null) return '';
    if (record.selected.size > 0) return this.selectedText(record.id);
    return this.#visibleLines(record).map(line => plainText(line.text)).join('\n');
  };

  /** Copy log with a timestamp prefix on every line (toolbar copy action). */
  copyLogText = (sessionId) => {
    const record = this.#target(sessionId);
    if (record === null) return '';
    const source = record.selected.size > 0
      ? record.lines.filter(line => record.selected.has(line.id))
      : this.#visibleLines(record);
    return source.map(line => {
      const stamp = formatHostTime(line.hostTime, '');
      const text = plainText(line.text);
      return stamp === '' ? text : `${stamp} ${text}`;
    }).join('\n');
  };

  getAiSummary = (options = {}, sessionId) => {
    const record = this.#target(sessionId);
    const requested = options && Object.prototype.hasOwnProperty.call(options, 'limit')
      ? Number(options.limit)
      : 100;
    const limit = Number.isFinite(requested) && requested > 0
      ? Math.min(500, Math.max(1, Math.floor(requested)))
      : 100;
    const isSshSession = record !== null && record.transport === 'ssh';
    const isoOrNone = value => {
      const date = hostTimeDate(value);
      return date === null ? 'none' : date.toISOString();
    };
    const presencePolicyLabel = record === null
      ? 'none'
      : (isSshSession ? 'n/a' : record.presencePolicy ?? DEFAULT_PRESENCE_POLICY);
    const presenceStableId = record === null
      ? 'none'
      : (isSshSession ? 'n/a' : (record.stableId || 'none'));
    const presenceState = record === null ? 'none' : (record.state || 'unknown');
    const presenceLastSeen = record === null || isSshSession ? null : record.lastSeen ?? null;
    const presenceOfflineSince = record === null || isSshSession ? null : record.offlineSince ?? null;
    const presenceReconnectAttempt = record === null || isSshSession
      ? null
      : record.reconnectAttempt ?? null;
    const header = [
      'IO Workbench AI Summary',
      `status: ${record === null ? 'no-session' : record.state || 'unknown'}`,
      `session: ${record === null ? 'none' : (record.transport === 'ssh' ? record.label : record.path) || record.id}`,
      `port: ${record === null ? 'none' : (record.transport === 'ssh' ? `${record.host}:${record.port}` : record.path) || 'none'}`,
      `path: ${record === null ? 'none' : (record.transport === 'ssh' ? record.label : record.path) || 'none'}`,
      `baudRate: ${record === null ? 'none' : (record.transport === 'ssh' ? 'n/a' : record.baudRate)}`,
      `kind: ${record === null ? 'none' : (record.transport === 'ssh' ? 'ssh' : record.kind)}`,
      'visibleLines: 0',
      'storedLines: 0',
      'totalMatches: 0',
      'flashLines: 0',
      'agentLines: 0',
      'humanLines: 0',
      'droppedLines: 0',
      'bytesPerSecond: 0',
      'linesPerSecond: 0',
      'truncated: false',
      `windowLimit: ${limit}`,
      'includedLines: 0',
      'omittedLines: 0',
      'timeRange: none - none',
      'ansi: preserved',
      `presencePolicy: ${presencePolicyLabel}`,
      `stableId: ${presenceStableId}`,
      `state: ${presenceState}`,
      `lastSeen: ${presenceLastSeen === null ? 'none' : presenceLastSeen}`,
      `lastSeenAt: ${isoOrNone(presenceLastSeen)}`,
      `offlineSince: ${presenceOfflineSince === null ? 'none' : presenceOfflineSince}`,
      `offlineSinceAt: ${isoOrNone(presenceOfflineSince)}`,
      `reconnectAttempt: ${presenceReconnectAttempt === null ? 'none' : presenceReconnectAttempt}`,
      `offlineForMs: ${record === null || isSshSession ? 0 : this.#offlineDurationMs(record)}`,
    ];
    if (record === null) {
      header.push('noActiveSession: true');
      header.push('message: No active session (无活动会话). 请先在 IO 工作台连接串口或使用 SSH 登录 / Connect a serial port or use SSH login in the IO Workbench first.');
      return header.join('\n');
    }
    const lines = this.#visibleLines(record);
    const totalLines = lines.length;
    const included = totalLines > limit ? lines.slice(totalLines - limit) : lines;
    const truncated = totalLines > limit;
    const formatNumber = value => {
      const number = Number(value);
      return Number.isFinite(number) ? String(number) : '0';
    };
    const firstTime = included.length > 0
      ? formatHostTime(included[0].hostTime, '--:--:--.---')
      : 'none';
    const lastTime = included.length > 0
      ? formatHostTime(included[included.length - 1].hostTime, '--:--:--.---')
      : 'none';
    header[7] = `visibleLines: ${totalLines}`;
    header[8] = `storedLines: ${record.lines.length}`;
    header[9] = `totalMatches: ${totalLines}`;
    header[10] = `flashLines: ${lines.filter(line => line.source === 'flash').length}`;
    header[11] = `agentLines: ${lines.filter(line => line.source === 'agent').length}`;
    header[12] = `humanLines: ${lines.filter(line => line.source === 'human' || line.direction === 'tx').length}`;
    header[13] = `droppedLines: ${formatNumber(record.droppedLines)}`;
    header[14] = `bytesPerSecond: ${formatNumber(record.bytesPerSecond)}`;
    header[15] = `linesPerSecond: ${formatNumber(record.linesPerSecond)}`;
    header[16] = `truncated: ${truncated}`;
    header[18] = `includedLines: ${included.length}`;
    header[19] = `omittedLines: ${Math.max(0, totalLines - included.length)}`;
    header[20] = `timeRange: ${firstTime} - ${lastTime}`;
    if (included.length === 0) return header.join('\n');
    return `${header.join('\n')}\n----\n${included.map(line => {
      const source = line.source === 'flash'
        ? '[flash] '
        : (line.source === 'agent'
          ? '[AI] '
          : (line.source === 'human' || line.direction === 'tx' ? '[human] ' : ''));
      return `[${formatHostTime(line.hostTime, '--:--:--.---')}] ${source}${line.text}`;
    }).join('\n')}`;
  };

  setCopyStatus = (status, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const next = status === 'copied' || status === 'ai-copied' || status === 'saved' || status === 'failed'
      ? status
      : '';
    if (record.copyTimer !== null && typeof clearTimeout === 'function') {
      clearTimeout(record.copyTimer);
    }
    record.copyTimer = null;
    record.copyStatus = next;
    if (next !== '' && typeof setTimeout === 'function') {
      record.copyTimer = setTimeout(() => {
        record.copyTimer = null;
        if (this.#disposed) return;
        record.copyStatus = '';
        this.#publish();
      }, COPY_TTL_MS);
    }
    this.#publish();
  };

  markSaved = (sessionId) => {
    this.setCopyStatus('saved', sessionId);
  };

  resolveApproval = async (decision, sessionId) => {
    if (this.#disposed) {
      return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
    }
    if (decision !== 'allow-once' && decision !== 'reject') {
      return { ok: false, error: { code: 'serialLog/invalid-decision', message: 'decision must be allow-once or reject' } };
    }
    const record = this.#target(sessionId);
    if (record === null) {
      return { ok: false, error: { code: 'serialLog/no-session', message: 'no active session' } };
    }
    if (isWriteBlockedState(record.state)) {
      return {
        ok: false,
        error: {
          code: record.state === 'ambiguous' ? 'device/ambiguous' : 'device/offline',
          message: 'device is offline; wait for it to wake before flashing',
        },
      };
    }
    const pending = record.pendingApproval;
    if (pending === null) {
      return { ok: false, error: { code: 'serialLog/no-approval', message: 'no pending approval' } };
    }
    if (record.approvalResolving) {
      return { ok: false, error: { code: 'serialLog/approval-busy', message: 'approval is already being submitted' } };
    }
    if (this.#resolveApprovalRpc === null) {
      record.approvalError = 'approval service is unavailable';
      this.#publish();
      return { ok: false, error: { code: 'serialLog/approval-unavailable', message: record.approvalError } };
    }
    const controller = new AbortController();
    record.approvalController = controller;
    record.approvalResolving = true;
    record.approvalError = '';
    this.#publish();
    try {
      const result = await Promise.resolve().then(() => this.#resolveApprovalRpc(
        { token: pending.token, decision },
        controller.signal,
      ));
      if (this.#disposed || controller.signal.aborted) {
        return { ok: false, error: { code: 'serialLog/approval-cancelled', message: 'approval request was cancelled' } };
      }
      if (result !== null && typeof result === 'object' && result.ok === true) {
        this.#setPendingApproval(record, null);
        record.approvalResolving = false;
        record.approvalError = '';
        this.#publish();
        return result;
      }
      const message = result && result.error && result.error.message
        ? result.error.message
        : 'approval request failed';
      record.approvalResolving = false;
      record.approvalError = message;
      this.#publish();
      return result && typeof result === 'object'
        ? result
        : { ok: false, error: { code: 'serialLog/approval-failed', message } };
    } catch (error) {
      if (this.#disposed || controller.signal.aborted) {
        return { ok: false, error: { code: 'serialLog/approval-cancelled', message: 'approval request was cancelled' } };
      }
      record.approvalResolving = false;
      record.approvalError = errorMessage(error);
      this.#publish();
      return { ok: false, error: { code: 'serialLog/approval-failed', message: record.approvalError } };
    } finally {
      if (record.approvalController === controller) record.approvalController = null;
      if (record.approvalResolving) {
        record.approvalResolving = false;
        this.#publish();
      }
    }
  };

  setPendingApproval = (value, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    this.#setPendingApproval(record, value);
    this.#publish();
  };

  #setPendingApproval(record, value) {
    const approval = normalizeApproval(value);
    record.pendingApproval = approval;
    record.approvalError = '';
    record.approvalResolving = false;
    this.#stopApprovalTimer(record);
    if (approval !== null) this.#startApprovalTimer(record);
  }

  #startApprovalTimer(record) {
    if (record.pendingApproval === null || record.pendingApproval.expiresAt === null) return;
    if (typeof setInterval !== 'function') return;
    record.approvalTimer = setInterval(() => {
      if (this.#disposed || record.pendingApproval === null) return;
      this.#publish();
    }, 1000);
    record.approvalTimer.unref?.();
  }

  #stopApprovalTimer(record) {
    if (record !== null && record.approvalTimer !== null && typeof clearInterval === 'function') {
      clearInterval(record.approvalTimer);
    }
    if (record !== null) record.approvalTimer = null;
  }

  updateSendDraft = (sessionId, patch) => {
    if (this.#disposed || patch === null || typeof patch !== 'object') return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const next = { ...record.sendDraft };
    if (Object.prototype.hasOwnProperty.call(patch, 'text')) {
      next.text = typeof patch.text === 'string' ? patch.text : '';
    }
    if (patch.mode === 'text' || patch.mode === 'hex') next.mode = patch.mode;
    if (patch.lineEnding === 'CRLF' || patch.lineEnding === 'LF'
      || patch.lineEnding === 'CR' || patch.lineEnding === 'none') {
      next.lineEnding = patch.lineEnding;
    }
    const requestedEncoding = patch.encoding ?? patch.charset;
    if (requestedEncoding === 'UTF-8' || requestedEncoding === 'ASCII') {
      next.encoding = requestedEncoding;
      next.charset = requestedEncoding;
    }
    record.sendDraft = Object.freeze(next);
    record.sendStatus = '';
    record.sendError = '';
    this.#publish();
  };

  setSessionDraft = (sessionId, patch) => {
    this.updateSendDraft(sessionId, patch);
  };

  send = (sessionId, override) => this.writeSession(sessionId, override);

  writeSession = async (sessionId, override = {}) => {
    if (this.#disposed) {
      return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
    }
    const record = this.#target(sessionId);
    if (record === null) {
      return { ok: false, error: { code: 'serialLog/no-session', message: 'no active session' } };
    }
    if (isWriteBlockedState(record.state)) {
      const code = record.state === 'ambiguous' ? 'device/ambiguous' : 'device/offline';
      record.sendStatus = 'error';
      record.sendError = code;
      this.#publish();
      return {
        ok: false,
        error: {
          code,
          message: record.state === 'ambiguous'
            ? 'multiple devices match; choose one before writing'
            : 'device is offline; waiting for it to wake',
        },
      };
    }
    if (this.#writeSession === null) {
      record.sendStatus = 'error';
      record.sendError = 'serialLog/write-unavailable';
      this.#publish();
      return { ok: false, error: { code: 'serialLog/write-unavailable', message: 'session/write is unavailable' } };
    }
    const draft = record.sendDraft;
    const options = override !== null && typeof override === 'object' ? override : {};
    let data;
    let encoding;
    if (record.transport === 'ssh') {
      const source = typeof options.text === 'string' ? options.text : draft.text;
      const ending = Object.prototype.hasOwnProperty.call(LINE_ENDINGS, options.lineEnding)
        ? options.lineEnding
        : 'CRLF';
      data = source + LINE_ENDINGS[ending];
      encoding = 'utf8';
    } else if (typeof options.data === 'string' && typeof options.encoding === 'string') {
      data = options.data;
      encoding = options.encoding;
      if (encoding !== 'utf8' && encoding !== 'hex' && encoding !== 'base64') {
        return { ok: false, error: { code: 'serialLog/invalid-encoding', message: 'encoding must be utf8, hex, or base64' } };
      }
    } else {
      const source = typeof options.text === 'string' ? options.text : draft.text;
      const mode = options.mode === 'hex' || options.mode === 'text' ? options.mode : draft.mode;
      if (mode === 'hex') {
        const hex = source.replace(/\s+/g, '');
        if (hex === '' || !/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) {
          record.sendStatus = 'error';
          record.sendError = 'serialLog/invalid-hex';
          this.#publish();
          return { ok: false, error: { code: 'serialLog/invalid-hex', message: 'invalid HEX payload' } };
        }
        data = hex;
        encoding = 'hex';
      } else {
        const ending = options.lineEnding ?? draft.lineEnding;
        const suffix = Object.prototype.hasOwnProperty.call(LINE_ENDINGS, ending)
          ? LINE_ENDINGS[ending]
          : '';
        data = source + suffix;
        const charset = options.charset === 'ASCII' || options.charset === 'UTF-8'
          ? options.charset
          : (draft.encoding ?? draft.charset);
        if (charset === 'ASCII' && !isAsciiText(data)) {
          record.sendStatus = 'error';
          record.sendError = 'serialLog/non-ascii';
          this.#publish();
          return {
            ok: false,
            error: {
              code: 'serialLog/non-ascii',
              message: 'ASCII mode only sends 7-bit ASCII characters',
            },
          };
        }
        encoding = 'utf8';
      }
    }
    if (data === '') {
      record.sendStatus = 'error';
      record.sendError = 'serialLog/empty-payload';
      this.#publish();
      return { ok: false, error: { code: 'serialLog/empty-payload', message: 'payload is empty' } };
    }
    const controller = new AbortController();
    record.sendStatus = 'sending';
    record.sendError = '';
    this.#publish();
    try {
      const result = await Promise.resolve().then(() => this.#writeSession(
        { sessionId: record.id, data, encoding },
        controller.signal,
      ));
      if (this.#disposed || controller.signal.aborted) {
        return { ok: false, error: { code: 'serialLog/write-cancelled', message: 'write was cancelled' } };
      }
      if (result !== null && typeof result === 'object' && result.ok === true) {
        const bytes = Number(result.value && result.value.bytesWritten);
        record.sendStatus = 'sent';
        record.sendError = '';
        record.sendDraft = Object.freeze({ ...record.sendDraft, text: '' });
        record.lastBytesWritten = Number.isFinite(bytes) ? Math.max(0, bytes) : null;
        this.#publish();
        return result;
      }
      const message = result && result.error && result.error.message
        ? result.error.message
        : 'write failed';
      record.sendStatus = 'error';
      record.sendError = message;
      this.#publish();
      return result && typeof result === 'object'
        ? result
        : { ok: false, error: { code: 'serialLog/write-failed', message } };
    } catch (error) {
      if (this.#disposed || controller.signal.aborted) {
        return { ok: false, error: { code: 'serialLog/write-cancelled', message: 'write was cancelled' } };
      }
      record.sendStatus = 'error';
      record.sendError = errorMessage(error);
      this.#publish();
      return { ok: false, error: { code: 'serialLog/write-failed', message: record.sendError } };
    }
  };

  openTerminalStream = (sessionId) => {
    if (this.#disposed || typeof sessionId !== 'string' || sessionId === '') return null;
    // `screen=1` requests the serialized screen snapshot before live bytes
    // and lets the Host skip the legacy raw replay for this subscriber.
    return this.#openWebSocket(
      `${SSH_TERMINAL_STREAM_PATH}?sessionId=${encodeURIComponent(sessionId)}&screen=1`,
    );
  };

  sendTerminalInput = (sessionId, data) => {
    if (this.#disposed) {
      return Promise.resolve({ ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } });
    }
    if (typeof data !== 'string' || data.length === 0) {
      return Promise.resolve({ ok: true, value: { bytesWritten: 0 } });
    }
    if (this.#terminalInput === null) {
      return Promise.resolve({
        ok: false,
        error: { code: 'ssh/terminal-input-unavailable', message: 'terminal input is unavailable' },
      });
    }
    try {
      return Promise.resolve(this.#terminalInput({ sessionId, data, encoding: 'utf8' }));
    } catch (error) {
      return Promise.resolve({ ok: false, error: errorFromThrow(error) });
    }
  };

  resizeTerminal = (sessionId, cols, rows) => {
    if (this.#disposed || this.#terminalResize === null) return Promise.resolve(null);
    try {
      return Promise.resolve(this.#terminalResize({ sessionId, cols, rows }));
    } catch (error) {
      return Promise.resolve({ ok: false, error: errorFromThrow(error) });
    }
  };

  getSettings = () => this.#settings;

  getSettingsDraft = () => this.#settingsDraft;

  /** Current SSH rollout mode: `terminal` or `legacy`. */
  getSshTerminalMode = () => normalizeSshTerminalMode(this.#settings.sshTerminalMode);

  updateSettingsDraft = (patch) => {
    if (this.#disposed || patch === null || typeof patch !== 'object') return;
    const next = { ...this.#settingsDraft };
    for (const key of SETTINGS_KEYS) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) next[key] = patch[key];
    }
    this.#settingsDraft = Object.freeze(next);
    this.#settingsStatus = Object.freeze({ type: 'idle', message: '' });
    this.#settingsError = '';
    this.#publish();
  };

  saveSettings = () => {
    if (this.#disposed) return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
    const draft = this.#settingsDraft;
    const numberOrValue = value => {
      if (typeof value !== 'string') return value;
      const trimmed = value.trim();
      return trimmed === '' ? value : Number(trimmed);
    };
    const booleanValue = value => value === true || value === 'true'
      ? true
      : (value === false || value === 'false' ? false : Boolean(value));
    const patch = {
      defaultBaudRate: numberOrValue(draft.defaultBaudRate),
      maxLines: numberOrValue(draft.maxLines),
      maxBytes: numberOrValue(draft.maxBytes),
      autoReconnect: booleanValue(draft.autoReconnect),
      defaultRawMode: booleanValue(draft.defaultRawMode),
      showTimestamps: booleanValue(draft.showTimestamps),
      showLevel: booleanValue(draft.showLevel),
      sessionScope: draft.sessionScope === 'project' ? 'project' : 'all',
      sendMode: draft.sendMode === 'cli' ? 'cli' : 'composer',
      sshTerminalMode: normalizeSshTerminalMode(draft.sshTerminalMode),
    };
    const result = typeof this.#settingsStore.save === 'function'
      ? this.#settingsStore.save(patch)
      : { ok: false, error: { code: 'serialLog/settings-storage-unavailable', message: 'settings storage is unavailable' } };
    if (!result || result.ok !== true) {
      const message = result && result.error && result.error.message
        ? result.error.message
        : 'settings could not be saved';
      this.#settingsStatus = Object.freeze({ type: 'error', message });
      this.#settingsError = message;
      this.#publish();
      return result;
    }
    this.#settings = result.value ?? (typeof this.#settingsStore.get === 'function' ? this.#settingsStore.get() : this.#settings);
    this.#settingsDraft = Object.freeze({ ...this.#settings });
    const rawMode = this.#settings.defaultRawMode === true;
    for (const record of this.#sessions.values()) {
      record.autoScroll = true;
      record.rawMode = rawMode;
    }
    this.#settingsStatus = Object.freeze({ type: 'saved', message: '' });
    this.#settingsError = '';
    this.#settingsLoadErrors = EMPTY_LINES;
    this.#sendMode = this.#settings.sendMode === 'cli' ? 'cli' : 'composer';
    this.#publish();
    return result;
  };

  #persistPreference(patch) {
    if (this.#disposed) return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
    const result = typeof this.#settingsStore.save === 'function'
      ? this.#settingsStore.save(patch)
      : { ok: false, error: { code: 'serialLog/settings-storage-unavailable', message: 'settings storage is unavailable' } };
    if (!result || result.ok !== true) {
      const message = result && result.error && result.error.message
        ? result.error.message
        : 'settings could not be saved';
      this.#settingsStatus = Object.freeze({ type: 'error', message });
      this.#settingsError = message;
      return result;
    }
    this.#settings = result.value ?? (typeof this.#settingsStore.get === 'function' ? this.#settingsStore.get() : this.#settings);
    this.#settingsDraft = Object.freeze({ ...this.#settings });
    this.#settingsStatus = Object.freeze({ type: 'idle', message: '' });
    this.#settingsError = '';
    this.#settingsLoadErrors = EMPTY_LINES;
    return result;
  }

  dispose = () => {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#stopSessionPolling();
    this.#stopPresenceTicker();
    this.#listController?.abort();
    this.#listController = null;
    this.#listRequest = null;
    this.#sshController?.abort();
    this.#sshController = null;
    this.#sshStatus = 'idle';
    this.#newSessionOpen = false;
    this.#newSessionStep = 'choose';
    this.#newSessionDraft = null;
    for (const controller of this.#openControllers.values()) controller.abort();
    for (const controller of this.#closeControllers.values()) controller.abort();
    this.#openControllers.clear();
    this.#closeControllers.clear();
    for (const record of this.#sessions.values()) {
      this.#closeSocket(record);
      this.#stopApprovalTimer(record);
      record.approvalController?.abort();
      record.approvalController = null;
      if (record.copyTimer !== null && typeof clearTimeout === 'function') {
        clearTimeout(record.copyTimer);
        record.copyTimer = null;
      }
    }
    this.#sessions.clear();
    this.#drafts.clear();
    this.#draftStates.clear();
    this.#opening.clear();
    this.#closing.clear();
    this.#tabs = [];
    this.#closedTabIds.clear();
    if (this.#portUnsubscribe !== null) {
      this.#portUnsubscribe();
      this.#portUnsubscribe = null;
    }
    this.#listeners.clear();
  };

  #visibleLines(record) {
    const visibleRaw = record.paused
      ? record.lines.slice(0, Math.max(0, record.lines.length - record.pendingLineCount))
      : record.lines;
    return Object.freeze(filterLogLines(visibleRaw, {
      levelFilter: [...record.levelFilter],
      tagFilter: record.tagFilter,
      tagMode: record.tagMode,
      includeFilter: record.includeFilter,
      excludeFilter: record.excludeFilter,
    }));
  }

  #lineId(record, target) {
    if (typeof target === 'number') {
      const byId = record.lines.find(line => line.id === target);
      if (byId !== undefined) return byId.id;
      const byIndex = record.lines[target];
      return byIndex === undefined ? null : byIndex.id;
    }
    if (target !== null && typeof target === 'object') {
      if (Number.isInteger(target.id) && record.lines.some(line => line.id === target.id)) return target.id;
      const byIndex = record.lines.indexOf(target);
      if (byIndex >= 0) return record.lines[byIndex].id;
      if (typeof target.text === 'string') {
        const byShape = record.lines.find(line => line.text === target.text && line.hostTime === target.hostTime);
        if (byShape !== undefined) return byShape.id;
      }
      return null;
    }
    return null;
  }

  #buildSessionView(record) {
    const isSsh = record.transport === 'ssh';
    const visibleLines = this.#visibleLines(record);
    const existingIds = new Set(record.lines.map(line => line.id));
    for (const id of record.selected) {
      if (!existingIds.has(id)) record.selected.delete(id);
    }
    const selectedLineIds = Object.freeze(record.lines
      .filter(line => record.selected.has(line.id))
      .map(line => line.id));
    const approval = record.pendingApproval;
    const countdown = approval === null
      ? { seconds: null, expired: false }
      : approvalCountdown(approval.expiresAt);
    record.approvalSecondsRemaining = countdown.seconds;
    record.approvalExpired = countdown.expired;
    return Object.freeze({
      id: record.id,
      transport: isSsh ? 'ssh' : 'serial',
      path: isSsh ? record.label : record.path,
      name: isSsh ? '' : (this.#portFor(record)?.name || ''),
      baudRate: isSsh ? 0 : record.baudRate,
      kind: isSsh ? 'ssh' : record.kind,
      stableId: record.stableId,
      presencePolicy: record.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
      absenceTimeoutMs: Number.isInteger(record.absenceTimeoutMs) ? record.absenceTimeoutMs : 0,
      reconnectDelaysMs: Array.isArray(record.reconnectDelaysMs)
        ? Object.freeze([...record.reconnectDelaysMs])
        : DEFAULT_RECONNECT_DELAYS_MS,
      lastSeen: record.lastSeen ?? null,
      offlineSince: record.offlineSince ?? null,
      reconnectAttempt: record.reconnectAttempt ?? null,
      offlineDurationMs: isSsh ? 0 : this.#offlineDurationMs(record),
      restoredAt: record.restoredAt ?? null,
      restoredFromPath: record.restoredFromPath ?? '',
      offlineExpected: isSsh ? false : isPresenceState(record.state),
      sendDisabled: isSsh ? false : isWriteBlockedState(record.state),
      flashDisabled: isSsh ? false : isWriteBlockedState(record.state),
      host: isSsh ? record.host : '',
      user: isSsh ? record.user : '',
      port: isSsh ? record.port : 0,
      label: isSsh ? record.label : '',
      identityFile: isSsh ? record.identityFile : '',
      terminal: isSsh && record.terminal === true,
      cols: isSsh ? record.cols : 0,
      rows: isSsh ? record.rows : 0,
      state: record.state,
      status: record.state,
      statusMessage: record.statusMessage,
      error: record.error,
      external: record.external,
      socketOpen: record.socket !== null,
      lines: record.paused
        ? Object.freeze(record.lines.slice(0, Math.max(0, record.lines.length - record.pendingLineCount)))
        : record.lines,
      visibleLines,
      filteredCount: visibleLines.length,
      lineCount: record.lines.length,
      pendingLines: record.paused ? record.pendingLineCount : 0,
      paused: record.paused,
      autoScroll: record.autoScroll,
      droppedLines: record.droppedLines,
      bytesPerSecond: record.bytesPerSecond,
      linesPerSecond: record.linesPerSecond,
      rawMode: record.rawMode,
      parsedMode: !record.rawMode,
      levelFilter: Object.freeze([...record.levelFilter]),
      levels: Object.freeze([...record.levelFilter]),
      tagFilter: record.tagFilter,
      tagMode: record.tagMode,
      includeFilter: record.includeFilter,
      excludeFilter: record.excludeFilter,
      search: record.search,
      selectedLineIds,
      selectedCount: selectedLineIds.length,
      copyStatus: record.copyStatus,
      externalSessionAttached: record.external,
      pendingApproval: approval,
      approvalError: record.approvalError,
      approvalResolving: record.approvalResolving,
      approvalSecondsRemaining: record.approvalSecondsRemaining,
      approvalExpired: record.approvalExpired,
      filterCount: sessionFilterCount(record),
      filtersOpen: record.filtersOpen,
      searchOpen: record.searchOpen,
      sendDraft: Object.freeze({ ...record.sendDraft }),
      sendStatus: record.sendStatus,
      sendError: record.sendError,
      lastBytesWritten: record.lastBytesWritten,
      dataBits: record.dataBits,
      parity: record.parity,
      stopBits: record.stopBits,
      flow: record.flow,
      rts: record.rts,
      dtr: record.dtr,
      autoReconnect: record.autoReconnect,
      maxLines: record.maxLines,
    });
  }

  #buildSnapshot() {
    this.#ensureExpanded();
    const cards = this.#cards();
    const sessions = [];
    const views = new Map();
    for (const record of this.#sessions.values()) {
      const view = this.#buildSessionView(record);
      sessions.push(view);
      views.set(record.id, view);
    }
    const activeRecord = this.#activeSessionId === null
      ? null
      : this.#sessions.get(this.#activeSessionId) ?? null;
    const activeView = activeRecord === null ? null : views.get(activeRecord.id);
    const filterRecord = this.#filterSessionId === null
      ? null
      : this.#sessions.get(this.#filterSessionId) ?? null;
    const portsSnapshot = this.#portModel.getSnapshot();
    const selectedPort = activeRecord === null
      ? this.#portForCard(this.#activeCardId)
      : this.#portFor(activeRecord);
    const selectedDraft = this.#activeCardId !== null && this.#activeCardId.startsWith(DRAFT_CARD_PREFIX)
      ? this.#drafts.get(this.#activeCardId.slice(DRAFT_CARD_PREFIX.length)) ?? null
      : null;
    const panes = this.#layout === 'single'
      ? (activeRecord === null ? [] : [activeRecord.id])
      : [activeRecord?.id, this.#splitSessionId]
        .filter(id => typeof id === 'string' && id !== '')
        // Keep a stable left/right order: activating the right pane must not
        // swap the two views, so order by the tab strip rather than by focus.
        .sort((left, right) => {
          const leftIndex = this.#tabs.indexOf(left);
          const rightIndex = this.#tabs.indexOf(right);
          return (leftIndex < 0 ? Number.MAX_SAFE_INTEGER : leftIndex)
            - (rightIndex < 0 ? Number.MAX_SAFE_INTEGER : rightIndex);
        });
    const mirror = activeView === null
      ? {}
      : {
        transport: activeView.transport,
        host: activeView.host,
        user: activeView.user,
        port: activeView.port,
        label: activeView.label,
        identityFile: activeView.identityFile,
        terminal: activeView.terminal,
        cols: activeView.cols,
        rows: activeView.rows,
        lines: activeView.lines,
        visibleLines: activeView.visibleLines,
        filteredCount: activeView.filteredCount,
        lineCount: activeView.lineCount,
        pendingLines: activeView.pendingLines,
        paused: activeView.paused,
        autoScroll: activeView.autoScroll,
        droppedLines: activeView.droppedLines,
        bytesPerSecond: activeView.bytesPerSecond,
        linesPerSecond: activeView.linesPerSecond,
        rawMode: activeView.rawMode,
        parsedMode: activeView.parsedMode,
        levelFilter: activeView.levelFilter,
        levels: activeView.levels,
        tagFilter: activeView.tagFilter,
        tagMode: activeView.tagMode,
        includeFilter: activeView.includeFilter,
        excludeFilter: activeView.excludeFilter,
        search: activeView.search,
        selectedLineIds: activeView?.selectedLineIds,
        selectedCount: activeView?.selectedCount,
        copyStatus: activeView?.copyStatus,
        externalSessionAttached: activeView?.external,
        pendingApproval: activeView?.pendingApproval,
        approvalError: activeView?.approvalError,
        approvalResolving: activeView?.approvalResolving,
        approvalSecondsRemaining: activeView?.approvalSecondsRemaining,
        approvalExpired: activeView?.approvalExpired,
        statusMessage: activeView?.statusMessage,
        error: activeView?.error,
        presencePolicy: activeView?.presencePolicy ?? DEFAULT_PRESENCE_POLICY,
        stableId: activeView?.stableId ?? '',
        lastSeen: activeView?.lastSeen ?? null,
        offlineSince: activeView?.offlineSince ?? null,
        reconnectAttempt: activeView?.reconnectAttempt ?? null,
        offlineDurationMs: activeView?.offlineDurationMs ?? 0,
        restoredAt: activeView?.restoredAt ?? null,
        restoredFromPath: activeView?.restoredFromPath ?? '',
        offlineExpected: activeView?.offlineExpected ?? false,
        sendDisabled: activeView?.sendDisabled ?? false,
        flashDisabled: activeView?.flashDisabled ?? false,
      };
    return {
      ...EMPTY_SERIAL_SNAPSHOT,
      ...mirror,
      status: activeRecord?.state ?? 'idle',
      session: sessionInfoOf(activeRecord),
      selectedPort,
      baudRate: activeRecord?.baudRate
        ?? selectedDraft?.baudRate
        ?? this.#settings.defaultBaudRate,
      sessions: Object.freeze(sessions),
      sessionCards: Object.freeze(cards),
      history: Object.freeze(this.#visibleArchivedHistory()),
      archivedHistory: Object.freeze(this.#visibleArchivedHistory()),
      recentHistory: Object.freeze(this.#visibleHistory()),
      overflowTabIds: Object.freeze([...this.#overflowTabIds]),
      historyBrowser: Object.freeze({
        open: this.#historyBrowser.open,
        selectedKey: this.#historyBrowser.selectedKey,
        entries: Object.freeze(this.#historyBrowserEntries()),
        archive: this.#historyBrowser.archive,
        loading: this.#historyBrowser.loading,
        error: this.#historyBrowser.error,
        archiveKey: this.#historyBrowser.archiveKey,
      }),
      reusableDevices: Object.freeze(this.#reusableDevices()),
      historyOpen: this.#historyOpen,
      archiveView: this.#archiveView,
      activeSessionId: this.#activeSessionId,
      activeCardId: this.#activeCardId,
      tabs: Object.freeze([...this.#tabs]),
      panes: Object.freeze(panes),
      layout: this.#layout,
      splitSessionId: this.#splitSessionId,
      sendMode: this.#sendMode,
      railCollapsed: this.#railCollapsed,
      settingsOpen: this.#settingsOpen,
      filterSessionId: this.#filterSessionId,
      filtersOpen: filterRecord !== null,
      filterSession: filterRecord === null ? null : views.get(filterRecord.id) ?? null,
      ports: Array.isArray(portsSnapshot.ports) ? portsSnapshot.ports : EMPTY_LINES,
      portsStatus: portsSnapshot.status,
      portsError: portsSnapshot.error,
      sessionListAvailable: this.#sessionListAvailable,
      sshFormOpen: this.#sshFormOpen,
      sshForm: this.#sshForm,
      sshStatus: this.#sshStatus,
      sshError: this.#sshError,
      sshAvailable: this.#sshAvailable,
      sshProfiles: Object.freeze([...this.#sshProfiles]),
      sshProfilesStatus: this.#sshProfilesStatus,
      sshProfilesError: this.#sshProfilesError,
      sshHostKeyChanges: Object.freeze([...this.#sshHostKeyChanges]),
      sshHostKeyNotice: this.#sshHostKeyNotice,
      settings: this.#settings,
      settingsDraft: this.#settingsDraft,
      sshTerminalMode: normalizeSshTerminalMode(this.#settings.sshTerminalMode),
      settingsStatus: this.#settingsStatus,
      settingsError: this.#settingsError,
      settingsLoadErrors: Object.freeze([...(Array.isArray(this.#settingsLoadErrors) ? this.#settingsLoadErrors : EMPTY_LINES)]),
      autoReconnect: activeRecord?.autoReconnect ?? this.#settings.autoReconnect !== false,
      maxLines: this.#settings.maxLines ?? SETTINGS_DEFAULTS.maxLines,
      maxBytes: this.#settings.maxBytes ?? SETTINGS_DEFAULTS.maxBytes,
    };
  }

  #publish() {
    if (this.#disposed) return;
    this.#snapshot = Object.freeze(this.#buildSnapshot());
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch {
        // A bad subscriber must not break the next frame.
      }
    }
  }
}

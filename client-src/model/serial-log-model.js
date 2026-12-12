import { normalizeLevel, parseEspLogLine, ESP_LEVELS } from '../../host/esp-log.js';
import { entryVisible, normalizeScopeLevel } from '../../host/project-scope.js';
import { textValue } from '../lib/values.js';
import { normalizeError, errorFromResult, errorFromThrow, normalizePorts } from '../lib/errors.js';
import { errorMessage, defaultSshDraftStorage } from '../lib/settings-helpers.js';
import { DEFAULT_BAUD_RATE, EMPTY_LINES, HISTORY_LINES_PER_SESSION, SETTINGS_DEFAULTS, SETTINGS_KEYS } from '../lib/settings-constants.js';
import { EMPTY_SERIAL_SNAPSHOT } from '../lib/snapshots.js';
import { EMPTY_GUARD } from '../lib/snapshots.js';
import { LOG_ROW_HEIGHT, trimmedScrollTop } from '../lib/log-viewport.js';
import {
  COPY_TTL_MS, DATA_NOTIFY_INTERVAL_MS, DEFAULT_PRESENCE_POLICY, DEFAULT_RECONNECT_DELAYS_MS, DRAFT_CARD_PREFIX,
  FREEZE_TIMEOUT_MS, LAYOUTS, LINE_ENDINGS,
  NEW_SESSION_CARD_ID, RESTORED_BANNER_TTL_MS, SEND_MODES, SSH_AUTH_MODES, SSH_DEFAULT_PORT, SSH_DRAFT_CARD_ID,
  SSH_DRAFT_STORAGE_KEY, SSH_LOGIN_DRAFT, SSH_PORT_MAX, SSH_PORT_MIN, SSH_TERMINAL_DEFAULT_COLS,
  SSH_TERMINAL_DEFAULT_ROWS, SSH_TERMINAL_STREAM_PATH, STREAM_SILENT_TIMEOUT_MS,
} from '../lib/model-constants.js';
import {
  capLines, filterLogLines, formatHostTime, hostTimeDate, isAsciiText, normalizeLine,
  normalizeLines, plainText,
} from '../lib/model-helpers.js';
import {
  normalizeSessionState, normalizePresencePolicy, presenceTimestamp, presenceAttempt, isPresenceState,
  isWriteBlockedState, normalizeTerminalInputState, normalizeSshProfile, normalizeSessionInfo, sessionInfoOf,
  draftSendState, sessionFilterCount,
} from '../lib/model-normalizers.js';
import { buildSessionView, lineId, visibleLines } from './session-view.js';
import { SshProfileModel } from './ssh-profile-model.js';
import { CardLayoutState } from './card-layout-state.js';
import { HistoryBrowserModel } from './history-browser-model.js';
import { ArchiveViewerModel } from './archive-viewer-model.js';
import { SerialLogDeviceStore } from './serial-log-device-store.js';
import { SerialLogHistoryStore } from './serial-log-history-store.js';
import { SerialLogSettingsStore } from './serial-log-settings-store.js';
import { SerialLogDeletedLedger } from './serial-log-deleted-ledger.js';

/**
 * The Client state layer for the workbench.
 *
 * This class is deliberately one object holding seven domains. The banner
 * comments below mark the boundaries, and this map is the navigation contract —
 * it says where a change belongs, not what is left to extract:
 *
 *   Ports and drafts      #portModel, #drafts, #draftStates, #newSessionDraft
 *   Session records       #sessions, #tabs, #closedTabIds, #openSocket, #handleFrame
 *   Cards and layout      #activeCardId, #cardLayout, #layout, #splitSessionId
 *   SSH login form        #sshForm, #sshStatus, #sshError, #sshAvailable, #sshController
 *   History and archive   #historyBrowserModel, #archiveView (records live in the store)
 *   Log view              #filterSessionId, selection, search, copy, export
 *   Settings              #settings, #settingsDraft
 *
 * These domains share `#publish()` and the session records, so splitting them
 * into separate objects would replace one readable class with several implicit
 * callback edges. The file is large; the structure is not unclear. Extracting a
 * domain is only worth it when it stops needing `#publish` and the records —
 * which is what `card-layout-state`, `ssh-profile-model`, `history-browser-model`
 * and `session-view` already do.
 *
 * `#cardLayout` is a value object, so a domain that wants to expand a card can
 * be handed it instead of owning the field.
 *
 * `#history` used to be the third shared field: a copy of `SerialLogHistoryStore`
 * that every mutation had to refresh by hand. It is gone — the store owns the
 * records and `#historyEntries()` reads through. A shared *field* became a
 * shared *query*.
 */
function normalizeGuardSnapshot(value) {
  const source = value !== null && typeof value === 'object' ? value : {};
  const enabled = source.enabled !== null && typeof source.enabled === 'object' ? source.enabled : {};
  const custom = Array.isArray(source.custom)
    ? source.custom.filter((item) => typeof item === 'string' && item.trim() !== '')
    : [];
  const counts = source.counts !== null && typeof source.counts === 'object' && !Array.isArray(source.counts)
    ? Object.fromEntries(Object.entries(source.counts).filter(([, count]) => Number.isInteger(count) && count >= 0))
    : {};
  const rules = Array.isArray(source.rules)
    ? source.rules.filter((rule) => rule !== null && typeof rule === 'object' && typeof rule.id === 'string')
    : [];
  return Object.freeze({
    enabled: Object.freeze({
      A: enabled.A !== false,
      B: enabled.B === true,
      C: enabled.C === true,
      custom: enabled.custom === true,
    }),
    custom: Object.freeze(custom),
    counts: Object.freeze(counts),
    rules: Object.freeze(rules),
  });
}

/**
 * 冻结期间仍然丢弃的帧类型：它们要么追加日志行、要么改速率/计数，都会引起
 * 重绘。`state` / `error` / `snapshot` 不在其中——断开结果必须收得到，失败回退
 * 也要靠新快照重新定基。
 */
const FROZEN_FRAME_TYPES = new Set(['data', 'event', 'stats', 'dropped']);

export class SerialLogModel {
  #portModel;
  #openSession;
  #closeSession;
  #writeSession = null;
  #sshTerminalOpen = null;
  #terminalInput = null;
  #terminalResize = null;
  #terminalActive = null;
  #lastNotifiedActiveSsh = null;
  #openWebSocket;
  #listSessions = null;
  #getCurrentSession = null;
  #settingsStore;
  #settings = SETTINGS_DEFAULTS;
  #settingsDraft = SETTINGS_DEFAULTS;
  /** 每个设置键的来源（user/missing/invalid/unavailable）；保留天数靠它区分「没设」与「设了 3」。 */
  #settingsSources = Object.freeze({});
  #settingsStatus = Object.freeze({ type: 'idle', message: '' });
  #settingsError = '';
  #settingsLoadErrors = EMPTY_LINES;
  #guard = EMPTY_GUARD;
  #guardClass = null;
  #guardGet = null;
  #guardSet = null;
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
  #cardLayout = null;
  #historyBrowserModel = null;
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
  #sshProfileModel = null;
  #draftStorage = null;
  #dshSessionId = null;
  #projectKey = null;
  #historyStore = null;
  #deviceStore = null;
  #deletedLedger = null;
  #sshScopeOverride = null;
  #archiveView = null;
  #terminalArchive = null;
  #terminalArchiveNow = null;
  #logSessionsList = null;
  #logPrune = null;
  #logRead = null;
  #logSettings = null;
  #newSessionOpen = false;
  #newSessionStep = 'choose';
  #newSessionDraft = null;
  #lineSeq = 1_000_000;
  #pollTimer = null;
  #presenceTimer = null;
  #now;
  #notifyTimer = null;
  #lastNotifyAt = 0;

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
    this.#sshTerminalOpen = typeof options.sshTerminalOpen === 'function'
      ? options.sshTerminalOpen
      : (typeof options.openSshTerminal === 'function' ? options.openSshTerminal : null);
    this.#terminalInput = typeof options.terminalInput === 'function' ? options.terminalInput : null;
    this.#terminalResize = typeof options.terminalResize === 'function' ? options.terminalResize : null;
    this.#terminalActive = typeof options.terminalActive === 'function' ? options.terminalActive : null;
    this.#terminalArchive = typeof options.terminalArchive === 'function' ? options.terminalArchive : null;
    this.#terminalArchiveNow = typeof options.terminalArchiveNow === 'function' ? options.terminalArchiveNow : null;
    this.#logSessionsList = typeof options.listLogSessions === 'function' ? options.listLogSessions : null;
    this.#logPrune = typeof options.pruneLogs === 'function' ? options.pruneLogs : null;
    this.#logRead = typeof options.readLogPage === 'function' ? options.readLogPage : null;
    this.#logSettings = typeof options.logSettings === 'function' ? options.logSettings : null;
    this.#listSessions = typeof options.listSessions === 'function' ? options.listSessions : null;
    this.#getCurrentSession = typeof options.getCurrentSession === 'function' ? options.getCurrentSession : null;
    this.#guardGet = typeof options.guardGet === 'function' ? options.guardGet : null;
    this.#guardSet = typeof options.guardSet === 'function' ? options.guardSet : null;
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
    this.#sshProfileModel = new SshProfileModel({
      list: typeof options.sshProfilesList === 'function' ? options.sshProfilesList : null,
      repair: typeof options.sshProfileRepair === 'function' ? options.sshProfileRepair : null,
      rotate: typeof options.sshProfileRotate === 'function' ? options.sshProfileRotate : null,
      update: typeof options.sshProfileUpdate === 'function' ? options.sshProfileUpdate : null,
      remove: typeof options.sshProfileDelete === 'function' ? options.sshProfileDelete : null,
      projectKey: this.#projectKey,
    });
    this.#sshProfileModel.subscribe(() => this.#publish());
    this.#cardLayout = new CardLayoutState();
    // 删除台账要在 HistoryBrowserModel 构造**之前**就位：构造时会把已记录的删除
    // 读进内存，刷新之后「已删除 vs 无记录」才有据可依。
    // 不传就自己建一个**带 localStorage** 的：传 null 等于台账永远空，刷新后
    // 又退回「无记录」——那正是评审点名的那个缺陷。
    this.#deletedLedger = options.deletedLedger ?? new SerialLogDeletedLedger();
    // 落盘日志的三条 RPC 都带调用方作用域：Host 只认从 `dshSessionId` 推出的项目，
    // 界面把当前会话 id 一起发过去，所以不传 projectKey 也不会被当成默认项目。
    const withScope = (payload) => ({
      ...(payload ?? {}),
      ...this.#scopeRequest(),
    });
    this.#historyBrowserModel = new HistoryBrowserModel({
      entries: () => this.#historyBrowserEntries(),
      fetchArchive: this.#terminalArchive,
      onChange: () => this.#publish(),
      // The Host reported the record gone, so the row goes too instead of
      // sitting there opening onto "record not found" forever.
      onMissing: (key) => {
        if (this.#historyStore !== null && typeof this.#historyStore.remove === 'function') {
          this.#historyStore.remove(key);
        }
      },
      listLogSessions: this.#logSessionsList === null
        ? null
        : () => this.#logSessionsList(withScope({})),
      pruneLogs: this.#logPrune === null
        ? null
        : request => this.#logPrune(withScope(request)),
      viewer: new ArchiveViewerModel({
        onChange: () => this.#publish(),
        fetchPage: this.#logRead === null ? null : request => this.#logRead(withScope(request)),
        fetchSettings: this.#logSettings === null ? null : () => this.#logSettings(withScope({})),
      }),
      // 设置项「日志保留天数」的**真实读者**：只有用户显式设置过才下发。
      // 「键不存在 / 读异常 / 值非法」都不是用户表态，必须返回 null，让 Host 用自己
      // 生效的值；前端默认 3 绝不能被当成用户设置发出去（评审实测过这个缺陷）。
      readRetentionDays: () => this.#readRetentionDays(),
      deletedLedger: this.#deletedLedger,
    });
    this.#historyStore = options.historyStore ?? new SerialLogHistoryStore(null);
    // Devices and session history are separate lifetimes: 设备管理 owns its
    // rows, history owns its logs. They briefly share a store, which made
    // deleting a history row forget the device.
    this.#deviceStore = options.deviceStore ?? new SerialLogDeviceStore(null);
    this.#seedDevicesFromHistory();
    if (typeof this.#settingsStore.load === 'function') this.#settingsStore.load();
    const stored = this.#settingsStore.get() || {};
    this.#settingsSources = this.#readSettingsSources();
    const settings = Object.freeze({
      ...SETTINGS_DEFAULTS,
      ...stored,
      sendMode: stored.sendMode === 'cli' ? 'cli' : 'composer',
    });
    this.#settings = settings;
    this.#settingsDraft = Object.freeze(this.#draftOf(settings));
    const loadErrors = typeof this.#settingsStore.getErrors === 'function'
      ? this.#settingsStore.getErrors()
      : EMPTY_LINES;
    this.#settingsLoadErrors = Array.isArray(loadErrors) ? loadErrors : EMPTY_LINES;
    this.#draftStorage = options.draftStorage ?? defaultSshDraftStorage();
    this.#restoreSshDraft();
    this.#sendMode = settings.sendMode;
    this.#snapshot = Object.freeze(this.#buildSnapshot());
    if (this.#guardGet !== null) void this.refreshGuard();
  }

  getSnapshot = () => this.#snapshot;

  /**
   * 从 store 读每个键的来源。老 store 没有 `getSources` 时返回空对象——调用方按
   * 「不知道来源」处理，绝不把它当成用户设置。
   */
  #readSettingsSources() {
    if (typeof this.#settingsStore.getSources !== 'function') return Object.freeze({});
    const sources = this.#settingsStore.getSources();
    return sources !== null && typeof sources === 'object'
      ? Object.freeze({ ...sources })
      : Object.freeze({});
  }

  /** 保留天数的来源：user / unset / invalid / unreadable。 */
  #retentionSource() {
    const source = this.#settingsSources.logRetentionDays;
    if (source === 'user') return 'user';
    if (source === 'invalid') return 'invalid';
    if (source === 'unavailable') return 'unreadable';
    return 'unset';
  }

  /** 只有用户显式设置过才返回数字；其余一律 null（让 Host 用自己生效的值）。 */
  #readRetentionDays() {
    if (this.#retentionSource() !== 'user') return null;
    const value = this.#settings.logRetentionDays;
    return Number.isInteger(value) ? value : null;
  }

  /** 设置草稿：未设置/非法/读不到时，保留天数在框里是空（null），不是一个默认 3。 */
  #draftOf(settings) {
    const draft = { ...settings };
    if (this.#retentionSource() !== 'user') draft.logRetentionDays = null;
    return draft;
  }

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
      if (this.#sshProfileModel.canList) void this.refreshSshProfiles();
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

  // ──── Ports and drafts ────────────────────────────────────────────────────────────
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
            result = await Promise.resolve().then(() => this.#listSessions(this.#scopeRequest(), controller.signal));
          } catch (error) {
            result = { ok: false, error: errorFromThrow(error) };
          }
        }
        if (result !== null && result.ok === true) {
          this.#sessionListAvailable = true;
          const value = result.value ?? {};
          // The Host resolves the caller's project from its own session store
          // and reports it back. Adopt it: otherwise the client compares
          // `session/list` results against a key it never learned and rejects
          // sessions the Host just approved.
          this.#adoptProjectKey(value);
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
          // `session/current` is the fallback when `session/list` is missing: it
          // can teach the key, but it must never override the authoritative one.
          if (this.#projectKey === null) this.#adoptProjectKey(value);
          const raw = value.session === undefined ? value.activeSession : value.session;
          if (raw !== null && raw !== undefined) {
            this.#adopt(raw, {
              external: true,
              activateOnFirst: true,
              projectKey: value.projectKey,
            });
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
    // A different caller can live in a different project. Drop the key before
    // re-listing: sending the previous project's key would let the Host fall
    // back to it whenever it cannot resolve the new session, and every local
    // consumer would keep showing the previous project until the answer lands.
    this.#projectKey = null;
    // Do not rebuild every session view here. The main view has just switched,
    // so this publish only drops the previous project's scoped lists; the new
    // scope's list is fetched after the switch has painted.
    this.#listController?.abort();
    this.#listController = null;
    this.#listRequest = null;
    this.#publishLight({
      projectKey: null,
      reusableDevices: EMPTY_LINES,
      history: EMPTY_LINES,
      archivedHistory: EMPTY_LINES,
      recentHistory: EMPTY_LINES,
      historyBrowser: Object.freeze({
        ...(this.#snapshot.historyBrowser ?? {}),
        entries: EMPTY_LINES,
        selectedKey: null,
        archive: null,
        loading: true,
      }),
    });
    // A macrotask, not a microtask: the conversation switch paints first, then
    // the Host round-trip and the full snapshot rebuild run. The SSH profile
    // scope follows the adopted key inside refreshSessions, so it is not reset
    // to null here.
    setTimeout(() => {
      if (this.#disposed || this.#dshSessionId !== next) return;
      void this.refreshSessions();
    }, 0);
  };

  /**
   * The panel's project. The Host's `session/list` filters by it, so a change
   * has to re-list: `#reconcileSessions` then drops every record the Host no
   * longer reports for the new scope, which is what stops the previous
   * project's sessions from lingering in the rail and tab strip.
   */
  setProjectKey = (projectKey) => {
    if (this.#disposed) return;
    const next = typeof projectKey === 'string' && projectKey.trim() !== '' ? projectKey.trim() : null;
    if (next === this.#projectKey) return;
    this.#projectKey = next;
    this.#sshProfileModel.setProjectKey(next);
    // A list already in flight was asked with the old scope; drop it rather
    // than letting its answer reconcile against the new one.
    this.#listController?.abort();
    this.#listController = null;
    this.#listRequest = null;
    void this.refreshSessions();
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
    this.#publish();
    return true;
  };

  pollCurrentSession = () => this.refreshSessions();

  /**
   * Resubscribe this session's log stream.
   *
   * A new WebSocket is answered with a fresh snapshot of the bounded ring
   * buffer and a restarted `streamSeq` baseline, so the dropped range is
   * rebuilt from what the Host still holds. This is the notice's action.
   *
   * 缺口不在这里清：只有新快照到达（`#trackStreamAccounting` 的快照分支）才算
   * 重新定基。开流失败时提示必须原地保留，否则一次失败的重载会把唯一证据抹掉。
   *
   * 冻结期间不许手动重载：重载会把新快照整段换进面板，等于解冻刷新，与
   * 「正在断开…（已停止刷新）」自相矛盾。失败回退走的是先解冻再重载的路径。
   */
  reloadStream = (sessionId) => {
    if (this.#disposed) return false;
    const record = this.#sessions.get(typeof sessionId === 'string' ? sessionId : '') ?? null;
    if (record === null) return false;
    if (record.streamFrozen === true) return false;
    // 先开新流、拿到 socket 才关旧流：开不起来时旧流还在出数据，不会出现
    // 「旧流被掐死、新流没起来、界面却写着已恢复刷新」的面板。
    const attached = this.#attachSocket(record, record.socket);
    if (attached === null) {
      // 旧连接还在：它的计数基线必须原样留着，否则下一帧会被当成新连接，
      // 冻结窗口里被跳过的行就没人报了。
      this.#publish();
      return false;
    }
    // 新连接从新基线开始；累计缺口等它的快照说话（快照分支重新定基）。
    record.streamSeq = null;
    record.streamLines = null;
    record.streamDroppedFrames = null;
    this.#publish();
    return true;
  };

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
      let dirty = false;
      for (const record of this.#sessions.values()) {
        // 冻结期间不再刷新：静默计时的任何变化都只会换来一次没有意义的 repaint。
        if (record.streamFrozen === true) continue;
        if (isPresenceState(record.state) || record.state === 'reconnecting') dirty = true;
        // B1：连接期间 Host 每秒一帧 stats 心跳，所以「多久没收到帧」是干净判据。
        // 秒数每秒递增，静默期间每秒刷新一次这条提示，不是每帧。
        const silentMs = this.#streamSilentMs(record);
        if (silentMs !== record.streamSilentMs) {
          record.streamSilentMs = silentMs;
          dirty = true;
        }
      }
      if (dirty) this.#publish();
    }, 1000);
    this.#presenceTimer.unref?.();
  }

  /** 距最后一次收到帧多久；只有 `connected` 且开流中才算静默。 */
  #streamSilentMs(record) {
    // SSH 的 transcript 流没有每秒 stats 心跳，空闲是正常输出节奏；
    // 静默判据只对串口会话成立（它的心跳是每秒一帧）。
    if (record.transport === 'ssh') return 0;
    if (record.state !== 'connected' || record.socket === null) return 0;
    if (!Number.isFinite(record.streamLastFrameAt)) return 0;
    const elapsed = this.#now() - record.streamLastFrameAt;
    return elapsed >= STREAM_SILENT_TIMEOUT_MS ? elapsed : 0;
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

  /**
   * Adopt the project key the Host reported for this caller. This is the only
   * way `#projectKey` becomes known (besides an explicit `setProjectKey`): the
   * client never derives one from the browser environment.
   */
  #adoptProjectKey(value) {
    if (value === null || typeof value !== 'object') return;
    const projectKey = value.projectKey;
    if (typeof projectKey !== 'string' || projectKey === '' || projectKey === this.#projectKey) return;
    this.#projectKey = projectKey;
    this.#sshProfileModel.setProjectKey(projectKey);
  }

  /**
   * The scope an RPC carries. `dshSessionId` is the authoritative half: the Host
   * derives the project from its own session store, so a panel that never
   * learned its workspace still acts in the right one. The key is only sent
   * once the Host has reported it — the client never invents one.
   */
  #scopeRequest() {
    const request = { scopeLevel: normalizeScopeLevel(this.#settings.scopeLevel) };
    if (this.#projectKey !== null) request.projectKey = this.#projectKey;
    if (this.#dshSessionId !== null) request.dshSessionId = this.#dshSessionId;
    return request;
  }

  /** The same scope, as a stream query string. */
  #scopeQuery() {
    const query = this.#projectKey === null ? '' : `&projectKey=${encodeURIComponent(this.#projectKey)}`;
    return this.#dshSessionId === null ? query : `${query}&dshSessionId=${encodeURIComponent(this.#dshSessionId)}`;
  }

  #historyKeyOf(record) {
    return record.transport === 'ssh'
      ? `ssh:${record.id}`
      : `serial:${record.id || record.stableId || record.path}`;
  }

  /**
   * Project isolation is a hard rule, not a preference: a session recorded in
   * another project must never be listed, opened or reused here.
   *
   * `#projectKey` is a Host fact, adopted from `session/list`. Until it has
   * arrived the panel cannot tell whose records it is holding, so it shows
   * none: an unknown scope is never widened to the default project or to
   * every project. This is the one predicate every consumer goes through;
   * none of them handles "unknown" on its own.
   */
  #visibleInScope(entry) {
    if (entry === null || typeof entry !== 'object') return false;
    const level = normalizeScopeLevel(this.#settings.scopeLevel);
    if (level === 'project' && this.#projectKey === null) return false;
    return entryVisible(entry, {
      level,
      projectKey: this.#projectKey,
      dshSessionId: this.#dshSessionId,
    });
  }

  #visibleHistory() {
    return this.#historyEntries().filter(entry => this.#visibleInScope(entry));
  }

  /**
   * An entry that can never produce a detail pane does not belong in the
   * history list. This gate is deliberately on the browser projection, not on
   * `#visibleHistory()`: the rail's reusable-device list reads the same
   * records and must keep a device the moment it is seen, whether or not the
   * session ever produced output.
   */
  #historyIsDisplayable(entry) {
    if (entry.transport === 'ssh' && entry.terminal === true) return entry.lastSessionId !== '';
    return Array.isArray(entry.lines) && entry.lines.length > 0;
  }

  #visibleArchivedHistory() {
    return this.#visibleHistory().filter(entry => entry.archivedAt !== null);
  }

  /** History browser shows closed sessions only; a live session is not history. */
  #historyBrowserEntries() {
    return this.#visibleHistory().filter(entry =>
      this.#historyIsDisplayable(entry)
      && (entry.archivedAt !== null
        || (entry.lastSessionId !== '' && !this.#sessions.has(entry.lastSessionId))));
  }

  /**
   * The device identity a record belongs to. Two sessions on the same COM port
   * or the same SSH endpoint are one device; the session id is not the key.
   */
  #deviceKeyOf(entry) {
    if (entry === null || typeof entry !== 'object') return '';
    return entry.transport === 'ssh'
      ? `ssh:${entry.profileId || entry.identityFile || 'legacy'}:${entry.user}@${entry.host}:${entry.port}`
      : `serial:${entry.stableId || entry.path}`;
  }

  /**
   * 设备管理 reads the device store, not session history. Deleting a history
   * row must not make the device disappear, and deleting a device must not
   * erase the logs of the sessions it was used in.
   */
  #reusableDevices() {
    if (this.#deviceStore === null) return [];
    const ports = Array.isArray(this.#portModel?.getSnapshot?.()?.ports)
      ? this.#portModel.getSnapshot().ports
      : [];
    return this.#deviceStore.list()
      .filter(entry => this.#visibleInScope(entry))
      .map((entry) => {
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

  /** First run after the split: keep whatever 设备管理 already showed. */
  #seedDevicesFromHistory() {
    if (this.#deviceStore === null || this.#deviceStore.isInitialized()) return;
    const history = this.#historyEntries();
    if (history.length === 0) return;
    // Oldest first so the newest record wins the device's `lastUsedAt`.
    for (const entry of [...history].reverse()) this.#rememberDevice(entry);
  }

  #rememberDevice(entry) {
    if (this.#deviceStore === null || entry === null || typeof entry !== 'object') return;
    const key = this.#deviceKeyOf(entry);
    if (key === '') return;
    this.#deviceStore.remember({ ...entry, key });
  }

  /**
   * The history records. `SerialLogHistoryStore` owns them; this is a read,
   * not a cached copy, so no mutation has to remember to refresh anything.
   */
  #historyEntries() {
    return typeof this.#historyStore?.list === 'function' ? this.#historyStore.list() : [];
  }

  #markArchived(key, at = this.#now()) {
    if (this.#historyStore === null || typeof this.#historyStore.markArchived !== 'function') return;
    this.#historyStore.markArchived(key, at);
  }

  #deviceLabelFor(record) {
    if (record.transport !== 'ssh') return record.name || record.path || record.stableId || '';
    const profile = this.#sshProfileModel.profiles.find(entry => entry.id === record.profileId) ?? null;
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
    this.#historyStore.remember(entry);
    this.#rememberDevice(entry);
  }

  // ──── Session records and stream frames ───────────────────────────────────────────
  #adopt(raw, options = {}) {
    const normalized = normalizeSessionInfo(raw);
    if (normalized === null) return null;
    let projectKey = normalized.projectKey;
    if (projectKey === '') {
      // An open response describes the device, not its provenance: a session
      // this panel opened inherits the scope it was opened in. Any other
      // response has to state the key itself.
      if (options.openedHere === true) projectKey = this.#projectKey ?? '';
      else if (typeof options.projectKey === 'string') projectKey = options.projectKey;
    }
    const info = { ...normalized, projectKey };
    // One predicate for every path into the model — list, current, attach,
    // open — so no path can skip project isolation.
    if (!this.#visibleInScope(info)) return null;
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
      this.#cardLayout.expandedId = record.id;
      this.#cardLayout.touched = true;
    }
    // Auto-expand only the first card of a fresh model. Once the user has
    // touched the rail, stream frames must never re-open a collapsed card.
    if (created && !this.#cardLayout.touched && this.#cardLayout.expandedId === null) {
      this.#cardLayout.expandedId = record.id;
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
      hexView: false,
      // 视口渲染只画看得见的行，所以界面必须把「滚到哪、视口多高、行高多少」报
      // 回来：行高固定，`logScrollTop ÷ 行高` 就是屏幕首行下标。0 表示还没量过。
      logScrollTop: 0,
      logViewportHeight: 0,
      // 行高由界面按真实 DOM 复核，CSS 被覆盖（主题/用户样式）时几何跟着实测值走。
      logRowHeight: LOG_ROW_HEIGHT,
      // 环形缓冲满时最老的 k 行被裁掉：视口按 scrollTop 定位，前面少了 k 行就要
      // 把滚动位置一起往回挪，读者才不会觉得内容自己在动。token 只在真裁掉行时
      // 递增，面板靠它决定要不要把修正后的位置写回 DOM。
      logTrimToken: 0,
      // True while the paint follows the newest line; false once the human
      // scrolls up. 几何本身只看 scrollTop，这个标志只决定「要不要贴住尾部」。
      logFollow: true,
      droppedLines: 0,
      // 流连续性基线（见 #trackStreamAccounting）：当前 WebSocket 的累计计数，
      // 以及这条连接因 Host 背压丢掉的行数。换连接时由快照重新定基。
      streamSeq: null,
      streamLines: null,
      streamGapLines: 0,
      // 上一次送达帧里的 Host 丢弃帧数：用来识别“被丢的不只是计数的 data/stats，
      // 还有不带行的 state 帧”，那意味着状态/错误原因可能不同步。
      streamDroppedFrames: null,
      streamStateStale: false,
      // 点「断开」那一刻就冻结（见 closeSession）：冻结期间 data/event/stats/
      // dropped 只计数、不落盘也不重绘；state/error/snapshot 照收。
      streamFrozen: false,
      // 冻结窗口里被拒收的帧数与行数：帧数是界面上的事实（「已跳过 N 帧」），
      // 行数只用于恢复时和快照对账，不上界面、也不折成缺口。
      frozenFrames: 0,
      frozenLines: 0,
      // 点下去那一刻面板已有的行数与 Host 已报的环形缓冲丢失数：恢复后拿快照
      // 对账用，用来判断「快照是否补回了冻结窗口」而不是凭空报一个缺口。
      frozenLinesAtFreeze: 0,
      frozenDroppedBefore: 0,
      // 冻结窗口的对账结论：pending（等快照）/ recovered（快照补齐）/ missing
      // （Host 自己报了永久丢失，数字以它为准）/ unknown（决断不了，只给无数字提示）。
      frozenReconcile: null,
      // 关闭失败后保留失败原因：会话其实还活着，界面据此显示恢复结果。
      closeFailure: null,
      // 冻结超时的兜底定时器：宿主卡死/链路断了就永远不回话，界面不能陪它一起
      // 冻着。每次点「断开」重置同一个定时器，不叠加。
      freezeTimer: null,
      // 关闭结局：只有关闭 RPC 的结果才写（'closed' / 'failed'）。冻结兜底超时
      // 用它分辨「真收尾了」与「只是日志流自己掉了」。
      closeOutcome: null,
      // 最后一次收到任何帧的时间：没有帧就没有证据，B1 的静默判据靠它。
      streamLastFrameAt: null,
      streamSilentMs: 0,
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
    this.#attachSocket(record, null);
  }

  /**
   * 装一条新流；`previous` 是它要顶替的旧流。新流建好之前不动旧的：开流失败时
   * 旧流仍在出数据，面板不会出现「一条流都没有」的静默状态。
   */
  #attachSocket(record, previous) {
    let socket;
    try {
      socket = this.#openWebSocket('/serialLog/stream?sessionId=' + encodeURIComponent(record.id)
        + this.#scopeQuery());
    } catch (error) {
      record.error = normalizeError({
        code: 'serialLog/stream-open-failed',
        message: errorMessage(error),
      }, 'serialLog/stream-open-failed');
      record.state = 'error';
      return null;
    }
    if (!socket
      || typeof socket.addEventListener !== 'function'
      || typeof socket.close !== 'function') {
      record.error = normalizeError({ code: 'serialLog/stream-invalid' }, 'serialLog/stream-invalid');
      record.state = 'error';
      return null;
    }
    record.socket = socket;
    // 静默计时从“开流”起算：一条从来没送来过任何帧的流同样要被判为中断，
    // 否则最坏的情况（订阅后一帧都没有）反而不会提示。
    record.streamLastFrameAt = this.#now();
    record.streamSilentMs = 0;
    socket.addEventListener('open', () => {
      if (this.#disposed || record.socket !== socket) return;
      // 握手可能比开流慢很多：静默计时从「真正连上」重新起算，否则慢握手会
      // 一上来就被判成 3 s 没帧。
      record.streamLastFrameAt = this.#now();
      record.streamSilentMs = 0;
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
      // 恢复后换上的新流又倒了：提示必须跟着改口，不能留着「已恢复刷新」。
      if (record.closeFailure !== null && record.closeFailure.recovery === 'resumed') {
        record.closeFailure = Object.freeze({ ...record.closeFailure, recovery: 'recovery-failed' });
      }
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
    // 新流已经挂好，旧流才关：它的监听器用 socket 身份守卫，之后的帧一律忽略。
    if (previous !== null && previous !== undefined && previous !== socket) {
      try { previous.close(); } catch { /* the carrier may already be closed */ }
    }
    return socket;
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

    // 冻结（点了「断开」、宿主还没回话）期间只停“进站数据”：这些帧既不追加
    // 日志也不触发重绘，只记账。冻结不等于丢数据——宿主侧仍然归档，需要时重拉
    // 快照；`state` 帧必须继续处理，否则收不到「已断开」，失败也无从回退。
    if (record.streamFrozen === true && FROZEN_FRAME_TYPES.has(frame.type)) {
      record.frozenFrames += 1;
      if (frame.type === 'data') {
        record.frozenLines += Array.isArray(frame.lines) ? frame.lines.length : 0;
      } else if (frame.type === 'event') {
        // 防御性分支：当前 Host 不发 `event` 帧（事件走 data 追加行），这里按
        // 一行下限记，将来真有生产者也不会漏账。
        record.frozenLines += 1;
      }
      // 链路仍然活着（不该冻结之后又冒出一条「中断 N 秒」），但不发布：
      // 冻结期间任何一次通知都是一次重绘。
      record.streamLastFrameAt = this.#now();
      return;
    }

    // 任何一帧都是链路还活着的证据；有帧到达，静默提示立即收掉。
    record.streamLastFrameAt = this.#now();
    if (record.streamSilentMs !== 0) record.streamSilentMs = 0;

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
      // 快照整条替换了缓冲：旧的滚动位置可能落在线尾之外，夹回来。（不夹的话渲染
      // 窗口会被夹到尾部、DOM 的滚动条又被浏览器夹回底部，读者被静默弹到底部。）
      record.logScrollTop = Math.min(
        record.logScrollTop,
        Math.max(0, record.lines.length * record.logRowHeight - record.logViewportHeight),
      );
      // 选中集合跟着新缓冲对账：整条替换是唯一需要全表核对的地方。
      this.#pruneSelection(record);
      const dropped = Number(frame.droppedLines);
      if (Number.isFinite(dropped)) record.droppedLines = Math.max(0, Math.round(dropped));
      this.#trackStreamAccounting(record, frame, 0);
      // 冻结窗口有没有丢，靠这一帧对账（不折回、不猜数字）；结论只决定界面
      // 说什么，「已丢弃 N 行」这类数字永远只来自 Host 自己的账。
      if (record.frozenReconcile === 'pending' || record.frozenReconcile === 'unknown') {
        const reconciled = this.#reconcileFrozenWindow(record, frame);
        if (reconciled !== null) record.frozenReconcile = reconciled;
      }
      record.error = null;
      this.#publish();
      return;
    }

    if (frame.type === 'data') {
      // 行数按 Host 报的原样记：normalizeLines 可能会筛掉不合法的行，
      // 用它算缺口会和 Host 的账对不上。
      this.#trackStreamAccounting(record, frame, Array.isArray(frame.lines) ? frame.lines.length : 0);
      const incoming = this.#adoptLines(record, normalizeLines(capLines(Array.isArray(frame.lines) ? frame.lines : EMPTY_LINES)));
      if (incoming.length === 0) return;
      this.#appendLines(record, incoming);
      if (record.paused) record.pendingLineCount += incoming.length;
      if (record.state === 'connecting' || record.state === 'idle') record.state = 'connected';
      record.error = null;
      this.#publish({ throttle: true });
      return;
    }

    if (frame.type === 'dropped') {
      const count = Number(frame.count);
      const total = Number(frame.total);
      record.droppedLines = Number.isFinite(total)
        ? Math.max(0, Math.round(total))
        : record.droppedLines + (Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0);
      // A full buffer drops lines on every receiving frame, so this counter
      // rides along with the throttled repaint instead of forcing its own.
      this.#publish({ throttle: true });
      return;
    }

    if (frame.type === 'stats') {
      const bytesPerSecond = Number(frame.bytesPerSecond);
      const linesPerSecond = Number(frame.linesPerSecond);
      const droppedLines = Number(frame.droppedLines);
      if (Number.isFinite(bytesPerSecond)) record.bytesPerSecond = Math.max(0, bytesPerSecond);
      if (Number.isFinite(linesPerSecond)) record.linesPerSecond = Math.max(0, linesPerSecond);
      if (Number.isFinite(droppedLines)) record.droppedLines = Math.max(0, Math.round(droppedLines));
      this.#trackStreamAccounting(record, frame, 0);
      this.#publish();
      return;
    }

    if (frame.type === 'state') {
      const state = normalizeSessionState(frame.state);
      if (state !== null) {
        // 一帧完整的 state 把状态、message、code 一起带来，之前被丢的 state
        // 帧就不再算“可能不同步”。
        record.streamStateStale = false;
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
          // `disconnected` 是真正的结局：等宿主回话的兜底定时器到此为止；已经
          // 喊过的「断开未响应」也要撤掉——同一块面板不许同时说「未响应」和
          // 「已断开」（评审 Q2 的 5001 ms 边界）。
          this.#clearFreezeTimeout(record);
          if (record.closeFailure !== null && record.closeFailure.recovery === 'timeout') {
            record.closeFailure = null;
          }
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
        this.#appendLines(record, this.#adoptLines(record, [line]));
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

  /**
   * 把一帧的流记账并进记录。
   *
   * Host 对连接上“提供过”的每个 data/snapshot/stats 帧编号，被丢掉的也编号，
   * 所以两帧就够了：本帧的累计 `streamLines` 减去上一帧的，再减去本帧自己带的
   * 行数，就是中间没送达的行数——不需要一条“我丢了 N 行”的消息帧（那条消息
   * 自己也会被丢）。快照是重新定基：客户端会整段换成 Host 的环形缓冲，且每换一
   * 条 WebSocket 计数归零，所以它清掉缺口而不是跨连接比较。
   */
  #trackStreamAccounting(record, frame, frameLines) {
    const seq = Number(frame.streamSeq);
    const totalLines = Number(frame.streamLines);
    // 旧 Host 不带计数：基线留空，提示不会出现（也就不会误报）。
    if (!Number.isInteger(seq) || seq <= 0 || !Number.isFinite(totalLines) || totalLines < 0) return;
    const rebase = frame.type === 'snapshot' || record.streamSeq === null || seq <= record.streamSeq;
    const lostFrames = rebase ? 0 : seq - record.streamSeq - 1;
    const lostLines = rebase ? 0 : totalLines - record.streamLines - frameLines;
    // 两个 Host 计数一起看：占序号的帧（data/stats）缺口由 lostFrames 解释，
    // 而被丢的 state/event 帧不占序号。丢帧总数的增量大于序号缺口，就说明
    // 有不带行的帧没到，状态与错误原因可能不同步（评审 S2）。
    const droppedFrames = Number(frame.streamDroppedFrames);
    if (!rebase && Number.isFinite(droppedFrames) && record.streamDroppedFrames !== null
      && droppedFrames - record.streamDroppedFrames > lostFrames) {
      record.streamStateStale = true;
    }
    if (Number.isFinite(droppedFrames)) record.streamDroppedFrames = droppedFrames;
    record.streamSeq = seq;
    record.streamLines = totalLines;
    if (frame.type === 'snapshot') {
      // 重连 / 重订阅：快照本身就是新的权威基线，旧的缺口到此为止。
      record.streamGapLines = 0;
      record.streamStateStale = false;
      return;
    }
    if (rebase) return;
    if (lostLines > 0) {
      // 持续丢帧只更新这一条提示的计数，不按帧追加日志行。
      record.streamGapLines += lostLines;
    }
  }

  /**
   * 冻结窗口对账：重拉回来的快照到底补没补回冻结期间到达的行。
   *
   * 冻结只是不再刷新，数据仍在 Host 的环形缓冲里，所以「重拉快照」大概率把
   * 这段补回来了——那就不能报缺口；反过来，快照本身也缺时，丢行的数字只认
   * Host 自己的账（环形缓冲的累计 `droppedLines`），客户端不再加一份估算。
   * 三条路径：补齐 → recovered（不提示）；Host 报了永久丢失 → missing（界面
   * 用 Host 的「N 行不可恢复」卡）；决断不了 → unknown（只说「可能有」，无数字）。
   */
  #reconcileFrozenWindow(record, frame) {
    const windowLines = record.frozenLines;
    if (windowLines <= 0) return null;
    const snapshotLines = Array.isArray(frame.lines) ? frame.lines.length : 0;
    const knownLines = record.frozenLinesAtFreeze + windowLines;
    const reportedDropped = Number(frame.droppedLines);
    const dropDelta = Number.isFinite(reportedDropped)
      ? Math.round(reportedDropped) - record.frozenDroppedBefore
      : null;
    // Host 自己报了环形缓冲的永久丢失：数字以它的账为准，这里不下结论也不加数字。
    if (dropDelta !== null && dropDelta > 0) return 'missing';
    if (snapshotLines >= knownLines) return 'recovered';
    // 面板快照有行数预算：只要容得下整个冻结窗口，窗口（缓冲里最新的一段）就被
    // 补回了；被裁掉的是点击之前就在面板窗口之外的老行。
    if (snapshotLines >= windowLines) return 'recovered';
    return 'unknown';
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

  refreshSshProfiles = () => this.#sshProfileModel.refresh();

  #sshProfileById(profileId) {
    return this.#sshProfileModel.profileById(profileId);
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
  repairSshProfile = (profileId, password = '') => this.#sshProfileModel.repair(profileId, password);

  rotateSshProfile = (profileId, password = '') => this.#sshProfileModel.rotate(profileId, password);

  updateSshProfile = (profileId, patch) => this.#sshProfileModel.update(profileId, patch);

  /**
   * Forget a device. This touches 设备管理 only: the session logs that mention
   * it stay in 历史, because they are records of what happened, not the device.
   */
  deleteDeviceRecord = async (deviceKey) => {
    if (this.#disposed || this.#deviceStore === null) {
      return { ok: false, error: { code: 'serialLog/device-not-found', message: 'device record not found' } };
    }
    if (typeof deviceKey !== 'string' || deviceKey === '' || !this.#deviceStore.remove(deviceKey)) {
      return { ok: false, error: { code: 'serialLog/device-not-found', message: 'device record not found' } };
    }
    this.#publish();
    return { ok: true };
  };

  deleteSshProfile = (profileId) => this.#sshProfileModel.remove(profileId);

  // ──── SSH login form ──────────────────────────────────────────────────────────────
  openSshLogin = () => {
    if (this.#disposed) return null;
    if (this.#sshProfileModel.canList) void this.refreshSshProfiles();
    if (!this.#sshFormOpen) {
      this.#sshStatus = 'idle';
      this.#sshError = null;
    }
    this.#sshFormOpen = true;
    this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
    this.#cardLayout.touched = true;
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
    if (this.#cardLayout.expandedId === SSH_DRAFT_CARD_ID) {
      this.#cardLayout.expandedId = this.#activeSessionId ?? this.#firstCardId();
      this.#cardLayout.touched = this.#cardLayout.expandedId !== null;
    }
    this.#publish();
  };

  toggleSshLogin = () => {
    if (this.#sshFormOpen && this.#cardLayout.expandedId === SSH_DRAFT_CARD_ID) {
      this.closeSshLogin();
      return;
    }
    if (this.#sshFormOpen) {
      this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
      this.#cardLayout.touched = true;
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
    if (this.#sshTerminalOpen === null) {
      const error = normalizeError({
        code: 'serialLog/ssh-unavailable',
        message: 'SSH login endpoint is unavailable',
      }, 'serialLog/ssh-unavailable');
      this.#sshAvailable = false;
      this.#sshStatus = 'error';
      this.#sshError = error;
      this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
      this.#cardLayout.touched = true;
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
        return this.#startSshOpen(payload);
      })();
    }
    return this.#startSshOpen(payload);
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
      this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
      this.#cardLayout.touched = true;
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
    this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
    this.#cardLayout.touched = true;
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

  #startSshOpen(options) {
    if (this.#sshTerminalOpen === null) {
      const error = normalizeError({
        code: 'serialLog/ssh-unavailable',
        message: 'SSH login endpoint is unavailable',
      }, 'serialLog/ssh-unavailable');
      this.#sshAvailable = false;
      this.#sshStatus = 'error';
      this.#sshError = error;
      this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
      this.#cardLayout.touched = true;
      this.#publish();
      return Promise.resolve({ ok: false, error });
    }
    const controller = new AbortController();
    this.#sshController = controller;
    this.#sshStatus = 'connecting';
    this.#sshError = null;
    this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
    this.#cardLayout.touched = true;
    this.#publish();
    const promise = (async () => {
      try {
        let result = null;
        try {
          result = await Promise.resolve().then(() => this.#sshTerminalOpen(options, controller.signal));
        } catch (error) {
          result = { ok: false, error: errorFromThrow(error) };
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
        if (value.profile !== undefined && value.profile !== null) this.#sshProfileModel.mergeProfile(value.profile);
        const raw = value.session ?? value;
        const info = normalizeSessionInfo(raw);
        if (info === null || info.transport !== 'ssh') {
          const error = normalizeError({
            code: 'serialLog/ssh-open-failed',
            message: 'ssh/terminal/open returned an invalid session',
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
        }, { external: false, openedHere: true, tab: true, activate: true });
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
          this.#rememberRecord(record);
          this.#cardLayout.expandedId = null;
          this.#cardLayout.touched = true;
          this.#activeCardId = record.id;
        }
        this.#sshAvailable = true;
        this.#sshStatus = 'idle';
        this.#sshError = null;
        this.#sshForm = Object.freeze({ ...this.#sshForm, password: '' });
        this.#clearSshDraft();
        this.#sshFormOpen = false;
        if (this.#sshProfileModel.canList) void this.refreshSshProfiles();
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
      : (this.#activeCardId ?? this.#cardLayout.expandedId);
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
      : (this.#activeCardId ?? this.#cardLayout.expandedId);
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
      this.#cardLayout.expandedId = cardId;
      this.#cardLayout.touched = true;
      this.#activeCardId = cardId;
      this.#publish();
      return Promise.resolve({ ok: false, error });
    }
    const controller = new AbortController();
    this.#openControllers.set(cardId, controller);
    this.#draftStates.set(cardId, { state: 'connecting', error: null });
    this.#cardLayout.expandedId = cardId;
    this.#cardLayout.touched = true;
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
        }, { external: false, openedHere: true, tab: true, activate: true });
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
          this.#rememberRecord(record);
          this.#draftStates.delete(cardId);
          this.#cardLayout.expandedId = null;
          this.#cardLayout.touched = true;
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
    // 关闭请求还在飞：再点一次只是「重新从此刻开始等宿主」，绝不重发请求，
    // 也不叠加第二个定时器（宿主可能还在处理那一次关闭）。
    if (this.#closing.has(record.id)) {
      this.#freezeForClose(record);
      this.#publish();
      return this.#closing.get(record.id);
    }
    const controller = new AbortController();
    this.#closeControllers.set(record.id, controller);
    this.#freezeForClose(record);
    this.#publish();
    const promise = (async () => {
      try {
        const result = await Promise.resolve().then(() =>
          this.#closeSession({ sessionId: record.id }, controller.signal));
        if (this.#disposed || controller.signal.aborted) return null;
        const notFound = result && result.ok === false
          && result.error && result.error.code === 'session/not-found';
        if (result !== null && typeof result === 'object' && result.ok === true) {
          record.closeOutcome = 'closed';
          this.#removeSession(record);
          return result;
        }
        if (notFound) {
          record.closeOutcome = 'closed';
          this.#removeSession(record);
          return { ok: true, value: { closed: true } };
        }
        record.closeOutcome = 'failed';
        record.state = 'error';
        record.error = errorFromResult(result, 'serialLog/session-close-failed');
        const failure = record.error;
        this.#resumeAfterCloseFailure(record);
        this.#publish();
        return result ?? { ok: false, error: failure };
      } catch (error) {
        if (this.#disposed || controller.signal.aborted) return null;
        record.closeOutcome = 'failed';
        record.state = 'error';
        record.error = errorFromThrow(error);
        const failure = record.error;
        this.#resumeAfterCloseFailure(record);
        this.#publish();
        return { ok: false, error: failure };
      } finally {
        if (this.#closeControllers.get(record.id) === controller) this.#closeControllers.delete(record.id);
        if (this.#closing.get(record.id) === promise) this.#closing.delete(record.id);
      }
    })();
    this.#closing.set(record.id, promise);
    return promise;
  };

  /**
   * 点「断开」时的冻结：这一整块不 await、不排任务，所以点击之后到达的 data
   * 帧在同一个 tick 里就被挡掉。冻结期间照发关闭请求、照收 state 帧；同时起
   * 一个客户端兜底超时——宿主卡死或链路断了就永远不回话，界面不能陪它冻着。
   */
  #freezeForClose(record) {
    record.state = 'disconnecting';
    record.streamFrozen = true;
    record.frozenFrames = 0;
    record.frozenLines = 0;
    // 对账基线：点击这一刻面板已有多少行、Host 已经报过多少永久丢失。恢复后
    // 只有拿新快照和这两个数比，才能判断窗口里的行是不是被补回来了。
    record.frozenLinesAtFreeze = record.lines.length;
    record.frozenDroppedBefore = Number.isFinite(record.droppedLines) ? record.droppedLines : 0;
    record.frozenReconcile = null;
    record.closeFailure = null;
    // 关闭结局只由「RPC 结果」或「disconnected 状态帧」写；每次冻结重新归零，
    // 好让兜底超时能分辨「真的收尾了」还是「只是日志流自己掉了」。
    record.closeOutcome = null;
    record.streamSilentMs = 0;
    record.error = null;
    this.#armFreezeTimeout(record);
  }

  /** 起/重置冻结兜底定时器：同一个会话永远只有一个，重复点击是重置不是叠加。 */
  #armFreezeTimeout(record) {
    this.#clearFreezeTimeout(record);
    if (typeof setTimeout !== 'function') return;
    record.freezeTimer = setTimeout(() => {
      record.freezeTimer = null;
      this.#thawAfterFreezeTimeout(record);
    }, FREEZE_TIMEOUT_MS);
    record.freezeTimer?.unref?.();
  }

  #clearFreezeTimeout(record) {
    if (record.freezeTimer !== null && typeof clearTimeout === 'function') {
      clearTimeout(record.freezeTimer);
    }
    record.freezeTimer = null;
  }

  /**
   * 宿主在 `FREEZE_TIMEOUT_MS` 内没有回话：自动解冻、恢复接收，并明说「断开未
   * 响应，已恢复刷新」。**不重发关闭请求**——宿主可能还在处理那一次，重发只会
   * 把它再叠一遍。这里也不假装核对过：老连接上的漏行由 Host 自己的 `streamLines`
   * 差额在下一帧报出来，客户端不编数字。
   */
  #thawAfterFreezeTimeout(record) {
    if (record.streamFrozen !== true) return;
    // 只认「真正的结局」：关闭 RPC 已有结果（`closeOutcome`），或宿主回了
    // `disconnected` 状态帧。**不许把 `state==='error'` 当结局**——日志流自己
    // 出错（断链、握手失败）也会把 state 写成 error，而那时宿主根本没回话，
    // 正是这个兜底超时要救的情况；拿它当结局就等于把「界面锁死」从这道门放回来。
    if (record.closeOutcome !== null || record.state === 'disconnected') return;
    record.streamFrozen = false;
    record.closeFailure = Object.freeze({ recovery: 'timeout' });
    record.frozenReconcile = null;
    if (record.socket !== null) {
      record.state = 'connected';
      record.error = null;
    } else {
      // 流已经没了：状态留在 error，但**错误原因不许清**，否则面板会变成
      // 「状态是 error 却说不出为什么」。
      record.state = 'error';
    }
    this.#publish();
  }

  /**
   * 关闭失败 = 会话其实还活着（例如 `session/close-timeout`：驱动仍握着句柄）。
   *
   * 冻结必须当场收起来，否则界面永远停在「正在断开」、数据再也不进来；状态回到
   * `connected`，主按钮就是「断开」（= 重试关闭），不会把用户引去「连接」。然后
   * 重拉一次快照；能不能补回冻结窗口由快照对账决定，客户端不凭空加缺口。
   * 重开流失败时如实说「刷新未恢复」：旧的流还在就留着它，绝不谎报已恢复。
   */
  #resumeAfterCloseFailure(record) {
    const failure = record.error;
    // 关闭请求已经有结论了：兜底超时不再需要，清掉，别留一个会在 5 s 后
    // 把一个健康面板改成「断开未响应」的定时器。
    this.#clearFreezeTimeout(record);
    record.streamFrozen = false;
    // 先解冻再重载：重载本身会拒绝在冻结中执行（见 reloadStream）。
    const resumed = this.reloadStream(record.id);
    record.frozenReconcile = record.frozenLines > 0 ? (resumed ? 'pending' : 'unknown') : null;
    record.closeFailure = Object.freeze({
      ...(failure !== null && typeof failure === 'object' ? failure : {}),
      recovery: resumed ? 'resumed' : 'recovery-failed',
    });
    // 旧流还在就意味着会话仍在出数据：状态与错误面板都不该再声称连接故障。
    record.state = record.socket !== null ? 'connected' : 'error';
    if (record.socket !== null) record.error = null;
  }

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
        this.#cardLayout.expandedId = SSH_DRAFT_CARD_ID;
        this.#cardLayout.touched = true;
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
      return this.#startSshOpen(options);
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
    if (record.copyTimer !== null && typeof clearTimeout === 'function') {
      clearTimeout(record.copyTimer);
      record.copyTimer = null;
    }
    if (record.restoredTimer !== null && typeof clearTimeout === 'function') {
      clearTimeout(record.restoredTimer);
      record.restoredTimer = null;
    }
    // 会话已经收尾（成功断开或被 Host 摘掉）：兜底超时不许再叫醒一个死记录。
    this.#clearFreezeTimeout(record);
    this.#sessions.delete(record.id);
    this.#closedTabIds.delete(record.id);
    const tabIndex = this.#tabs.indexOf(record.id);
    if (tabIndex >= 0) this.#tabs.splice(tabIndex, 1);
    if (this.#activeSessionId === record.id) {
      const next = this.#tabs[Math.min(tabIndex, this.#tabs.length - 1)] ?? null;
      this.#activeSessionId = next;
      this.#activeCardId = next;
      if (next !== null) this.#cardLayout.expandedId = next;
    }
    if (this.#cardLayout.expandedId === record.id) {
      const draftCard = this.#draftCardFor(record.stableId || record.path);
      this.#cardLayout.expandedId = this.#activeSessionId ?? draftCard ?? this.#firstCardId();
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
      if (!this.#cardLayout.touched) this.#cardLayout.expandedId = this.#activeCardId;
      if (typeof this.#portModel.select === 'function') this.#portModel.select(lastPort);
    }
  }

  #ensureExpanded() {
    const cardIds = this.#cards().map(card => card.cardId);
    if (this.#cardLayout.expandedId !== null && cardIds.includes(this.#cardLayout.expandedId)) {
      if (this.#activeCardId === null) this.#activeCardId = this.#cardLayout.expandedId;
      return;
    }
    if (this.#cardLayout.touched && this.#cardLayout.expandedId === null) {
      this.#activeCardId = this.#activeSessionId ?? cardIds[0] ?? null;
      return;
    }
    const next = this.#activeSessionId
      ?? (this.#activeCardId !== null && cardIds.includes(this.#activeCardId) ? this.#activeCardId : null)
      ?? cardIds[0]
      ?? null;
    this.#cardLayout.expandedId = next;
    if (this.#activeCardId === null) this.#activeCardId = next;
  }

  // ──── Cards, tabs and layout projection ───────────────────────────────────────────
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
      // No scope filter here. `#sessions` only ever receives what the Host
      // already scoped (`session/list`) or what this panel opened itself, so a
      // second check adds nothing — and with no client-side project key it
      // hides the card of a session whose terminal is right there streaming.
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
      sshProfiles: this.#sshProfileModel.profiles,
      path: '',
      name: textValue(form.name),
      kind: 'ssh',
      state,
      external: false,
      expanded: this.#cardLayout.expandedId === SSH_DRAFT_CARD_ID,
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
      const profile = this.#sshProfileModel.profiles.find((entry) => entry.id === record.profileId)
        ?? this.#sshProfileModel.profiles.find((entry) => entry.host === record.host
          && entry.port === record.port
          && entry.user === record.user)
        ?? null;
      const notice = this.#sshProfileModel.notice !== null
        && ((this.#sshProfileModel.notice.profileId !== ''
          && this.#sshProfileModel.notice.profileId === record.profileId)
          || (this.#sshProfileModel.notice.host === record.host && this.#sshProfileModel.notice.port === record.port))
        ? this.#sshProfileModel.notice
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
        streamFrozen: record.streamFrozen === true,
        external: record.external,
        origin: record.origin ?? 'unknown',
        dshSessionId: record.dshSessionId ?? '',
        projectKey: record.projectKey ?? '',
        expanded: this.#cardLayout.expandedId === record.id,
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
      streamFrozen: record.streamFrozen === true,
      external: record.external,
      origin: record.origin ?? 'unknown',
      dshSessionId: record.dshSessionId ?? '',
      projectKey: record.projectKey ?? '',
      expanded: this.#cardLayout.expandedId === record.id,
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
      expanded: this.#cardLayout.expandedId === cardId,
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
    this.#cardLayout.touched = true;
    if (card.expanded) {
      this.#cardLayout.expandedId = null;
      this.#activeCardId = this.#activeSessionId;
      this.#publish();
      return;
    }
    this.#cardLayout.expandedId = card.cardId;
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
    this.#cardLayout.expandedId = cardId;
    this.#cardLayout.touched = true;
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
    this.#cardLayout.expandedId = sessionId;
    this.#cardLayout.touched = true;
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
      this.#cardLayout.expandedId = candidate;
      this.#cardLayout.touched = true;
      this.#recomputeSplit();
      this.#publish();
      return candidate;
    }
    const draft = this.#firstDraftCard();
    if (draft !== null) {
      this.#activeCardId = draft;
      this.#cardLayout.expandedId = draft;
      this.#cardLayout.touched = true;
      this.#publish();
      return draft;
    }
    void this.refreshPorts();
    return null;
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

  // ──── History and archive ─────────────────────────────────────────────────────────
  toggleHistory = () => this.#historyBrowserModel.toggle();

  openHistoryBrowser = () => this.#historyBrowserModel.open();

  closeHistoryBrowser = () => this.#historyBrowserModel.close();

  selectHistoryEntry = (key) => this.#historyBrowserModel.select(key);


  deleteHistoryEntry = (key) => {
    if (this.#disposed || this.#historyStore === null || typeof this.#historyStore.remove !== 'function') return;
    if (typeof key !== 'string' || key === '') return;
    this.#historyStore.remove(key);
    this.#historyBrowserModel.resync();
  };

  closeHistory = () => this.#historyBrowserModel.close();

  toggleHistoryHex = (key) => this.#historyBrowserModel.toggleHex(key);

  // ──── 落盘日志查看器（item 27，只读）──────────────────────────────────────────

  /** 面板/查看器打开时读一次生效设置；读不到就显示读不到，不猜默认值。 */
  refreshLogSettings = () => this.#historyBrowserModel.settingsSource.refreshSettings();

  refreshLogArchive = () => this.#historyBrowserModel.refreshLogArchive();

  pruneLogArchive = () => this.#historyBrowserModel.runPrune();

  openLogViewer = (row) => this.#historyBrowserModel.openLogViewer(row);

  closeLogViewer = () => this.#historyBrowserModel.closeLogViewer();

  loadMoreLogLines = () => this.#historyBrowserModel.loadMoreLogLines();

  setLogSourceFilter = (source) => this.#historyBrowserModel.setLogSourceFilter(source);

  setLogLineRange = (from, to) => this.#historyBrowserModel.setLogLineRange(from, to);

  /** 一行历史 → 它在磁盘上的每个目录及状态（`~n` 各一条）。渲染时直接读，不进快照。 */
  archiveRowsFor = (entry) => this.#historyBrowserModel.archiveRowsFor(entry);

  openNewSession = () => {
    if (this.#disposed) return null;
    if (!this.#newSessionOpen) return this.newSession();
    this.#historyBrowserModel.hide();
    this.#cardLayout.expandedId = NEW_SESSION_CARD_ID;
    this.#cardLayout.touched = true;
    this.#activeCardId = NEW_SESSION_CARD_ID;
    this.#publish();
    return NEW_SESSION_CARD_ID;
  };

  newSession = () => {
    if (this.#disposed) return null;
    this.#historyBrowserModel.hide();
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
    this.#cardLayout.expandedId = NEW_SESSION_CARD_ID;
    this.#cardLayout.touched = true;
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
    if (this.#cardLayout.expandedId === NEW_SESSION_CARD_ID) {
      this.#cardLayout.expandedId = this.#activeSessionId ?? this.#firstCardId();
      this.#cardLayout.touched = this.#cardLayout.expandedId !== null;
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
    const entry = this.#historyEntries().find(item => item.key === historyKey) ?? null;
    if (entry === null) return null;
    const sessionId = textValue(entry.lastSessionId);
    this.#historyBrowserModel.hide();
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

  startHistorySession = (deviceKey) => {
    if (this.#disposed) return Promise.resolve(null);
    // 设备管理 passes a device key. A history key still works as a fallback so
    // old bookmarks and the history browser can hand any record over.
    const device = this.#deviceStore === null
      ? null
      : this.#deviceStore.list().find(item => item.key === deviceKey) ?? null;
    const entry = device ?? this.#historyEntries().find(item => item.key === deviceKey) ?? null;
    if (entry === null) return Promise.resolve(null);
    this.#historyBrowserModel.hide();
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
    const deviceKeyOfEntry = device === null ? this.#deviceKeyOf(entry) : device.key;
    const active = [...this.#sessions.values()].find(record => this.#deviceKeyOf(record) === deviceKeyOfEntry);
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
    this.#cardLayout.expandedId = NEW_SESSION_CARD_ID;
    this.#cardLayout.touched = true;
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
    if (open && this.#guardGet !== null) void this.refreshGuard();
    // 打开设置面板就读一次 Host 生效设置：未设置保留天数时，界面要写清
    // 「按 Host 当前生效值（N 天）」，N 只能来自 logs/settings。
    if (open) void this.#historyBrowserModel.viewer.refreshSettings();
  };

  toggleSettings = () => {
    this.setSettingsOpen(!this.#settingsOpen);
  };

  refreshGuard = async () => {
    if (this.#disposed || this.#guardGet === null) return null;
    try {
      const result = await this.#guardGet({});
      if (result?.ok === true && result.value?.guard !== undefined) {
        this.#guard = normalizeGuardSnapshot(result.value.guard);
        this.#publish();
        return this.#guard;
      }
    } catch {
      // Keep the last known guard state when the Host is unreachable.
    }
    return null;
  };

  setGuardEnabled = async (cls, enabled) => {
    if (!['A', 'B', 'C', 'custom'].includes(cls)) return null;
    return this.#updateGuard({ enabled: { ...this.#guard.enabled, [cls]: Boolean(enabled) } });
  };

  addGuardCustom = async (command) => {
    const text = typeof command === 'string' ? command.trim() : '';
    if (text === '' || text.length > 200 || this.#guard.custom.includes(text)) return null;
    return this.#updateGuard({ custom: [...this.#guard.custom, text] });
  };

  removeGuardCustom = async (command) => {
    const text = typeof command === 'string' ? command.trim() : '';
    if (text === '') return null;
    return this.#updateGuard({ custom: this.#guard.custom.filter((item) => item !== text) });
  };

  openGuardClass = (cls) => {
    if (!['A', 'B', 'C', 'custom'].includes(cls)) return;
    this.#guardClass = cls;
    this.#publish();
  };

  closeGuardClass = () => {
    if (this.#guardClass === null) return;
    this.#guardClass = null;
    this.#publish();
  };

  #updateGuard = async (patch) => {
    if (this.#disposed || this.#guardSet === null) return null;
    try {
      const result = await this.#guardSet(patch);
      if (result?.ok === true && result.value?.guard !== undefined) {
        this.#guard = normalizeGuardSnapshot(result.value.guard);
        this.#publish();
        return this.#guard;
      }
    } catch {
      // A failed save leaves the previous guard state in place.
    }
    return null;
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
    // A cleared pane starts fresh: leaving this behind would keep a viewport
    // scrolled into a buffer that no longer exists, with no hint in the UI.
    record.logScrollTop = 0;
    record.logFollow = true;
    // 清空是用户对“已经发生的丢失”的确认：丢行提示复位，但流基线保留——
    // 否则清空后的下一帧会被当成新基线，把之后的缺口吞掉。
    record.streamGapLines = 0;
    // 冻结窗口的对账账本一并复位：否则迟到的快照会拿旧账重新报「可能有未显示
    // 的数据」，用户刚清完的面板又冒出一条无法核对的历史提示。
    record.frozenLines = 0;
    record.frozenLinesAtFreeze = 0;
    record.frozenReconcile = null;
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

  toggleHexView = (sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    record.hexView = record.hexView !== true;
    this.#publish();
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
    return visibleLines(record).map(line => plainText(line.text)).join('\n');
  };

  /**
   * 界面上报视口几何：滚到哪、视口多高、行高多少、还在不在跟随尾部。
   *
   * 视口渲染只画看得见的行（见 ui/log-view.js 与 lib/log-viewport.js），代价是
   * 「画哪几行」必须由真实的滚动位置决定；行高固定，`scrollTop ÷ 行高` 就是屏幕
   * 首行。`following` 只决定新行到达时面板要不要贴住尾部，不决定画哪一段——关掉
   * 「自动滚动」后浏览器不再贴尾，窗口必须跟着 scrollTop 走，否则整屏空白。
   */
  setLogViewport = (sessionId, view = {}) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null || view === null || typeof view !== 'object') return;
    const scrollTop = Number.isFinite(view.scrollTop)
      ? Math.max(0, Math.round(view.scrollTop))
      : record.logScrollTop;
    const height = Number.isFinite(view.height)
      ? Math.max(0, Math.round(view.height))
      : record.logViewportHeight;
    // 行高按真实 DOM 复核：只要和当前值有实质差异就采信（存在 0.01px 的死区，
    // 免得浮点噪声把几何搓来搓去）。27.4px 这种分数行高必须被采纳——取整会让
    // 「scrollTop ÷ 行高」系统性偏移（500000px 处差 270 行）。
    const measured = Number.isFinite(view.rowHeight) && view.rowHeight > 0 ? view.rowHeight : null;
    const rowHeight = measured !== null && Math.abs(measured - record.logRowHeight) > 0.01
      ? Math.round(measured * 100) / 100
      : record.logRowHeight;
    const following = view.following === undefined ? record.logFollow : view.following === true;
    if (scrollTop === record.logScrollTop
      && height === record.logViewportHeight
      && rowHeight === record.logRowHeight
      && following === record.logFollow) return;
    record.logScrollTop = scrollTop;
    record.logViewportHeight = height;
    record.logRowHeight = rowHeight;
    record.logFollow = following;
    // 滚动每秒几十次，所以只替换这一条会话的视图（#publishSessionView），不重建
    // 整份快照：2 万行时整份重建要好几毫秒，滚动手感直接归零。
    this.#publishSessionView(record);
  };

  /**
   * 追加行并处理环形缓冲的裁剪。
   *
   * 先整段拼接、再按上限切。看着像多一次拷贝，其实更快：frozen 数组的 slice 在 V8
   * 里走慢路径（2 万行 1.3ms），而 spread 一份冻结数组只要 0.09ms——「先切再拼」
   * 恰好踩在慢路径上（实测 1.5ms vs 0.14ms）。
   *
   * 裁剪发生时还要：把已经被删掉的选中行去掉、把滚动位置往回挪 k 行（否则读者那
   * 一屏每帧上窜 k 行）、递增 token 让面板把修正后的位置写回 DOM。
   */
  #appendLines(record, incoming) {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    const previous = record.lines;
    const merged = [...previous, ...incoming];
    record.lines = Object.freeze(capLines(merged));
    const trimmed = merged.length - record.lines.length;
    if (trimmed <= 0) return;
    const removedFromOld = Math.min(previous.length, trimmed);
    for (let index = 0; index < removedFromOld; index += 1) record.selected.delete(previous[index].id);
    this.#noteTrimmedFront(record, trimmed);
  }

  /**
   * 环形缓冲从最老的开始丢（见 capLines）：非跟随时把滚动位置一起往回挪。
   *
   * 视口是按 `scrollTop ÷ 行高` 定位的：前面少掉 k 行而滚动位置不动，正在读的那
   * 一屏就会每帧上窜 k 行。旧实现靠「锚点行始终是画出来的第一行」天然免疫，视口
   * 方案必须显式补这一刀，否则洪水下锚定等于没锚。
   */
  #noteTrimmedFront(record, dropped) {
    if (!(dropped > 0)) return;
    if (record.logFollow === false) {
      record.logScrollTop = trimmedScrollTop(record.logScrollTop, dropped, record.logRowHeight);
    }
    record.logTrimToken += 1;
  }

  /** 选中集合与缓冲对账（只在整条替换时用：追加路径按裁剪逐条删）。 */
  #pruneSelection(record) {
    if (record.selected.size === 0) return;
    const existing = new Set(record.lines.map(line => line.id));
    for (const id of record.selected) {
      if (!existing.has(id)) record.selected.delete(id);
    }
  }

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
    const id = lineId(record, target);
    if (id === null) return;
    if (record.selected.has(id)) record.selected.delete(id);
    else record.selected.add(id);
    this.#publish();
  };

  selectLine = (target, sessionId) => {
    if (this.#disposed) return;
    const record = this.#target(sessionId);
    if (record === null) return;
    const id = lineId(record, target);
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
    return visibleLines(record).map(line => plainText(line.text)).join('\n');
  };

  /** Copy log with a timestamp prefix on every line (toolbar copy action). */
  copyTimestampedText = (sessionId) => {
    const record = this.#target(sessionId);
    if (record === null) return '';
    const source = record.selected.size > 0
      ? record.lines.filter(line => record.selected.has(line.id))
      : visibleLines(record);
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
      'dsh-pane AI Summary',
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
      header.push('message: No active session (无活动会话). 请先在 dsh-pane 连接串口或使用 SSH 登录 / Connect a serial port or use SSH login in dsh-pane first.');
      return header.join('\n');
    }
    const lines = visibleLines(record);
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

  // ──── Send and write ──────────────────────────────────────────────────────────────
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
      `${SSH_TERMINAL_STREAM_PATH}?sessionId=${encodeURIComponent(sessionId)}&screen=1`
        + this.#scopeQuery(),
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

  // ──── Settings ────────────────────────────────────────────────────────────────────
  getSettings = () => this.#settings;

  getSettingsDraft = () => this.#settingsDraft;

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
      sendMode: draft.sendMode === 'cli' ? 'cli' : 'composer',
      // 保留天数：空输入 = 未设置（显式 null，回到跟随 Host）；0 是「不按天删」这条
      // 真实语义，不许被空框意外触发。
      logRetentionDays: draft.logRetentionDays === null || draft.logRetentionDays === undefined || draft.logRetentionDays === ''
        ? null
        : numberOrValue(draft.logRetentionDays),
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
    this.#settingsSources = this.#readSettingsSources();
    this.#settingsDraft = Object.freeze(this.#draftOf(this.#settings));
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
    this.#settingsSources = this.#readSettingsSources();
    this.#settingsDraft = Object.freeze(this.#draftOf(this.#settings));
    this.#settingsStatus = Object.freeze({ type: 'idle', message: '' });
    this.#settingsError = '';
    this.#settingsLoadErrors = EMPTY_LINES;
    return result;
  }

  dispose = () => {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#clearNotifyTimer();
    this.#sshProfileModel.dispose();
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
      if (record.copyTimer !== null && typeof clearTimeout === 'function') {
        clearTimeout(record.copyTimer);
        record.copyTimer = null;
      }
      this.#clearFreezeTimeout(record);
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

  // ──── Log view: filter, search, selection, copy ───────────────────────────────────



  // ──── Snapshot assembly ───────────────────────────────────────────────────────────
  #buildSnapshot() {
    this.#ensureExpanded();
    const cards = this.#cards();
    const sessions = [];
    const views = new Map();
    for (const record of this.#sessions.values()) {
      const view = this.#sessionView(record);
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
      hexView: activeView.hexView === true,
        droppedLines: activeView.droppedLines,
        streamGapLines: activeView?.streamGapLines ?? 0,
        streamSilentMs: activeView?.streamSilentMs ?? 0,
        streamStateStale: activeView?.streamStateStale === true,
        streamFrozen: activeView?.streamFrozen === true,
        frozenSkippedFrames: activeView?.frozenSkippedFrames ?? 0,
        frozenReconcile: activeView?.frozenReconcile ?? null,
        closeFailure: activeView?.closeFailure ?? null,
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
      ...this.#historyBrowserModel.getSnapshot(),
      // 查看器是另一个值对象（自己持有分页状态），快照里单列一块。
      logViewer: this.#historyBrowserModel.viewer.getSnapshot(),
      logViewerLines: Object.freeze(this.#historyBrowserModel.viewer.selectVisibleLines()),
      // 设置里「日志保留天数」：用户显式设置的值、来源、草稿值分开给。
      // 未设置/非法/读不到时 `logRetentionDays` 是 null（不是前端默认 3），
      // `logRetentionDaysSource` 让界面能写「未设置，按 Host 生效值」。
      logRetentionDays: this.#retentionSource() === 'user' ? this.#settings.logRetentionDays : null,
      logRetentionDaysSource: this.#retentionSource(),
      logRetentionDaysDraft: this.#settingsDraft.logRetentionDays,
      logArchiveSettings: this.#historyBrowserModel.viewer.getSettings(),
      reusableDevices: Object.freeze(this.#reusableDevices()),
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
      ...this.#sshProfileModel.getSnapshot(),
      guard: this.#guard,
      guardClass: this.#guardClass,
      settings: this.#settings,
      settingsDraft: this.#settingsDraft,
      settingsStatus: this.#settingsStatus,
      settingsError: this.#settingsError,
      settingsLoadErrors: Object.freeze([...(Array.isArray(this.#settingsLoadErrors) ? this.#settingsLoadErrors : EMPTY_LINES)]),
      autoReconnect: activeRecord?.autoReconnect ?? this.#settings.autoReconnect !== false,
      maxLines: this.#settings.maxLines ?? SETTINGS_DEFAULTS.maxLines,
      maxBytes: this.#settings.maxBytes ?? SETTINGS_DEFAULTS.maxBytes,
    };
  }

  /**
   * Publish a snapshot patch without rebuilding every session view. Used when
   * the caller switches conversations: the panel repaints immediately with the
   * previous project's lists hidden, while the new scope's list is fetched in a
   * later task.
   */
  #publishLight(patch) {
    if (this.#disposed) return;
    this.#snapshot = Object.freeze({ ...this.#snapshot, ...patch });
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch {
        // A bad subscriber must not break the next frame.
      }
    }
  }

  /** 一条会话的视图投影（整份快照与单条刷新共用）。 */
  #sessionView(record) {
    return buildSessionView(record, {
      portFor: (value) => this.#portFor(value),
      offlineDurationMs: (value) => this.#offlineDurationMs(value),
    });
  }

  /**
   * 只替换一条会话的视图（滚动几何）。
   *
   * 滚动事件每秒几十次，如果每次都重建整份快照，2 万行时一次就是好几毫秒，滚动
   * 手感直接归零。几何只影响这一条视图，其余字段原样复用。
   */
  #publishSessionView(record) {
    if (this.#disposed) return;
    const view = this.#sessionView(record);
    const sessions = this.#snapshot.sessions.map(item => (item.id === record.id ? view : item));
    this.#publishLight({ sessions });
  }

  /**
   * Tell the Host which SSH tab the panel is showing. The Agent's default
   * session then follows the human's current view, not the open order.
   */
  #syncActiveSsh() {
    if (this.#terminalActive === null) return;
    const sessionId = this.#activeSessionId;
    if (sessionId === null || sessionId === this.#lastNotifiedActiveSsh) return;
    const record = this.#sessions.get(sessionId);
    if (record === undefined || record.transport !== 'ssh') return;
    this.#lastNotifiedActiveSsh = sessionId;
    void Promise.resolve(this.#terminalActive({
      sessionId,
      ...(this.#projectKey === null ? {} : { projectKey: this.#projectKey }),
    })).catch(() => {});
  }

  /**
   * Rebuild the snapshot and notify subscribers.
   *
   * `throttle` is for receive lines: the snapshot is still rebuilt
   * synchronously, so `getSnapshot()` is never stale, but a viewer is only
   * asked to repaint at most once per `DATA_NOTIFY_INTERVAL_MS`. Without this a
   * flooded port repaints the pane on every frame, which starves the click
   * handler that would disconnect it.
   */
  #publish({ throttle = false } = {}) {
    if (this.#disposed) return;
    this.#syncActiveSsh();
    this.#snapshot = Object.freeze(this.#buildSnapshot());
    if (!throttle) {
      this.#clearNotifyTimer();
      this.#notify();
      return;
    }
    const now = Date.now();
    if (now - this.#lastNotifyAt >= DATA_NOTIFY_INTERVAL_MS) {
      this.#lastNotifyAt = now;
      this.#clearNotifyTimer();
      this.#notify();
      return;
    }
    this.#scheduleNotify();
  }

  #scheduleNotify() {
    if (this.#notifyTimer !== null) return;
    this.#notifyTimer = setTimeout(() => {
      this.#notifyTimer = null;
      if (this.#disposed) return;
      this.#lastNotifyAt = Date.now();
      this.#notify();
    }, DATA_NOTIFY_INTERVAL_MS);
    this.#notifyTimer.unref?.();
  }

  #clearNotifyTimer() {
    if (this.#notifyTimer === null) return;
    clearTimeout(this.#notifyTimer);
    this.#notifyTimer = null;
  }

  #notify() {
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch {
        // A bad subscriber must not break the next frame.
      }
    }
  }
}

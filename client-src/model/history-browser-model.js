import { ArchiveViewerModel } from './archive-viewer-model.js';

/**
 * 删除原因。三种是 Host 真能分辨的（`logs/prune` 的 `removed[].reason` 原样照抄），
 * `unknown` 是「Host 没给这个目录的原因（旧版本 / 对不上）」——宁可写「无记录」，
 * 也不许猜成「无文件」或按配额顺序编一个。
 */
export const DELETION_REASONS = Object.freeze(['retention', 'capacity', 'crash-residue', 'unknown']);

/** Host 的 reason → 台账 reason。旧台账里写过 `crash`，读回来时归一到新取值。 */
export function normalizeDeletionReason(value) {
  if (value === 'crash') return 'crash-residue';
  return DELETION_REASONS.includes(value) ? value : 'unknown';
}

/**
 * 会话目录名「sessionId」或「sessionId~n」的基名。
 *
 * 与 Host 的 `logSessionBaseName` 同一套规则（`~` 不在合法 id 字符集里，所以能无
 * 歧义地剥掉），但不 import 它：Client 生成区不该读 Host 模块的实现细节，这条规则
 * 只有两行，重复一次比跨层依赖便宜。
 */
export function baseSessionIdOf(directoryName) {
  if (typeof directoryName !== 'string') return '';
  const match = /^(.+?)~[0-9]{1,3}$/u.exec(directoryName);
  return match === null ? directoryName : match[1];
}

/**
 * The history browser: which recorded session row is selected, the archived
 * transcript for it, and (item 27) what the Host has on disk for it.
 *
 * It is a value object with an `onChange` callback rather than a store of its
 * own: the workbench already owns one publish cycle, and giving this a second
 * subscription would double every render. The record list itself stays in
 * `SerialLogModel` — the card projection and the device list read it too — so
 * the browser asks for its entries through the injected `entries` callback.
 *
 * 落盘状态（`archiveIndex`）是**批量**取的：一次 `logs/sessions` 回答本项目
 * 所有会话目录，而不是每行一次 RPC。一个 sessionId 可能对应多个目录（同名会话
 * 重启会产生 `~2`…），所以索引按 `directoryName` 分桶，列表把每个目录单独列出。
 */
export class HistoryBrowserModel {
  #entries;
  #fetchArchive;
  #onChange;
  #onMissing;
  #listLogSessions;
  #pruneLogs;
  #viewer;
  #disposed = false;
  #open = false;
  #selectedKey = null;
  #archive = null;
  #loading = false;
  #error = null;
  #archiveKey = null;
  /** Serial entries the person asked to read as bytes. Per entry, not global. */
  #hexKeys = new Set();
  /** `{ [directoryName]: entry }`，来自 `logs/sessions`。 */
  #archiveIndex = Object.freeze({});
  #archiveIndexLoaded = false;
  #archiveIndexError = null;
  #archiveIndexLoading = false;
  /** 在飞的那次 `logs/sessions`：并发调用共享它，而不是各自返回 null。 */
  #archiveIndexPromise = null;
  /** 界面自己记下的「这条会话曾经有过多大的文件」：文件被清掉之后只剩这条线索。 */
  #knownBytes = new Map();
  /** 目录名 → 真实 sessionId（`~n` 目录也能对回会话）。 */
  #knownSessionIds = new Map();
  /** 持久化的删除台账：`{ [directoryName]: { reason, bytes, at } }`，跨刷新仍在。 */
  #deletedReasons = new Map();
  #deletedLedger = null;
  /** 用户设置里的保留天数（`() => number | null`）；null = 没有设置源。 */
  #readRetentionDaysSource = null;
  #now;
  #prune = null;
  #pruneRunning = false;

  constructor({
    entries = null,
    fetchArchive = null,
    onChange = null,
    onMissing = null,
    listLogSessions = null,
    pruneLogs = null,
    viewer = null,
    readRetentionDays = null,
    deletedLedger = null,
    now = Date.now,
  } = {}) {
    this.#entries = typeof entries === 'function' ? entries : () => [];
    this.#fetchArchive = typeof fetchArchive === 'function' ? fetchArchive : null;
    this.#onChange = typeof onChange === 'function' ? onChange : () => {};
    this.#onMissing = typeof onMissing === 'function' ? onMissing : null;
    this.#listLogSessions = typeof listLogSessions === 'function' ? listLogSessions : null;
    this.#pruneLogs = typeof pruneLogs === 'function' ? pruneLogs : null;
    this.#readRetentionDaysSource = typeof readRetentionDays === 'function' ? readRetentionDays : null;
    this.#now = typeof now === 'function' ? now : Date.now;
    this.#viewer = viewer !== null && viewer !== undefined
      ? viewer
      : new ArchiveViewerModel({ onChange: () => this.#onChange() });
    // 删除台账必须**落盘**：刷新之后 Host 只能说「没有」，分不清是无文件还是删掉了。
    this.#deletedLedger = deletedLedger !== null && typeof deletedLedger === 'object' ? deletedLedger : null;
    const stored = this.#deletedLedger !== null && typeof this.#deletedLedger.load === 'function'
      ? this.#deletedLedger.load()
      : null;
    if (stored !== null && typeof stored === 'object') {
      for (const [name, entry] of Object.entries(stored)) {
        if (entry === null || typeof entry !== 'object') continue;
        this.#deletedReasons.set(name, Object.freeze({
          reason: normalizeDeletionReason(entry.reason),
          bytes: Number.isFinite(entry.bytes) ? entry.bytes : 0,
          sessionId: typeof entry.sessionId === 'string' && entry.sessionId !== ''
            ? entry.sessionId
            : baseSessionIdOf(name),
          at: Number.isFinite(entry.at) ? entry.at : null,
        }));
      }
    }
  }

  get isOpen() {
    return this.#open;
  }

  get selectedKey() {
    return this.#selectedKey;
  }

  get viewer() {
    return this.#viewer;
  }

  /** 给 `SerialLogModel` 的构造用：界面打开时才读生效设置。 */
  get settingsSource() {
    return this.#viewer;
  }

  /**
   * 每条会话目录 → 落盘状态。
   *
   * 四种状态，**不许互相顶替**：
   * - `archived`：Host 报有文件；
   * - `none`：Host 报目录在、但没有日志文件（会话确实没产生内容）；
   * - `deleted`：Host 里已经没有这个目录，而删除台账里有它的记录——带 `reason`
   *   （`retention` 保留期到期 / `capacity` 容量淘汰 / `crash` 崩溃残留清理）；
   * - `unrecorded`：Host 里没有、台账里也没有。**如实说「无记录」**，不猜成
   *   `none`（会让人以为会话没产生过内容）也不猜成 `deleted`（会编一个删除原因）。
   *
   * 台账是持久化的，所以刷新页面/新开窗口之后仍然能区分——这是这条判据唯一的
   * 跨会话证据来源。
   */
  archiveStatusOf(directoryName, sessionId) {
    const key = typeof directoryName === 'string' && directoryName !== ''
      ? directoryName
      : (typeof sessionId === 'string' ? sessionId : '');
    const known = this.#archiveIndex[key];
    if (known !== undefined && known !== null) {
      if (known.fileKind !== null) {
        return Object.freeze({
          state: 'archived',
          bytes: known.bytes,
          fileKind: known.fileKind,
          directoryName: key,
          closedAt: known.closedAt ?? null,
          reason: null,
        });
      }
      return Object.freeze({
        state: 'none', bytes: 0, fileKind: null, directoryName: key, closedAt: known.closedAt ?? null, reason: null,
      });
    }
    const ledger = this.#deletedReasons.get(key);
    if (ledger !== undefined && ledger !== null) {
      return Object.freeze({
        state: 'deleted',
        bytes: Number.isFinite(ledger.bytes) ? ledger.bytes : 0,
        fileKind: null,
        directoryName: key,
        closedAt: null,
        reason: ledger.reason,
        deletedAt: ledger.at,
      });
    }
    return Object.freeze({
      state: 'unrecorded', bytes: 0, fileKind: null, directoryName: key, closedAt: null, reason: null,
    });
  }

  /**
   * 一行 → 它在磁盘上的每一个目录（`~n` 各一行）。没有落盘记录的会话给一条
   * 「无文件」的行，这样历史列表的口径统一：每行都能看到状态。
   */
  archiveRowsFor(entry) {
    if (entry === null || entry === undefined || entry.transport === 'ssh') return Object.freeze([]);
    const sessionId = typeof entry.lastSessionId === 'string' ? entry.lastSessionId.trim() : '';
    if (sessionId === '') return Object.freeze([]);
    const matches = Object.values(this.#archiveIndex)
      .filter(item => item !== null && item !== undefined && item.sessionId === sessionId)
      .sort((left, right) => (right.directoryIndex ?? 0) - (left.directoryIndex ?? 0));
    if (matches.length === 0) {
      // 目录已经不在 Host 里了：只有台账知道它叫什么、为什么被删。台账里同一
      // sessionId 有记录时按记录逐条给行，否则给一条「无记录」。
      const remembered = [...this.#deletedReasons.entries()]
        .filter(([, value]) => value !== null && value !== undefined && value.sessionId === sessionId);
      if (remembered.length > 0) {
        return Object.freeze(remembered.map(([name]) => Object.freeze({
          entryKey: entry.key,
          sessionId,
          directoryName: name,
          status: this.archiveStatusOf(name, sessionId),
        })));
      }
      return Object.freeze([Object.freeze({
        entryKey: entry.key,
        sessionId,
        directoryName: sessionId,
        status: this.archiveStatusOf(sessionId, sessionId),
      })]);
    }
    return Object.freeze(matches.map(item => Object.freeze({
      entryKey: entry.key,
      sessionId,
      directoryName: item.directoryName,
      status: this.archiveStatusOf(item.directoryName, sessionId),
    })));
  }

  getSnapshot() {
    return Object.freeze({
      historyOpen: this.#open,
      historyBrowser: Object.freeze({
        open: this.#open,
        selectedKey: this.#selectedKey,
        entries: Object.freeze(this.#entries()),
        archive: this.#archive,
        loading: this.#loading,
        error: this.#error,
        archiveKey: this.#archiveKey,
        hexKeys: Object.freeze([...this.#hexKeys]),
        logArchiveIndex: this.#archiveIndex,
        logArchiveLoaded: this.#archiveIndexLoaded,
        logArchiveLoading: this.#archiveIndexLoading,
        logArchiveError: this.#archiveIndexError,
        prune: this.#prune,
        pruneRunning: this.#pruneRunning,
        // 删除台账（持久化）：刷新/新窗口之后仍能说清「为什么没有这个文件」。
        deletedReasons: Object.freeze(Object.fromEntries(this.#deletedReasons)),
        deletedLedgerLoaded: this.#deletedReasons.size > 0,
      }),
    });
  }

  toggle() {
    if (this.#disposed) return;
    this.#open = !this.#open;
    this.#onChange();
  }

  open() {
    if (this.#disposed) return;
    const entries = this.#entries();
    const selectedKey = entries.some(entry => entry.key === this.#selectedKey)
      ? this.#selectedKey
      : (entries[0]?.key ?? null);
    this.#reset(selectedKey);
    this.#open = true;
    this.#onChange();
    // 面板打开这一次：刷落盘状态 + 清一次保留期 + 读一次生效设置。
    void this.refreshLogArchive();
    void this.runPrune();
    const selected = entries.find(entry => entry.key === selectedKey) ?? null;
    if (selected !== null) void this.#load(selected);
  }

  close() {
    if (this.#disposed) return;
    this.#open = false;
    this.#viewer.close();
    this.#onChange();
  }

  /** Hide the browser without the "close" semantics (opening a wizard does this). */
  hide() {
    if (this.#disposed || !this.#open) return false;
    this.#open = false;
    this.#viewer.close();
    this.#onChange();
    return true;
  }

  select(key) {
    if (this.#disposed) return;
    const entry = this.#entries().find(item => item.key === key) ?? null;
    if (entry === null) return;
    this.#reset(key);
    this.#onChange();
    void this.#load(entry);
  }

  /** Re-derive the selection after the record list changed underneath us. */
  resync() {
    if (this.#disposed) return;
    const entries = this.#entries();
    const selectedKey = entries.some(entry => entry.key === this.#selectedKey)
      ? this.#selectedKey
      : (entries[0]?.key ?? null);
    this.#reset(selectedKey);
    this.#onChange();
    const selected = entries.find(entry => entry.key === selectedKey) ?? null;
    if (selected !== null) void this.#load(selected);
  }

  dispose() {
    this.#disposed = true;
    this.#viewer.dispose();
  }

  #reset(selectedKey) {
    this.#selectedKey = selectedKey;
    this.#archive = null;
    this.#loading = false;
    this.#error = null;
    this.#archiveKey = null;
    this.#viewer.close();
  }

  /**
   * Hex is a per-entry reading mode: two records can be read differently, so the
   * flag lives on the key rather than on the browser. Turning it on selects the
   * row, otherwise the switch would flip with nothing happening.
   */
  toggleHex(key) {
    if (this.#disposed || typeof key !== 'string' || key === '') return;
    const entry = this.#entries().find((item) => item.key === key) ?? null;
    if (entry === null || entry.transport === 'ssh') return;
    if (this.#hexKeys.has(key)) {
      this.#hexKeys.delete(key);
    } else {
      this.#hexKeys.add(key);
      this.#selectedKey = key;
    }
    this.#onChange();
  }

  isHex(key) {
    return this.#hexKeys.has(key);
  }

  // ──── 落盘日志（item 27）────────────────────────────────────────────────────

  /** 一次 `logs/sessions`：本项目所有会话目录及其文件状态。 */
  async refreshLogArchive() {
    if (this.#disposed || this.#listLogSessions === null) return null;
    // 已有请求在飞：把它交出去而不是返回 null。调用方（尤其是清理后记台账那条）
    // 需要的是「刷新完成」这个事件，不是「我刚发起了一次」。
    if (this.#archiveIndexLoading) return this.#archiveIndexPromise;
    this.#archiveIndexLoading = true;
    this.#onChange();
    const request = (async () => {
      let result;
      try {
        result = await Promise.resolve(this.#listLogSessions({}));
      } catch (error) {
        result = { ok: false, error: { code: 'serialLog/log-sessions-failed', message: error instanceof Error ? error.message : String(error) } };
      }
      if (this.#disposed) return null;
      this.#archiveIndexLoading = false;
      if (result === null || typeof result !== 'object' || result.ok !== true) {
        const error = result?.error ?? {};
        this.#archiveIndexLoaded = false;
        this.#archiveIndexError = `${error.code ?? 'serialLog/log-sessions-failed'}: ${error.message ?? ''}`.trim();
        this.#onChange();
        return null;
      }
      const sessions = Array.isArray(result.value?.sessions) ? result.value.sessions : [];
      const index = {};
      for (const item of sessions) {
        if (item === null || typeof item !== 'object') continue;
        const directoryName = typeof item.directoryName === 'string' && item.directoryName !== ''
          ? item.directoryName
          : (typeof item.sessionId === 'string' ? item.sessionId : '');
        if (directoryName === '') continue;
        index[directoryName] = Object.freeze({
          sessionId: typeof item.sessionId === 'string' ? item.sessionId : directoryName,
          directoryName,
          directoryIndex: Number.isInteger(item.directoryIndex) ? item.directoryIndex : 0,
          fileKind: item.fileKind === 'ndjson' || item.fileKind === 'gz' ? item.fileKind : null,
          bytes: Number.isFinite(item.bytes) ? item.bytes : 0,
          createdAt: Number.isFinite(item.createdAt) ? item.createdAt : null,
          closedAt: Number.isFinite(item.closedAt) ? item.closedAt : null,
        });
        // 有文件就记住它的字节数与真实 sessionId：之后文件被清掉时，只剩这两条线索。
        this.#knownSessionIds.set(directoryName, index[directoryName].sessionId);
        if (index[directoryName].fileKind !== null && index[directoryName].bytes > 0) {
          this.#knownBytes.set(directoryName, index[directoryName].bytes);
        }
      }
      this.#archiveIndex = Object.freeze(index);
      this.#archiveIndexLoaded = true;
      this.#archiveIndexError = null;
      this.#onChange();
      return this.#archiveIndex;
    })();
    this.#archiveIndexPromise = request;
    try {
      return await request;
    } finally {
      if (this.#archiveIndexPromise === request) this.#archiveIndexPromise = null;
    }
  }

  /**
   * 面板打开时清一次保留期（`dryRun: false`）。
   *
   * `days` 取**用户在设置里存的那个值**（`readRetentionDays()`），不是 Host 的
   * 生效设置——设置项存在的意义就是覆盖 Host 的构造值。以前这里读的是
   * `viewer.getSettings()`，于是「界面设 0、Host 构造 3」时仍然按 3 天删，设置项
   * 是断的。读不到用户设置时**不下发 `days`**（让 Host 用它自己的值），而不是猜一个。
   *
   * 结果只留一条汇总，界面据此显示一行提示；失败如实记下错误，不静默。
   */
  async runPrune() {
    if (this.#disposed || this.#pruneLogs === null || this.#pruneRunning) return null;
    this.#pruneRunning = true;
    this.#onChange();
    // 先读一次生效设置：界面要同时显示「你设的」与「Host 在用的」，两者不一致时
    // 提示才说得清。读不到不影响清理。
    if (this.#viewer.getSettings() === null) await this.#viewer.refreshSettings();
    const requestedDays = this.#readRetentionDays();
    let result;
    try {
      result = await Promise.resolve(this.#pruneLogs(
        Number.isInteger(requestedDays) ? { dryRun: false, days: requestedDays } : { dryRun: false },
      ));
    } catch (error) {
      result = { ok: false, error: { code: 'serialLog/prune-failed', message: error instanceof Error ? error.message : String(error) } };
    }
    if (this.#disposed) return null;
    this.#pruneRunning = false;
    if (result === null || typeof result !== 'object' || result.ok !== true) {
      const error = result?.error ?? {};
      this.#prune = Object.freeze({
        ok: false,
        code: typeof error.code === 'string' ? error.code : 'serialLog/prune-failed',
        message: typeof error.message === 'string' ? error.message : '',
      });
      this.#onChange();
      return this.#prune;
    }
    const value = result.value ?? {};
    // 逐目录原因**只照抄 Host**：旧 Host 没有 `removed` 就是空数组，后续一律记 unknown。
    const removed = Array.isArray(value.removed)
      ? Object.freeze(value.removed
        .filter(item => item !== null && typeof item === 'object'
          && typeof item.directoryName === 'string' && item.directoryName !== '')
        .map(item => Object.freeze({
          directoryName: item.directoryName,
          reason: normalizeDeletionReason(item.reason),
        })))
      : Object.freeze([]);
    const hostSupportsRemoved = Array.isArray(value.removed);
    this.#prune = Object.freeze({
      ok: true,
      deleted: Number.isInteger(value.deleted) ? value.deleted : 0,
      // 三种删除原因分开记：保留期到期 / 容量淘汰 / 崩溃残留。`deleted` 是总数
      // （= 前两者 + crashed），界面不再把崩溃残留算成「过期删除」。
      expired: Number.isInteger(value.deleted) && Number.isInteger(value.evicted) && Number.isInteger(value.crashed)
        ? Math.max(0, value.deleted - value.evicted - value.crashed)
        : (Number.isInteger(value.deleted) && Number.isInteger(value.evicted)
          ? Math.max(0, value.deleted - value.evicted)
          : null),
      evicted: Number.isInteger(value.evicted) ? value.evicted : 0,
      crashed: Number.isInteger(value.crashed) ? value.crashed : 0,
      freedBytes: Number.isFinite(value.freedBytes) ? value.freedBytes : 0,
      keptActive: Number.isInteger(value.keptActive) ? value.keptActive : 0,
      scanned: Number.isInteger(value.scanned) ? value.scanned : 0,
      // 逐目录删除原因（Host 判定）；`removedSupported === false` 表示旧 Host，
      // 界面只能逐目录显示「原因未知」。
      removed,
      removedSupported: hostSupportsRemoved,
      // 界面下发的天数与 Host 实际采用的天数分开：两者不一致时界面要说得清。
      requestedDays: Number.isInteger(requestedDays) ? requestedDays : null,
      days: Number.isInteger(value.days) ? value.days : (Number.isInteger(requestedDays) ? requestedDays : null),
      errors: Array.isArray(value.errors) ? value.errors.length : 0,
    });
    // 记下这次删除的目录与原因，供「刷新后仍能区分删除原因」使用。
    // 它自己开一条异步链（可能还要等一次在飞的 logs/sessions），**不能**让它的
    // 异常打断 runPrune 的返回——以前这里同步 .then(null) 直接把整次清理吞了。
    try {
      this.#recordPruneReasons(this.#prune);
    } catch {
      // 台账记不上只是下次分不清原因，清理结果照样要报给界面。
    }
    this.#onChange();
    // 清理可能刚删掉某个目录：状态要立刻重读，否则列表还显示「有文件」。
    if (this.#prune.deleted > 0) void this.refreshLogArchive();
    return this.#prune;
  }

  /** 用户设置里的保留天数；没有设置源或读不出来返回 null（不猜）。 */
  #readRetentionDays() {
    if (this.#readRetentionDaysSource === null) return null;
    let value;
    try {
      value = this.#readRetentionDaysSource();
    } catch {
      return null;
    }
    return Number.isInteger(value) ? value : null;
  }

  /**
   * 把这次清理删掉的目录与原因记进**持久化**的删除台账。
   *
   * 为什么必须落盘：文件删掉之后 Host 只能说「没有」，刷新页面（或换一个窗口）
   * 就再也分不清「无文件」和「已按保留期删除」，更分不清是保留期、容量还是崩溃
   * 残留。台账是唯一还能说话的东西。
   *
   * 原因由 Host 的 `removed` 逐目录决定，界面**只照抄**：以前按「崩溃/容量/保留期」
   * 的剩余额度顺序猜，评审实测 4 个目录里 3 个标错、还有两组原因直接互换。
   * Host 没有 `removed`（旧版本）时，消失的目录一律记 `unknown`，不编。
   */
  #recordPruneReasons(prune) {
    if (this.#deletedLedger === null || prune === null || prune.ok !== true) return;
    const before = new Set(Object.keys(this.#archiveIndex));
    const hostReasons = new Map((Array.isArray(prune.removed) ? prune.removed : [])
      .map(item => [item.directoryName, normalizeDeletionReason(item.reason)]));
    void (async () => {
      // 清理前可能还有一次 logs/sessions 在飞（打开面板那一下发的），它看到的是
      // **删之前**的目录。先等它落地，再发一次真正的事后快照。
      if (this.#archiveIndexPromise !== null) await this.#archiveIndexPromise.catch(() => null);
      if (this.#disposed) return;
      await this.refreshLogArchive();
      if (this.#disposed) return;
      const after = this.#archiveIndex;
      const gone = [...before].filter((name) => after[name] === undefined);
      if (gone.length === 0) return;
      const entries = {};
      for (const name of gone) {
        // 对不上 Host 的逐目录原因（旧 Host / 竞争窗口）：明确记 unknown。
        const reason = hostReasons.has(name) ? hostReasons.get(name) : 'unknown';
        entries[name] = Object.freeze({
          reason,
          bytes: this.#knownBytes.get(name) ?? 0,
          // sessionId 必须存：目录名可能带 `~n`，只有它能和真实会话对上号。
          sessionId: this.#knownSessionIds.get(name) ?? baseSessionIdOf(name),
          at: this.#now(),
        });
      }
      if (typeof this.#deletedLedger.record === 'function') this.#deletedLedger.record(entries);
      for (const [name, entry] of Object.entries(entries)) {
        this.#deletedReasons.set(name, entry);
      }
      this.#onChange();
    })();
  }

  /** 打开某条会话目录的完整日志（分页读第一页）。 */
  async openLogViewer({ sessionId, directoryName, title } = {}) {
    if (this.#disposed) return null;
    await this.#viewer.refreshSettings();
    const settings = this.#viewer.getSettings();
    // 生效设置还没到、但 Host 一定有 prune 通道时，补读一次再决定天数：
    // 宁可多一次只读请求，也不拿前端默认值去删别人的日志。
    if (settings === null && this.#prune === null) await this.runPrune();
    return this.#viewer.open({ sessionId, directoryName, title });
  }

  closeLogViewer() {
    this.#viewer.close();
  }

  async loadMoreLogLines() {
    return this.#viewer.loadMore();
  }

  setLogSourceFilter(source) {
    this.#viewer.setSourceFilter(source);
  }

  setLogLineRange(from, to) {
    this.#viewer.setLineRange(from, to);
  }

  async #load(entry) {
    if (entry === null || entry.transport !== 'ssh' || entry.terminal !== true) return;
    const sessionId = typeof entry.lastSessionId === 'string' ? entry.lastSessionId.trim() : '';
    if (sessionId === '' || this.#fetchArchive === null) return;
    const key = entry.key;
    this.#selectedKey = key;
    this.#loading = true;
    this.#error = null;
    this.#archive = null;
    this.#archiveKey = key;
    this.#onChange();
    try {
      const result = await Promise.resolve(this.#fetchArchive({ sessionId }));
      if (this.#disposed || this.#selectedKey !== key) return;
      // The Host knows when a record is gone rather than merely unreadable. Only
      // that verdict prunes the entry; a transport failure must not delete
      // someone's history.
      if (result?.ok === false && result.error?.code === 'ssh/archive-not-found') {
        this.#loading = false;
        this.#archive = null;
        this.#archiveKey = key;
        this.#error = null;
        this.#selectedKey = null;
        this.#onMissing?.(key);
        this.#onChange();
        return;
      }
      const archive = result?.value?.archive ?? result?.archive ?? null;
      this.#loading = false;
      this.#error = archive === null ? '没有找到这次会话的记录' : null;
      this.#archive = archive;
      this.#archiveKey = key;
      this.#onChange();
    } catch {
      if (this.#disposed || this.#selectedKey !== key) return;
      this.#loading = false;
      this.#error = '没有找到这次会话的记录';
      this.#archive = null;
      this.#archiveKey = key;
      this.#onChange();
    }
  }
}

import { defaultSettingsStorage } from '../lib/settings-helpers.js';

/**
 * 删除台账：`{ [directoryName]: { reason, bytes, sessionId, at } }`。
 *
 * 存在的唯一理由：文件被删之后，Host 只能说「这个目录没有了」，**说不出为什么**。
 * 保留期到期、容量淘汰、崩溃残留清理在磁盘上留下的痕迹一模一样。而「无文件」
 * （会话确实没产生内容）和「已删除」在界面上必须能区分——这条判据只有台账能给，
 * 所以它必须落盘：刷新页面或新开窗口之后仍然能说清原因。
 *
 * 存 localStorage 而不是让 Host 记：Host 的 prune 返回里已经有 `deleted/evicted/
 * crashed` 三个数，但它记不住「哪个目录因为哪个原因消失」，那是每个客户端视角的事。
 * 台账只存事实（谁、为什么、多大、什么时候），不存任何日志内容。
 */
export const DELETED_LEDGER_STORAGE_KEY = 'dsh.serial-log.deleted-log-ledger.v1';

/** 台账最多留多少条：够覆盖一个项目的保留期窗口，再多的旧记录没人看。 */
export const DELETED_LEDGER_LIMIT = 500;

export class SerialLogDeletedLedger {
  #storage;
  #entries = {};

  constructor(storage = defaultSettingsStorage()) {
    this.#storage = storage ?? null;
    this.load();
  }

  load = () => {
    const storage = this.#storage;
    if (storage === null || typeof storage.getItem !== 'function') {
      this.#entries = {};
      return this.#entries;
    }
    let raw;
    try {
      raw = storage.getItem(DELETED_LEDGER_STORAGE_KEY);
    } catch {
      this.#entries = {};
      return this.#entries;
    }
    if (typeof raw !== 'string' || raw === '') {
      this.#entries = {};
      return this.#entries;
    }
    try {
      const parsed = JSON.parse(raw);
      this.#entries = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      // 台账坏了不能影响面板：当成空台账，界面会如实显示「无记录」。
      this.#entries = {};
    }
    return this.#entries;
  };

  /** 已记录的删除（只读副本）。 */
  list = () => ({ ...this.#entries });

  get = (directoryName) => (typeof directoryName === 'string' ? this.#entries[directoryName] ?? null : null);

  /**
   * 记一批删除。同名目录**后写覆盖前写**：同一个目录名被复用又删掉时，最近那次
   * 的原因才是对的。
   *
   * `batch` 形如「目录名 → { reason, bytes, sessionId, at }」的普通对象。
   */
  record = (batch) => {
    if (batch === null || typeof batch !== 'object') return this.#entries;
    let changed = false;
    for (const [name, entry] of Object.entries(batch)) {
      if (typeof name !== 'string' || name === '' || entry === null || typeof entry !== 'object') continue;
      this.#entries[name] = {
        reason: typeof entry.reason === 'string' ? entry.reason : 'unknown',
        bytes: Number.isFinite(entry.bytes) ? entry.bytes : 0,
        sessionId: typeof entry.sessionId === 'string' ? entry.sessionId : '',
        at: Number.isFinite(entry.at) ? entry.at : Date.now(),
      };
      changed = true;
    }
    if (changed) this.#pruneAndPersist();
    return this.#entries;
  };

  remove = (directoryName) => {
    if (typeof directoryName !== 'string' || this.#entries[directoryName] === undefined) return false;
    delete this.#entries[directoryName];
    this.#pruneAndPersist();
    return true;
  };

  clear = () => {
    this.#entries = {};
    this.#persist();
  };

  #pruneAndPersist() {
    const names = Object.keys(this.#entries);
    if (names.length > DELETED_LEDGER_LIMIT) {
      // 留最近的：`at` 越大越新。
      names
        .sort((left, right) => (this.#entries[right].at ?? 0) - (this.#entries[left].at ?? 0))
        .slice(DELETED_LEDGER_LIMIT)
        .forEach((name) => { delete this.#entries[name]; });
    }
    this.#persist();
  }

  #persist() {
    const storage = this.#storage;
    if (storage === null || typeof storage.setItem !== 'function') return;
    try {
      storage.setItem(DELETED_LEDGER_STORAGE_KEY, JSON.stringify(this.#entries));
    } catch {
      // 台账写不进去只是下次分不清原因，绝不能让面板崩掉。
    }
  }
}

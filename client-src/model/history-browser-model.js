/**
 * The history browser: which recorded session row is selected, and the
 * archived transcript for it.
 *
 * It is a value object with an `onChange` callback rather than a store of its
 * own: the workbench already owns one publish cycle, and giving this a second
 * subscription would double every render. The record list itself stays in
 * `SerialLogModel` — the card projection and the device list read it too — so
 * the browser asks for its entries through the injected `entries` callback.
 */
export class HistoryBrowserModel {
  #entries;
  #fetchArchive;
  #onChange;
  #onMissing;
  #disposed = false;
  #open = false;
  #selectedKey = null;
  #archive = null;
  #loading = false;
  #error = null;
  #archiveKey = null;
  /** Serial entries the person asked to read as bytes. Per entry, not global. */
  #hexKeys = new Set();

  constructor({ entries = null, fetchArchive = null, onChange = null, onMissing = null } = {}) {
    this.#entries = typeof entries === 'function' ? entries : () => [];
    this.#fetchArchive = typeof fetchArchive === 'function' ? fetchArchive : null;
    this.#onChange = typeof onChange === 'function' ? onChange : () => {};
    this.#onMissing = typeof onMissing === 'function' ? onMissing : null;
  }

  get isOpen() {
    return this.#open;
  }

  get selectedKey() {
    return this.#selectedKey;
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
    const selected = entries.find(entry => entry.key === selectedKey) ?? null;
    if (selected !== null) void this.#load(selected);
  }

  close() {
    if (this.#disposed) return;
    this.#open = false;
    this.#onChange();
  }

  /** Hide the browser without the "close" semantics (opening a wizard does this). */
  hide() {
    if (this.#disposed || !this.#open) return false;
    this.#open = false;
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
  }

  #reset(selectedKey) {
    this.#selectedKey = selectedKey;
    this.#archive = null;
    this.#loading = false;
    this.#error = null;
    this.#archiveKey = null;
  }

  /**
   * Hex is a per-entry reading mode: two records can be read differently, so the
   * flag lives on the key rather than on the browser. Turning it on selects the
   * row, otherwise the switch would flip with nothing visible happening.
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

import {
  SSH_TERMINAL_FIT_DELAY_MS,
  SSH_TERMINAL_FIT_MIN_HEIGHT,
  SSH_TERMINAL_FIT_MIN_WIDTH,
  SSH_TERMINAL_SEARCH_DECORATIONS,
} from '../lib/ssh-terminal-viewport-constants.js';

function sshAttributionColors() {
  try {
    const dark = typeof document !== 'undefined'
      && (document.querySelector?.('body')?.hasAttribute?.('data-ds-dark-theme') === true
        || (typeof window !== 'undefined'
          && typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-color-scheme: dark)').matches));
    return dark
      ? { humanBg: '#3b2a12', humanFg: '#fbbf24', agentBg: '#2c2350', agentFg: '#c4b5fd' }
      : { humanBg: '#fffbeb', humanFg: '#b45309', agentBg: '#ede9fe', agentFg: '#5b21b6' };
  } catch {
    return { humanBg: '#fffbeb', humanFg: '#b45309', agentBg: '#ede9fe', agentFg: '#5b21b6' };
  }
}
export const EMPTY_TERMINAL_VIEW_STATE = Object.freeze({
  searchOpen: false,
  query: '',
  resultIndex: -1,
  resultCount: 0,
  searchStatus: 'idle',
  copyStatus: '',
  canSearch: false,
});
export const EMPTY_TERMINAL_VIEW_STORE = Object.freeze({
  subscribe() {
    return () => {};
  },
  getSnapshot() {
    return EMPTY_TERMINAL_VIEW_STATE;
  },
});

export function defaultWriteClipboard(text) {
  try {
    if (typeof navigator === 'undefined'
      || !navigator.clipboard
      || typeof navigator.clipboard.writeText !== 'function') return false;
    const result = navigator.clipboard.writeText(String(text ?? ''));
    if (result && typeof result.catch === 'function') result.catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export function defaultReadClipboard() {
  try {
    if (typeof navigator === 'undefined'
      || !navigator.clipboard
      || typeof navigator.clipboard.readText !== 'function') return Promise.resolve('');
    return Promise.resolve(navigator.clipboard.readText()).then(
      (text) => typeof text === 'string' ? text : '',
      () => '',
    );
  } catch {
    return Promise.resolve('');
  }
}

/**
 * Owns the browser-side terminal viewport behaviour that is independent of
 * React and of xterm internals:
 *  - observe the terminal container and coalesce panel/split/window resizes
 *    into `fitAddon.fit()` calls (the resulting `terminal.onResize` is what
 *    `SshTerminalModel` forwards to the remote terminal);
 *  - search the scrollback through an injected search adapter;
 *  - copy/paste via terminal selection and the clipboard, with no implicit
 *    Enter or `[input]` marker;
 *  - map only terminal-local shortcuts (Ctrl+Shift+C/V/F) while every
 *    ordinary key, Tab, and Ctrl+C/D/Z stays untouched.
 *
 * All dependencies are injected so tests can drive a fake xterm adapter and
 * fake search adapter and assert only observable traffic/state.
 */
export class SshTerminalViewport {
  #terminal;
  #fitAddon;
  #searchAddon;
  #model;
  #container = null;
  #resizeObserver = null;
  #onMouseUp = null;
  #onContextMenu = null;
  #fitTimer = null;
  #searchInput = null;
  #disposed = false;
  #listeners = new Set();
  #state = EMPTY_TERMINAL_VIEW_STATE;
  #scheduleFit;
  #cancelFit;
  #writeClipboard;
  #readClipboard;
  #copyStatusTimer = null;
  #unsubscribeSearchResults = null;
  #searchOptions;
  #onWindowResize = () => this.scheduleFit();
  #writeParsedDisposable = null;
  #attributionKeys = new Set();
  #pendingAttribution = [];
  #attributionDecorations = [];

  constructor({
    terminal,
    fitAddon = null,
    searchAddon = null,
    model,
    scheduleFit,
    cancelFit,
    writeClipboard,
    readClipboard,
    searchOptions,
  } = {}) {
    if (terminal === null || typeof terminal !== 'object') {
      throw new TypeError('SshTerminalViewport requires an xterm-compatible terminal');
    }
    if (model === null || typeof model !== 'object' || typeof model.resize !== 'function') {
      throw new TypeError('SshTerminalViewport requires a model with resize()');
    }
    this.#terminal = terminal;
    this.#fitAddon = fitAddon !== null && typeof fitAddon === 'object' && typeof fitAddon.fit === 'function'
      ? fitAddon
      : null;
    this.#searchAddon = searchAddon !== null && typeof searchAddon === 'object' ? searchAddon : null;
    this.#model = model;
    this.#scheduleFit = typeof scheduleFit === 'function'
      ? scheduleFit
      : (callback) => setTimeout(callback, SSH_TERMINAL_FIT_DELAY_MS);
    this.#cancelFit = typeof cancelFit === 'function'
      ? cancelFit
      : (timer) => clearTimeout(timer);
    this.#writeClipboard = typeof writeClipboard === 'function' ? writeClipboard : defaultWriteClipboard;
    this.#readClipboard = typeof readClipboard === 'function' ? readClipboard : defaultReadClipboard;
    this.#searchOptions = searchOptions !== null && typeof searchOptions === 'object'
      ? { ...searchOptions }
      : { ...SSH_TERMINAL_SEARCH_DECORATIONS };
    this.#state = Object.freeze({
      ...EMPTY_TERMINAL_VIEW_STATE,
      canSearch: this.#searchAddon !== null && typeof this.#searchAddon.findNext === 'function',
    });
    const results = this.#searchAddon?.onDidChangeResults;
    if (results !== null && typeof results === 'function') {
      this.#unsubscribeSearchResults = results((event) => this.#handleSearchResults(event));
    }
    if (typeof this.#terminal.onWriteParsed === 'function') {
      try {
        this.#writeParsedDisposable = this.#terminal.onWriteParsed(() => this.#applyPendingAttribution());
      } catch {
        this.#writeParsedDisposable = null;
      }
    }
  }

  getSnapshot = () => this.#state;

  subscribe = (listener) => {
    if (this.#disposed || typeof listener !== 'function') return () => {};
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  get canSearch() {
    return this.#state.canSearch;
  }

  /** Bind the DOM container that determines the terminal size. */
  attachContainer(container, { ResizeObserver: ResizeObserverCtor } = {}) {
    if (this.#disposed) return this;
    this.#container = container !== null && typeof container === 'object' ? container : null;
    const Ctor = ResizeObserverCtor !== undefined
      ? ResizeObserverCtor
      : (typeof ResizeObserver === 'function' ? ResizeObserver : null);
    if (this.#container !== null && typeof Ctor === 'function') {
      try {
        this.#resizeObserver = new Ctor(() => this.scheduleFit());
        this.#resizeObserver.observe(this.#container);
      } catch {
        this.#resizeObserver = null;
      }
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', this.#onWindowResize);
    }
    if (this.#container !== null && typeof this.#container.addEventListener === 'function') {
      // Terminal-standard clipboard: selecting text copies it, right-click pastes.
      this.#onMouseUp = () => {
        const terminal = this.#terminal;
        const selected = typeof terminal?.hasSelection === 'function' ? terminal.hasSelection() : true;
        if (selected) this.copySelection();
      };
      this.#onContextMenu = (event) => {
        try {
          event.preventDefault();
        } catch {
          // Some hosts freeze the event object.
        }
        void this.pasteFromClipboard();
      };
      this.#container.addEventListener('mouseup', this.#onMouseUp);
      this.#container.addEventListener('contextmenu', this.#onContextMenu);
    }
    if (typeof document !== 'undefined'
      && document.fonts !== null
      && typeof document.fonts?.ready?.then === 'function') {
      document.fonts.ready.then(() => {
        if (!this.#disposed) this.scheduleFit();
      }, () => {});
    }
    this.scheduleFit();
    return this;
  }

  highlightInputEvent(event) {
    if (event === null || typeof event !== 'object') return;
    this.highlightInputEvents([event]);
  }

  /**
   * Attribute the echo of a new agent input event to the terminal line.
   *
   * The Host sends the event before it writes the bytes to the remote shell. We
   * anchor a marker at the current cursor, then on the next parsed write
   * look for the exact command text in the rows that appeared after the
   * anchor. This is deliberately a marker/diff, not a whole-screen text
   * search: output may legitimately contain the same text later.
   *
   * @param {object[]} events
   */
  highlightInputEvents(events, { fromTop = false } = {}) {
    if (this.#disposed || !Array.isArray(events)) return;
    for (const event of events) {
      if (event === null || typeof event !== 'object') continue;
      const actor = event.actor === 'agent' ? 'agent' : (event.actor === 'human' ? 'human' : null);
      if (actor === null) continue;
      if (typeof event.text !== 'string' || event.text.length === 0) continue;
      const buffer = this.#terminal?.buffer?.active;
      const column = fromTop ? 0 : (Number.isInteger(buffer?.cursorX) && buffer.cursorX >= 0 ? buffer.cursorX : 0);
      const text = (typeof event.inputText === 'string' && event.inputText.length > 0
        ? event.inputText
        : event.text.replace(/^\[AI\]\s*/u, ''))
        .replace(/[\r\n]+/gu, ' ')
        .trim();
      if (text.length === 0 || text.startsWith('[redacted')) continue;
      const key = `${actor}:${event.at ?? ''}\u0000${text}`;
      if (this.#attributionKeys.has(key)) continue;
      let marker = null;
      try {
        marker = typeof this.#terminal.registerMarker === 'function'
          ? this.#terminal.registerMarker(0)
          : null;
      } catch {
        marker = null;
      }
      if (marker === null || typeof marker !== 'object') continue;
      this.#attributionKeys.add(key);
      this.#pendingAttribution.push({ key, text, marker, attempts: 0, actor, fromTop, column });
    }
    this.#applyPendingAttribution();
  }

  /** Highlight locally typed human input as it is echoed by the remote shell. */
  highlightHumanInput(data) {
    if (this.#disposed || typeof data !== 'string') return;
    const text = data.replace(/[\r\n]+/gu, '');
    if (text.length === 0 || /[\u0000-\u001f\u007f]/u.test(text)) return;
    this.highlightInputEvents([{
      actor: 'human',
      text,
      inputText: text,
      at: Date.now(),
    }]);
  }

  #applyPendingAttribution() {
    if (this.#disposed || this.#pendingAttribution.length === 0) return;
    const buffer = this.#terminal?.buffer?.active;
    if (buffer === null || typeof buffer !== 'object'
      || !Number.isInteger(buffer.length) || typeof buffer.getLine !== 'function') return;
    const cursorLine = Number.isInteger(buffer.baseY) && Number.isInteger(buffer.cursorY)
      ? buffer.baseY + buffer.cursorY
      : null;
    for (const item of [...this.#pendingAttribution]) {
      item.attempts += 1;
      const markerLine = item.fromTop ? 0 : (Number.isInteger(item.marker.line) ? item.marker.line : cursorLine);
      if (markerLine === null) {
        this.#removePendingAttribution(item);
        continue;
      }
      const start = Math.max(0, Math.min(markerLine, buffer.length - 1));
      const end = item.fromTop
        ? Math.min(buffer.length - 1, start + 2000)
        : Math.min(buffer.length - 1, start + 20);
      const rows = [];
      let combined = '';
      for (let y = start; y <= end; y += 1) {
        const line = buffer.getLine(y);
        const text = typeof line?.translateToString === 'function' ? line.translateToString(true) : '';
        rows.push({ y, start: combined.length, end: combined.length + text.length, text });
        combined += text;
      }
      const foundAt = combined.indexOf(item.text, item.column ?? 0);
      if (foundAt < 0) {
        if (item.attempts > 40) this.#removePendingAttribution(item);
        continue;
      }
      const foundEnd = foundAt + item.text.length;
      let decorated = false;
      for (const row of rows) {
        const from = Math.max(foundAt, row.start);
        const to = Math.min(foundEnd, row.end);
        if (to <= from) continue;
        const x = from - row.start;
        const width = Math.max(1, to - from);
        let marker = item.marker;
        if (cursorLine !== null && typeof this.#terminal.registerMarker === 'function') {
          try {
            marker = this.#terminal.registerMarker(row.y - cursorLine);
          } catch {
            marker = item.marker;
          }
        }
        if (marker === null || typeof this.#terminal.registerDecoration !== 'function') continue;
        let decoration = null;
        try {
          decoration = this.#terminal.registerDecoration({
            marker,
            x,
            width,
            backgroundColor: item.actor === 'human' ? sshAttributionColors().humanBg : sshAttributionColors().agentBg,
            foregroundColor: item.actor === 'human' ? sshAttributionColors().humanFg : sshAttributionColors().agentFg,
            layer: 'top',
          });
        } catch {
          decoration = null;
        }
        if (decoration !== null && typeof decoration === 'object') {
          try {
            decoration.onRender?.((element) => element.classList.add('dsl-ssh-ai-input'));
          } catch {
            // Decoration rendering is best effort.
          }
          this.#attributionDecorations.push(decoration);
          decorated = true;
        }
      }
      if (!decorated && item.attempts <= 40) continue;
      this.#removePendingAttribution(item);
    }
  }

  #removePendingAttribution(item) {
    const index = this.#pendingAttribution.indexOf(item);
    if (index >= 0) this.#pendingAttribution.splice(index, 1);
    try {
      item.marker?.dispose?.();
    } catch {
      // Marker cleanup is best effort.
    }
  }

  /** Coalesce ResizeObserver bursts into one fit on the next frame/timer. */
  scheduleFit() {
    if (this.#disposed || this.#fitTimer !== null) return;
    this.#fitTimer = this.#scheduleFit(() => {
      this.#fitTimer = null;
      this.fit();
    });
  }

  /** Fit once; skip hidden or zero-size panes so split transitions do not shrink the remote terminal. */
  fit() {
    if (this.#disposed || this.#fitAddon === null || this.#container === null) return false;
    if (!this.#containerHasUsableSize()) return false;
    try {
      this.#fitAddon.fit();
      return true;
    } catch {
      return false;
    }
  }

  #containerHasUsableSize() {
    const container = this.#container;
    if (container === null) return false;
    let width = 0;
    let height = 0;
    try {
      if (typeof container.getBoundingClientRect === 'function') {
        const rect = container.getBoundingClientRect();
        width = Number(rect?.width) || 0;
        height = Number(rect?.height) || 0;
      }
      if (width <= 0) width = Number(container.clientWidth) || 0;
      if (height <= 0) height = Number(container.clientHeight) || 0;
    } catch {
      return false;
    }
    return width >= SSH_TERMINAL_FIT_MIN_WIDTH && height >= SSH_TERMINAL_FIT_MIN_HEIGHT;
  }

  openSearch() {
    this.setSearchOpen(true);
  }

  closeSearch() {
    this.setSearchOpen(false);
  }

  toggleSearch() {
    this.setSearchOpen(!this.#state.searchOpen);
  }

  setSearchOpen(open) {
    if (this.#disposed) return;
    const next = open === true;
    if (next === this.#state.searchOpen) {
      if (next) this.#focusSearchInput();
      return;
    }
    this.#update({ searchOpen: next });
    if (next) this.#focusSearchInput();
    else {
      this.#resetSearch();
      this.focus();
    }
  }

  /** Register the search input so opening search can focus it. */
  setSearchInput(element) {
    this.#searchInput = element !== null && typeof element === 'object' ? element : null;
  }

  #focusSearchInput() {
    const input = this.#searchInput;
    if (input === null) return;
    try {
      if (typeof input.focus === 'function') input.focus();
      if (typeof input.select === 'function') input.select();
    } catch {
      // Focus is best effort while the search row mounts.
    }
  }

  setQuery(query) {
    if (this.#disposed) return;
    const value = typeof query === 'string' ? query : '';
    if (value === this.#state.query) return;
    this.#update({
      query: value,
      resultIndex: -1,
      resultCount: 0,
      searchStatus: value === '' ? 'idle' : this.#state.searchStatus,
    });
    if (value === '') {
      this.#clearSearchDecorations();
      return;
    }
    this.#runSearch('next', true);
  }

  findNext() {
    return this.#runSearch('next', false);
  }

  findPrevious() {
    return this.#runSearch('previous', false);
  }

  #runSearch(direction, incremental) {
    if (this.#disposed) return false;
    if (this.#state.query === '') return false;
    const addon = this.#searchAddon;
    if (addon === null || typeof addon.findNext !== 'function') {
      this.#update({ searchStatus: 'unavailable' });
      return false;
    }
    let matched = false;
    try {
      const options = { ...this.#searchOptions, incremental: incremental === true };
      matched = direction === 'previous'
        ? addon.findPrevious(this.#state.query, options) === true
        : addon.findNext(this.#state.query, options) === true;
    } catch {
      this.#update({ searchStatus: 'error' });
      return false;
    }
    this.#update({
      searchStatus: matched ? 'ok' : 'no-results',
      ...matched ? {} : { resultIndex: -1, resultCount: 0 },
    });
    return matched;
  }

  #handleSearchResults(event) {
    if (this.#disposed) return;
    const resultCount = Number.isInteger(event?.resultCount) && event.resultCount > 0 ? event.resultCount : 0;
    const resultIndex = Number.isInteger(event?.resultIndex) && event.resultIndex >= 0 ? event.resultIndex : -1;
    this.#update({
      resultCount,
      resultIndex: resultCount === 0 ? -1 : resultIndex,
      searchStatus: resultCount === 0 ? 'no-results' : 'ok',
    });
  }

  #resetSearch() {
    this.#update({ query: '', resultIndex: -1, resultCount: 0, searchStatus: 'idle' });
    this.#clearSearchDecorations();
  }

  #clearSearchDecorations() {
    try {
      this.#searchAddon?.clearActiveDecoration?.();
      this.#searchAddon?.clearDecorations?.();
    } catch {
      // Clearing decorations on a disposed terminal is harmless.
    }
  }

  /** Copy the current xterm selection; never sends bytes to the remote terminal. */
  copySelection() {
    if (this.#disposed) return false;
    let text = '';
    try {
      if (typeof this.#terminal.getSelection === 'function') text = this.#terminal.getSelection();
    } catch {
      text = '';
    }
    if (typeof text !== 'string' || text.length === 0) {
      this.#setCopyStatus('');
      return false;
    }
    const copied = this.#writeClipboard(text) === true;
    this.#setCopyStatus(copied ? 'copied' : 'failed');
    return copied;
  }

  /** Paste text through xterm so it uses the terminal's bracketed-paste path. */
  pasteText(text) {
    if (this.#disposed || typeof text !== 'string' || text.length === 0) return false;
    try {
      if (typeof this.#terminal.paste === 'function') {
        this.#terminal.paste(text);
      } else {
        void this.#model.send(text);
      }
      // Bracketed-paste markers contain control characters, so the generic
      // onData path drops the attribution. Highlight the pasted text directly.
      this.highlightHumanInput(text);
      return true;
    } catch {
      return false;
    }
  }

  async pasteFromClipboard() {
    if (this.#disposed) return false;
    let text = '';
    try {
      text = await this.#readClipboard();
    } catch {
      text = '';
    }
    if (typeof text !== 'string' || text.length === 0) {
      this.#setCopyStatus('failed');
      return false;
    }
    return this.pasteText(text);
  }

  #setCopyStatus(status) {
    this.#update({ copyStatus: typeof status === 'string' ? status : '' });
    if (this.#copyStatusTimer !== null) {
      clearTimeout(this.#copyStatusTimer);
      this.#copyStatusTimer = null;
    }
    if (this.#state.copyStatus !== '') {
      this.#copyStatusTimer = setTimeout(() => {
        this.#copyStatusTimer = null;
        if (!this.#disposed) this.#update({ copyStatus: '' });
      }, 1800);
      this.#copyStatusTimer.unref?.();
    }
  }

  /**
   * Terminal-local shortcut policy. Returns true only when the event was
   * consumed; returning false leaves xterm's normal raw key encoding alone
   * (Tab, arrows, Enter, Ctrl+C/D/Z, plain text).
   */
  handleKeyDown(event) {
    if (this.#disposed || event === null || typeof event !== 'object' || typeof event.key !== 'string') {
      return false;
    }
    const key = event.key.toLowerCase();
    const ctrl = event.ctrlKey === true;
    const meta = event.metaKey === true;
    const shift = event.shiftKey === true;
    const prevent = () => {
      if (typeof event.preventDefault === 'function') event.preventDefault();
    };
    if (key === 'escape' && this.#state.searchOpen) {
      prevent();
      this.closeSearch();
      return true;
    }
    if (ctrl && shift) {
      if (key === 'f') {
        prevent();
        this.openSearch();
        return true;
      }
      return false;
    }
    if (meta && !ctrl && !shift) {
      if (key === 'f') {
        prevent();
        this.openSearch();
        return true;
      }
    }
    return false;
  }

  focus() {
    if (this.#disposed) return;
    try {
      this.#terminal.focus?.();
    } catch {
      // Focusing a terminal that is not mounted yet is harmless.
    }
  }

  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    if (this.#fitTimer !== null) {
      try {
        this.#cancelFit(this.#fitTimer);
      } catch {
        // Timer cancellation is best effort.
      }
      this.#fitTimer = null;
    }
    try {
      this.#resizeObserver?.disconnect?.();
    } catch {
      // Disconnect on a disposed observer is harmless.
    }
    this.#resizeObserver = null;
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', this.#onWindowResize);
    }
    if (this.#copyStatusTimer !== null) {
      clearTimeout(this.#copyStatusTimer);
      this.#copyStatusTimer = null;
    }
    try {
      this.#unsubscribeSearchResults?.();
    } catch {
      // Search adapter cleanup is best effort.
    }
    this.#unsubscribeSearchResults = null;
    try {
      this.#writeParsedDisposable?.dispose?.();
    } catch {
      // Write-parsed listener cleanup is best effort.
    }
    this.#writeParsedDisposable = null;
    for (const item of this.#pendingAttribution.splice(0)) {
      try {
        item.marker?.dispose?.();
      } catch {
        // Marker cleanup is best effort.
      }
    }
    for (const decoration of this.#attributionDecorations.splice(0)) {
      try {
        decoration?.dispose?.();
      } catch {
        // Decoration cleanup is best effort.
      }
    }
    this.#attributionKeys.clear();
    this.#clearSearchDecorations();
    this.#searchInput = null;
    if (this.#container !== null && typeof this.#container.removeEventListener === 'function') {
      if (this.#onMouseUp !== null) this.#container.removeEventListener('mouseup', this.#onMouseUp);
      if (this.#onContextMenu !== null) this.#container.removeEventListener('contextmenu', this.#onContextMenu);
    }
    this.#onMouseUp = null;
    this.#onContextMenu = null;
    this.#container = null;
    this.#listeners.clear();
  }

  #update(patch) {
    if (this.#disposed) return;
    this.#state = Object.freeze({ ...this.#state, ...patch });
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch {
        // One subscriber must not break terminal resize/search handling.
      }
    }
  }
}

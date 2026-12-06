import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boot,
  fakeReact,
  findAll,
  loadEntry,
  makeRouter,
  prepare,
  renderPanel,
  textOf,
} from './client-harness.mjs';

function loadPlugin() {
  const loaded = loadEntry();
  const plugin = loaded.entry.factory((id) => {
    assert.equal(id, 'react');
    return fakeReact;
  });
  return { ...loaded, plugin };
}

class FakeTerminalSocket {
  constructor() {
    this.binaryType = 'blob';
    this.closed = false;
    this.listeners = new Map();
  }

  addEventListener(type, handler) {
    const list = this.listeners.get(type) ?? [];
    list.push(handler);
    this.listeners.set(type, list);
  }

  close() {
    this.closed = true;
  }

  emit(type, event = {}) {
    for (const handler of [...(this.listeners.get(type) ?? [])]) handler(event);
  }
}

/**
 * xterm-compatible fake. `resize()` mirrors xterm's public behavior: it
 * updates cols/rows and synchronously emits the onResize event the model
 * forwards to the resize RPC.
 */
class FakeXtermAdapter {
  constructor({ cols = 80, rows = 24 } = {}) {
    this.cols = cols;
    this.rows = rows;
    this.dataHandlers = [];
    this.resizeHandlers = [];
    this.writes = [];
    this.pasted = [];
    this.focusCount = 0;
    this.selection = '';
    this.element = null;
    this.lines = Array.from({ length: rows }, () => '');
    this.writeParsedHandlers = [];
    this.decorations = [];
    this.markers = [];
    const adapter = this;
    this.buffer = {
      active: {
        baseY: 0,
        cursorY: 0,
        get length() {
          return adapter.lines.length;
        },
        getLine(y) {
          return { translateToString: () => adapter.lines[y] ?? '' };
        },
      },
    };
  }

  onData(handler) {
    this.dataHandlers.push(handler);
    return () => {
      this.dataHandlers = this.dataHandlers.filter((item) => item !== handler);
    };
  }

  onResize(handler) {
    this.resizeHandlers.push(handler);
    return () => {
      this.resizeHandlers = this.resizeHandlers.filter((item) => item !== handler);
    };
  }

  onWriteParsed(handler) {
    this.writeParsedHandlers.push(handler);
    return () => {
      this.writeParsedHandlers = this.writeParsedHandlers.filter((item) => item !== handler);
    };
  }

  emitWriteParsed() {
    for (const handler of [...this.writeParsedHandlers]) handler();
  }

  registerMarker(offset = 0) {
    const marker = {
      line: this.buffer.active.baseY + this.buffer.active.cursorY + offset,
      disposed: false,
      dispose() {
        this.disposed = true;
      },
    };
    this.markers.push(marker);
    return marker;
  }

  registerDecoration(options) {
    const decoration = {
      options,
      disposed: false,
      onRender(handler) {
        this.render = handler;
      },
      dispose() {
        this.disposed = true;
      },
    };
    this.decorations.push(decoration);
    return decoration;
  }

  write(bytes) {
    this.writes.push(Buffer.from(bytes));
  }

  paste(text) {
    this.pasted.push(text);
    // Real xterm paste feeds the same onData path as typing.
    this.emitData(text);
  }

  resize(cols, rows) {
    const changed = cols !== this.cols || rows !== this.rows;
    this.cols = cols;
    this.rows = rows;
    if (changed) this.emitResize(cols, rows);
    return changed;
  }

  emitData(data) {
    for (const handler of [...this.dataHandlers]) handler(data);
  }

  emitResize(cols, rows) {
    for (const handler of [...this.resizeHandlers]) handler({ cols, rows });
  }

  getSelection() {
    return this.selection;
  }

  focus() {
    this.focusCount += 1;
  }
}

/** Mirrors FitAddon's external contract: fit() proposes and applies a size. */
class FakeFitAddon {
  constructor(adapter, { cellWidth = 9, cellHeight = 18, paddingWidth = 12, paddingHeight = 6, scrollbar = 10 } = {}) {
    this.adapter = adapter;
    this.cellWidth = cellWidth;
    this.cellHeight = cellHeight;
    this.paddingWidth = paddingWidth;
    this.paddingHeight = paddingHeight;
    this.scrollbar = scrollbar;
    this.fitCalls = 0;
  }

  fit() {
    this.fitCalls += 1;
    const container = this.adapter.element?.parentElement;
    if (!container) return;
    const width = Number(container.width) || Number(container.clientWidth) || 0;
    const height = Number(container.height) || Number(container.clientHeight) || 0;
    if (width <= 0 || height <= 0) return;
    const cols = Math.max(2, Math.floor((width - this.paddingWidth - this.scrollbar) / this.cellWidth));
    const rows = Math.max(1, Math.floor((height - this.paddingHeight) / this.cellHeight));
    this.adapter.resize(cols, rows);
  }
}

class FakeSearchAddon {
  constructor() {
    this.findNextCalls = [];
    this.findPreviousCalls = [];
    this.clearCalls = 0;
    this.clearActiveCalls = 0;
    this.resultListeners = new Set();
    this.onDidChangeResults = (listener) => {
      this.resultListeners.add(listener);
      return () => {
        this.resultListeners.delete(listener);
      };
    };
  }

  findNext(term, options) {
    this.findNextCalls.push({ term, options });
    return true;
  }

  findPrevious(term, options) {
    this.findPreviousCalls.push({ term, options });
    return true;
  }

  clearDecorations() {
    this.clearCalls += 1;
  }

  clearActiveDecoration() {
    this.clearActiveCalls += 1;
  }

  emitResults(resultIndex, resultCount) {
    for (const listener of [...this.resultListeners]) listener({ resultIndex, resultCount });
  }
}

class FakeResizeObserver {
  static instances = [];

  constructor(callback) {
    this.callback = callback;
    this.observed = [];
    this.disconnected = false;
    FakeResizeObserver.instances.push(this);
  }

  observe(element) {
    this.observed.push(element);
  }

  disconnect() {
    this.disconnected = true;
  }

  trigger() {
    this.callback([]);
  }
}

function createScheduler() {
  const tasks = new Map();
  let nextId = 1;
  return {
    schedule(callback) {
      const id = nextId++;
      tasks.set(id, callback);
      return id;
    },
    cancel(id) {
      tasks.delete(id);
    },
    flush() {
      const pending = [...tasks.values()];
      tasks.clear();
      for (const callback of pending) callback();
    },
    get size() {
      return tasks.size;
    },
  };
}

function makeContainer(width, height) {
  return {
    width,
    height,
    clientWidth: width,
    clientHeight: height,
    getBoundingClientRect() {
      return { width: this.width, height: this.height };
    },
  };
}

function makeModel(plugin, adapter, { resizes = [], inputs = [] } = {}) {
  const sockets = [];
  const model = new plugin.SshTerminalModel({
    sessionId: 'ssh-viewport-1',
    openSocket: () => {
      const socket = new FakeTerminalSocket();
      sockets.push(socket);
      return socket;
    },
    sendInput: (payload) => {
      inputs.push({ ...payload });
      return { ok: true, value: { bytesWritten: payload.data.length } };
    },
    resize: (cols, rows) => {
      resizes.push({ cols, rows });
      return { ok: true, value: { cols, rows } };
    },
  });
  model.attach(adapter);
  return { model, sockets, resizes, inputs };
}

test('SshTerminalViewport: container resize coalesces fit calls and forwards resulting cols/rows through terminal.onResize', () => {
  const { plugin } = loadPlugin();
  const adapter = new FakeXtermAdapter({ cols: 80, rows: 24 });
  const container = makeContainer(800, 400);
  adapter.element = { parentElement: container };
  const resizes = [];
  const { model } = makeModel(plugin, adapter, { resizes });
  const fitAddon = new FakeFitAddon(adapter);
  const scheduler = createScheduler();
  const viewport = new plugin.SshTerminalViewport({
    terminal: adapter,
    fitAddon,
    model,
    scheduleFit: scheduler.schedule,
    cancelFit: scheduler.cancel,
  });

  viewport.attachContainer(container, { ResizeObserver: FakeResizeObserver });
  assert.equal(scheduler.size, 1, 'the initial fit is scheduled once');
  scheduler.flush();
  assert.equal(fitAddon.fitCalls, 1);
  // (800 - 12 - 10) / 9 = 86 cols; (400 - 6) / 18 = 21 rows.
  assert.deepEqual(resizes, [{ cols: 86, rows: 21 }]);

  const observer = FakeResizeObserver.instances.at(-1);
  observer.trigger();
  observer.trigger();
  assert.equal(scheduler.size, 1, 'two ResizeObserver callbacks coalesce into one fit');
  scheduler.flush();
  assert.equal(fitAddon.fitCalls, 2);
  assert.equal(resizes.length, 1, 'a fit that does not change cols/rows sends no resize RPC');

  container.width = 600;
  container.height = 300;
  container.clientWidth = 600;
  container.clientHeight = 300;
  observer.trigger();
  scheduler.flush();
  // (600 - 22) / 9 = 64 cols; (300 - 6) / 18 = 16 rows.
  assert.deepEqual(resizes.at(-1), { cols: 64, rows: 16 });

  viewport.dispose();
  observer.trigger();
  scheduler.flush();
  assert.equal(resizes.length, 2, 'a disposed viewport ignores later observer callbacks');
  assert.equal(observer.disconnected, true);
});

test('SshTerminalViewport: hidden or zero-size panes skip fit and later refit when shown', () => {
  const { plugin } = loadPlugin();
  const adapter = new FakeXtermAdapter();
  const container = makeContainer(0, 0);
  adapter.element = { parentElement: container };
  const resizes = [];
  const { model } = makeModel(plugin, adapter, { resizes });
  const fitAddon = new FakeFitAddon(adapter);
  const scheduler = createScheduler();
  const viewport = new plugin.SshTerminalViewport({
    terminal: adapter,
    fitAddon,
    model,
    scheduleFit: scheduler.schedule,
    cancelFit: scheduler.cancel,
  });
  viewport.attachContainer(container, { ResizeObserver: FakeResizeObserver });
  scheduler.flush();
  assert.equal(fitAddon.fitCalls, 0);
  assert.deepEqual(resizes, [], 'a hidden pane must not shrink the remote PTY');

  container.width = 420;
  container.height = 260;
  container.clientWidth = 420;
  container.clientHeight = 260;
  FakeResizeObserver.instances.at(-1).trigger();
  scheduler.flush();
  assert.equal(fitAddon.fitCalls, 1);
  assert.deepEqual(resizes.at(-1), { cols: 44, rows: 14 });
});

test('SshTerminalViewport: search walks scrollback results, focuses the search input, and never sends terminal input', () => {
  const { plugin } = loadPlugin();
  const adapter = new FakeXtermAdapter();
  const inputs = [];
  const { model } = makeModel(plugin, adapter, { inputs });
  const search = new FakeSearchAddon();
  const viewport = new plugin.SshTerminalViewport({
    terminal: adapter,
    searchAddon: search,
    model,
  });
  const focused = [];
  viewport.setSearchInput({
    focus() { focused.push('focus'); },
    select() { focused.push('select'); },
  });

  viewport.openSearch();
  assert.equal(viewport.getSnapshot().searchOpen, true);
  assert.deepEqual(focused, ['focus', 'select']);

  viewport.setQuery('error');
  assert.equal(viewport.getSnapshot().query, 'error');
  assert.equal(search.findNextCalls.length, 1);
  assert.equal(search.findNextCalls[0].term, 'error');
  assert.equal(search.findNextCalls[0].options.incremental, true);
  assert.equal(search.findNextCalls[0].options.matchBackground, '#7a6a2a', 'search decorations are passed to the addon');

  search.emitResults(0, 3);
  assert.equal(viewport.getSnapshot().resultCount, 3);
  assert.equal(viewport.getSnapshot().resultIndex, 0);
  assert.equal(viewport.getSnapshot().searchStatus, 'ok');

  assert.equal(viewport.findNext(), true);
  assert.equal(search.findNextCalls[0].options.incremental, true);
  assert.equal(search.findNextCalls.at(-1).options.incremental, false, 'explicit Next does not re-run incremental search');
  assert.equal(viewport.findPrevious(), true);
  assert.equal(search.findPreviousCalls.length, 1);

  viewport.closeSearch();
  assert.equal(viewport.getSnapshot().searchOpen, false);
  assert.equal(viewport.getSnapshot().query, '');
  assert.equal(search.clearCalls, 1);
  assert.equal(adapter.focusCount, 1, 'closing search returns focus to the terminal');
  assert.deepEqual(inputs, [], 'searching must never write to the PTY');
});

test('SshTerminalViewport: selection copies on mouseup and right-click pastes without Enter; C/V shortcuts stay raw', async () => {
  const { plugin } = loadPlugin();
  const adapter = new FakeXtermAdapter();
  adapter.selection = 'prompt$ ls -la';
  const inputs = [];
  const { model } = makeModel(plugin, adapter, { inputs });
  const clipboardWrites = [];
  const viewport = new plugin.SshTerminalViewport({
    terminal: adapter,
    model,
    writeClipboard: (text) => {
      clipboardWrites.push(text);
      return true;
    },
    readClipboard: () => Promise.resolve('echo hi'),
  });
  const listeners = {};
  const container = {
    addEventListener(name, handler) {
      listeners[name] = handler;
    },
    removeEventListener() {},
  };
  viewport.attachContainer(container, { ResizeObserver: null });

  assert.equal(
    viewport.handleKeyDown({ key: 'c', ctrlKey: true, shiftKey: true, preventDefault() {} }),
    false,
    'Ctrl+Shift+C is no longer a copy shortcut',
  );
  assert.equal(
    viewport.handleKeyDown({ key: 'v', ctrlKey: true, shiftKey: true, preventDefault() {} }),
    false,
    'Ctrl+Shift+V is no longer a paste shortcut',
  );
  assert.deepEqual(clipboardWrites, []);

  listeners.mouseup();
  assert.deepEqual(clipboardWrites, ['prompt$ ls -la']);
  assert.equal(viewport.getSnapshot().copyStatus, 'copied');

  await listeners.contextmenu({ preventDefault() {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(adapter.pasted, ['echo hi']);
  assert.deepEqual(inputs, [{ sessionId: 'ssh-viewport-1', data: 'echo hi', encoding: 'utf8' }]);
  assert.equal(inputs[0].data.includes('\r'), false, 'paste must not append Enter');
  assert.equal(inputs[0].data.includes('\n'), false, 'paste must not append a line ending');

  assert.equal(viewport.handleKeyDown({ key: 'Tab' }), false);
  assert.equal(viewport.handleKeyDown({ key: 'Enter' }), false);
  assert.equal(viewport.handleKeyDown({ key: 'c', ctrlKey: true }), false);
  assert.equal(viewport.handleKeyDown({ key: 'd', ctrlKey: true }), false);
  assert.equal(viewport.handleKeyDown({ key: 'z', ctrlKey: true }), false);
  assert.equal(viewport.handleKeyDown({ key: 'x' }), false);
  assert.equal(inputs.length, 1, 'unhandled keys never become synthetic input');
});

test('SshTerminalViewport: Ctrl+Shift+F opens search, Escape closes it, and plain Ctrl+F stays a raw terminal key', () => {
  const { plugin } = loadPlugin();
  const adapter = new FakeXtermAdapter();
  const { model } = makeModel(plugin, adapter);
  const search = new FakeSearchAddon();
  const viewport = new plugin.SshTerminalViewport({ terminal: adapter, searchAddon: search, model });

  assert.equal(viewport.handleKeyDown({ key: 'f', ctrlKey: true }), false, 'Ctrl+F must stay an ordinary terminal byte');
  assert.equal(viewport.handleKeyDown({ key: 'f', ctrlKey: true, shiftKey: true }), true);
  assert.equal(viewport.getSnapshot().searchOpen, true);

  assert.equal(viewport.handleKeyDown({ key: 'Escape' }), true);
  assert.equal(viewport.getSnapshot().searchOpen, false);
});

test('SshTerminalControls: toolbar and search row are wired to the viewport without terminal input', () => {
  const { plugin } = loadPlugin();
  const calls = [];
  const listeners = new Set();
  const state = {
    searchOpen: true,
    query: 'needle',
    resultIndex: 1,
    resultCount: 4,
    searchStatus: 'ok',
    copyStatus: '',
    canSearch: true,
  };
  const viewport = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      return state;
    },
    toggleSearch() { calls.push('toggle'); },
    openSearch() { calls.push('open'); },
    closeSearch() { calls.push('close'); },
    findNext() { calls.push('next'); },
    findPrevious() { calls.push('previous'); },
    copySelection() { calls.push('copy'); },
    pasteFromClipboard() { calls.push('paste'); },
    setSearchInput(element) { calls.push({ type: 'input', element }); },
    setQuery(query) { calls.push({ type: 'query', query }); },
  };
  const t = (key, params) => {
    if (key === 'sshTerminalSearchResults') return `${params.current}/${params.total}`;
    return key;
  };
  const tree = plugin.SshTerminalControls({ t, viewport });
  const buttons = findAll(tree, node => node.type === 'button');
  const byAction = action => buttons.find(button => button.props['data-dsl-terminal-action'] === action);
  assert.ok(byAction('search'));
  assert.ok(byAction('copy'));
  assert.ok(byAction('paste'));
  assert.ok(byAction('search-next'));
  assert.ok(byAction('search-previous'));
  assert.ok(byAction('search-close'));

  byAction('copy').props.onClick();
  byAction('paste').props.onClick();
  byAction('search-next').props.onClick();
  byAction('search-previous').props.onClick();
  byAction('search-close').props.onClick();
  assert.deepEqual(calls, ['copy', 'paste', 'next', 'previous', 'close']);

  const input = findAll(tree, node => node.props?.['data-dsl-terminal-search'] === 'true')[0];
  assert.ok(input);
  input.props.onChange({ target: { value: 'new term' } });
  assert.deepEqual(calls.at(-1), { type: 'query', query: 'new term' });
  input.props.onKeyDown({ key: 'Enter', preventDefault() {} });
  input.props.onKeyDown({ key: 'Enter', shiftKey: true, preventDefault() {} });
  assert.deepEqual(calls.slice(-2), ['next', 'previous']);
  input.props.onKeyDown({ key: 'Escape', preventDefault() {} });
  assert.equal(calls.at(-1), 'close');
  const count = findAll(tree, node => node.props?.['data-dsl-terminal-search-count'] === 'true')[0];
  assert.equal(textOf(count), '2/4');
});

test('SshTerminalView: terminal sessions show the terminal controls and hide the log-search box', async () => {
  const { plugin } = loadPlugin();
  const t = (key) => key;
  const session = {
    id: 'ssh-terminal-view-1',
    transport: 'ssh',
    terminal: true,
    host: 'h',
    user: 'u',
    port: 22,
    label: 'u@h',
    state: 'connected',
    cols: 120,
    rows: 30,
  };
  const logModel = {
    openTerminalStream: () => new FakeTerminalSocket(),
    sendTerminalInput: () => Promise.resolve({ ok: true }),
    resizeTerminal: () => Promise.resolve({ ok: true }),
  };
  const tree = plugin.SshTerminalView({ t, session, logModel });
  const controls = findAll(tree, node => node.type === plugin.SshTerminalControls);
  assert.equal(controls.length, 1);
  assert.equal(controls[0].props.viewport, null, 'the controls render before the xterm module resolves');
  const host = findAll(tree, node => node.props?.['data-dsl-terminal-host'] === session.id);
  assert.equal(host.length, 1);
  assert.equal(findAll(tree, node => node.props?.['data-dsl-search'] === 'true').length, 0);
});

test('createSshTerminalOptions: scrollback, scrollbar theme and mouse scrolling are enabled', () => {
  const { plugin } = loadPlugin();
  const options = plugin.createSshTerminalOptions();
  assert.ok(options.scrollback >= 5000, `scrollback is ${options.scrollback}`);
  assert.equal(options.scrollOnUserInput, true);
  assert.equal(options.scrollOnEraseInDisplay, true);
  assert.equal(options.rightClickSelectsWord, true);
  assert.equal(options.allowProposedApi, true, 'search decorations use xterm proposed decoration API');
  assert.equal(typeof options.theme.scrollbarSliderBackground, 'string');
  assert.equal(options.theme.background, '#ffffff');
  assert.equal(options.theme.foreground, '#1f2328');
  assert.notEqual(options.theme.foreground, options.theme.background, 'terminal text must not be invisible on the DSH surface');
});

test('eventTargetIsTerminal: panel shortcuts ignore xterm and terminal-search key events', () => {
  const { plugin } = loadPlugin();
  const terminalHost = {
    closest(selector) {
      return selector === '[data-dsl-terminal-host]' ? this : null;
    },
  };
  const terminalControls = {
    closest(selector) {
      return selector === '[data-dsl-terminal-controls]' ? this : null;
    },
  };
  const serialInput = {
    closest() {
      return null;
    },
  };
  assert.equal(plugin.eventTargetIsTerminal(terminalHost), true);
  assert.equal(plugin.eventTargetIsTerminal(terminalControls), true);
  assert.equal(plugin.eventTargetIsTerminal(serialInput), false);
  assert.equal(plugin.eventTargetIsTerminal(null), false);
});

test('panel shortcuts are bypassed when the key event originates inside the terminal host', async () => {
  const terminalSession = {
    id: 'ssh-terminal-keys',
    transport: 'ssh',
    terminal: true,
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    label: 'dev@buildbox.example',
    state: 'connected',
    cols: 120,
    rows: 30,
  };
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: [terminalSession] } },
  });
  const booted = await prepare(boot({ router }));
  const { tree } = renderPanel(booted);
  assert.equal(typeof tree.props.onKeyDown, 'function');
  let prevented = false;
  const terminalTarget = {
    closest(selector) {
      return selector === '[data-dsl-terminal-host]' ? { tagName: 'TEXTAREA' } : null;
    },
  };
  const handled = tree.props.onKeyDown({
    key: 'c',
    ctrlKey: true,
    shiftKey: true,
    target: terminalTarget,
    preventDefault() { prevented = true; },
  });
  assert.equal(handled, false, 'panel-wide Ctrl+Shift+C must not turn into a log-copy shortcut');
  assert.equal(prevented, false);
});

test('SshTerminalControls: null viewport renders a disabled toolbar instead of throwing', () => {
  const { plugin } = loadPlugin();
  const tree = plugin.SshTerminalControls({ t: (key) => key, viewport: null });
  const buttons = findAll(tree, node => node.type === 'button' && node.props?.['data-dsl-terminal-action']);
  assert.ok(buttons.length >= 3);
  for (const button of buttons) {
    assert.equal(button.props.disabled, true);
  }
});

test('SshTerminalViewport: an agent command echo gets a purple xterm decoration at the echoed range', () => {
  const { plugin } = loadPlugin();
  const adapter = new FakeXtermAdapter({ cols: 80, rows: 6 });
  const viewport = new plugin.SshTerminalViewport({
    terminal: adapter,
    model: { resize() {} },
  });
  assert.equal(typeof adapter.onWriteParsed, 'function');
  assert.equal(typeof viewport.highlightInputEvents, 'function');

  viewport.highlightInputEvents([{ actor: 'agent', text: '[AI] type "echo agent" + Enter', inputText: 'echo agent', at: 10 }]);
  assert.equal(adapter.writeParsedHandlers.length, 1, 'viewport must subscribe to onWriteParsed');
  assert.equal(adapter.markers.length, 1, 'viewport must anchor an attribution marker');
  adapter.lines[0] = '[root@board ~]# echo agent';
  adapter.emitWriteParsed();

  assert.equal(adapter.decorations.length, 1);
  const decoration = adapter.decorations[0];
  assert.equal(decoration.options.backgroundColor, '#ede9fe');
  assert.equal(decoration.options.foregroundColor, '#5b21b6');
  assert.equal(decoration.options.x, adapter.lines[0].indexOf('echo agent'));
  assert.equal(decoration.options.width, 'echo agent'.length);
  assert.equal(decoration.options.layer, 'top');

  const classes = [];
  decoration.render({ classList: { add: value => classes.push(value) } });
  assert.deepEqual(classes, ['dsl-ssh-ai-input']);
  viewport.dispose();
  assert.equal(decoration.disposed, true);
});

test('SshTerminalViewport: a wrapped agent command is decorated across both visual rows', () => {
  const { plugin } = loadPlugin();
  const adapter = new FakeXtermAdapter({ cols: 20, rows: 6 });
  const viewport = new plugin.SshTerminalViewport({
    terminal: adapter,
    model: { resize() {} },
  });

  viewport.highlightInputEvents([{ actor: 'agent', text: '[AI] type "1234567890123456789012345" + Enter', inputText: '1234567890123456789012345', at: 11 }]);
  adapter.lines[0] = '[root@board ~]# 1234567890';
  adapter.lines[1] = '123456789012345';
  adapter.emitWriteParsed();

  assert.equal(adapter.decorations.length, 2);
  assert.equal(adapter.decorations[0].options.x, adapter.lines[0].indexOf('1234567890'));
  assert.equal(adapter.decorations[1].options.x, 0);
  viewport.dispose();
});

test('SshTerminalViewport: human input echo gets an amber decoration', () => {
  const { plugin } = loadPlugin();
  const adapter = new FakeXtermAdapter({ cols: 80, rows: 6 });
  const viewport = new plugin.SshTerminalViewport({
    terminal: adapter,
    model: { resize() {} },
  });

  viewport.highlightHumanInput('human');
  adapter.lines[0] = '[root@board ~]# human';
  adapter.emitWriteParsed();

  assert.equal(adapter.decorations.length, 1);
  assert.equal(adapter.decorations[0].options.backgroundColor, '#fffbeb');
  assert.equal(adapter.decorations[0].options.foregroundColor, '#b45309');
  assert.equal(adapter.decorations[0].options.x, adapter.lines[0].indexOf('human'));
  viewport.dispose();
});

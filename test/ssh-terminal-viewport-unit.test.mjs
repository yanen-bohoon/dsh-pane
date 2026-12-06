import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SshTerminalViewport,
  EMPTY_TERMINAL_VIEW_STORE,
} from '../client-src/model/ssh-terminal-viewport.js';

function createHarness() {
  const calls = [];
  const clipboard = { written: [], read: 'pasted' };
  const terminal = {
    rows: 30,
    cols: 100,
    buffer: { active: { length: 200, viewportY: 10 } },
    onWriteParsed: () => ({ dispose() {} }),
    registerMarker: () => ({ line: 0, dispose() {} }),
    registerDecoration: () => ({ dispose() {} }),
    getSelection: () => 'picked',
    hasSelection: () => true,
    clearSelection: () => calls.push('clearSelection'),
    write: (text) => calls.push(`write:${text}`),
    paste: (text) => calls.push(`paste:${text}`),
    focus: () => calls.push('focus'),
  };
  const fitAddon = { fit: () => calls.push('fit') };
  const searchAddon = {
    onDidChangeResults: null,
    findNext: (query) => {
      calls.push(`findNext:${query}`);
      return true;
    },
    findPrevious: (query) => {
      calls.push(`findPrevious:${query}`);
      return false;
    },
    clearDecorations: () => calls.push('clearDecorations'),
    dispose() {},
  };
  const model = { resize: (cols, rows) => calls.push(`resize:${cols}x${rows}`) };
  const viewport = new SshTerminalViewport({
    terminal,
    fitAddon,
    searchAddon,
    model,
    scheduleFit: (callback) => {
      callback();
      return 1;
    },
    cancelFit: () => {},
    writeClipboard: (text) => {
      clipboard.written.push(text);
      return true;
    },
    readClipboard: async () => clipboard.read,
  });
  return { viewport, calls, clipboard };
}

test('SshTerminalViewport: requires an xterm-compatible terminal and a resizable model', () => {
  assert.throws(() => new SshTerminalViewport(), /xterm-compatible terminal/);
  assert.throws(
    () => new SshTerminalViewport({ terminal: {}, model: {} }),
    /model with resize/,
  );
});

test('SshTerminalViewport: query drives the injected search adapter', () => {
  const { viewport, calls } = createHarness();

  viewport.openSearch();
  assert.equal(viewport.getSnapshot().searchOpen, true);

  viewport.setQuery('boom');
  assert.ok(calls.includes('findNext:boom'), 'setQuery must search incrementally');
  assert.equal(viewport.getSnapshot().query, 'boom');

  viewport.setQuery('');
  assert.equal(viewport.getSnapshot().query, '');
  assert.ok(calls.includes('clearDecorations'));
});

test('SshTerminalViewport: only terminal-local shortcuts are consumed', () => {
  const { viewport } = createHarness();
  const event = (key, mods = {}) => ({
    key,
    preventDefault() {
      this.prevented = true;
    },
    ...mods,
  });

  const plainCtrlF = event('f', { ctrlKey: true });
  assert.equal(viewport.handleKeyDown(plainCtrlF), false, 'Ctrl+F must stay with xterm');

  const local = event('F', { ctrlKey: true, shiftKey: true });
  assert.equal(viewport.handleKeyDown(local), true, 'Ctrl+Shift+F opens search');
  assert.equal(local.prevented, true);

  assert.equal(viewport.handleKeyDown(event('Tab')), false, 'Tab must stay with xterm');
});

test('SshTerminalViewport: copy goes through the injected clipboard', () => {
  const { viewport, clipboard } = createHarness();

  assert.equal(viewport.copySelection(), true);
  assert.deepEqual(clipboard.written, ['picked']);
  assert.equal(viewport.getSnapshot().copyStatus, 'copied');
});

test('SshTerminalViewport: selecting copies on mouseup and right-click pastes', async () => {
  const listeners = {};
  const container = {
    addEventListener: (name, handler) => {
      listeners[name] = handler;
    },
    removeEventListener: () => {},
  };
  const { viewport, clipboard, calls } = createHarness();
  viewport.attachContainer(container);

  listeners.mouseup();
  assert.deepEqual(clipboard.written, ['picked'], 'mouseup on a selection must copy it');

  await listeners.contextmenu({ preventDefault() {} });
  await Promise.resolve();
  assert.ok(calls.some((call) => call === 'paste:pasted'), 'right-click must paste');
});

test('SshTerminalViewport: dispose unsubscribes and stops state updates', () => {
  const { viewport } = createHarness();

  viewport.dispose();
  assert.equal(viewport.handleKeyDown({ key: 'F', ctrlKey: true, shiftKey: true }), false);
  assert.equal(viewport.copySelection(), false);
  assert.equal(EMPTY_TERMINAL_VIEW_STORE.getSnapshot().searchOpen, false);
});

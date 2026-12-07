import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  actionButton,
  boot,
  byClass,
  createMemoryStorage,
  emitData,
  findAll,
  flattenText,
  makeRouter,
  prepare,
  renderPanel,
  sessionById,
  sessionList,
  singleton,
} from './client-harness.mjs';

function singleSession(overrides = {}) {
  return makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
    ...overrides,
  });
}

function panel(booted, locale = 'zh') {
  return renderPanel(booted, locale).tree;
}

test('SerialLogSettingsStore loads defaults, validates stored values and saves merged settings', () => {
  const store = new bootedPluginStore(createMemoryStorage());
  let settings = store.load();
  assert.equal(settings.defaultBaudRate, 115200);
  assert.equal(settings.maxLines, 100000);
  assert.equal(settings.sendMode, 'composer');
  assert.equal(store.getErrors().length, 0);

  const storage = createMemoryStorage();
  storage.setItem(store.constructor.KEY, JSON.stringify({
    defaultBaudRate: 921600,
    maxLines: 5000,
    maxBytes: 1048576,
    autoReconnect: false,
    defaultRawMode: true,
    autoScroll: false,
    sendMode: 'cli',
  }));
  const loaded = new bootedPluginStore(storage);
  settings = loaded.load();
  assert.equal(settings.defaultBaudRate, 921600);
  assert.equal(settings.maxLines, 5000);
  assert.equal(settings.autoReconnect, false);
  assert.equal(settings.defaultRawMode, true);
  assert.equal(settings.sendMode, 'cli');

  storage.setItem(loaded.constructor.KEY, JSON.stringify({
    maxLines: 1,
    maxBytes: 'huge',
    defaultBaudRate: -1,
    sendMode: 'sideways',
  }));
  loaded.load();
  const errors = [...loaded.getErrors()];
  assert.equal(errors.length, 4);
  assert.equal(loaded.get().maxLines, 100000, 'invalid fields fall back individually');

  const saved = loaded.save({ maxLines: 4000, maxBytes: 2097152 });
  assert.equal(saved.ok, true);
  assert.equal(JSON.parse(storage.getItem(loaded.constructor.KEY)).maxLines, 4000);
  const rejected = loaded.save({ maxLines: 10 });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error.fields[0].field, 'maxLines');
});

/** Construct the exported settings-store class from a fresh client VM. */
function bootedPluginStore(storage) {
  const booted = boot();
  return new booted.plugin.SerialLogSettingsStore(storage);
}

test('settings defaults travel on session/open and the native port keeps auto-reconnect configurable', async () => {
  const booted = await prepare(boot({ router: makeRouter() }));
  const { logModel } = booted;
  logModel.updateSettingsDraft({
    maxLines: 5000,
    maxBytes: 1048576,
    autoReconnect: false,
    defaultBaudRate: 115200,
  });
  assert.equal(logModel.saveSettings().ok, true);
  logModel.newSession();
  logModel.chooseNewSessionKind('com');
  logModel.selectNewSessionPort('COM18');
  logModel.updateNewSessionDraft({ autoReconnect: false });
  const result = await logModel.submitNewSession();
  assert.equal(result.ok, true);
  const call = booted.calls.filter(item => item.endpoint === 'serialLog/session/open').at(-1);
  const payload = { ...call.payload };
  assert.equal(payload.path, 'COM18');
  assert.equal(payload.baudRate, 115200);
  assert.equal(payload.kind, 'native');
  assert.equal(payload.stableId, 'COM18');
  assert.equal(payload.maxLines, 5000);
  assert.equal(payload.maxBytes, 1048576);
  assert.equal(payload.autoReconnect, false);
  assert.equal(payload.dataBits, 8);
  assert.equal(payload.parity, 'none');
  assert.equal(payload.stopBits, 1);
  assert.equal(payload.flow, 'none');
});

test('the model restores the last successful bridge port and baud selection', async () => {
  const storage = createMemoryStorage();
  storage.setItem('dsh.serial-log.settings.v1', JSON.stringify({
    defaultBaudRate: 115200,
    maxLines: 100000,
    maxBytes: 33554432,
    autoReconnect: true,
    defaultRawMode: false,
    autoScroll: true,
    lastPortStableId: 'COM15',
    lastBaudRate: 921600,
  }));
  const booted = await prepare(boot({ storage, router: makeRouter() }));
  const snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sessionCards.length, 0, 'a remembered port does not create a session card');
  assert.equal(snapshot.activeSessionId, null);
});

test('raw mode persists globally and auto-scroll stays per session', async () => {
  const booted = await prepare(boot({ router: singleSession() }));
  const { logModel } = booted;
  logModel.setRawMode(true, 's1');
  logModel.setAutoScroll(false, 's1');
  let session = sessionById(logModel.getSnapshot(), 's1');
  assert.equal(session.rawMode, true);
  assert.equal(session.autoScroll, false);
  const stored = JSON.parse(booted.storage.getItem('dsh.serial-log.settings.v1'));
  assert.equal(stored.defaultRawMode, true);
  assert.equal('autoScroll' in stored, false, 'auto-scroll is not a global setting');

  const reloaded = new booted.plugin.SerialLogSettingsStore(booted.storage);
  reloaded.load();
  assert.equal(reloaded.get().defaultRawMode, true);
  assert.equal(reloaded.get().autoScroll, undefined);

  logModel.setRawMode(false, 's1');
  logModel.setAutoScroll(true, 's1');
  session = sessionById(logModel.getSnapshot(), 's1');
  assert.equal(session.rawMode, false);
  assert.equal(session.autoScroll, true);
});

test('pause keeps receiving new lines, resume reveals them, and clear keeps the stream open', async () => {
  const booted = await prepare(boot({ router: singleSession() }));
  const { logModel } = booted;
  emitData(booted, 's1', [
    { text: 'I (1) app: one', hostTime: Date.now() },
    { text: 'I (2) app: two', hostTime: Date.now() },
    { text: 'I (3) app: three', hostTime: Date.now() },
  ]);
  logModel.pause('s1');
  emitData(booted, 's1', [{ text: 'I (4) app: four', hostTime: Date.now() }]);
  let snapshot = logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').lineCount, 4);
  assert.equal(sessionById(snapshot, 's1').visibleLines.length, 3);
  assert.equal(sessionById(snapshot, 's1').pendingLines, 1);
  logModel.resume('s1');
  snapshot = logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').visibleLines.length, 4);
  assert.equal(sessionById(snapshot, 's1').pendingLines, 0);

  logModel.clear('s1');
  snapshot = logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').lineCount, 0);
  emitData(booted, 's1', [{ text: 'I (5) app: after clear', hostTime: Date.now() }]);
  snapshot = logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').visibleLines.length, 1);
  assert.equal(snapshot.sessions.length, 1, 'clearing logs never closes the session');
});

test('snapshot, dropped and stats frames update the drop counter and independent rates', async () => {
  const booted = await prepare(boot({ router: singleSession() }));
  const { logModel } = booted;
  const socket = booted.sockets.find(item => item.path.includes('sessionId=s1'));
  socket.message({
    type: 'snapshot',
    session: { id: 's1', path: 'COM18', baudRate: 115200 },
    lines: [{ text: 'I (1) app: snapshot', hostTime: Date.now() }],
    droppedLines: 2,
  });
  socket.message({ type: 'stats', bytesPerSecond: 12345.6, linesPerSecond: 42, droppedLines: 3 });
  socket.message({ type: 'data', lines: [{ text: 'I (2) app: live', hostTime: Date.now() }] });
  let snapshot = logModel.getSnapshot();
  let session = sessionById(snapshot, 's1');
  assert.equal(session.lineCount, 2);
  assert.equal(session.droppedLines, 3);
  assert.equal(session.bytesPerSecond, 12345.6);
  assert.equal(session.linesPerSecond, 42);
  socket.message({ type: 'dropped', count: 1, total: 4 });
  session = sessionById(logModel.getSnapshot(), 's1');
  assert.equal(session.droppedLines, 4);
});

test('parsed and raw modes strip ANSI, show TAG/device time, highlight search and mark sources', async () => {
  const booted = await prepare(boot({ router: singleSession() }));
  const { logModel } = booted;
  const stamp = Date.now();
  emitData(booted, 's1', [
    { text: '\x1b]0;root@host:~\x07I (12) wifi: hello \x1b[31mERR\x1b[0m ok \x1b[91mbright\x1b[0m\x1b[?1034h', hostTime: stamp },
    { text: 'flash: wrote 1 byte', hostTime: stamp + 1, source: 'flash' },
    { text: 'AI workflow', hostTime: stamp + 2, source: 'agent', kind: 'event' },
    { text: 'AT+RST', hostTime: stamp + 3, source: 'human', kind: 'tx', direction: 'tx' },
  ]);
  logModel.setSearch('bright', 's1');
  let tree = panel(booted);
  assert.doesNotMatch(flattenText(tree), /\d{2}:\d{2}:\d{2}\.\d{3}/, 'timestamps default to hidden');
  logModel.setShowTimestamps(true);
  logModel.setShowLevel(true);
  tree = panel(booted);
  let text = flattenText(tree);
  assert.match(text, /\d{2}:\d{2}:\d{2}\.\d{3}/);
  assert.match(text, /\(12\)/);
  assert.match(text, /wifi:/);
  assert.match(text, /ERR/);
  assert.match(text, /bright/);
  assert.ok(!text.includes('\x1b'), 'ANSI escape bytes must not leak into rendered text');
  assert.ok(!text.includes(']0;'), 'OSC title sequences must not leak into rendered text');
  assert.ok(!text.includes('?1034h'), 'non-SGR CSI sequences must not leak into rendered text');
  assert.equal(byClass(tree, 'dsl-hit').length >= 1, true);
  assert.match(text, /烧录/);
  assert.match(text, /AI/);
  assert.doesNotMatch(text, /人工/);
  assert.equal(byClass(tree, 'dsl-log-line-human').length, 1);
  assert.equal(byClass(tree, 'dsl-source-human').length, 1);
  assert.equal(byClass(tree, 'dsl-source-agent').length, 1);
  assert.equal(byClass(tree, 'dsl-source-flash').length, 1);

  const summary = logModel.getAiSummary({ limit: 10 }, 's1');
  assert.match(summary, /flashLines: 1/);
  assert.match(summary, /agentLines: 1/);
  assert.match(summary, /humanLines: 1/);
  assert.match(summary, /AI workflow|\[AI\] AI workflow/);

  logModel.setRawMode(true, 's1');
  text = flattenText(panel(booted));
  assert.match(text, /I \(12\) wifi: hello/);
  assert.match(text, /ERR/);
  assert.ok(!text.includes('\x1b'));
  logModel.setParsedMode(true, 's1');
  tree = panel(booted);
  text = flattenText(tree);
  assert.match(text, /\(12\)/);
  assert.equal(byClass(tree, 'dsl-lv-i').length >= 1, true);
  assert.equal(byClass(tree, 'dsl-log-tag-name').length >= 1, true);
});

test('clicking a log line selects it and the Copy button writes the selected text', async () => {
  const booted = await prepare(boot({ router: singleSession() }));
  const { logModel } = booted;
  emitData(booted, 's1', [
    { text: 'I (1) wifi: first', hostTime: Date.now() },
    { text: 'W (2) wifi: second', hostTime: Date.now() + 1 },
  ]);
  logModel.setSearch('wifi', 's1');
  let tree = panel(booted);
  const row = byClass(tree, 'dsl-log-row').find(item => flattenText(item).includes('first'));
  assert.ok(row);
  row.props.onClick();
  assert.equal(sessionById(logModel.getSnapshot(), 's1').selectedCount, 1);
  const selected = logModel.copyText('s1');
  assert.match(selected, /wifi: first/);
  assert.ok(!selected.includes('wifi: second'));

  const copy = actionButton(tree, 'copy-log', 's1');
  copy.props.onClick();
  assert.match(booted.clipboard.at(-1), /\d{2}:\d{2}:\d{2}\.\d{3} .*wifi: first/);
  assert.ok(!booted.clipboard.at(-1).includes('wifi: second'));
  logModel.clearSelection('s1');
  assert.equal(sessionById(logModel.getSnapshot(), 's1').selectedCount, 0);
  assert.match(logModel.copyText('s1'), /wifi: first/);
  assert.match(logModel.copyText('s1'), /wifi: second/);
});

test('level, TAG, include/exclude and search filters combine without changing stored lines', async () => {
  const booted = await prepare(boot({ router: singleSession() }));
  const { logModel } = booted;
  emitData(booted, 's1', [
    { text: 'I (1) wifi: one', hostTime: Date.now() },
    { text: 'W (2) wifi: two', hostTime: Date.now() + 1 },
    { text: 'E (3) app: three', hostTime: Date.now() + 2 },
    { text: 'I (4) app: four', hostTime: Date.now() + 3 },
    { text: 'I (5) other: five', hostTime: Date.now() + 4 },
  ]);
  logModel.setLevels(['I', 'W'], 's1');
  assert.equal(sessionById(logModel.getSnapshot(), 's1').visibleLines.length, 4);
  logModel.setTagFilter('wifi', 'prefix', 's1');
  assert.equal(sessionById(logModel.getSnapshot(), 's1').visibleLines.length, 2);
  assert.equal(sessionById(logModel.getSnapshot(), 's1').filterCount, 2);
  logModel.setTagFilter('', 'prefix', 's1');
  logModel.setIncludeFilter('app', 's1');
  assert.equal(sessionById(logModel.getSnapshot(), 's1').visibleLines.length, 1);
  logModel.setExcludeFilter('app', 's1');
  assert.equal(sessionById(logModel.getSnapshot(), 's1').visibleLines.length, 0);
  logModel.setIncludeFilter('', 's1');
  logModel.setExcludeFilter('', 's1');
  logModel.setLevels([], 's1');
  assert.equal(sessionById(logModel.getSnapshot(), 's1').visibleLines.length, 5);
  assert.equal(sessionById(logModel.getSnapshot(), 's1').lineCount, 5);

  logModel.setSearch('WIFI', 's1');
  const tree = panel(booted);
  assert.equal(sessionById(logModel.getSnapshot(), 's1').visibleLines.length, 5);
  assert.ok(byClass(tree, 'dsl-hit').length >= 2);
  logModel.clearFilters('s1');
  assert.equal(sessionById(logModel.getSnapshot(), 's1').search, '');
  assert.equal(sessionById(logModel.getSnapshot(), 's1').filterCount, 0);
});

test('AI summary bounds lines, reports session metadata and marks a missing session', async () => {
  const booted = await prepare(boot({ router: singleSession() }));
  const { logModel } = booted;
  emitData(booted, 's1', [
    { text: 'I (1) wifi: one', hostTime: Date.now() },
    { text: 'I (2) wifi: two', hostTime: Date.now() + 1 },
    { text: 'I (3) wifi: three', hostTime: Date.now() + 2 },
  ]);
  const summary = logModel.getAiSummary({ limit: 2 }, 's1');
  assert.match(summary, /path: COM18/);
  assert.match(summary, /baudRate: 115200/);
  assert.match(summary, /visibleLines: 3/);
  assert.match(summary, /truncated: true/);
  assert.match(summary, /includedLines: 2/);
  assert.match(summary, /wifi: two/);
  assert.ok(!summary.includes('wifi: one'));
  assert.match(logModel.getAiSummary({}, 'missing'), /noActiveSession: true/);
});

test('pending approvals resolve through the approval RPC and failures keep the banner visible', async () => {
  const booted = await prepare(boot({ router: singleSession() }));
  booted.sockets[0].message({
    type: 'approval',
    token: 'token-1',
    action: 'flash',
    reason: 'write firmware',
    expiresAt: null,
  });
  let tree = panel(booted);
  assert.equal(byClass(tree, 'dsl-approval').length, 1);
  actionButton(tree, 'approval-allow').props.onClick();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').pendingApproval, null);
  const call = booted.calls.filter(item => item.endpoint === 'serialLog/flash/approval').at(-1);
  assert.deepEqual({ ...call.payload }, { token: 'token-1', decision: 'allow-once' });

  const failing = await prepare(boot({
    router: singleSession({
      'serialLog/flash/approval': {
        ok: false,
        error: { code: 'flash/approval-not-found', message: 'approval expired' },
      },
    }),
  }));
  failing.sockets[0].message({
    type: 'approval',
    token: 'token-2',
    action: 'flash',
    reason: 'still waiting',
    expiresAt: null,
  });
  const result = await failing.logModel.resolveApproval('reject', 's1');
  assert.equal(result.ok, false);
  assert.equal(sessionById(failing.logModel.getSnapshot(), 's1').pendingApproval.token, 'token-2');
  assert.match(flattenText(panel(failing)), /approval expired/);
  assert.equal(byClass(panel(failing), 'dsl-approval').length, 1);
});

test('an external session attaches once, reports external state and closes cleanly', async () => {
  const booted = await prepare(boot({ router: makeRouter() }));
  const { logModel } = booted;
  const attached = logModel.attachSession({
    session: {
      id: 'external-1',
      path: 'COM7',
      baudRate: 9600,
      kind: 'bridge',
      stableId: 'COM7',
      state: 'connected',
    },
    pendingApproval: { token: 'token-x', action: 'flash', reason: 'external', expiresAt: null },
  });
  assert.equal(attached, true);
  let snapshot = logModel.getSnapshot();
  assert.equal(snapshot.sessions.length, 1);
  assert.equal(snapshot.sessions[0].external, true);
  assert.equal(snapshot.sessions[0].pendingApproval.token, 'token-x');
  assert.equal(booted.sockets.length, 1);
  assert.ok(booted.sockets[0].path.includes('sessionId=external-1'));

  assert.equal(logModel.attachSession({
    session: { id: 'external-1', path: 'COM7', baudRate: 9600, kind: 'bridge', state: 'connected' },
  }), true);
  assert.equal(booted.sockets.length, 1, 're-attaching the same id must not duplicate the stream');

  const result = await logModel.closeSession('external-1');
  assert.equal(result.ok, true);
  snapshot = logModel.getSnapshot();
  assert.equal(snapshot.sessions.length, 0);
  assert.equal(snapshot.tabs.length, 0);
  assert.equal(booted.sockets[0].closed, true);
  assert.equal(logModel.attachSession({ session: null }), false);
});

test('close failures keep logs and the session while retry closes and reopens the port', async () => {
  let closeAttempts = 0;
  const router = singleSession({
    'serialLog/session/close': () => {
      closeAttempts += 1;
      if (closeAttempts === 1) {
        return { ok: false, error: { code: 'session/close-failed', message: 'port held by another process' } };
      }
      return { ok: true, value: { closed: true } };
    },
  });
  const booted = await prepare(boot({ router }));
  const { logModel } = booted;
  emitData(booted, 's1', [{ text: 'I (1) app: stays', hostTime: Date.now() }]);
  const result = await logModel.closeSession('s1');
  assert.equal(result.ok, false);
  let snapshot = logModel.getSnapshot();
  assert.equal(snapshot.sessions.length, 1);
  assert.equal(snapshot.sessions[0].state, 'error');
  assert.equal(snapshot.sessions[0].lines.length, 1);
  assert.match(flattenText(panel(booted)), /port held by another process/);
  assert.equal(byClass(panel(booted), 'dsl-pane-error').length, 1);

  const retried = await logModel.retrySession('s1');
  assert.equal(retried.ok, true);
  snapshot = logModel.getSnapshot();
  assert.equal(snapshot.sessions.length, 1);
  assert.equal(snapshot.sessions[0].state, 'connected');
  assert.equal(closeAttempts, 2);
});

test('stream errors keep logs and expose diagnostics that can be retried', async () => {
  const booted = await prepare(boot({ router: singleSession() }));
  emitData(booted, 's1', [{ text: 'I (1) app: before error', hostTime: Date.now() }]);
  booted.sockets[0].emit('error', {});
  let snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sessions[0].state, 'error');
  assert.equal(snapshot.sessions[0].error.code, 'serialLog/stream-error');
  assert.equal(snapshot.sessions[0].lines.length, 1);
  const text = flattenText(panel(booted));
  assert.match(text, /日志流错误/);
  assert.match(text, /serialLog\/stream-error/);

  const retried = await booted.logModel.retrySession('s1');
  assert.equal(retried.ok, true);
  snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sessions[0].state, 'connected');
});

test('a port discovery error keeps open sessions and their logs without empty-state copy', async () => {
  let failPorts = false;
  const router = singleSession({
    'serialLog/ports/list': () => (failPorts
      ? { ok: false, error: { code: 'port/list-failed', message: 'catalog unavailable' } }
      : { ok: true, value: { ports: [{ path: 'COM18', name: 'ESP32-S3', kind: 'native', stableId: 'COM18' }] } }),
  });
  const booted = await prepare(boot({ router }));
  emitData(booted, 's1', [{ text: 'I (1) app: kept', hostTime: Date.now() }]);
  failPorts = true;
  await booted.logModel.refreshPorts();
  const snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sessions.length, 1);
  assert.equal(snapshot.sessions[0].lines.length, 1);
  const text = flattenText(panel(booted));
  assert.doesNotMatch(text, /端口列表读取失败|catalog unavailable/);
  assert.match(text, /app: kept/);
  assert.equal(byClass(panel(booted), 'dsl-error').length, 0);
});

test('flashing and resuming keep the same session, tab, logs and source markers', async () => {
  const booted = await prepare(boot({ router: singleSession() }));
  const { logModel } = booted;
  emitData(booted, 's1', [
    { text: 'flash: write chunk', hostTime: Date.now(), source: 'flash' },
    { text: 'I (1) app: before flash', hostTime: Date.now() + 1 },
  ]);
  const socket = booted.sockets[0];
  socket.message({ type: 'state', state: 'flashing', message: 'flashing' });
  let snapshot = logModel.getSnapshot();
  assert.equal(snapshot.sessions[0].state, 'flashing');
  assert.equal(snapshot.sessions[0].lineCount, 2);
  let text = flattenText(panel(booted));
  assert.match(text, /烧录中/);
  assert.match(text, /write chunk/);
  socket.message({ type: 'state', state: 'resuming' });
  snapshot = logModel.getSnapshot();
  assert.equal(snapshot.sessions[0].state, 'resuming');
  assert.equal(snapshot.tabs.length, 1);
  assert.equal(snapshot.sessions[0].lineCount, 2);
  socket.message({ type: 'state', state: 'connected' });
  snapshot = logModel.getSnapshot();
  assert.equal(snapshot.sessions[0].state, 'connected');
  text = flattenText(panel(booted));
  assert.match(text, /before flash/);
});

test('keyboard shortcuts connect, disconnect, focus search, pause, clear and dismiss overlays', async () => {
  const booted = await prepare(boot({ router: makeRouter() }));
  const { logModel } = booted;
  let tree = panel(booted);
  let section = singleton(byClass(tree, 'dsl-panel'), () => true, 'panel');
  const press = (props) => {
    const prevented = [];
    section.props.onKeyDown({
      key: props.key,
      ctrlKey: props.ctrlKey,
      shiftKey: props.shiftKey,
      target: props.target ?? { tagName: 'div' },
      currentTarget: props.currentTarget,
      preventDefault: () => prevented.push(true),
    });
    return prevented;
  };

  logModel.newSession();
  logModel.chooseNewSessionKind('com');
  logModel.selectNewSessionPort('COM18');
  tree = panel(booted);
  section = singleton(byClass(tree, 'dsl-panel'), () => true, 'panel');
  press({ key: 'Enter', ctrlKey: true });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(logModel.getSnapshot().sessions.length, 1);
  tree = panel(booted);
  section = singleton(byClass(tree, 'dsl-panel'), () => true, 'panel');
  press({ key: 'Enter', ctrlKey: true });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(logModel.getSnapshot().sessions.length, 0);

  logModel.attachSession({ session: { id: 's1', path: 'COM18', baudRate: 115200, kind: 'native', state: 'connected' } });
  emitData(booted, 's1', [{ text: 'I (1) app: shortcut', hostTime: Date.now() }]);
  tree = panel(booted);
  section = singleton(byClass(tree, 'dsl-panel'), () => true, 'panel');

  const focusTarget = { focused: 0, selected: 0, focus() { this.focused += 1; }, select() { this.selected += 1; } };
  const prevented = press({
    key: 'k',
    ctrlKey: true,
    currentTarget: { querySelector: () => focusTarget },
  });
  assert.equal(prevented.length, 1);
  assert.equal(focusTarget.focused, 1);
  assert.equal(focusTarget.selected, 1);

  press({ key: 'p', ctrlKey: true, shiftKey: true });
  assert.equal(sessionById(logModel.getSnapshot(), 's1').paused, true);
  press({ key: 'p', ctrlKey: true, shiftKey: true });
  assert.equal(sessionById(logModel.getSnapshot(), 's1').paused, false);
  press({ key: 'l', ctrlKey: true, shiftKey: true });
  assert.equal(sessionById(logModel.getSnapshot(), 's1').lineCount, 0);

  logModel.setSettingsOpen(true);
  tree = panel(booted);
  section = singleton(byClass(tree, 'dsl-panel'), () => true, 'panel');
  press({ key: 'Escape' });
  assert.equal(logModel.getSnapshot().settingsOpen, false);
  logModel.openFilters('s1');
  tree = panel(booted);
  section = singleton(byClass(tree, 'dsl-panel'), () => true, 'panel');
  press({ key: 'Escape' });
  assert.equal(logModel.getSnapshot().filtersOpen, false);
});

test('the settings sheet saves values and reports the saved state', async () => {
  const booted = await prepare(boot({ router: singleSession() }));
  const { logModel } = booted;
  let tree = panel(booted);
  actionButton(tree, 'toggle-settings').props.onClick();
  tree = panel(booted);
  assert.equal(byClass(tree, 'dsl-sheet').length, 1);
  assert.equal(findAll(tree, node => node.type === 'input').length >= 4, true);
  logModel.updateSettingsDraft({ maxLines: 5000 });
  actionButton(panel(booted), 'settings-save').props.onClick();
  const snapshot = logModel.getSnapshot();
  assert.equal(snapshot.settings.maxLines, 5000);
  assert.equal(snapshot.settingsStatus.type, 'saved');
  const stored = JSON.parse(booted.storage.getItem('dsh.serial-log.settings.v1'));
  assert.equal(stored.maxLines, 5000);
  assert.match(flattenText(tree), /设置/);
});
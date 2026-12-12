import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_PORTS,
  actionButton,
  boot,
  byClass,
  clientSource,
  createHarness,
  createLocaleService,
  createMemoryStorage,
  emitData,
  fakeReact,
  findAll,
  flattenText,
  hasClass,
  loadEntry,
  makeRouter,
  makeSocket,
  mixedSessionList,
  prepare,
  renderPanel,
  sessionById,
  sessionList,
  singleton,
  sshSession,
  textOf,
} from './client-harness.mjs';
import { PANEL_CSS as panelCssSource } from '../client-src/lib/panel-css.js';
// 动作栏换行的判据是行为契约，这里直接驱动源码里的三个函数（不读源码字面量）。
import { measurePaneActionRow, syncPaneActionRows, watchPaneActionRow } from '../client-src/ui/terminal-view.js';

const REQUIRED_KEYS = [
  'panel',
  'title',
  'description',
  'emptyTitle',
  'emptyBody',
  'step1',
  'step2',
  'step3',
  'status',
  'limitation',
  'portsHeading',
  'refreshPorts',
  'noPorts',
  'loadFailed',
  'connect',
  'disconnect',
  'baudRate',
  'connectionIdle',
  'logHeading',
  'logEmpty',
  'pause',
  'resume',
  'clear',
  'save',
  'settingsHeading',
  'settingsSave',
  'filtersHeading',
  'levelFilter',
  'tagFilter',
  'includeFilter',
  'excludeFilter',
  'search',
  'rawMode',
  'parsedMode',
  'copy',
  'copyAiSummary',
  'copySucceeded',
  'copyFailed',
  'timeUnavailable',
  'sessionsHeading',
  'newSession',
  'newTerminal',
  'dataBits',
  'parity',
  'stopBits',
  'flowControl',
  'autoReconnect',
  'stateConnected',
  'stateIdle',
  'stateError',
  'layoutSingle',
  'layoutSplitV',
  'layoutSplitH',
  'sendComposer',
  'sendCli',
  'send',
  'textMode',
  'hexMode',
  'lineEnding',
  'encoding',
  'encodingUtf8',
  'encodingAscii',
  'nonAsciiPayload',
  'filterButton',
  'aiSummary',
  'closeTab',
  'collapseRail',
  'expandRail',
  'sessionOpenFailed',
  'invalidHex',
];

test('client.js loads the serial-log entry and declares the required inject surface', () => {
  const { entry } = loadEntry();
  assert.equal(entry.id, '@local/dsh-serial-log');
  const plugin = entry.factory(id => {
    assert.equal(id, 'react');
    return fakeReact;
  });
  assert.deepEqual(Object.keys(plugin).sort(), [
    'SerialLogDeviceStore',
    'SerialLogHistoryStore',
    'SerialLogSettingsStore',
    'SshTerminalControls',
    'SshTerminalModel',
    'SshTerminalView',
    'SshTerminalViewport',
    'apply',
    'createSshTerminalOptions',
    'eventTargetIsTerminal',
    'inject',
    'keyEventToBytes',
    'parseEspLog',
    'parseEspLogLine',
  ]);
  assert.equal(plugin.inject.length, 5);
  assert.deepEqual([...plugin.inject], [
    'slots',
    'locale',
    'connection',
    'sidebarRight',
    'sidebarRightTabs',
  ]);
});

test('apply registers complete English and Chinese dictionaries with every workbench label', () => {
  const { locales } = boot();
  assert.equal(locales.registrations.length, 1);
  const registration = locales.registrations[0];
  assert.equal(registration.ns, 'serialLog');
  assert.deepEqual(
    Object.keys(registration.dicts.en).sort(),
    Object.keys(registration.dicts.zh).sort(),
  );
  for (const key of REQUIRED_KEYS) {
    for (const locale of ['en', 'zh']) {
      const value = registration.dicts[locale][key];
      assert.equal(typeof value, 'string', `${locale}.${key} must be a string`);
      assert.ok(value.trim().length > 0, `${locale}.${key} must not be empty`);
    }
  }
  assert.notEqual(registration.dicts.en.limitation, registration.dicts.zh.limitation);
});

test('slot registrations stay inside slots.inject and keep the main/right-pane/header entry points', () => {
  const { injections, slotRegistrations, effects } = boot();
  assert.deepEqual(injections, [
    'sidebar.right.pane.tab.title',
    'main',
    'sidebar.right.pane.tab',
    'conversation.session.header.utilities',
  ]);
  assert.equal(slotRegistrations.length, 4);
  assert.equal(effects.length, 7);
  assert.ok(!injections.includes('sidebar.panellist'));
  for (const effect of effects) {
    assert.equal(typeof effect.label, 'string');
    assert.ok(effect.label.trim().length > 0);
  }
});

test('models expose the multi-session workbench API and refresh ports through /api', async () => {
  const booted = boot();
  const { model, logModel } = booted;
  for (const method of [
    'toggleSession', 'activateSession', 'openTab', 'closeTab', 'newTerminal', 'newSession',
    'setLayout', 'setSendMode', 'setRailCollapsed', 'toggleRail', 'setSettingsOpen',
    'toggleSettings', 'toggleFilters', 'openFilters', 'closeFilters', 'updateSessionDraft',
    'writeSession', 'updateSendDraft', 'getAiSummary', 'markSaved', 'retrySession',
  ]) {
    assert.equal(typeof logModel[method], 'function', `${method} must exist`);
  }
  await model.refresh();
  const listCall = booted.calls.find(call => call.endpoint === 'serialLog/ports/list');
  assert.equal(listCall.channel, '/api');
  assert.equal(JSON.stringify(listCall.payload), '{}');
  assert.equal(typeof listCall.signal.aborted, 'boolean');

  const snapshot = logModel.getSnapshot();
  assert.deepEqual([...snapshot.tabs], []);
  assert.deepEqual([...snapshot.sessions], []);
  assert.equal(snapshot.activeSessionId, null);
  assert.equal(snapshot.layout, 'single');
  assert.equal(snapshot.sendMode, 'composer');
  assert.equal(snapshot.railCollapsed, false);
  assert.equal(snapshot.sessionListAvailable, null);
});

test('session/list adopts every server session, one tab each, and one stream per session', async () => {
  const router = makeRouter({
    'serialLog/session/list': {
      ok: true,
      value: { sessions: sessionList(['s1', 's2']) },
    },
  });
  const booted = await prepare(boot({ router }));
  const snapshot = booted.logModel.getSnapshot();

  assert.deepEqual([...snapshot.sessions].map(session => session.id), ['s1', 's2']);
  assert.deepEqual([...snapshot.tabs], ['s1', 's2']);
  assert.equal(snapshot.activeSessionId, 's1');
  assert.equal(snapshot.sessionListAvailable, true);
  assert.equal(booted.sockets.length, 2);
  assert.ok(booted.sockets[0].path.includes('sessionId=s1'));
  assert.ok(booted.sockets[1].path.includes('sessionId=s2'));
  assert.equal(snapshot.sessionCards.length, 2);
  assert.equal(snapshot.sessionCards.filter(card => card.expanded).length, 1);

  const { tree } = renderPanel(booted);
  assert.equal(byClass(tree, 'dsl-status-pill').length, 0);
  assert.equal(flattenText(tree).includes('Host 共享 · 只读'), false);
  assert.equal(byClass(tree, 'dsl-session').length, 2);
});

test('session cards show origin badges and the rail keeps a reusable history list', async () => {
  const sessions = sessionList(['s1', 's2']).map((session, index) => ({
    ...session,
    origin: index === 0 ? 'ai' : 'human',
    dshSessionId: index === 0 ? 'dsh-a' : 'dsh-b',
  }));
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions } },
  });
  const booted = await prepare(boot({ router }));
  const tree = renderPanel(booted).tree;
  const cards = byClass(tree, 'dsl-session');
  assert.match(flattenText(cards[0]), /Agent/);
  assert.match(flattenText(cards[1]), /Human/);
  const historyTree = renderPanel(booted).tree;
  assert.equal(byClass(historyTree, 'dsl-history-button').length, 1);
  assert.match(flattenText(historyTree), /历史/);
  assert.equal(byClass(historyTree, 'dsl-reusable-item').length, 2);
  const firstHistory = byClass(historyTree, 'dsl-reusable-item')[0];
  assert.ok(firstHistory.props['data-dsl-device-key']);
  assert.equal(firstHistory.props['data-dsl-action'], undefined);
  assert.match(flattenText(firstHistory), /连接/);
  assert.match(flattenText(firstHistory), /删除/);
});

test('session/list reconciliation removes sessions the Host no longer reports', async () => {
  let sessions = sessionList(['s1', 's2']);
  const router = makeRouter({
    'serialLog/session/list': () => ({ ok: true, value: { sessions } }),
  });
  const booted = await prepare(boot({ router }));
  assert.deepEqual([...booted.logModel.getSnapshot().tabs], ['s1', 's2']);
  const s1Socket = booted.sockets.find(socket => socket.path.includes('sessionId=s1'));

  sessions = sessionList(['s2']);
  const result = await booted.logModel.refreshSessions();
  const snapshot = booted.logModel.getSnapshot();
  assert.equal(result.ok, true);
  assert.deepEqual([...snapshot.sessions].map(session => session.id), ['s2']);
  assert.deepEqual([...snapshot.tabs], ['s2']);
  assert.equal(snapshot.activeSessionId, 's2');
  assert.equal(s1Socket.closed, true);

  sessions = [];
  await booted.logModel.refreshSessions();
  assert.deepEqual([...booted.logModel.getSnapshot().sessions], []);
  assert.deepEqual([...booted.logModel.getSnapshot().tabs], []);
  assert.equal(booted.logModel.getSnapshot().activeSessionId, null);
});

test('session/current is the fallback when session/list is unavailable', async () => {
  const router = makeRouter({
    'serialLog/session/list': {
      ok: false,
      error: { code: 'serialLog/unknown-endpoint', message: 'session/list is not implemented' },
    },
    'serialLog/session/current': {
      ok: true,
      value: {
        session: {
          id: 'fallback-1',
          path: 'COM7',
          baudRate: 9600,
          kind: 'bridge',
          stableId: 'COM7',
          state: 'connected',
        },
      },
    },
  });
  const booted = await prepare(boot({ router }));
  const snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sessionListAvailable, false);
  assert.deepEqual([...snapshot.sessions].map(session => session.id), ['fallback-1']);
  assert.deepEqual([...snapshot.tabs], ['fallback-1']);
  assert.ok(booted.sockets[0].path.includes('sessionId=fallback-1'));
});

test('multiple ports open concurrently without auto-closing the previous session', async () => {
  const booted = await prepare(boot());
  const first = await booted.logModel.openPort({
    path: 'COM18', baudRate: 115200, kind: 'native', stableId: 'COM18', name: 'ESP32-S3',
  });
  assert.equal(first.ok, true);
  const second = await booted.logModel.openPort({
    path: 'COM15', baudRate: 115200, kind: 'bridge', stableId: 'COM15', name: 'STM32 CDC',
  });
  assert.equal(second.ok, true);

  const snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sessions.length, 2);
  assert.equal(snapshot.tabs.length, 2);
  assert.equal(snapshot.activeSessionId, 's2');
  assert.equal(snapshot.railCollapsed, false);
  assert.equal(booted.calls.filter(call => call.endpoint === 'serialLog/session/close').length, 0);
  assert.equal(booted.sockets.length, 2);

  const { tree } = renderPanel(booted);
  const cards = byClass(tree, 'dsl-session');
  assert.equal(cards.length, 2);
  assert.equal(byClass(tree, 'dsl-session-body').length, 0, 'a successful connection collapses the card');
  assert.equal(cards.filter(card => byClass(card, 'dsl-expanded').length === 1).length, 0);
  const accordion = findAll(tree, node => node.props?.['data-dsl-action'] === 'toggle-session'
    && node.props?.['data-dsl-session-card'] === 's2')[0];
  assert.ok(accordion);
  accordion.props.onClick();
  assert.equal(byClass(renderPanel(booted).tree, 'dsl-session-body').length, 1);
  findAll(renderPanel(booted).tree, node => node.props?.['data-dsl-action'] === 'toggle-session'
    && node.props?.['data-dsl-session-card'] === 's2')[0].props.onClick();
  assert.equal(byClass(renderPanel(booted).tree, 'dsl-session-body').length, 0);
});

test('tab clicks, left accordion and pane activation stay in sync; closing a tab closes that session', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.activateSession('s2');
  let snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.activeSessionId, 's2');
  assert.equal(snapshot.sessionCards.find(card => card.sessionId === 's2').expanded, false, 'tab activation does not expand the rail card');
  assert.equal(snapshot.sessionCards.find(card => card.sessionId === 's1').expanded, true, 'other cards keep their own state');

  let { tree } = renderPanel(booted);
  const tab2 = byClass(tree, 'dsl-term-tab').find(tab => tab.props['data-dsl-tab'] === 's2');
  assert.ok(tab2);
  tab2.props.onClick();
  assert.equal(booted.logModel.getSnapshot().activeSessionId, 's2');

  const closeTabButton = (targetTree, id) => {
    const button = findAll(targetTree, node => node.type === 'button'
      && node.props?.['data-dsl-action'] === 'close-tab'
      && node.props?.['data-dsl-session-id'] === id)[0];
    assert.ok(button, `missing close button for ${id}`);
    return button;
  };

  closeTabButton(tree, 's2').props.onClick({ stopPropagation() {} });
  await new Promise(resolve => setTimeout(resolve, 10));
  snapshot = booted.logModel.getSnapshot();
  let closeCalls = booted.calls.filter(call => call.endpoint === 'serialLog/session/close');
  assert.equal(closeCalls.length, 1);
  assert.equal(closeCalls[0].payload.sessionId, 's2');
  assert.deepEqual([...snapshot.sessions].map(item => item.id), ['s1']);
  assert.deepEqual([...snapshot.tabs], ['s1']);
  assert.equal(snapshot.activeSessionId, 's1', 'the nearest remaining tab becomes active');
  assert.equal(booted.logModel.openTab('s2'), false, 'a closed session cannot be re-opened as a dead tab');

  tree = renderPanel(booted).tree;
  closeTabButton(tree, 's1').props.onClick({ stopPropagation() {} });
  await new Promise(resolve => setTimeout(resolve, 10));
  snapshot = booted.logModel.getSnapshot();
  closeCalls = booted.calls.filter(call => call.endpoint === 'serialLog/session/close');
  assert.equal(closeCalls.length, 2);
  assert.equal(closeCalls[1].payload.sessionId, 's1');
  assert.deepEqual([...snapshot.sessions], []);
  assert.deepEqual([...snapshot.tabs], []);
  assert.equal(snapshot.activeSessionId, null);
  assert.equal(byClass(renderPanel(booted).tree, 'dsl-session').length, 0);
  assert.equal(byClass(renderPanel(booted).tree, 'dsl-history-button').length, 1);
});

test('vertical and horizontal splits render both panes, mark the participant teal and follow pane clicks', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.setLayout('split-v');
  let snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.layout, 'split-v');
  assert.deepEqual([...snapshot.panes], ['s1', 's2']);
  assert.equal(snapshot.splitSessionId, 's2');

  let { tree } = renderPanel(booted);
  const split = singleton(byClass(tree, 'dsl-split-area'), () => true, 'split area');
  assert.equal(split.props['data-layout'], 'split-v');
  assert.equal(byClass(tree, 'dsl-pane').length, 2);
  const activePane = singleton(byClass(tree, 'dsl-pane'), node => node.props['data-dsl-active'] === 'true', 'active pane');
  assert.equal(activePane.props['data-dsl-pane'], 's1');
  assert.equal(byClass(tree, 'dsl-pane-active').length, 1);
  const secondaryPane = singleton(byClass(tree, 'dsl-pane'), node => node.props['data-dsl-pane'] === 's2', 'secondary pane');
  assert.equal(byClass(secondaryPane, 'dsl-pane-secondary-split').length, 1);
  const splitTab = byClass(tree, 'dsl-term-tab').find(tab => tab.props['data-dsl-tab'] === 's2');
  assert.equal(byClass(splitTab, 'dsl-term-tab-split').length, 1);
  assert.equal(byClass(splitTab, 'dsl-term-tab-active').length, 0);

  secondaryPane.props.onPointerDown({ target: { closest: () => null } });
  snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.activeSessionId, 's2');
  assert.equal(snapshot.splitSessionId, 's1');
  ({ tree } = renderPanel(booted));
  assert.equal(byClass(tree, 'dsl-pane-active')[0].props['data-dsl-pane'], 's2');
  assert.equal(byClass(tree, 'dsl-term-tab').find(tab => tab.props['data-dsl-tab'] === 's1').props.className.includes('dsl-term-tab-split'), true);

  booted.logModel.setLayout('split-h');
  snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.layout, 'split-h');
  assert.equal(byClass(renderPanel(booted).tree, 'dsl-split-area')[0].props['data-layout'], 'split-h');
});

test('activating an SSH tab tells the Host which session the Agent should reuse', async () => {
  const router = makeRouter({
    'serialLog/session/list': {
      ok: true,
      value: {
        sessions: [
          sshSession('ssh-1'),
          sshSession('ssh-2', { host: 'other.example', label: 'dev@other.example' }),
        ],
      },
    },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.activateSession('ssh-2');
  await new Promise((resolve) => { setTimeout(resolve, 0); });

  const calls = booted.calls.filter(call => call.endpoint === 'serialLog/ssh/terminal/active');
  assert.ok(calls.length > 0, 'activating an SSH tab must notify the Host');
  assert.equal(calls.at(-1).payload.sessionId, 'ssh-2');
});

test('settings exposes the SSH command blacklist classes and their rule card', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
    'serialLog/ssh/guard/get': {
      ok: true,
      value: {
        guard: {
          enabled: { A: true, B: false, C: false, custom: false },
          custom: [],
          counts: { A1: 3 },
          rules: [
            { id: 'A1', class: 'A', title: 'rm -rf /', usage: '删除根目录' },
            { id: 'B1', class: 'B', title: 'rm -rf /Users', usage: '删除绝对路径' },
          ],
        },
      },
    },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.setSettingsOpen(true);
  await new Promise((resolve) => { setTimeout(resolve, 0); });

  const { tree } = renderPanel(booted);
  const boxes = findAll(tree, node => node.props?.['data-dsl-guard-class'] !== undefined);
  assert.equal(boxes.length, 4);
  assert.equal(boxes.find(box => box.props['data-dsl-guard-class'] === 'A').props.checked, true);
  assert.equal(boxes.find(box => box.props['data-dsl-guard-class'] === 'B').props.checked, false);

  const openA = findAll(tree, node => node.props?.['data-dsl-guard-open'] === 'A')[0];
  assert.ok(openA, 'A class must be clickable');
  openA.props.onClick();
  const { tree: withCard } = renderPanel(booted);
  const card = singleton(byClass(withCard, 'dsl-guard-sheet'), () => true, 'guard card');
  const table = singleton(byClass(card, 'dsl-guard-table'), () => true, 'guard table');
  const serialized = JSON.stringify(table);
  assert.ok(serialized.includes('rm -rf /'));
  assert.ok(serialized.includes('删除根目录'));
  assert.ok(serialized.includes('3'));
});

test('send mode lives in settings; the appbar keeps only the layout switch', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  const { tree } = renderPanel(booted);
  const appbar = singleton(byClass(tree, 'dsl-appbar'), () => true, 'appbar');
  const tabs = singleton(byClass(tree, 'dsl-terminal-tabs'), () => true, 'terminal tabs');

  assert.equal(byClass(appbar, 'dsl-send-mode').length, 0);
  assert.equal(byClass(appbar, 'dsl-layout-switch').length, 1);
  assert.equal(byClass(tabs, 'dsl-send-mode').length, 0);
  assert.equal(byClass(tabs, 'dsl-layout-switch').length, 0);

  booted.logModel.setSettingsOpen(true);
  const { tree: withSettings } = renderPanel(booted);
  const sendMode = findAll(withSettings, node => node.type === 'select' && node.props?.id === 'dsl-settings-send-mode')[0];
  assert.ok(sendMode, 'settings must expose the send-mode select');
  sendMode.props.onChange({ target: { value: 'cli' } });
  assert.equal(booted.logModel.getSnapshot().settingsDraft.sendMode, 'cli');

  booted.logModel.saveSettings();
  assert.equal(booted.logModel.getSnapshot().sendMode, 'cli');
});

test('composer mode writes the pane payload with the configured mode, ending and encoding', async () => {
  const booted = await prepare(boot());
  await booted.logModel.openPort({ path: 'COM18', baudRate: 115200, kind: 'native', stableId: 'COM18' });
  booted.logModel.updateSendDraft('s1', { text: 'AT+RST', mode: 'text', lineEnding: 'CRLF' });
  let result = await booted.logModel.writeSession('s1');
  assert.equal(result.ok, true);
  let write = booted.calls.filter(call => call.endpoint === 'serialLog/session/write').at(-1);
  assert.deepEqual({ ...write.payload }, { sessionId: 's1', data: 'AT+RST\r\n', encoding: 'utf8' });
  assert.equal(booted.logModel.getSnapshot().sessions[0].sendDraft.text, '');

  booted.logModel.updateSendDraft('s1', { text: '41 54 2B', mode: 'hex' });
  result = await booted.logModel.writeSession('s1');
  assert.equal(result.ok, true);
  write = booted.calls.filter(call => call.endpoint === 'serialLog/session/write').at(-1);
  assert.deepEqual({ ...write.payload }, { sessionId: 's1', data: '41542B', encoding: 'hex' });

  const writes = booted.calls.filter(call => call.endpoint === 'serialLog/session/write').length;
  booted.logModel.updateSendDraft('s1', { text: '4', mode: 'hex' });
  result = await booted.logModel.writeSession('s1');
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'serialLog/invalid-hex');
  assert.equal(booted.calls.filter(call => call.endpoint === 'serialLog/session/write').length, writes);
  assert.equal(booted.logModel.getSnapshot().sessions[0].sendError, 'serialLog/invalid-hex');

  booted.logModel.setLayout('split-v');
  await booted.logModel.openPort({ path: 'COM15', baudRate: 115200, kind: 'bridge', stableId: 'COM15' });
  booted.logModel.updateSendDraft('s1', { text: 'PING', mode: 'text', lineEnding: 'LF' });
  booted.logModel.updateSendDraft('s2', { text: 'PONG', mode: 'text', lineEnding: 'none' });
  const tree = renderPanel(booted).tree;
  assert.equal(byClass(tree, 'dsl-term-composer').length, 2);
  const composer1 = byClass(tree, 'dsl-term-composer').find(node => node.props['data-dsl-session-id'] === 's1');
  assert.ok(composer1);
  assert.equal(byClass(composer1, 'dsl-tc-input').length, 1);
  assert.equal(flattenText(byClass(composer1, 'dsl-tc-send')[0]), '发送');

  await booted.logModel.writeSession('s1');
  await booted.logModel.writeSession('s2');
  const writesList = booted.calls.filter(call => call.endpoint === 'serialLog/session/write');
  assert.deepEqual({ ...writesList.at(-2).payload }, { sessionId: 's1', data: 'PING\n', encoding: 'utf8' });
  assert.deepEqual({ ...writesList.at(-1).payload }, { sessionId: 's2', data: 'PONG', encoding: 'utf8' });
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').sendDraft.text, '');
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's2').sendDraft.text, '');
});

test('ASCII encoding validates 7-bit payloads, honors draft.encoding and never offers GBK', async () => {
  const booted = await prepare(boot());
  await booted.logModel.openPort({ path: 'COM18', baudRate: 115200, kind: 'native', stableId: 'COM18' });
  const { logModel } = booted;
  logModel.updateSendDraft('s1', { text: 'OK', mode: 'text', lineEnding: 'none', encoding: 'ASCII' });
  let session = sessionById(logModel.getSnapshot(), 's1');
  assert.equal(session.sendDraft.encoding, 'ASCII');
  assert.equal(session.sendDraft.charset, 'ASCII');

  let writesBefore = booted.calls.filter(call => call.endpoint === 'serialLog/session/write').length;
  let result = await logModel.writeSession('s1');
  assert.equal(result.ok, true);
  assert.equal(booted.calls.filter(call => call.endpoint === 'serialLog/session/write').length, writesBefore + 1);
  let write = booted.calls.filter(call => call.endpoint === 'serialLog/session/write').at(-1);
  assert.deepEqual({ ...write.payload }, { sessionId: 's1', data: 'OK', encoding: 'utf8' });
  assert.equal(sessionById(logModel.getSnapshot(), 's1').sendDraft.text, '');

  logModel.updateSendDraft('s1', { text: '温度', mode: 'text', lineEnding: 'none', encoding: 'ASCII' });
  writesBefore = booted.calls.filter(call => call.endpoint === 'serialLog/session/write').length;
  result = await logModel.writeSession('s1');
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'serialLog/non-ascii');
  assert.equal(booted.calls.filter(call => call.endpoint === 'serialLog/session/write').length, writesBefore);
  session = sessionById(logModel.getSnapshot(), 's1');
  assert.equal(session.sendError, 'serialLog/non-ascii');
  assert.equal(session.sendDraft.text, '温度', 'a rejected payload stays in the composer');

  const { tree } = renderPanel(booted);
  const composer = singleton(byClass(tree, 'dsl-term-composer'), () => true, 'composer');
  const encodingSelect = byClass(composer, 'dsl-tc-select')
    .find(node => node.props['aria-label'] === '编码');
  assert.ok(encodingSelect, 'the composer must expose an encoding select');
  const options = findAll(encodingSelect, node => node.type === 'option');
  assert.deepEqual(options.map(option => option.props.value), ['UTF-8', 'ASCII']);
  assert.ok(!options.some(option => option.props.value === 'GBK'), 'GBK must not be selectable');
  const pane = byClass(tree, 'dsl-pane').find(node => node.props['data-dsl-pane'] === 's1');
  const sendError = byClass(pane, 'dsl-send-error');
  assert.equal(sendError.length, 1);
  assert.match(flattenText(sendError[0]), /ASCII 模式只能发送 7 位 ASCII 字符。/);
  assert.equal(sendError[0].props.title, 'serialLog/non-ascii');

  logModel.updateSendDraft('s1', { text: 'OK', mode: 'text', lineEnding: 'none', encoding: 'UTF-8' });
  assert.equal(sessionById(logModel.getSnapshot(), 's1').sendError, '');
  result = await logModel.writeSession('s1');
  assert.equal(result.ok, true);

  logModel.updateSendDraft('s1', { text: '温度', mode: 'text', lineEnding: 'none', encoding: 'UTF-8' });
  result = await logModel.writeSession('s1');
  assert.equal(result.ok, true);
  write = booted.calls.filter(call => call.endpoint === 'serialLog/session/write').at(-1);
  assert.deepEqual({ ...write.payload }, { sessionId: 's1', data: '温度', encoding: 'utf8' });
});

test('CLI mode hides the composer and renders an inline prompt per pane; the mode persists', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.setLayout('split-v');
  booted.logModel.setSendMode('cli');
  const snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sendMode, 'cli');
  assert.equal(snapshot.settings.sendMode, 'cli');
  const stored = JSON.parse(booted.storage.getItem('dsh.serial-log.settings.v1'));
  assert.equal(stored.sendMode, 'cli');

  const { tree } = renderPanel(booted);

  const app = singleton(byClass(tree, 'dsl-app'), () => true, 'app');
  assert.ok(hasClass(app, 'dsl-send-cli'));
  assert.equal(byClass(tree, 'dsl-term-composer').length, 0);
  const inputLines = byClass(tree, 'dsl-term-input-line');
  assert.equal(inputLines.length, 2);
  assert.deepEqual(byClass(inputLines[0], 'dsl-term-prompt')[0].props.children, ['❯']);
  assert.equal(byClass(tree, 'dsl-term-entry').length, 2);
  assert.equal(byClass(tree, 'dsl-pane-actions').length, 2);
  assert.equal(tree.props['data-dsl-send-mode'], 'cli');

  booted.logModel.setSendMode('composer');
  const composerTree = renderPanel(booted).tree;
  assert.equal(byClass(composerTree, 'dsl-term-composer').length, 2);
  assert.equal(byClass(composerTree, 'dsl-term-input-line').length, 0);
});

test('TX stream frames render with direction/source and stay inside their own session', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.setLayout('split-v');
  const now = Date.now();
  emitData(booted, 's2', [
    { text: 'AT+RST', hostTime: now, source: 'human', kind: 'tx', direction: 'tx' },
    { text: 'I (42) wifi: beacon', hostTime: now + 1, source: 'agent', kind: 'event' },
  ]);
  const snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').lines.length, 0);
  assert.equal(sessionById(snapshot, 's2').lines.length, 2);
  assert.equal(sessionById(snapshot, 's2').lines[0].direction, 'tx');
  assert.equal(sessionById(snapshot, 's2').lines[0].source, 'human');
  assert.equal(sessionById(snapshot, 's2').lines[1].source, 'agent');

  let { tree } = renderPanel(booted);
  let pane2 = byClass(tree, 'dsl-pane').find(node => node.props['data-dsl-pane'] === 's2');
  let txRow = byClass(pane2, 'dsl-log-row').find(row => row.props['data-dsl-direction'] === 'tx');
  assert.ok(txRow);
  assert.doesNotMatch(flattenText(txRow), /TX/i, 'direction column is removed; colour carries it');
  assert.match(flattenText(txRow), /AT\+RST/);
  assert.ok(hasClass(txRow, 'dsl-log-line-human'));
  assert.equal(txRow.props['data-dsl-source'], 'human');
  const sysRow = byClass(pane2, 'dsl-log-row').find(row => row.props['data-dsl-direction'] === 'sys');
  assert.ok(sysRow);
  assert.equal(sysRow.props['data-dsl-source'], 'agent');
  const pane1 = byClass(tree, 'dsl-pane').find(node => node.props['data-dsl-pane'] === 's1');
  assert.equal(byClass(pane1, 'dsl-log-row').length, 0);
});

test('snapshot frames cap retained lines so a full Host buffer cannot freeze the panel', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
  });
  const booted = await prepare(boot({ router }));
  const socket = booted.sockets.find(item => item.path.includes('sessionId=s1'));
  const lines = Array.from({ length: 5000 }, (_, index) => ({ text: `line-${index}`, hostTime: index }));
  socket.message({
    type: 'snapshot',
    session: { id: 's1', path: 'COM18', baudRate: 115200 },
    lines,
    droppedLines: 0,
  });

  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.lines.length, 2000);
  assert.equal(session.lines[0].text, 'line-3000');
  assert.equal(session.lines.at(-1).text, 'line-4999');
});

test('a burst of data frames repaints once per interval and still leaves a working disconnect', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
  });
  const booted = await prepare(boot({ router }));
  const socket = booted.sockets.find(item => item.path.includes('sessionId=s1'));
  socket.message({
    type: 'snapshot',
    session: { id: 's1', path: 'COM18', baudRate: 115200 },
    lines: [],
    droppedLines: 0,
  });

  let notifies = 0;
  booted.logModel.subscribe(() => { notifies += 1; });
  notifies = 0;

  // A flooded port used to repaint once per frame; 200 frames in one tick must
  // not become 200 renders.
  for (let index = 0; index < 200; index += 1) {
    socket.message({ type: 'data', lines: [{ text: `burst-${index}`, hostTime: index }] });
    // An overflowing Host buffer reports drops beside every receiving frame.
    socket.message({ type: 'dropped', count: 1, total: index + 1 });
  }
  assert.equal(notifies, 1, 'only the leading publish is immediate');

  // The snapshot is rebuilt synchronously, so a reader never sees stale lines.
  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.lines.length, 200);
  assert.equal(session.lines.at(-1).text, 'burst-199');
  assert.equal(session.droppedLines, 200);

  // The click that disconnects the port must still reach the Host.
  const closing = booted.logModel.closeSession('s1');
  await Promise.resolve();
  assert.equal(booted.calls.some(call => call.endpoint === 'serialLog/session/close'), true);
  await closing;
});

test('an oversized log line is clipped for painting but stays whole in the DOM', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
  });
  const booted = await prepare(boot({ router }));
  const text = 'x'.repeat(100000);
  emitData(booted, 's1', [{ text, hostTime: Date.now() }]);

  const { tree } = renderPanel(booted);
  const row = byClass(tree, 'dsl-log-row')[0];
  assert.ok(row);
  assert.equal(row.props.title, undefined, 'log rows do not add a hover tooltip');
  // The clip is CSS (one visual row), not a data cut: a drag selection or Ctrl+A
  // copies the node text, so the DOM has to carry every character.
  assert.equal(textOf(row).length, text.length, `rendered ${textOf(row).length} chars`);
  assert.ok(hasClass(byClass(row, 'dsl-log-msg')[0], 'dsl-log-clip'), 'the cell is visually clipped');
  assert.equal(booted.logModel.copyText('s1'), text, 'copying still yields the whole line');
});

test('each pane action bar owns its RX/rows/search/filter/pause/clear/save/AI actions', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.setLayout('split-v');
  emitData(booted, 's1', [{ text: 'one', hostTime: Date.now() }]);
  emitData(booted, 's2', [{ text: 'two', hostTime: Date.now() }]);

  let { tree } = renderPanel(booted);
  const bars = byClass(tree, 'dsl-pane-actions');
  assert.equal(bars.length, 2);
  for (const id of ['s1', 's2']) {
    const bar = bars.find(node => node.props['data-dsl-pane-actions'] === id);
    assert.ok(bar);
    assert.equal(findAll(bar, node => node.props?.['data-dsl-search'] === 'true').length, 1);
    for (const action of ['filter', 'copy-log', 'pause', 'clear']) {
      assert.equal(
        findAll(bar, node => node.type === 'button' && node.props?.['data-dsl-action'] === action).length,
        1,
        `${id} must own ${action}`,
      );
    }
  }

  assert.equal(byClass(tree, 'dsl-terminal-subbar').length, 0, 'the separate subbar is removed');

  actionButton(tree, 'pause', 's2').props.onClick();
  let snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's2').paused, true);
  assert.equal(sessionById(snapshot, 's1').paused, false);
  assert.equal(snapshot.activeSessionId, 's1', 'a pane action does not steal activation');

  actionButton(tree, 'clear', 's2').props.onClick();
  snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').lineCount, 1);
  assert.equal(sessionById(snapshot, 's2').lineCount, 0);

  actionButton(tree, 'copy-log', 's1').props.onClick();
  snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').copyStatus, 'copied');
  assert.equal(sessionById(snapshot, 's2').copyStatus, '');
  assert.match(booted.clipboard.at(-1), /one/);

  actionButton(tree, 'filter', 's2').props.onClick();
  assert.equal(booted.logModel.getSnapshot().filterSessionId, 's2');
  assert.equal(booted.logModel.getSnapshot().activeSessionId, 's1');
});

test('search and filters are scoped per session and the filter sheet edits only that session', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.setSearch('wifi', 's2');
  booted.logModel.openFilters('s2');
  booted.logModel.setLevels(['E'], 's2');
  booted.logModel.setTagFilter('wifi', 'prefix', 's2');
  let snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's2').search, 'wifi');
  assert.equal(sessionById(snapshot, 's1').search, '');
  assert.equal(sessionById(snapshot, 's2').tagFilter, 'wifi');
  assert.equal(sessionById(snapshot, 's1').tagFilter, '');
  assert.deepEqual([...sessionById(snapshot, 's2').levelFilter], ['E']);
  assert.deepEqual([...sessionById(snapshot, 's1').levelFilter], []);
  assert.equal(sessionById(snapshot, 's2').filterCount, 2);
  assert.equal(snapshot.filterSessionId, 's2');
  assert.equal(snapshot.filtersOpen, true);

  let { tree } = renderPanel(booted);
  const dialog = singleton(byClass(tree, 'dsl-sheet'), node => node.props['data-dsl-filters'] === 's2', 'filter sheet');
  const tagInput = byClass(dialog, 'dsl-input').find(node => node.props.value === 'wifi');
  assert.ok(tagInput);
  assert.equal(byClass(dialog, 'dsl-level-check').length, 5);

  booted.logModel.closeFilters();
  snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.filtersOpen, false);
  assert.equal(snapshot.filterSessionId, null);

  booted.logModel.openFilters('s1');
  snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.filterSessionId, 's1');
  assert.equal(sessionById(snapshot, 's1').filtersOpen, true);
  assert.equal(sessionById(snapshot, 's2').filtersOpen, false);

  booted.logModel.clearFilters('s2');
  snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's2').search, '');
  assert.equal(sessionById(snapshot, 's2').tagFilter, '');

  booted.logModel.activateSession('s1');
  ({ tree } = renderPanel(booted));
  const searchInput = singleton(byClass(tree, 'dsl-search'), () => true, 'search box');
  assert.equal(byClass(searchInput, 'dsl-input').length, 0);
  assert.equal(findAll(searchInput, node => node.type === 'input')[0].props.value, '');
});

test('the top-left chevron collapses and restores the session rail', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  let { tree } = renderPanel(booted);
  actionButton(tree, 'toggle-rail').props.onClick();
  let snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.railCollapsed, true);
  tree = renderPanel(booted).tree;
  const app = singleton(byClass(tree, 'dsl-app'), () => true, 'app');
  assert.ok(hasClass(app, 'dsl-sidebar-collapsed'));
  const toggle = actionButton(tree, 'toggle-rail');
  assert.equal(toggle.props['aria-expanded'], 'false');

  toggle.props.onClick();
  snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.railCollapsed, false);
  tree = renderPanel(booted).tree;
  assert.equal(actionButton(tree, 'toggle-rail').props['aria-expanded'], 'true');
  assert.equal(byClass(tree, 'dsl-session').length, 2, 'rail content stays mounted for the CSS transition');
});

// 677px 宽的窗口属于「窄宽度」分支：rail 和终端区叠成一列，rail 藏在 auto 那一行里。
// 收起时如果 rail 仍参与布局，终端区就被挤到窗口底部，只剩一条空状态。
// 断言读源码而不是 client.js：真实回归多半是「改了 panel-css.js 忘了构建」。
test('the narrow layout drops a collapsed rail and keeps the terminal card full height', () => {
  const block = panelCssSource.slice(panelCssSource.indexOf('@container dsl (max-width: 720px)'));
  const narrow = block.slice(0, block.indexOf('@container dsl (max-width: 560px)'));
  assert.match(narrow, /\.dsl-sidebar-collapsed \.dsl-rail\s*\{[^}]*display:\s*none;/,
    'the collapsed rail must leave the grid, or its auto row still reserves the terminal height');
  // min-height 不跟着清掉，终端卡片就会继承桌面级的 430px 保底，极窄宽度下被压成一条带子。
  assert.match(narrow, /\.dsl-sidebar-collapsed \.dsl-terminal-card\s*\{[^}]*min-height:\s*0;/,
    'a collapsed rail must lift the desktop min-height, or the card collapses on very narrow widths');
});

// 320px 视口下面板只有 300px 宽，而这一排的控件都不收缩（指标 + 两个开关 + 搜索框 110px
// 起 + 过滤 + 三个图标按钮），overflow:hidden 于是把「暂停」「清空」裁到卡片外（实测
// right=336 / 361）。修复是「极窄容器下允许换行」，所以断言两半：① 窄容器里这一排必须能
// 换成多行且高度跟随；② 三个动作按钮绑成一组，换行时整组一起走，不会只剩一个掉到下一行。
// 两条都读 client-src 源码，不碰 client.js 产物；最后再用渲染树确认产物真的这么渲染。
test('a very narrow pane lets its action row wrap instead of clipping the icon buttons', async () => {
  // 阈值区间来自实测（无头 Edge、单栏、zh、卡片 ≤560px 的窄度量集）：359px 容器里这一排
  // 单行需要 359.33px（差 0.33px 被裁），360px 是第一个能单行装下的容器但余量为 0。
  // 所以门槛只能落在 359~360：调小会把 321~359px 重新推回裁按钮（340px 裁 2 个、358px 裁
  // 1 个），调大只会把 360px 这种「刚好装下」的容器白白换成两行。
  const WRAP_THRESHOLD_MIN = 359;
  const WRAP_THRESHOLD_MAX = 360;
  const thresholds = [...panelCssSource.matchAll(/@container dsl-pane \(max-width: (\d+)px\) \{/g)]
    .filter((match) => {
      const body = panelCssSource.slice(match.index, panelCssSource.indexOf('\n}', match.index));
      return /\.dsl-pane-actions\s*\{[^}]*flex-wrap:\s*wrap;/.test(body)
        && /\.dsl-pane-actions\s*\{[^}]*height:\s*auto;/.test(body);
    })
    .map((match) => Number(match[1]));
  assert.ok(
    thresholds.some(width => width >= WRAP_THRESHOLD_MIN && width <= WRAP_THRESHOLD_MAX),
    `the action row must wrap at a ${WRAP_THRESHOLD_MIN}~${WRAP_THRESHOLD_MAX}px container `
    + `(found: ${thresholds.length === 0 ? 'no wrapping block' : thresholds.join(' / ')}); below `
    + `${WRAP_THRESHOLD_MIN}px a 359.33px single line still clips the icon buttons, above `
    + `${WRAP_THRESHOLD_MAX}px panes that already fit get wrapped for nothing`,
  );

  const viewSource = readFileSync(new URL('../client-src/ui/terminal-view.js', import.meta.url), 'utf8');
  const groupStart = viewSource.indexOf("className: 'dsl-pane-action-group'");
  assert.notEqual(groupStart, -1, 'the three pane action buttons must render inside one group');
  const groupSource = viewSource.slice(groupStart, viewSource.indexOf('\n      ),', groupStart));
  for (const action of ['copy-log', 'pause', 'clear']) {
    assert.match(groupSource, new RegExp(`actionButton\\(\\s*'${action}'`),
      `a wrapped row must carry ${action} with the group, not leave it behind on its own line`);
  }

  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  const { tree } = renderPanel(booted);
  const bar = singleton(byClass(tree, 'dsl-pane-actions'), () => true, 'pane action row');
  const group = singleton(byClass(bar, 'dsl-pane-action-group'), () => true, 'pane action group');
  assert.deepEqual(
    findAll(group, node => node.type === 'button').map(node => node.props['data-dsl-action']),
    ['copy-log', 'pause', 'clear'],
    'the built client must render the three icon buttons as one wrap-around group',
  );
});
// —— 动作栏换行判据的行为契约（不锁源码字面量：等价重命名/重构照过，改坏行为必红）——
const ACTION_ROW_ATTR = 'data-dsl-pane-actions-wrap';

// 量测只碰这三样：两个宽度数 + 属性表；measures 数「这条栏被量了几次」，用量测行为断言调用次数，
// 不靠选择器字符串去猜实现。
function fakeActionRow(scrollWidth, clientWidth, initial = []) {
  const names = new Set(initial);
  const row = {
    clientWidth,
    // 单行所需宽（改它模拟 pane 从装得下变成装不下）。
    singleLine: scrollWidth,
    names,
    measures: 0,
    // 量一次就会读一次 scrollWidth：计数器挂在读数上，不依赖实现先调哪个属性。
    get scrollWidth() {
      row.measures += 1;
      return row.singleLine;
    },
    hasAttribute: name => names.has(name),
    removeAttribute: name => names.delete(name),
    setAttribute: name => names.add(name),
  };
  return row;
}

test('measurePaneActionRow marks a row exactly when its single-line width exceeds the available width', () => {
  const tight = fakeActionRow(400, 399);
  measurePaneActionRow(tight);
  assert.deepEqual([...tight.names], [ACTION_ROW_ATTR],
    'en 419（单行 400 装不进 399 的 pane）必须挂标记，否则图标按钮被 overflow:hidden 裁掉');

  const exact = fakeActionRow(400, 400);
  measurePaneActionRow(exact);
  assert.deepEqual([...exact.names], [],
    'en 420（单行恰好装下、余量为 0）不该挂标记：白换一行只会少 19px 日志区');

  const stale = fakeActionRow(400, 400, [ACTION_ROW_ATTR]);
  measurePaneActionRow(stale);
  assert.deepEqual([...stale.names], [],
    '量之前必须先摘标记：带着标记量到的是换行后的宽（永远装得下），会和换行状态来回抖');
});

test('the panel CSS wraps the row on the attribute the measurement actually sets', () => {
  const row = fakeActionRow(400, 399);
  measurePaneActionRow(row);
  const attribute = [...row.names][0];
  const selector = `.dsl-pane-actions[${attribute}="true"]`;
  const start = panelCssSource.indexOf(selector);
  assert.notEqual(start, -1,
    `量测挂的是 ${attribute}，CSS 就必须有 ${selector} 这条规则，否则挂了标记也换不了行`);
  const rule = panelCssSource.slice(start, panelCssSource.indexOf('}', start));
  assert.match(rule, /flex-wrap:\s*wrap;/, '标记命中后这一排必须允许换行');
  assert.match(rule, /height:\s*auto;/, '换行后高度要跟着内容长，否则第二行被 34px 的固定高裁掉');
});

test('syncPaneActionRows measures every action row under the panel root', () => {
  // 假 root 不关心实现查什么选择器：给它两行，它就得把这两行都量到（量的次数直接用 measures 数）。
  // 这样断言的是「调到了哪些节点」，不是「代码里写了哪个选择器字符串」。
  const rows = [fakeActionRow(400, 399), fakeActionRow(360, 360)];
  let asked = 0;
  const root = {
    querySelectorAll: () => {
      asked += 1;
      return rows;
    },
  };
  syncPaneActionRows(root);
  assert.equal(asked, 1, '一次同步只该查一遍面板根，别按每行各查一次');
  assert.deepEqual(rows.map(row => row.measures), [1, 1], '面板根下每一条动作栏各量一次（split-v 左右两栏）');
  assert.deepEqual([...rows[0].names], [ACTION_ROW_ATTR],
    'split-v 左栏（pane 380、单行 439）要换行，不能只量当前 pane');
  assert.deepEqual([...rows[1].names], [], '装得下的那条栏不许被顺手换成两行');
});

test('unmounting an action row disconnects its ResizeObserver and forgets the node', () => {
  const observers = [];
  class FakeResizeObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      this.disconnected = 0;
      observers.push(this);
    }

    observe(target) {
      this.targets.push(target);
    }

    disconnect() {
      this.disconnected += 1;
      this.targets = [];
    }
  }

  const previous = globalThis.ResizeObserver;
  globalThis.ResizeObserver = FakeResizeObserver;
  try {
    const row = fakeActionRow(400, 399);
    const cleanup = watchPaneActionRow(row);
    assert.equal(typeof cleanup, 'function',
      'ref 必须返回 cleanup，否则卸载时没人 disconnect（评审 B1：观察器会一直强持有已卸载的动作栏）');
    assert.equal(observers.length, 1);
    assert.deepEqual(observers[0].targets, [row]);

    cleanup();
    assert.equal(observers[0].disconnected, 1, '卸载必须 disconnect');
    assert.deepEqual(observers[0].targets, [], '离断后观察器不再持有这个节点');

    watchPaneActionRow(row);
    assert.equal(observers.length, 2,
      '离断后的节点重新挂载必须建新观察器；拿回已经 disconnect 的旧观察器，pane 变宽变窄就再也不会重量');
    assert.equal(observers[0].disconnected, 1);
  } finally {
    if (previous === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = previous;
  }
});

test('without ResizeObserver the row still measures on attach, and only a render can recover a width change', () => {
  // 这是交付里写明的已知限制，不是"支持"：宿主没有 ResizeObserver 时，拖动侧栏 / 窗口变窄
  // 不会触发重量，要等下一次 React 渲染（切语言包、切分栏、收起 rail…）才补得上。
  const previous = globalThis.ResizeObserver;
  delete globalThis.ResizeObserver;
  try {
    const row = fakeActionRow(400, 400);
    assert.equal(watchPaneActionRow(row), undefined, '没有 RO 就不该假装挂了观察器（也就没有 cleanup）');
    assert.deepEqual([...row.names], [], '挂载时 400 恰好装得下 → 不挂标记');

    row.clientWidth = 360;
    assert.deepEqual([...row.names], [],
      '无 RO + 无渲染：这一帧不会重量，标记还是旧的（已知限制，验收 1/2 在不触发渲染的宽度变化上不成立）');

    syncPaneActionRows({ querySelectorAll: () => [row] });
    assert.deepEqual([...row.names], [ACTION_ROW_ATTR], '下一次渲染后的 sync 会把标记补上');
  } finally {
    if (previous === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = previous;
  }
});

test('the panel re-measures every action row after each render', async () => {
  const effects = [];
  const previousEffect = fakeReact.useEffect;
  const previousRef = fakeReact.useRef;
  fakeReact.useEffect = (callback, deps) => { effects.push({ callback, deps }); };
  fakeReact.useRef = () => ({ current: null });
  try {
    const router = makeRouter({
      'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
    });
    const booted = await prepare(boot({ router }));
    const { tree } = renderPanel(booted);
    const panel = singleton(byClass(tree, 'dsl-panel'), () => true, 'panel root');
    assert.equal(typeof panel.props.ref, 'function',
      '面板根要能自报节点，否则渲染后没有可量的对象');

    // 「每次渲染后重量」在 React 里就是不传依赖数组（传 [] 只在首挂跑一次）；不断言"只有这一个"，
    // 免得面板将来加别的无依赖 effect 时误红 —— 只断言"跑它就会重量，而且每跑一次就重量一次"。
    const perRender = effects.filter(entry => entry.deps === undefined);
    assert.ok(perRender.length >= 1,
      '找不到不传依赖数组的 effect：传 [] 的 effect 只在首挂跑，切语言包就补不上英文那一段了');

    const rows = [fakeActionRow(400, 399), fakeActionRow(360, 360)];
    panel.props.ref({ querySelectorAll: () => rows });
    const runRender = () => { for (const entry of perRender) entry.callback(); };
    runRender();
    assert.deepEqual(rows.map(row => row.measures), [1, 1], '一次渲染后每条栏各量一次');
    assert.deepEqual(rows.map(row => [...row.names]), [[ACTION_ROW_ATTR], []],
      '切语言包不改 pane 宽度，只有这条路径能补上英文那一段');
    runRender();
    assert.deepEqual(rows.map(row => row.measures), [2, 2],
      '再渲染一次就要再量一次：只在首挂量一次（依赖数组 []）的写法必须在这里红');
  } finally {
    if (previousEffect === undefined) delete fakeReact.useEffect;
    else fakeReact.useEffect = previousEffect;
    if (previousRef === undefined) delete fakeReact.useRef;
    else fakeReact.useRef = previousRef;
  }
});

test('the appbar keeps the layout switch and settings, without duplicate status/refresh/AI/baud controls', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  const { tree } = renderPanel(booted);
  const appbar = singleton(byClass(tree, 'dsl-appbar'), () => true, 'appbar');
  assert.equal(flattenText(appbar).includes('dsh-pane'), false, 'the panel title is not repeated inside the appbar');
  assert.equal(byClass(appbar, 'dsl-status-pill').length, 0);
  assert.equal(byClass(appbar, 'dsl-direction-button').length, 0);
  assert.equal(byClass(appbar, 'dsl-level-button').length, 0);
  assert.equal(byClass(appbar, 'dsl-autoscroll-button').length, 0);
  assert.equal(byClass(appbar, 'dsl-timestamp-button').length, 0);
  assert.equal(byClass(appbar, 'dsl-settings-button').length, 1);
  const buttons = findAll(appbar, node => node.type === 'button');
  assert.equal(buttons.length, 5, 'rail toggle, layout trio, and settings live in the appbar');
  assert.equal(findAll(appbar, node => node.props?.['data-dsl-send-mode'] !== undefined).length, 0);
  assert.equal(findAll(appbar, node => node.type === 'select').length, 0);
  assert.equal(findAll(appbar, node => node.props?.['data-dsl-action'] === 'ai-summary').length, 0);
  assert.equal(byClass(tree, 'dsl-log-time').length, 0, 'timestamps default to hidden');
  assert.equal(booted.logModel.getSnapshot().settings.showDirection, undefined, 'direction is not a setting');
  assert.equal(byClass(tree, 'dsl-log-level').length, 0, 'level column defaults to hidden');

  actionButton(tree, 'toggle-settings').props.onClick();
  assert.equal(booted.logModel.getSnapshot().settingsOpen, true);
  const withSettings = renderPanel(booted).tree;
  const dialog = singleton(byClass(withSettings, 'dsl-sheet'), () => true, 'settings sheet');
  assert.equal(dialog.props.role, 'dialog');
  const parsed = findAll(withSettings, node => node.props?.id === 'dsl-settings-parsed')[0];
  const sendMode = findAll(withSettings, node => node.props?.id === 'dsl-settings-send-mode')[0];
  const timestamps = findAll(withSettings, node => node.props?.id === 'dsl-settings-timestamps')[0];
  const level = findAll(withSettings, node => node.props?.id === 'dsl-settings-level')[0];
  assert.ok(sendMode, 'settings must expose the send-mode select');
  assert.equal(parsed.props.checked, true);
  assert.equal(timestamps.props.checked, false);
  assert.equal(level.props.checked, false);
  assert.equal(findAll(withSettings, node => node.props?.id === 'dsl-settings-auto-scroll').length, 0);
  assert.equal(findAll(withSettings, node => node.props?.id === 'dsl-settings-direction').length, 0);
  const autoScrollButton = findAll(tree, node => node.props?.['data-dsl-action'] === 'autoscroll')[0];
  assert.ok(autoScrollButton, 'auto-scroll lives in the pane action bar');
  parsed.props.onChange({ target: { checked: false } });
  timestamps.props.onChange({ target: { checked: true } });
  level.props.onChange({ target: { checked: true } });
  const save = actionButton(renderPanel(booted).tree, 'settings-save');
  save.props.onClick();
  assert.equal(booted.logModel.getSnapshot().settingsStatus.type, 'saved');
  assert.equal(booted.logModel.getSnapshot().settings.showTimestamps, true);
  assert.equal(booted.logModel.getSnapshot().settings.showDirection, undefined);
  assert.equal(booted.logModel.getSnapshot().settings.showLevel, true);
  assert.equal(booted.logModel.getSnapshot().settings.defaultRawMode, true);
  assert.equal(booted.logModel.getSnapshot().sessions.every(session => session.rawMode === true), true);
  booted.logModel.updateSettingsDraft({ maxLines: 5000 });
  actionButton(renderPanel(booted).tree, 'settings-save').props.onClick();
  assert.equal(booted.logModel.getSnapshot().settings.maxLines, 5000);
  const stored = JSON.parse(booted.storage.getItem('dsh.serial-log.settings.v1'));
  assert.equal(stored.maxLines, 5000);
});

test('SSH sessions adopt into the same session list, tabs, cards and one stream map', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: mixedSessionList() } },
  });
  const booted = await prepare(boot({ router }));
  let snapshot = booted.logModel.getSnapshot();

  assert.deepEqual([...snapshot.sessions].map(session => session.id), ['s1', 's2', 'ssh-1']);
  assert.deepEqual([...snapshot.sessions].map(session => session.transport), ['serial', 'serial', 'ssh']);
  assert.deepEqual([...snapshot.tabs], ['s1', 's2', 'ssh-1']);
  assert.equal(snapshot.sessionCards.length, 3);
  const sshCard = snapshot.sessionCards.find(card => card.transport === 'ssh');
  assert.ok(sshCard);
  assert.equal(sshCard.transport, 'ssh');
  assert.equal(sshCard.host, 'buildbox.example');
  assert.equal(sshCard.user, 'dev');
  assert.equal(sshCard.port, 2222);
  assert.equal(sshCard.label, 'dev@buildbox.example');
  assert.equal(booted.sockets.length, 3, 'one stream per session');
  assert.ok(booted.sockets.some(socket => socket.path.includes('sessionId=ssh-1')));

  const { tree } = renderPanel(booted);
  assert.equal(byClass(tree, 'dsl-session').length, 3, 'SSH and serial share one session list');
  const sshNode = singleton(byClass(tree, 'dsl-ssh-session'), () => true, 'SSH rail card');
  assert.equal(sshNode.props['data-dsl-transport'], 'ssh');
  assert.match(flattenText(sshNode), /dev@buildbox\.example/);
  assert.match(flattenText(sshNode), /2222/);
  assert.equal(byClass(sshNode, 'dsl-dot').length, 1);
  assert.equal(byClass(tree, 'dsl-session-body').length, 1, 'only one accordion is expanded');

  emitData(booted, 'ssh-1', [
    { text: 'Linux buildbox 6.8', hostTime: Date.now(), source: 'device' },
  ]);
  await booted.logModel.refreshSessions();
  snapshot = booted.logModel.getSnapshot();
  assert.deepEqual([...snapshot.tabs], ['s1', 's2', 'ssh-1'], 'poll/list sync preserves SSH tabs');
  assert.equal(snapshot.sessions.length, 3);
  assert.equal(sessionById(snapshot, 'ssh-1').lines.length, 1);
  assert.equal(booted.sockets.length, 3, 'poll/list sync does not open a second stream');
});

test('SSH authentication failures render a specific localized error', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: mixedSessionList() } },
  });
  const booted = await prepare(boot({ router }));
  const socket = booted.sockets.find(item => item.path.includes('sessionId=ssh-1'));
  socket.message({
    type: 'state',
    state: 'error',
    code: 'ssh/auth-failed',
    message: 'ssh exited with code 255: root@hw.rail6c.net: Permission denied (publickey).',
  });

  const session = sessionById(booted.logModel.getSnapshot(), 'ssh-1');
  assert.equal(session.error.code, 'ssh/auth-failed');
  booted.logModel.activateSession('ssh-1');
  const { tree } = renderPanel(booted, 'zh');
  const text = flattenText(tree);
  assert.match(text, /SSH 认证失败/);
  assert.match(text, /检查身份文件和密码/);

  await booted.logModel.retrySession('ssh-1');
  const retrySnapshot = booted.logModel.getSnapshot();
  assert.equal(retrySnapshot.sshFormOpen, true);
  assert.equal(retrySnapshot.sshForm.host, 'buildbox.example');
  assert.equal(retrySnapshot.sshForm.user, 'dev');
  assert.equal(retrySnapshot.sshForm.password, '');
  assert.equal(retrySnapshot.sessions.some(item => item.id === 'ssh-1'), false);
});

test('an unfinished SSH draft survives a client model reload without the password', () => {
  const storage = createMemoryStorage();
  const first = boot({ storage });
  first.logModel.openSshLogin();
  first.logModel.updateSshForm({
    host: 'hw.example.net',
    user: 'root',
    port: '2222',
    identityFile: 'C:\\keys\\id_ed25519',
    password: 'secret',
  });
  assert.ok(storage.getItem('dsh.serial-log.ssh-draft.v1'));

  const second = boot({ storage });
  const snapshot = second.logModel.getSnapshot();
  assert.equal(snapshot.sshFormOpen, true);
  assert.equal(snapshot.sshForm.host, 'hw.example.net');
  assert.equal(snapshot.sshForm.user, 'root');
  assert.equal(snapshot.sshForm.port, '2222');
  assert.equal(snapshot.sshForm.identityFile, 'C:\\keys\\id_ed25519');
  assert.equal(snapshot.sshForm.password, '');
  assert.equal(storage.getItem('dsh.serial-log.ssh-draft.v1').includes('secret'), false);
});

test('an SSH draft survives the 2-second session-list refresh', async () => {
  const booted = await prepare(boot());
  booted.logModel.openSshLogin();
  booted.logModel.updateSshForm({ host: 'hw.example.net', user: 'root', port: '2222', password: 'secret' });
  await booted.logModel.refreshSessions();
  const snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sshFormOpen, true);
  assert.equal(snapshot.sshForm.host, 'hw.example.net');
  assert.equal(snapshot.sshForm.user, 'root');
  assert.equal(snapshot.sshForm.port, '2222');
  assert.equal(snapshot.sshForm.password, 'secret');
});

test('the SSH login action opens a draft card in the same list and ssh/terminal/open carries host/user/port/identity', async () => {
  const booted = await prepare(boot({
    router: makeRouter({
      'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
    }),
  }));
  let { tree } = renderPanel(booted);
  actionButton(tree, 'new-session').props.onClick();
  tree = renderPanel(booted).tree;
  actionButton(tree, 'new-session-ssh').props.onClick();
  let snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sshFormOpen, true);
  assert.equal(snapshot.sessionCards.length, 3, 'two serial sessions plus one SSH draft share the list');
  const draftCard = snapshot.sessionCards.find(item => item.draft === true);
  assert.ok(draftCard);
  assert.equal(draftCard.transport, 'ssh');
  assert.equal(draftCard.expanded, true);
  assert.equal(snapshot.sessionCards.filter(item => item.draft === true).length, 1);
  assert.equal(snapshot.sessions.length, 2, 'a draft SSH card is not an open session');

  tree = renderPanel(booted).tree;
  const draftNode = singleton(byClass(tree, 'dsl-ssh-session'), () => true, 'draft SSH card');
  assert.equal(byClass(draftNode, 'dsl-ssh-draft-body').length, 1);
  assert.equal(byClass(tree, 'dsl-ssh-form').length, 0, 'no separate SSH form outside the session list');
  const fields = findAll(draftNode, node => node.type === 'input' && node.props?.['data-dsl-ssh-field']);
  assert.deepEqual(
    fields.map(field => field.props['data-dsl-ssh-field']),
    ['name', 'host', 'user', 'port', 'identityFile', 'password'],
  );

  booted.logModel.updateSshForm({
    host: 'buildbox.example',
    user: 'dev',
    port: '2222',
    identityFile: '~/.ssh/id_ed25519',
    password: 'secret',
  });
  tree = renderPanel(booted).tree;
  actionButton(tree, 'ssh-login-submit').props.onClick();
  await new Promise(resolve => setTimeout(resolve, 10));

  const openCall = booted.calls.filter(call => call.endpoint === 'serialLog/ssh/terminal/open').at(-1);
  assert.equal(openCall.channel, '/api');
  assert.deepEqual({ ...openCall.payload }, {
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    identityFile: '~/.ssh/id_ed25519',
    password: 'secret',
    origin: 'human',
    projectKey: 'io-workbench-default',
  });

  snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sshFormOpen, false);
  assert.deepEqual([...snapshot.sessions].map(session => session.id), ['s1', 's2', 'ssh1']);
  assert.deepEqual([...snapshot.tabs], ['s1', 's2', 'ssh1']);
  assert.equal(sessionById(snapshot, 'ssh1').transport, 'ssh');
  assert.equal(snapshot.sessionCards.length, 3);
  assert.equal(snapshot.sessionCards.some(card => card.draft === true), false);
  const openedCard = snapshot.sessionCards.find(card => card.sessionId === 'ssh1');
  assert.ok(openedCard);
  assert.equal(openedCard.transport, 'ssh');
  assert.ok(booted.sockets.some(socket => socket.path.includes('sessionId=ssh1')));

  tree = renderPanel(booted).tree;
  const sshToggle = findAll(tree, node => node.props?.['data-dsl-action'] === 'toggle-session'
    && node.props?.['data-dsl-session-card'] === 'ssh1')[0];
  assert.ok(sshToggle);
  sshToggle.props.onClick();
  tree = renderPanel(booted).tree;
  const connected = singleton(byClass(tree, 'dsl-ssh-session'), () => true, 'connected SSH card');
  assert.equal(connected.props['data-dsl-transport'], 'ssh');
  assert.equal(byClass(connected, 'dsl-ssh-body').length, 1);
  for (const field of ['host', 'user', 'port', 'identityFile']) {
    assert.equal(
      findAll(connected, node => node.props?.['data-dsl-ssh-field'] === field).length,
      1,
      `expanded SSH card shows ${field}`,
    );
  }
  assert.equal(actionButton(tree, 'ssh-disconnect', 'ssh1').props.type, 'button');
});

test('the new-session card chooses COM/SSH and only offers detected COM ports', async () => {
  const booted = await prepare(boot({
    router: makeRouter({
      'serialLog/session/list': { ok: true, value: { sessions: [] } },
    }),
  }));
  let { tree } = renderPanel(booted);
  assert.equal(findAll(tree, node => node.props?.['data-dsl-action'] === 'ssh-login').length, 0, 'SSH login is in the plus flow, not a separate rail button');
  actionButton(tree, 'new-session').props.onClick();
  tree = renderPanel(booted).tree;
  assert.equal(actionButton(tree, 'new-session-com').props.type, 'button');
  assert.equal(actionButton(tree, 'new-session-ssh').props.type, 'button');

  actionButton(tree, 'new-session-com').props.onClick();
  tree = renderPanel(booted).tree;
  const portSelect = findAll(tree, node => node.props?.['data-dsl-new-port-select'])?.[0];
  assert.ok(portSelect, 'new-session COM card has a port selector');
  assert.equal(portSelect.props.children.some(option => option.props?.value === '__custom__'), false);
  assert.equal(findAll(tree, node => node.props?.['data-dsl-new-port-input']).length, 0);
  portSelect.props.onChange({ target: { value: 'COM18' } });
  tree = renderPanel(booted).tree;
  actionButton(tree, 'new-session-create').props.onClick();
  await new Promise(resolve => setTimeout(resolve, 10));

  const openCall = booted.calls.filter(call => call.endpoint === 'serialLog/session/open').at(-1);
  assert.equal(openCall.payload.path, 'COM18');
  assert.equal(openCall.payload.stableId, 'COM18');
  assert.equal(booted.logModel.getSnapshot().sessionCards.some(card => card.cardId === 'new-session'), false);
});

test('a new COM session still requires selecting a detected port', async () => {
  const booted = await prepare(boot({
    router: makeRouter({
      'serialLog/session/list': { ok: true, value: { sessions: [] } },
    }),
  }));
  let { tree } = renderPanel(booted);
  actionButton(tree, 'new-session').props.onClick();
  tree = renderPanel(booted).tree;
  actionButton(tree, 'new-session-com').props.onClick();
  tree = renderPanel(booted).tree;
  actionButton(tree, 'new-session-create').props.onClick();
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.equal(
    booted.calls.filter(call => call.endpoint === 'serialLog/session/open').length,
    0,
    'a new COM card cannot submit without a selected port',
  );
  assert.match(flattenText(renderPanel(booted).tree), /COM port path is required/);
});

test('SSH login validates host/user/port and feature-detects an unavailable route', async () => {
  let sshCalls = 0;
  const router = makeRouter({
    'serialLog/ssh/terminal/open': () => {
      sshCalls += 1;
      return {
        ok: false,
        error: { code: 'serialLog/unknown-endpoint', message: 'unknown serialLog/ssh/terminal/open' },
      };
    },
  });
  const booted = prepare(boot({ router }));
  const ready = await booted;
  ready.logModel.openSshLogin();

  let result = await ready.logModel.submitSshLogin();
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'serialLog/ssh-invalid');
  assert.equal(sshCalls, 0, 'invalid host/user never reaches the RPC');

  ready.logModel.updateSshForm({ host: 'buildbox.example', user: 'dev', port: '70000' });
  result = await ready.logModel.submitSshLogin();
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'serialLog/ssh-invalid');
  assert.equal(sshCalls, 0, 'an out-of-range SSH port never reaches the RPC');

  let snapshot = ready.logModel.getSnapshot();
  assert.equal(snapshot.sshError.code, 'serialLog/ssh-invalid');
  let { tree } = renderPanel(ready);
  assert.match(flattenText(tree), /SSH 登录信息不完整/);
  assert.match(flattenText(tree), /端口必须是 1–65535/);

  ready.logModel.updateSshForm({ host: 'buildbox.example', user: 'dev', port: '22' });
  result = await ready.logModel.submitSshLogin();
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'serialLog/ssh-unavailable');
  assert.equal(sshCalls, 1);
  snapshot = ready.logModel.getSnapshot();
  assert.equal(snapshot.sshAvailable, false);
  assert.equal(snapshot.sessionCards.filter(card => card.draft === true).length, 1, 'the failed draft stays in the shared list');
  tree = renderPanel(ready).tree;
  assert.match(flattenText(tree), /SSH 登录不可用/);
  assert.match(flattenText(tree), /SSH 登录接口/);
});

test('serial and SSH sessions share tabs and both split panes', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: mixedSessionList() } },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.setLayout('split-v');
  booted.logModel.setSplitSession('ssh-1');
  let snapshot = booted.logModel.getSnapshot();
  assert.deepEqual([...snapshot.panes], ['s1', 'ssh-1']);

  let { tree } = renderPanel(booted);
  assert.equal(byClass(tree, 'dsl-pane').length, 2);
  const sshPane = singleton(byClass(tree, 'dsl-pane'), node => node.props['data-dsl-transport'] === 'ssh', 'SSH pane');
  assert.equal(sshPane.props['data-dsl-pane'], 'ssh-1');
  const splitTab = byClass(tree, 'dsl-term-tab').find(tab => tab.props['data-dsl-tab'] === 'ssh-1');
  assert.ok(hasClass(splitTab, 'dsl-term-tab-split'));

  sshPane.props.onPointerDown({ target: { closest: () => null } });
  snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.activeSessionId, 'ssh-1');
  assert.equal(snapshot.splitSessionId, 's1');
  ({ tree } = renderPanel(booted));
  assert.equal(byClass(tree, 'dsl-pane-active')[0].props['data-dsl-pane'], 'ssh-1');
  assert.ok(hasClass(
    byClass(tree, 'dsl-term-tab').find(tab => tab.props['data-dsl-tab'] === 's1'),
    'dsl-term-tab-split',
  ));
});

test('an SSH card reconnects a disconnected session through ssh/terminal/open', async () => {
  const router = makeRouter({
    'serialLog/session/list': {
      ok: true,
      value: { sessions: [sshSession('ssh-1', { state: 'disconnected' })] },
    },
    'serialLog/ssh/terminal/open': payload => ({
      ok: true,
      value: {
        session: {
          id: 'ssh-re',
          transport: 'ssh',
          host: payload.host,
          user: payload.user,
          port: payload.port,
          label: `${payload.user}@${payload.host}`,
          state: 'connected',
        },
      },
    }),
  });
  const booted = await prepare(boot({ router }));
  let snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 'ssh-1').state, 'disconnected');
  const connect = actionButton(renderPanel(booted).tree, 'ssh-connect', 'ssh-1');
  connect.props.onClick();
  await new Promise(resolve => setTimeout(resolve, 10));

  const closeCall = booted.calls.filter(call => call.endpoint === 'serialLog/session/close').at(-1);
  assert.equal(closeCall.payload.sessionId, 'ssh-1');
  const openCall = booted.calls.filter(call => call.endpoint === 'serialLog/ssh/terminal/open').at(-1);
  assert.deepEqual({ ...openCall.payload }, {
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
  });
  snapshot = booted.logModel.getSnapshot();
  assert.deepEqual([...snapshot.sessions].map(session => session.id), ['ssh-re']);
  assert.equal(sessionById(snapshot, 'ssh-re').transport, 'ssh');
  assert.deepEqual([...snapshot.tabs], ['ssh-re']);
  assert.ok(booted.sockets.some(socket => socket.path.includes('sessionId=ssh-re')));
});

test('SSH panes always use the inline CLI, send text with CRLF and never duplicate input locally', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: mixedSessionList() } },
  });
  const booted = await prepare(boot({ router }));
  booted.logModel.activateSession('ssh-1');
  booted.logModel.setLayout('split-v');
  booted.logModel.setSendMode('composer');
  let { tree } = renderPanel(booted);

  const sshPane = singleton(byClass(tree, 'dsl-pane'), node => node.props['data-dsl-transport'] === 'ssh', 'SSH pane');
  assert.equal(byClass(sshPane, 'dsl-term-composer').length, 0, 'SSH pane has no composer plumbing');
  assert.equal(byClass(sshPane, 'dsl-term-input-line').length, 1, 'SSH pane always renders the inline CLI');
  assert.deepEqual(byClass(sshPane, 'dsl-term-prompt')[0].props.children, ['❯']);
  assert.equal(findAll(sshPane, node => node.type === 'select').length, 0, 'no line-ending or encoding controls');
  assert.equal(findAll(sshPane, node => node.props?.['data-dsl-send-format']).length, 0, 'no HEX/text selector');
  const serialPane = singleton(byClass(tree, 'dsl-pane'), node => node.props['data-dsl-transport'] === 'serial', 'serial pane');
  assert.equal(byClass(serialPane, 'dsl-term-composer').length, 1, 'the serial pane keeps composer mode');

  const linesBefore = sessionById(booted.logModel.getSnapshot(), 'ssh-1').lines.length;
  booted.logModel.updateSendDraft('ssh-1', { text: 'uname -a' });
  let result = await booted.logModel.writeSession('ssh-1');
  assert.equal(result.ok, true);
  let write = booted.calls.filter(call => call.endpoint === 'serialLog/session/write').at(-1);
  assert.deepEqual({ ...write.payload }, { sessionId: 'ssh-1', data: 'uname -a\r\n', encoding: 'utf8' });
  assert.equal(
    sessionById(booted.logModel.getSnapshot(), 'ssh-1').lines.length,
    linesBefore,
    'sending does not duplicate CLI input into the local log',
  );

  booted.logModel.updateSendDraft('ssh-1', { text: '41 42', mode: 'hex', lineEnding: 'none' });
  result = await booted.logModel.writeSession('ssh-1');
  assert.equal(result.ok, true);
  write = booted.calls.filter(call => call.endpoint === 'serialLog/session/write').at(-1);
  assert.deepEqual({ ...write.payload }, { sessionId: 'ssh-1', data: '41 42\r\n', encoding: 'utf8' }, 'SSH stays text with CRLF');

  const now = Date.now();
  emitData(booted, 'ssh-1', [
    { text: 'uname -a', hostTime: now, source: 'human', kind: 'input', direction: 'tx' },
    { text: 'Linux buildbox 6.8', hostTime: now + 1, source: 'device' },
    { text: 'agent follow-up', hostTime: now + 2, source: 'agent' },
  ]);
  ({ tree } = renderPanel(booted));
  const sshSnapshot = sessionById(booted.logModel.getSnapshot(), 'ssh-1');
  assert.equal(sshSnapshot.lines.map(line => line.source).join(','), 'human,device,agent');
  const pane = singleton(byClass(tree, 'dsl-pane'), node => node.props['data-dsl-transport'] === 'ssh', 'SSH pane');
  const rows = byClass(pane, 'dsl-log-row');
  assert.equal(rows.length, 3);
  const humanRow = rows.find(row => row.props['data-dsl-source'] === 'human');
  const agentRow = rows.find(row => row.props['data-dsl-source'] === 'agent');
  const deviceRow = rows.find(row => row.props['data-dsl-source'] === 'device');
  assert.ok(humanRow, 'human transcript lines keep their source styling');
  assert.match(humanRow.props.className, /dsl-source-human/);
  assert.doesNotMatch(flattenText(humanRow), /人工/);
  assert.ok(agentRow, 'agent transcript lines keep their source styling');
  assert.match(agentRow.props.className, /dsl-source-agent/);
  assert.doesNotMatch(flattenText(agentRow), /AI/);
  assert.ok(deviceRow);
  assert.doesNotMatch(flattenText(deviceRow), /人工|AI/);

  const sshBar = singleton(byClass(pane, 'dsl-pane-actions'), () => true, 'SSH pane actions');
  assert.equal(findAll(sshBar, node => node.props?.['data-dsl-search'] === 'true').length, 1);
  for (const action of ['filter', 'copy-log', 'pause', 'clear']) {
    assert.equal(
      findAll(sshBar, node => node.type === 'button' && node.props?.['data-dsl-action'] === action).length,
      1,
      `the SSH pane owns ${action}`,
    );
  }
  actionButton(tree, 'copy-log', 'ssh-1').props.onClick();
  assert.match(booted.clipboard.at(-1), /uname -a/);
  assert.equal(sessionById(booted.logModel.getSnapshot(), 'ssh-1').copyStatus, 'copied');

  actionButton(tree, 'pause', 'ssh-1').props.onClick();
  assert.equal(sessionById(booted.logModel.getSnapshot(), 'ssh-1').paused, true);
  actionButton(renderPanel(booted).tree, 'clear', 'ssh-1').props.onClick();
  assert.equal(sessionById(booted.logModel.getSnapshot(), 'ssh-1').lineCount, 0);
});

test('closing an SSH tab closes the SSH session and a failed close keeps the tab', async () => {
  let closeAttempts = 0;
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: mixedSessionList() } },
    'serialLog/session/close': payload => {
      closeAttempts += 1;
      if (closeAttempts === 1) {
        return {
          ok: false,
          error: { code: 'session/close-failed', message: 'remote session still busy' },
        };
      }
      return { ok: true, value: { closed: true } };
    },
  });
  const booted = await prepare(boot({ router }));
  const closeButton = targetTree => {
    const button = findAll(targetTree, node => node.type === 'button'
      && node.props?.['data-dsl-action'] === 'close-tab'
      && node.props?.['data-dsl-session-id'] === 'ssh-1')[0];
    assert.ok(button, 'missing SSH close-tab button');
    return button;
  };

  let tree = renderPanel(booted).tree;
  closeButton(tree).props.onClick({ stopPropagation() {} });
  await new Promise(resolve => setTimeout(resolve, 10));
  let snapshot = booted.logModel.getSnapshot();
  let closeCalls = booted.calls.filter(call => call.endpoint === 'serialLog/session/close');
  assert.equal(closeCalls.length, 1);
  assert.equal(closeCalls[0].payload.sessionId, 'ssh-1');
  assert.deepEqual([...snapshot.sessions].map(session => session.id), ['s1', 's2', 'ssh-1']);
  assert.deepEqual([...snapshot.tabs], ['s1', 's2', 'ssh-1']);
  // 关闭失败 = 会话仍活着：状态回到 connected，主按钮是「断开」（重试关闭），
  // 失败原因留在 closeFailure 上；再点一次 tab 的关闭按钮会真的把它关掉。
  assert.equal(sessionById(snapshot, 'ssh-1').state, 'connected');
  assert.equal(sessionById(snapshot, 'ssh-1').closeFailure.code, 'session/close-failed');

  closeButton(renderPanel(booted).tree).props.onClick({ stopPropagation() {} });
  await new Promise(resolve => setTimeout(resolve, 10));
  snapshot = booted.logModel.getSnapshot();
  closeCalls = booted.calls.filter(call => call.endpoint === 'serialLog/session/close');
  assert.equal(closeCalls.length, 2);
  assert.equal(closeCalls[1].payload.sessionId, 'ssh-1');
  assert.deepEqual([...snapshot.sessions].map(session => session.id), ['s1', 's2']);
  assert.deepEqual([...snapshot.tabs], ['s1', 's2']);
});

test('the UI contains no local shell, PTY, local command entry or virtual loopback', async () => {
  assert.doesNotMatch(clientSource, /VIRTUAL-A/);
  assert.doesNotMatch(clientSource, /loopback/i);
  assert.doesNotMatch(clientSource, /\bpty\b|node-pty|conpty|child_process/i);
  assert.doesNotMatch(clientSource, /INSTANTIATE_A_SHELL/i);
  assert.doesNotMatch(clientSource, /\b(?:powershell|pwsh|cmd\.exe|bash|zsh)\b/i);
  assert.doesNotMatch(clientSource, /\b(?:spawn|execFile)\s*\(/);
  assert.doesNotMatch(clientSource, /\bshell:\s*(?:true|false)/);
  assert.doesNotMatch(clientSource, /(?<!不)启动本地/);
  assert.doesNotMatch(clientSource, /(?<!never )starts? a local (?:shell|terminal|command)/i);
  assert.doesNotMatch(clientSource, /data-dsl-local-(?:shell|pty|command)/i);
  assert.doesNotMatch(clientSource, /\bcommandInput\b|\blocalCommand\b/);
  assert.doesNotMatch(clientSource, /document\.body/);
  assert.doesNotMatch(clientSource, /\biframe\b/i);
  assert.doesNotMatch(clientSource, /appendChild|append\(/);
  assert.doesNotMatch(clientSource, /\bcreatePortal\b/);
  assert.doesNotMatch(clientSource, /<[a-z][^>]*>/i, 'client.js must use React.createElement, not JSX');

  const booted = await prepare(boot());
  booted.logModel.openSshLogin();
  const { tree } = renderPanel(booted);
  const form = singleton(byClass(tree, 'dsl-ssh-draft-body'), () => true, 'SSH draft body');
  const fields = findAll(form, node => node.type === 'input' && node.props?.['data-dsl-ssh-field']);
  assert.deepEqual(
    fields.map(field => field.props['data-dsl-ssh-field']),
    ['name', 'host', 'user', 'port', 'identityFile', 'password'],
    'the SSH login form exposes only remote-login fields',
  );
  assert.equal(findAll(form, node => node.type === 'input' && /shell|command|pty/i.test(String(node.props?.['data-dsl-ssh-field'] ?? ''))).length, 0);
});

test('unloading effects disposes slots, tabs, dictionaries, sockets and the models idempotently', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  assert.equal(booted.slotRegistrations.every(({ disposed }) => disposed === false), true);
  assert.equal(booted.rightTabs.every(({ disposed }) => disposed === false), true);
  assert.equal(booted.sockets.length, 2);

  for (const effect of [...booted.effects].reverse()) {
    assert.doesNotThrow(() => effect.cleanup?.());
  }
  for (const effect of booted.effects) assert.equal(effect.disposed, true);
  assert.equal(booted.locales.registrations[0].disposed, true);
  assert.equal(booted.locales.dictionaries.has('serialLog'), false);
  for (const registration of booted.slotRegistrations) assert.equal(registration.disposed, true);
  for (const tab of booted.rightTabs) assert.equal(tab.disposed, true);
  assert.equal(booted.sockets.every(socket => socket.closed === true), true);

  const callsBefore = booted.calls.length;
  await booted.model.refresh();
  assert.equal(booted.calls.length, callsBefore, 'disposed models must not start RPCs');
  for (const effect of [...booted.effects].reverse()) {
    assert.doesNotThrow(() => effect.cleanup?.());
  }
});

test('a failed tab close keeps the tab and session and surfaces localized close diagnostics', async () => {
  let closeAttempts = 0;
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
    'serialLog/session/close': () => {
      closeAttempts += 1;
      if (closeAttempts === 1) {
        return {
          ok: false,
          error: { code: 'session/close-failed', message: 'port is still busy' },
        };
      }
      return { ok: true, value: { closed: true } };
    },
  });
  const booted = await prepare(boot({ router }));
  const closeButton = targetTree => literalCloseButton(targetTree, 's1');
  const literalCloseButton = (targetTree, id) => {
    const button = findAll(targetTree, node => node.type === 'button'
      && node.props?.['data-dsl-action'] === 'close-tab'
      && node.props?.['data-dsl-session-id'] === id)[0];
    assert.ok(button, `missing close button for ${id}`);
    return button;
  };

  let tree = renderPanel(booted).tree;
  closeButton(tree).props.onClick({ stopPropagation() {} });
  await new Promise(resolve => setTimeout(resolve, 10));

  let snapshot = booted.logModel.getSnapshot();
  let closeCalls = booted.calls.filter(call => call.endpoint === 'serialLog/session/close');
  assert.equal(closeCalls.length, 1);
  assert.equal(closeCalls[0].payload.sessionId, 's1');
  assert.deepEqual([...snapshot.sessions].map(item => item.id), ['s1', 's2']);
  assert.deepEqual([...snapshot.tabs], ['s1', 's2']);
  assert.equal(snapshot.activeSessionId, 's1');
  // 关闭失败不把会话打成「连接错误」：它还连着，主按钮是「断开」（重试关闭）。
  assert.equal(snapshot.sessions[0].state, 'connected');
  assert.equal(snapshot.sessions[0].error, null);
  assert.equal(snapshot.sessions[0].closeFailure.code, 'session/close-failed');
  assert.ok(findAll(tree, node => node.type === 'button'
    && node.props?.['data-dsl-action'] === 'close-tab'
    && node.props?.['data-dsl-session-id'] === 's1').length >= 1, 'the failed tab stays put');

  tree = renderPanel(booted).tree;
  const closeNotice = singleton(byClass(tree, 'dsl-presence-close-failed'), () => true, 'close failure notice');
  const errorText = flattenText(closeNotice);
  assert.match(errorText, /无法关闭会话/);
  assert.match(errorText, /session\/close-failed/);
  assert.equal(byClass(tree, 'dsl-term-tab').length, 2);

  closeButton(renderPanel(booted).tree).props.onClick({ stopPropagation() {} });
  await new Promise(resolve => setTimeout(resolve, 10));
  snapshot = booted.logModel.getSnapshot();
  closeCalls = booted.calls.filter(call => call.endpoint === 'serialLog/session/close');
  assert.equal(closeCalls.length, 2);
  assert.equal(closeCalls[1].payload.sessionId, 's1');
  assert.deepEqual([...snapshot.sessions].map(item => item.id), ['s2']);
  assert.deepEqual([...snapshot.tabs], ['s2']);
  assert.equal(snapshot.activeSessionId, 's2');
});

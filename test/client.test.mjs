import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clientPath = path.join(root, 'client.js');
const clientSource = readFileSync(clientPath, 'utf8');

const DEFAULT_PORTS = [
  {
    path: 'COM18',
    name: 'ESP32-S3',
    kind: 'native',
    stableId: 'COM18',
    chip: 'ESP32-S3',
    manufacturer: 'Espressif',
  },
  {
    path: 'COM15',
    name: 'STM32 CDC',
    kind: 'bridge',
    stableId: 'COM15',
    chip: 'STM32F4',
    manufacturer: 'STMicroelectronics',
  },
];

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

function createElement(type, props, ...children) {
  return {
    type,
    props: { ...(props ?? {}), children: children.flat(Infinity) },
  };
}

const fakeReact = {
  createElement,
  useSyncExternalStore(_subscribe, getSnapshot) {
    return getSnapshot();
  },
};

function createMemoryStorage() {
  const state = new Map();
  return {
    getItem(key) {
      return state.has(key) ? state.get(key) : null;
    },
    setItem(key, value) {
      state.set(String(key), String(value));
    },
    removeItem(key) {
      state.delete(key);
    },
    clear() {
      state.clear();
    },
    dump() {
      return Object.fromEntries(state);
    },
  };
}

/** Load the real client.js in an isolated browser-shaped VM and capture its entry. */
function loadEntry(providedStorage = null) {
  let captured;
  const storage = providedStorage ?? createMemoryStorage();
  const clipboard = [];
  const downloads = [];
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(entry) {
          captured = entry;
        },
      },
      localStorage: storage,
    },
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    navigator: {
      clipboard: {
        writeText(text) {
          clipboard.push(String(text));
          return Promise.resolve();
        },
      },
    },
    document: {
      createElement(tagName) {
        return {
          tagName,
          href: '',
          download: '',
          rel: '',
          click() {
            downloads.push({ tagName, download: this.download });
          },
        };
      },
    },
    Blob,
    URL: {
      createObjectURL() {
        return 'blob:serial-log';
      },
      revokeObjectURL() {},
    },
  };
  vm.runInNewContext(clientSource, sandbox, { filename: clientPath });
  assert.ok(captured, 'client.js must call window.__ModuleLoader__.load');
  return { entry: captured, sandbox, storage, clipboard, downloads };
}

function createLocaleService() {
  const dictionaries = new Map();
  const registrations = [];
  const bound = new Map();
  let active = 'en';

  function translate(ns, key, params) {
    const dicts = dictionaries.get(ns);
    const template = dicts?.[active]?.[key] ?? dicts?.en?.[key] ?? key;
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
    );
  }

  return {
    service: {
      register(ns, dicts) {
        const record = { ns, dicts, disposed: false };
        registrations.push(record);
        dictionaries.set(ns, dicts);
        return () => {
          if (record.disposed) return;
          record.disposed = true;
          if (dictionaries.get(ns) === dicts) dictionaries.delete(ns);
        };
      },
      bind(ns) {
        let t = bound.get(ns);
        if (!t) {
          t = (key, params) => translate(ns, key, params);
          bound.set(ns, t);
        }
        return t;
      },
    },
    registrations,
    dictionaries,
    setActive(locale) {
      active = locale;
    },
    translate(ns, key, params) {
      return translate(ns, key, params);
    },
  };
}

function makeSocket(path, calls, sockets) {
  const listeners = new Map();
  const socket = {
    path,
    closed: false,
    sent: [],
    addEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    removeEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      listeners.set(type, list.filter(item => item !== listener));
    },
    send(data) {
      socket.sent.push(data);
    },
    close() {
      if (socket.closed) return;
      socket.closed = true;
    },
    emit(type, event) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(event);
    },
    message(frame) {
      socket.emit('message', {
        data: typeof frame === 'string' ? frame : JSON.stringify(frame),
      });
    },
  };
  calls.push({ channel: 'websocket', endpoint: path });
  sockets.push(socket);
  return socket;
}

/** Build a router that answers Serial Log RPC endpoints in memory. */
function makeRouter(overrides = {}) {
  let openCounter = 0;
  return {
    get openCount() {
      return openCounter;
    },
    async request({ endpoint, payload }) {
      if (Object.prototype.hasOwnProperty.call(overrides, endpoint)) {
        const handler = overrides[endpoint];
        return typeof handler === 'function' ? handler(payload) : handler;
      }
      switch (endpoint) {
        case 'serialLog/ports/list':
          return { ok: true, value: { ports: DEFAULT_PORTS } };
        case 'serialLog/session/list':
          return { ok: true, value: { sessions: [] } };
        case 'serialLog/session/current':
          return { ok: true, value: { session: null } };
        case 'serialLog/session/open': {
          openCounter += 1;
          return {
            ok: true,
            value: {
              session: {
                id: `s${openCounter}`,
                path: payload.path,
                baudRate: payload.baudRate,
                kind: payload.kind,
                stableId: payload.stableId,
                state: 'connected',
              },
            },
          };
        }
        case 'serialLog/session/close':
          return { ok: true, value: { closed: true } };
        case 'serialLog/session/write':
          return { ok: true, value: { bytesWritten: String(payload.data ?? '').length } };
        case 'serialLog/ssh/open': {
          openCounter += 1;
          const label = `${payload.user}@${payload.host}`;
          return {
            ok: true,
            value: {
              session: {
                id: `ssh${openCounter}`,
                transport: 'ssh',
                host: payload.host,
                user: payload.user,
                port: payload.port,
                label,
                state: 'connected',
              },
            },
          };
        }
        case 'serialLog/flash/approval':
          return { ok: true, value: { resolved: true } };
        default:
          return {
            ok: false,
            error: { code: 'serialLog/unknown-endpoint', message: `unknown ${endpoint}` },
          };
      }
    },
  };
}

function sessionList(names = ['s1', 's2']) {
  return names.map(name => ({
    id: name,
    path: name === 's1' ? 'COM18' : 'COM15',
    baudRate: 115200,
    kind: name === 's1' ? 'native' : 'bridge',
    stableId: name === 's1' ? 'COM18' : 'COM15',
    state: 'connected',
  }));
}

function sshSession(id = 'ssh-1', overrides = {}) {
  return {
    id,
    transport: 'ssh',
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    label: 'dev@buildbox.example',
    state: 'connected',
    ...overrides,
  };
}

function mixedSessionList() {
  return [...sessionList(['s1', 's2']), sshSession()];
}

function createHarness(options = {}) {
  const locales = createLocaleService();
  const injections = [];
  const slotRegistrations = [];
  const rightTabs = [];
  const openedTabs = [];
  const effects = [];
  const calls = [];
  const sockets = [];
  let insideInject = 0;

  const requester = options.router ?? makeRouter();
  const request = options.request ?? (requestOptions => requester.request(requestOptions));
  const connection = {
    rpc: {
      call(channel, endpoint, payload, signal) {
        calls.push({ channel, endpoint, payload, signal });
        return request({ channel, endpoint, payload, signal });
      },
    },
    openWebSocket(wsPath) {
      return makeSocket(wsPath, calls, sockets);
    },
  };

  const slots = {
    register(slotOptions, component) {
      if (insideInject !== 1) {
        throw new Error('slots.register must be called from inside slots.inject');
      }
      const record = { options: slotOptions, component, disposed: false };
      slotRegistrations.push(record);
      return () => {
        record.disposed = true;
      };
    },
    inject(name, callback) {
      injections.push(name);
      insideInject += 1;
      let disposal;
      try {
        disposal = callback();
      } finally {
        insideInject -= 1;
      }
      return () => {
        if (typeof disposal === 'function') disposal();
      };
    },
  };

  const sidebarRight = {
    mounted: null,
    openTab(kind) {
      openedTabs.push(kind);
    },
  };
  const sidebarRightTabs = {
    register(tabOptions) {
      const record = { options: tabOptions, disposed: false };
      rightTabs.push(record);
      return () => {
        record.disposed = true;
      };
    },
  };
  const ctx = {
    locale: locales.service,
    slots,
    connection,
    sidebarRight,
    sidebarRightTabs,
    effect(callback, label) {
      const record = { label, disposed: false, cleanup: null };
      effects.push(record);
      const disposal = callback();
      record.cleanup = () => {
        if (record.disposed) return;
        record.disposed = true;
        if (typeof disposal === 'function') disposal();
      };
      return record.cleanup;
    },
  };

  return {
    ctx,
    locales,
    injections,
    slotRegistrations,
    rightTabs,
    openedTabs,
    effects,
    calls,
    sockets,
    requester,
  };
}

function boot(options = {}) {
  const loaded = loadEntry(options.storage ?? null);
  assert.equal(typeof loaded.entry.factory, 'function');
  const plugin = loaded.entry.factory((id) => {
    assert.equal(id, 'react');
    return fakeReact;
  });
  const harness = createHarness(options);
  plugin.apply(harness.ctx);
  const main = harness.slotRegistrations.find(({ options: slotOptions }) => slotOptions.name === 'main');
  assert.ok(main, 'apply must register the main panel');
  assert.equal(typeof main.options.inject, 'function');
  const injected = main.options.inject();
  assert.ok(injected.model, 'main inject must expose the port model');
  assert.ok(injected.logModel, 'main inject must expose the serial log model');
  return {
    ...loaded,
    ...harness,
    plugin,
    main,
    model: injected.model,
    logModel: injected.logModel,
  };
}

async function prepare(booted) {
  await booted.model.refresh();
  await booted.logModel.refreshSessions();
  return booted;
}

function textOf(node) {
  if (node === null || node === undefined || node === false || node === true) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (typeof node === 'object') {
    if (node.type === 'style') return '';
    return textOf(node.props?.children ?? []);
  }
  return '';
}

function flattenText(node) {
  return textOf(node).replace(/\s+/g, ' ').trim();
}

function findAll(node, predicate, out = []) {
  if (node === null || node === undefined || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, predicate, out);
    return out;
  }
  if (predicate(node)) out.push(node);
  findAll(node.props?.children ?? [], predicate, out);
  return out;
}

function hasClass(node, className) {
  const value = node?.props?.className;
  return typeof value === 'string' && value.split(/\s+/).includes(className);
}

function byClass(node, className) {
  return findAll(node, item => hasClass(item, className));
}

function singleton(records, predicate, label) {
  const matches = records.filter(predicate);
  assert.equal(matches.length, 1, `expected exactly one ${label}, found ${matches.length}`);
  return matches[0];
}

function actionButton(tree, action, sessionId) {
  return singleton(
    findAll(tree, node => node.type === 'button'
      && node.props?.['data-dsl-action'] === action
      && (sessionId === undefined || node.props?.['data-dsl-session-id'] === sessionId)),
    () => true,
    `${action} button${sessionId === undefined ? '' : ` for ${sessionId}`}`,
  );
}

function renderPanel(booted, locale = 'zh') {
  booted.locales.setActive(locale);
  const t = booted.locales.service.bind('serialLog');
  return {
    t,
    tree: booted.main.component({ t, model: booted.model, logModel: booted.logModel }),
  };
}

function sessionById(snapshot, id) {
  return snapshot.sessions.find(session => session.id === id);
}

function emitData(booted, sessionId, lines) {
  const socket = booted.sockets.find(item => item.path.includes(`sessionId=${sessionId}`));
  assert.ok(socket, `missing stream for ${sessionId}`);
  socket.message({ type: 'data', lines });
  return socket;
}

test('client.js loads the serial-log entry and declares the required inject surface', () => {
  const { entry } = loadEntry();
  assert.equal(entry.id, '@local/dsh-serial-log');
  const plugin = entry.factory(id => {
    assert.equal(id, 'react');
    return fakeReact;
  });
  assert.deepEqual(Object.keys(plugin).sort(), [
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
    'main',
    'sidebar.right.pane.tab',
    'conversation.session.header.utilities',
  ]);
  assert.equal(slotRegistrations.length, 3);
  assert.equal(effects.length, 6);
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
  assert.equal(byClass(historyTree, 'dsl-history-picker').length, 1);
  assert.match(flattenText(historyTree), /历史/);
  assert.equal(byClass(historyTree, 'dsl-reusable-item').length, 2);
  const firstHistory = byClass(historyTree, 'dsl-reusable-item')[0];
  assert.ok(firstHistory.props['data-dsl-history-key']);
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
  assert.equal(snapshot.sessionCards.find(card => card.sessionId === 's2').expanded, true);
  assert.equal(snapshot.sessionCards.filter(card => card.expanded).length, 1);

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
  assert.equal(byClass(renderPanel(booted).tree, 'dsl-history-picker').length, 1);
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

test('send mode and layout switches live beside the appbar settings button, not in the terminal tab strip', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  const { tree } = renderPanel(booted);
  const appbar = singleton(byClass(tree, 'dsl-appbar'), () => true, 'appbar');
  const tabs = singleton(byClass(tree, 'dsl-terminal-tabs'), () => true, 'terminal tabs');

  assert.equal(byClass(appbar, 'dsl-send-mode').length, 1);
  assert.equal(byClass(appbar, 'dsl-layout-switch').length, 1);
  assert.equal(byClass(tabs, 'dsl-send-mode').length, 0);
  assert.equal(byClass(tabs, 'dsl-layout-switch').length, 0);

  const sendMode = singleton(byClass(appbar, 'dsl-send-mode'), () => true, 'send-mode switch');
  const cli = findAll(sendMode, node => node.type === 'button' && node.props?.['data-dsl-send-mode'] === 'cli')[0];
  assert.ok(cli, 'appbar must expose the CLI send-mode button');
  cli.props.onClick();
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
  assert.doesNotMatch(flattenText(txRow), /TX/i, 'direction column defaults to hidden');

  booted.logModel.setShowDirection(true);
  tree = renderPanel(booted).tree;
  pane2 = byClass(tree, 'dsl-pane').find(node => node.props['data-dsl-pane'] === 's2');
  txRow = byClass(pane2, 'dsl-log-row').find(row => row.props['data-dsl-direction'] === 'tx');
  assert.match(flattenText(txRow), /TX/i);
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
    pendingApproval: null,
  });

  const session = sessionById(booted.logModel.getSnapshot(), 's1');
  assert.equal(session.lines.length, 2000);
  assert.equal(session.lines[0].text, 'line-3000');
  assert.equal(session.lines.at(-1).text, 'line-4999');
});

test('oversized log lines render only a bounded prefix', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
  });
  const booted = await prepare(boot({ router }));
  emitData(booted, 's1', [{ text: 'x'.repeat(100000), hostTime: Date.now() }]);

  const { tree } = renderPanel(booted);
  const row = byClass(tree, 'dsl-log-row')[0];
  assert.ok(row);
  assert.equal(row.props.title, undefined, 'log rows do not add a hover tooltip');
  assert.ok(textOf(row).length < 10000, `rendered ${textOf(row).length} chars`);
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
    for (const action of ['filter', 'copy-visible', 'pause', 'clear', 'save', 'ai-summary']) {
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

  actionButton(tree, 'ai-summary', 's2').props.onClick();
  snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's2').copyStatus, 'ai-copied');
  assert.equal(sessionById(snapshot, 's1').copyStatus, '');
  assert.ok(booted.clipboard.at(-1).includes('IO Workbench AI Summary'));

  actionButton(tree, 'save', 's1').props.onClick();
  snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').copyStatus, 'saved');
  assert.equal(sessionById(snapshot, 's2').copyStatus, 'ai-copied');
  assert.equal(booted.downloads.length, 1);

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

test('the appbar has one title, send/layout switches, settings, and no duplicate status/refresh/AI/baud controls', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  const { tree } = renderPanel(booted);
  const appbar = singleton(byClass(tree, 'dsl-appbar'), () => true, 'appbar');
  assert.match(flattenText(appbar), /IO 工作台/);
  assert.equal(byClass(appbar, 'dsl-status-pill').length, 0);
  assert.equal(byClass(appbar, 'dsl-direction-button').length, 0);
  assert.equal(byClass(appbar, 'dsl-level-button').length, 0);
  assert.equal(byClass(appbar, 'dsl-autoscroll-button').length, 0);
  assert.equal(byClass(appbar, 'dsl-timestamp-button').length, 0);
  assert.equal(byClass(appbar, 'dsl-settings-button').length, 1);
  const buttons = findAll(appbar, node => node.type === 'button');
  assert.equal(buttons.length, 7, 'rail toggle, send-mode pair, layout trio, and settings live in the appbar');
  assert.equal(findAll(appbar, node => node.type === 'select').length, 0);
  assert.equal(findAll(appbar, node => node.props?.['data-dsl-action'] === 'ai-summary').length, 0);
  assert.equal(byClass(tree, 'dsl-log-time').length, 0, 'timestamps default to hidden');
  assert.equal(byClass(tree, 'dsl-log-dir').length, 0, 'direction column defaults to hidden');
  assert.equal(byClass(tree, 'dsl-log-level').length, 0, 'level column defaults to hidden');

  actionButton(tree, 'toggle-settings').props.onClick();
  assert.equal(booted.logModel.getSnapshot().settingsOpen, true);
  const withSettings = renderPanel(booted).tree;
  const dialog = singleton(byClass(withSettings, 'dsl-sheet'), () => true, 'settings sheet');
  assert.equal(dialog.props.role, 'dialog');
  const parsed = findAll(withSettings, node => node.props?.id === 'dsl-settings-parsed')[0];
  const autoScroll = findAll(withSettings, node => node.props?.id === 'dsl-settings-auto-scroll')[0];
  const timestamps = findAll(withSettings, node => node.props?.id === 'dsl-settings-timestamps')[0];
  const direction = findAll(withSettings, node => node.props?.id === 'dsl-settings-direction')[0];
  const level = findAll(withSettings, node => node.props?.id === 'dsl-settings-level')[0];
  assert.equal(parsed.props.checked, true);
  assert.equal(autoScroll.props.checked, true);
  assert.equal(timestamps.props.checked, false);
  assert.equal(direction.props.checked, false);
  assert.equal(level.props.checked, false);
  parsed.props.onChange({ target: { checked: false } });
  timestamps.props.onChange({ target: { checked: true } });
  direction.props.onChange({ target: { checked: true } });
  level.props.onChange({ target: { checked: true } });
  const save = actionButton(renderPanel(booted).tree, 'settings-save');
  save.props.onClick();
  assert.equal(booted.logModel.getSnapshot().settingsStatus.type, 'saved');
  assert.equal(booted.logModel.getSnapshot().settings.showTimestamps, true);
  assert.equal(booted.logModel.getSnapshot().settings.showDirection, true);
  assert.equal(booted.logModel.getSnapshot().settings.showLevel, true);
  assert.equal(booted.logModel.getSnapshot().settings.defaultRawMode, true);
  assert.equal(booted.logModel.getSnapshot().sessions.every(session => session.rawMode === true), true);
  booted.logModel.updateSettingsDraft({ maxLines: 5000 });
  actionButton(renderPanel(booted).tree, 'settings-save').props.onClick();
  assert.equal(booted.logModel.getSnapshot().settings.maxLines, 5000);
  const stored = JSON.parse(booted.storage.getItem('dsh.serial-log.settings.v1'));
  assert.equal(stored.maxLines, 5000);
});

test('a pending approval renders once per pane and resolving it calls the approval RPC', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
  });
  const booted = await prepare(boot({ router }));
  booted.sockets[0].message({
    type: 'approval',
    token: 'token-1',
    action: 'flash',
    reason: 'write firmware',
    expiresAt: null,
  });
  let snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').pendingApproval.token, 'token-1');

  const { tree } = renderPanel(booted);
  assert.equal(byClass(tree, 'dsl-approval').length, 1);
  const allow = actionButton(tree, 'approval-allow');
  allow.props.onClick();
  await new Promise(resolve => setTimeout(resolve, 0));
  snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').pendingApproval, null);
  const call = booted.calls.filter(item => item.endpoint === 'serialLog/flash/approval').at(-1);
  assert.deepEqual({ ...call.payload }, { token: 'token-1', decision: 'allow-once' });
});

test('open errors stay on the failing rail card and a retry can open the session', async () => {
  let attempts = 0;
  const router = makeRouter({
    'serialLog/session/open': payload => {
      attempts += 1;
      if (attempts === 1) {
        return { ok: false, error: { code: 'port/busy', message: 'COM18 is busy' } };
      }
      return {
        ok: true,
        value: {
          session: {
            id: 's-retry',
            path: payload.path,
            baudRate: payload.baudRate,
            kind: payload.kind,
            stableId: payload.stableId,
            state: 'connected',
          },
        },
      };
    },
  });
  const booted = await prepare(boot({ router }));
  let result = await booted.logModel.openPort({
    path: 'COM18', baudRate: 115200, kind: 'native', stableId: 'COM18', name: 'ESP32-S3',
  });
  assert.equal(result.ok, false);
  const cardId = booted.logModel.getSnapshot().sessionCards[0].cardId;
  let snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sessions.length, 0);
  assert.equal(snapshot.sessionCards[0].state, 'error');
  assert.equal(snapshot.sessionCards[0].error.code, 'port/busy');
  const { tree } = renderPanel(booted);
  assert.equal(byClass(tree, 'dsl-error').length, 1);
  assert.match(flattenText(tree), /COM18 is busy/);

  result = await booted.logModel.toggleSessionConnection(cardId);
  assert.equal(result.ok, true);
  snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sessions.length, 1);
  assert.equal(snapshot.tabs.length, 1);
  assert.equal(snapshot.sessionCards[0].sessionId, 's-retry');
});

test('AI summary, copy, save and shortcuts operate on the active pane only', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  emitData(booted, 's1', [
    { text: 'I (10) wifi: connected', hostTime: Date.now() },
    { text: 'E (11) app: crash', hostTime: Date.now() },
  ]);
  const summary = booted.logModel.getAiSummary({ limit: 10 }, 's1');
  assert.match(summary, /path: COM18/);
  assert.match(summary, /wifi: connected/);
  assert.match(summary, /visibleLines: 2/);
  assert.match(booted.logModel.getAiSummary({}, 'missing'), /session: none/);

  booted.logModel.activateSession('s1');
  let { tree } = renderPanel(booted);
  const copyButton = actionButton(tree, 'copy-visible', 's1');
  copyButton.props.onClick();
  assert.equal(booted.logModel.getSnapshot().sessions[0].copyStatus, 'copied');
  assert.match(booted.clipboard.at(-1), /wifi: connected/);

  const panel = singleton(findAll(tree, node => node.type === 'section' && hasClass(node, 'dsl-panel')), () => true, 'panel');
  const prevented = [];
  panel.props.onKeyDown({
    key: 's',
    ctrlKey: true,
    target: { tagName: 'div' },
    preventDefault: () => prevented.push('save'),
  });
  assert.deepEqual(prevented, ['save']);
  assert.equal(booted.logModel.getSnapshot().sessions[0].copyStatus, 'saved');
  assert.equal(booted.downloads.length, 1);

  panel.props.onKeyDown({
    key: 'p',
    ctrlKey: true,
    shiftKey: true,
    target: { tagName: 'div' },
    preventDefault: () => {},
  });
  assert.equal(booted.logModel.getSnapshot().sessions[0].paused, true);
});

test('a session stream can drop, report stats, approve and close without touching other panes', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  const socket1 = booted.sockets.find(item => item.path.includes('sessionId=s1'));
  socket1.message({ type: 'stats', bytesPerSecond: 2048, linesPerSecond: 12, droppedLines: 3 });
  let snapshot = booted.logModel.getSnapshot();
  assert.equal(sessionById(snapshot, 's1').bytesPerSecond, 2048);
  assert.equal(sessionById(snapshot, 's2').bytesPerSecond, 0);
  socket1.message({ type: 'dropped', count: 1, total: 4 });
  assert.equal(sessionById(booted.logModel.getSnapshot(), 's1').droppedLines, 4);

  const result = await booted.logModel.closeSession('s1');
  assert.equal(result.ok, true);
  snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.sessions.length, 1);
  assert.deepEqual([...snapshot.tabs], ['s2']);
  assert.equal(snapshot.activeSessionId, 's2');
  assert.equal(socket1.closed, true);
});

test('the panel CSS is theme-token driven, responsive and keeps the fixed action bar out of the log', async () => {
  const booted = await prepare(boot());
  const { tree } = renderPanel(booted);
  const style = singleton(findAll(tree, node => node.type === 'style'), () => true, 'style element');
  const css = style.props.children.join('\n');
  assert.ok((css.match(/var\(--dsw-alias-/g) ?? []).length >= 20);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(css, /\b(?:rgb|hsl)a?\(/i);
  for (const selector of [
    '.dsl-appbar',
    '.dsl-rail',
    '.dsl-session',
    '.dsl-term-tab',
    '.dsl-term-tab-split',
    '.dsl-tab-picker',
    '.dsl-tab-picker-item',
    '.dsl-split-area',
    '.dsl-pane',
    '.dsl-pane-actions',
    '.dsl-pane-active',
    '.dsl-term-composer',
    '.dsl-term-input-line',
    '.dsl-log',
    '.dsl-sidebar-collapsed',
    '@container dsl (max-width: 720px)',
    '@media (prefers-reduced-motion: reduce)',
  ]) {
    assert.ok(css.includes(selector), `CSS must define ${selector}`);
  }
  assert.match(css, /\.dsl-pane-actions\s*\{[^}]*position:\s*static/);
  assert.match(css, /\.dsl-log\s*\{[^}]*overflow:\s*auto/);
  assert.match(css, /\.dsl-pane-actions\s*\{[^}]*flex:\s*none/);
  assert.match(css, /\.dsl-term-tab\.dsl-term-tab-split\s*\{[^}]*var\(--dsl-accent\)/);
  assert.match(css, /\.dsl-tab-picker\s*\{[^}]*display:\s*none/);
  assert.match(css, /\.dsl-tab-picker:not\(\[open\]\)\s+\.dsl-tab-picker-menu\s*\{[^}]*display:\s*none/);
  assert.match(css, /\.dsl-pane\.dsl-pane-active\s*\{[^}]*border-color:\s*var\(--dsl-primary\)/);
  assert.doesNotMatch(css, /\.dsl-statusbar\s*\{/);
  assert.doesNotMatch(css, /\.dsl-log-head\s*\{/);
  assert.doesNotMatch(css, /\.dsl-pane-head\s*\{/);

  const colorDeclarations = [
    ...css.matchAll(/(?:^|[;{\s])(color|background|background-color|border(?:-(?:top|right|bottom|left))?(?:-color)?)\s*:\s*([^;}]+)/g),
  ];
  for (const [, property, value] of colorDeclarations) {
    const trimmed = value.trim();
    assert.ok(
      /var\(--dsw-alias-/.test(trimmed)
        || /var\(--dsl-/.test(trimmed)
        || /^color-mix\(/.test(trimmed)
        || /^(0|none)$/.test(trimmed)
        || /transparent|currentColor/.test(trimmed),
      `${property} must use a theme token, got: ${trimmed}`,
    );
  }
});

test('tabs/panes carry accessible roles and the header entry still opens the right sidebar', () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  return prepare(boot({ router })).then((booted) => {
    const { tree } = renderPanel(booted);
    const section = singleton(findAll(tree, node => node.type === 'section' && hasClass(node, 'dsl-panel')), () => true, 'panel');
    assert.equal(section.props['aria-label'], 'IO 工作台');
    const tablist = singleton(byClass(tree, 'dsl-terminal-tabs'), () => true, 'tablist');
    assert.equal(tablist.props.role, 'tablist');
    for (const tab of byClass(tree, 'dsl-term-tab')) {
      assert.equal(tab.props.role, 'tab');
      assert.equal(typeof tab.props['aria-selected'], 'string');
    }
    for (const logNode of byClass(tree, 'dsl-log')) assert.equal(logNode.props.role, 'log');
    const rail = singleton(byClass(tree, 'dsl-rail'), () => true, 'rail');
    assert.equal(rail.props['aria-label'], '会话');
    for (const button of findAll(tree, node => node.type === 'button')) {
      assert.equal(button.props.type, 'button', 'every button is explicitly type=button');
    }

    const header = singleton(
      booted.slotRegistrations,
      ({ options }) => options.name === 'conversation.session.header.utilities',
      'header utility',
    );
    const t = booted.locales.service.bind('serialLog');
    booted.locales.setActive('en');
    const headerTree = header.component({ ...header.options.inject('session-1'), t });
    const headerButton = singleton(findAll(headerTree, node => node.type === 'button'), () => true, 'header button');
    assert.equal(headerButton.props.title, 'IO Workbench');
    headerButton.props.onClick();
    assert.deepEqual(booted.openedTabs, ['serial-log']);
  });
});

test('three or more tabs collapse into a stacked picker instead of growing the tab strip', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: mixedSessionList() } },
  });
  const booted = await prepare(boot({ router }));
  const { tree } = renderPanel(booted);
  const picker = singleton(byClass(tree, 'dsl-tab-picker'), () => true, 'tab picker');
  assert.equal(picker.props['data-dsl-tab-picker'], 'true');
  const items = byClass(tree, 'dsl-tab-picker-item');
  assert.deepEqual(items.map(item => item.props['data-dsl-tab']), ['s1', 's2', 'ssh-1']);
  assert.equal(items[0].props['aria-current'], 'true');
  let closed = false;
  items[1].props.onClick({ currentTarget: { closest: () => ({ removeAttribute: () => { closed = true; } }) } });
  assert.equal(booted.logModel.getSnapshot().activeSessionId, 's2');
  assert.equal(closed, true);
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

test('the SSH login action opens a draft card in the same list and ssh/open carries host/user/port/identity', async () => {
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

  const openCall = booted.calls.filter(call => call.endpoint === 'serialLog/ssh/open').at(-1);
  assert.equal(openCall.channel, '/api');
  assert.deepEqual({ ...openCall.payload }, {
    host: 'buildbox.example',
    user: 'dev',
    port: 2222,
    identityFile: '~/.ssh/id_ed25519',
    password: 'secret',
    origin: 'human',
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
    'serialLog/ssh/open': () => {
      sshCalls += 1;
      return {
        ok: false,
        error: { code: 'serialLog/unknown-endpoint', message: 'unknown serialLog/ssh/open' },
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

test('an SSH card reconnects a disconnected session through ssh/open', async () => {
  const router = makeRouter({
    'serialLog/session/list': {
      ok: true,
      value: { sessions: [sshSession('ssh-1', { state: 'disconnected' })] },
    },
    'serialLog/ssh/open': payload => ({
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
  const openCall = booted.calls.filter(call => call.endpoint === 'serialLog/ssh/open').at(-1);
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
  for (const action of ['filter', 'copy-visible', 'pause', 'clear', 'save', 'ai-summary']) {
    assert.equal(
      findAll(sshBar, node => node.type === 'button' && node.props?.['data-dsl-action'] === action).length,
      1,
      `the SSH pane owns ${action}`,
    );
  }
  actionButton(tree, 'ai-summary', 'ssh-1').props.onClick();
  assert.ok(booted.clipboard.at(-1).includes('IO Workbench AI Summary'));
  assert.match(booted.clipboard.at(-1), /dev@buildbox\.example/);
  assert.equal(sessionById(booted.logModel.getSnapshot(), 'ssh-1').copyStatus, 'ai-copied');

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
  assert.equal(sessionById(snapshot, 'ssh-1').state, 'error');
  assert.equal(sessionById(snapshot, 'ssh-1').error.code, 'session/close-failed');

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
  assert.equal(snapshot.sessions[0].state, 'error');
  assert.equal(snapshot.sessions[0].error.code, 'session/close-failed');
  assert.ok(findAll(tree, node => node.type === 'button'
    && node.props?.['data-dsl-action'] === 'close-tab'
    && node.props?.['data-dsl-session-id'] === 's1').length >= 1, 'the failed tab stays put');

  tree = renderPanel(booted).tree;
  const paneError = singleton(byClass(tree, 'dsl-pane-error'), () => true, 'close error banner');
  const errorText = flattenText(paneError);
  assert.match(errorText, /无法关闭会话/);
  assert.match(errorText, /port is still busy/);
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

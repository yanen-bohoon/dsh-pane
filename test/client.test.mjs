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
  'hostSharedReadonly',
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
function loadEntry() {
  let captured;
  const storage = createMemoryStorage();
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
  const loaded = loadEntry();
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
    'SerialLogSettingsStore',
    'apply',
    'inject',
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
  assert.equal(registration.dicts.zh.hostSharedReadonly, 'Host 共享 · 只读');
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
  assert.equal(byClass(tree, 'dsl-status-pill').length, 1);
  assert.equal(flattenText(tree).split('Host 共享 · 只读').length - 1, 1);
  assert.equal(byClass(tree, 'dsl-session').length, 2);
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
  assert.equal(byClass(tree, 'dsl-session-body').length, 1, 'only one accordion is expanded');
  const expanded = cards.find(card => byClass(card, 'dsl-expanded').length === 1);
  assert.ok(expanded);
  assert.ok(byClass(expanded, 'dsl-field').length >= 6, 'expanded card exposes the serial fields');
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
  assert.match(flattenText(renderPanel(booted).tree), /终端还没有会话/);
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

  const { tree } = renderPanel(booted);
  const pane2 = byClass(tree, 'dsl-pane').find(node => node.props['data-dsl-pane'] === 's2');
  const txRow = byClass(pane2, 'dsl-log-row').find(row => row.props['data-dsl-direction'] === 'tx');
  assert.ok(txRow);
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
    for (const action of ['search', 'filter', 'pause', 'clear', 'save', 'ai-summary']) {
      assert.equal(
        findAll(bar, node => node.type === 'button' && node.props?.['data-dsl-action'] === action).length,
        1,
        `${id} must own ${action}`,
      );
    }
  }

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
  assert.ok(booted.clipboard.at(-1).includes('Serial Log AI Summary'));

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

test('the appbar has one title, one status pill, settings, and no duplicate refresh/AI/baud controls', async () => {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList() } },
  });
  const booted = await prepare(boot({ router }));
  const { tree } = renderPanel(booted);
  const appbar = singleton(byClass(tree, 'dsl-appbar'), () => true, 'appbar');
  assert.match(flattenText(appbar), /串口日志/);
  assert.equal(byClass(appbar, 'dsl-status-pill').length, 1);
  assert.equal(byClass(appbar, 'dsl-settings-button').length, 1);
  const buttons = findAll(appbar, node => node.type === 'button');
  assert.equal(buttons.length, 2, 'only the rail toggle and settings live in the appbar');
  assert.equal(findAll(appbar, node => node.type === 'select').length, 0);
  assert.equal(findAll(appbar, node => node.props?.['data-dsl-action'] === 'ai-summary').length, 0);

  actionButton(tree, 'toggle-settings').props.onClick();
  assert.equal(booted.logModel.getSnapshot().settingsOpen, true);
  const withSettings = renderPanel(booted).tree;
  const dialog = singleton(byClass(withSettings, 'dsl-sheet'), () => true, 'settings sheet');
  assert.equal(dialog.props.role, 'dialog');
  const save = actionButton(withSettings, 'settings-save');
  save.props.onClick();
  assert.equal(booted.logModel.getSnapshot().settingsStatus.type, 'saved');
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
  const cardId = booted.logModel.getSnapshot().sessionCards[0].cardId;
  let result = await booted.logModel.toggleSessionConnection(cardId);
  assert.equal(result.ok, false);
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
    assert.equal(section.props['aria-label'], '串口日志');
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
    assert.equal(headerButton.props.title, 'Serial Log');
    headerButton.props.onClick();
    assert.deepEqual(booted.openedTabs, ['serial-log']);
  });
});

test('the UI contains no local shell, PTY, virtual loopback or SSH terminal entry', () => {
  assert.doesNotMatch(clientSource, /VIRTUAL-A/);
  assert.doesNotMatch(clientSource, /loopback/i);
  assert.doesNotMatch(clientSource, /\bpty\b|node-pty|child_process/i);
  assert.doesNotMatch(clientSource, /INSTANTIATE_A_SHELL|local shell/i);
  assert.doesNotMatch(clientSource, /\bssh\b/i);
  assert.doesNotMatch(clientSource, /document\.body/);
  assert.doesNotMatch(clientSource, /\biframe\b/i);
  assert.doesNotMatch(clientSource, /appendChild|append\(/);
  assert.doesNotMatch(clientSource, /\bcreatePortal\b/);
  assert.doesNotMatch(clientSource, /<[a-z][^>]*>/i, 'client.js must use React.createElement, not JSX');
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
  assert.match(errorText, /无法关闭串口/);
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

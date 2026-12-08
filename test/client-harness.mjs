import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const clientPath = path.join(root, 'client.js');
export const clientSource = readFileSync(clientPath, 'utf8');

export const DEFAULT_PORTS = [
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

export function createElement(type, props, ...children) {
  return {
    type,
    props: { ...(props ?? {}), children: children.flat(Infinity) },
  };
}

export const fakeReact = {
  createElement,
  useSyncExternalStore(_subscribe, getSnapshot) {
    return getSnapshot();
  },
};

export function createMemoryStorage() {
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

export function loadEntry(initialStorage = null) {
  let captured;
  const storage = initialStorage ?? createMemoryStorage();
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

export function createLocaleService() {
  const dictionaries = new Map();
  const registrations = [];
  const bound = new Map();
  let active = 'en';

  function translate(ns, key, params) {
    const dicts = dictionaries.get(ns);
    const template = dicts?.[active]?.[key] ?? dicts?.en?.[key] ?? key;
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match);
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

export function makeSocket(socketPath, calls, sockets) {
  const listeners = new Map();
  const socket = {
    path: socketPath,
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
  calls.push({ channel: 'websocket', endpoint: socketPath });
  sockets.push(socket);
  return socket;
}

export function makeRouter(overrides = {}) {
  let openCounter = 0;
  // A real Host reports the caller's project on every session-bearing answer.
  // The harness does the same so a test never has to restate it.
  const PROJECT_KEY = 'io-workbench-default';
  const withProjectKey = (endpoint, result) => {
    if (result === null || typeof result !== 'object' || result.ok !== true) return result;
    const value = result.value ?? {};
    if (typeof value.projectKey === 'string') return result;
    if (endpoint === 'serialLog/session/list') {
      return { ...result, value: { projectKey: PROJECT_KEY, ...value } };
    }
    if (endpoint === 'serialLog/session/current'
      && value.session !== null && typeof value.session === 'object') {
      return { ...result, value: { projectKey: PROJECT_KEY, ...value } };
    }
    return result;
  };
  return {
    get openCount() {
      return openCounter;
    },
    async request({ endpoint, payload }) {
      if (Object.prototype.hasOwnProperty.call(overrides, endpoint)) {
        const handler = overrides[endpoint];
        const result = typeof handler === 'function' ? handler(payload) : handler;
        return Promise.resolve(result).then(value => withProjectKey(endpoint, value));
      }
      switch (endpoint) {
        case 'serialLog/ports/list':
          return { ok: true, value: { ports: DEFAULT_PORTS } };
        case 'serialLog/session/list':
          return { ok: true, value: { projectKey: PROJECT_KEY, sessions: [] } };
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
        case 'serialLog/ssh/terminal/open': {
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
        default:
          return {
            ok: false,
            error: { code: 'serialLog/unknown-endpoint', message: `unknown ${endpoint}` },
          };
      }
    },
  };
}

export function sessionList(names = ['s1', 's2']) {
  return names.map(name => ({
    id: name,
    path: name === 's1' ? 'COM18' : 'COM15',
    baudRate: 115200,
    kind: name === 's1' ? 'native' : 'bridge',
    stableId: name === 's1' ? 'COM18' : 'COM15',
    state: 'connected',
  }));
}

export function sshSession(id = 'ssh-1', overrides = {}) {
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

export function mixedSessionList() {
  return [...sessionList(['s1', 's2']), sshSession()];
}

export function createHarness(options = {}) {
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

export function boot(options = {}) {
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

export async function prepare(booted) {
  await booted.model.refresh();
  await booted.logModel.refreshSessions();
  return booted;
}

export function textOf(node) {
  if (node === null || node === undefined || node === false || node === true) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (typeof node === 'object') {
    if (node.type === 'style') return '';
    return textOf(node.props?.children ?? []);
  }
  return '';
}

export function flattenText(node) {
  return textOf(node).replace(/\s+/g, ' ').trim();
}

export function findAll(node, predicate, out = []) {
  if (node === null || node === undefined || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, predicate, out);
    return out;
  }
  if (predicate(node)) out.push(node);
  findAll(node.props?.children ?? [], predicate, out);
  return out;
}

export function hasClass(node, className) {
  const value = node?.props?.className;
  return typeof value === 'string' && value.split(/\s+/).includes(className);
}

export function byClass(node, className) {
  return findAll(node, item => hasClass(item, className));
}

export function singleton(records, predicate, label) {
  const matches = records.filter(predicate);
  assert.equal(matches.length, 1, `expected exactly one ${label}, found ${matches.length}`);
  return matches[0];
}

export function actionButton(tree, action, sessionId) {
  return singleton(
    findAll(tree, node => node.type === 'button'
      && node.props?.['data-dsl-action'] === action
      && (sessionId === undefined || node.props?.['data-dsl-session-id'] === sessionId)),
    () => true,
    `${action} button${sessionId === undefined ? '' : ` for ${sessionId}`}`,
  );
}

export function renderPanel(booted, locale = 'zh') {
  booted.locales.setActive(locale);
  const t = booted.locales.service.bind('serialLog');
  return {
    t,
    tree: booted.main.component({ t, model: booted.model, logModel: booted.logModel }),
  };
}

export function sessionById(snapshot, id) {
  return snapshot.sessions.find(session => session.id === id);
}

export function emitData(booted, sessionId, lines) {
  const socket = booted.sockets.find(item => item.path.includes(`sessionId=${sessionId}`));
  assert.ok(socket, `missing stream for ${sessionId}`);
  socket.message({ type: 'data', lines });
  return socket;
}
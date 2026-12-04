import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clientPath = path.join(root, 'client.js');
const clientSource = readFileSync(clientPath, 'utf8');

const savedDownloads = {
  blobs: [],
  anchors: [],
  revoked: [],
  bodyAppends: 0,
};

const savedClipboard = [];

const fakeNavigator = {
  clipboard: {
    writeText(text) {
      savedClipboard.push(text);
      return Promise.resolve();
    },
  },
};

class FakeBlob {
  constructor(parts, options) {
    this.parts = parts;
    this.type = options?.type;
  }
}

const fakeDocument = {
  createElement(tag) {
    const element = {
      tag,
      clicked: false,
      click() {
        element.clicked = true;
      },
    };
    savedDownloads.anchors.push(element);
    return element;
  },
  body: {
    appendChild() {
      savedDownloads.bodyAppends += 1;
    },
  },
};

const fakeUrl = {
  createObjectURL(blob) {
    savedDownloads.blobs.push(blob);
    return 'blob:serial-log-test';
  },
  revokeObjectURL(url) {
    savedDownloads.revoked.push(url);
  },
};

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

function createMemoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  const calls = [];
  return {
    values,
    calls,
    getItem(key) {
      calls.push({ type: 'get', key });
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      calls.push({ type: 'set', key, value });
      values.set(key, value);
    },
    removeItem(key) {
      calls.push({ type: 'remove', key });
      values.delete(key);
    },
  };
}

function loadEntry(storage) {
  let captured;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(entry) {
          captured = entry;
        },
      },
      ...(storage ? { localStorage: storage } : {}),
    },
    AbortController,
    document: fakeDocument,
    Blob: FakeBlob,
    URL: fakeUrl,
    navigator: fakeNavigator,
  };
  vm.runInNewContext(clientSource, sandbox, { filename: clientPath });
  assert.ok(captured, 'client.js must call window.__ModuleLoader__.load');
  return captured;
}

function createLocaleService() {
  const dictionaries = new Map();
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
        dictionaries.set(ns, dicts);
        return () => {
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
    dictionaries,
    setActive(locale) {
      active = locale;
    },
  };
}

function ok(value) {
  return { ok: true, value };
}

function failure(code, message) {
  return { ok: false, error: { code, message, details: {} } };
}

function createDefaultRequest(ports) {
  let sessionNumber = 0;
  return ({ endpoint, payload }) => {
    if (endpoint === 'serialLog/ports/list') return Promise.resolve(ok({ ports }));
    if (endpoint === 'serialLog/session/open') {
      sessionNumber += 1;
      return Promise.resolve(ok({
        session: {
          id: `session-${sessionNumber}`,
          path: payload.path,
          baudRate: payload.baudRate,
          kind: payload.kind,
        },
      }));
    }
    if (endpoint === 'serialLog/session/close') return Promise.resolve(ok({ closed: true }));
    return Promise.resolve(failure('serialLog/unknown-endpoint', `unknown endpoint: ${endpoint}`));
  };
}

function createFakeSocket(url) {
  const listeners = new Map();
  const socket = {
    url,
    readyState: 0,
    closed: false,
    closeCalls: 0,
    sent: [],
    addEventListener(type, listener) {
      const entries = listeners.get(type) ?? [];
      entries.push(listener);
      listeners.set(type, entries);
    },
    removeEventListener(type, listener) {
      const entries = listeners.get(type) ?? [];
      listeners.set(type, entries.filter(entry => entry !== listener));
    },
    send(data) {
      socket.sent.push(data);
    },
    close() {
      socket.closed = true;
      socket.closeCalls += 1;
      socket.readyState = 3;
    },
    emit(type, event = {}) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(event);
    },
    open() {
      socket.readyState = 1;
      socket.emit('open', {});
    },
    message(frame) {
      socket.emit('message', { data: typeof frame === 'string' ? frame : JSON.stringify(frame) });
    },
    remoteClose() {
      socket.readyState = 3;
      socket.closed = true;
      socket.emit('close', {});
    },
    error() {
      socket.emit('error', {});
    },
  };
  return socket;
}

function createHarness(options = {}) {
  const locales = createLocaleService();
  const calls = [];
  const sockets = [];
  const slotRegistrations = [];
  const rightTabs = [];
  const openedTabs = [];
  const effects = [];
  let insideInject = 0;

  const request = options.request ?? createDefaultRequest(options.ports ?? []);
  const connection = {
    rpc: {
      call(channel, endpoint, payload, signal) {
        const call = { channel, endpoint, payload, signal };
        calls.push(call);
        return request(call);
      },
    },
    openWebSocket(path) {
      const socket = createFakeSocket(path);
      sockets.push(socket);
      return socket;
    },
  };

  const slots = {
    register(slotOptions, component) {
      if (insideInject !== 1) throw new Error('slots.register must be called from inside slots.inject');
      const record = { options: slotOptions, component, disposed: false };
      slotRegistrations.push(record);
      return () => {
        record.disposed = true;
      };
    },
    inject(name, callback) {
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
    register(options) {
      const record = { options, disposed: false };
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

  return { ctx, locales, calls, sockets, slotRegistrations, rightTabs, openedTabs, effects };
}

function boot(options = {}) {
  const entry = loadEntry(options.storage);
  const plugin = entry.factory((id) => {
    assert.equal(id, 'react');
    return fakeReact;
  });
  const harness = createHarness(options);
  plugin.apply(harness.ctx);
  const main = harness.slotRegistrations.find(({ options: slotOptions }) => slotOptions.name === 'main');
  assert.ok(main, 'apply must register the main panel');
  const injected = main.options.inject();
  assert.ok(injected.model, 'the main panel must inject the port model');
  assert.ok(injected.logModel, 'the main panel must inject the serial log model');
  return {
    entry,
    plugin,
    model: injected.model,
    logModel: injected.logModel,
    component: main.component,
    t: harness.locales.service.bind('serialLog'),
    ...harness,
  };
}

function tick() {
  return new Promise(resolve => setTimeout(resolve, 0));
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

function findButtons(tree) {
  return findAll(tree, node => node.type === 'button');
}

function keyboardEvent(key, options = {}) {
  const event = {
    key,
    ctrlKey: options.ctrlKey !== undefined ? options.ctrlKey : options.metaKey !== true,
    metaKey: options.metaKey === true,
    shiftKey: options.shiftKey === true,
    repeat: options.repeat === true,
    isComposing: options.isComposing === true,
    target: options.target ?? { tagName: 'DIV' },
    currentTarget: options.currentTarget,
    prevented: false,
    preventDefault() {
      event.prevented = true;
    },
  };
  return event;
}

function panelRoot(tree) {
  return findAll(tree, node => node.props?.className === 'dsl-panel')[0];
}

function findRows(tree) {
  return findAll(tree, node => node.type === 'tr' && node.props && node.props['data-stable-id']);
}

function expectedTime(value) {
  const date = new Date(value);
  const pad = (number, length = 2) => String(number).padStart(length, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

function dataFrame(texts, baseTime = 1700000000000) {
  return {
    type: 'data',
    lines: texts.map((text, index) => ({ text, hostTime: baseTime + index })),
  };
}

const NATIVE = {
  path: 'COM3',
  name: 'ESP32-S3 USB Serial/JTAG',
  manufacturer: 'Espressif',
  serialNumber: 'SN-NATIVE-1',
  pnpId: 'USB\\VID_303A&PID_1001\\NATIVE1',
  vendorId: '303A',
  productId: '1001',
  kind: 'native',
  chip: 'USB Serial/JTAG',
  stableId: 'native-1',
};

const BRIDGE = {
  path: 'COM5',
  name: 'Silicon Labs CP210x USB to UART Bridge',
  manufacturer: 'Silicon Labs',
  serialNumber: 'SN-BRIDGE-1',
  pnpId: 'USB\\VID_10C4&PID_EA60\\BRIDGE1',
  vendorId: '10C4',
  productId: 'EA60',
  kind: 'bridge',
  chip: 'CP210x',
  stableId: 'bridge-1',
};

async function selectPort(harness, stableId) {
  await harness.model.refresh();
  harness.model.select(stableId);
  const unsubscribe = harness.logModel.subscribe(() => {});
  return unsubscribe;
}

async function connectBridge(harness) {
  const unsubscribe = await selectPort(harness, 'bridge-1');
  await harness.logModel.connect();
  const socket = harness.sockets[harness.sockets.length - 1];
  socket.open();
  return { socket, unsubscribe };
}

test('connect opens only the selected port, then opens the stream after the socket session', async () => {
  const harness = boot({ ports: [NATIVE, BRIDGE] });
  const unsubscribe = await selectPort(harness, 'bridge-1');

  const pending = harness.logModel.connect();
  assert.equal(harness.logModel.getSnapshot().status, 'connecting');
  const openCall = harness.calls.find(call => call.endpoint === 'serialLog/session/open');
  assert.ok(openCall, 'connect must call session/open');
  assert.equal(openCall.channel, '/api');
  assert.equal(JSON.stringify(openCall.payload), JSON.stringify({
    path: 'COM5',
    baudRate: 115200,
    kind: 'bridge',
    stableId: 'bridge-1',
    autoReconnect: false,
    maxLines: 100000,
    maxBytes: 33554432,
  }));
  assert.equal(typeof openCall.signal.aborted, 'boolean');

  await pending;
  const afterOpen = harness.logModel.getSnapshot();
  assert.equal(afterOpen.status, 'connecting');
  assert.equal(afterOpen.session.id, 'session-1');
  assert.equal(afterOpen.session.path, 'COM5');
  assert.equal(harness.sockets.length, 1);
  assert.equal(harness.sockets[0].url, '/serialLog/stream?sessionId=session-1');

  harness.sockets[0].open();
  assert.equal(harness.logModel.getSnapshot().status, 'connected');
  unsubscribe();
});

test('snapshot and data frames populate the bounded line buffer with host timestamps', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  const firstTime = 1700000000123;

  socket.message({
    type: 'snapshot',
    session: { id: 'session-1', path: 'COM5', baudRate: 115200, kind: 'bridge' },
    lines: [
      { text: 'boot', hostTime: firstTime },
      { text: '\x1b[32mready\x1b[0m', hostTime: firstTime + 1 },
    ],
  });
  let snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'connected');
  assert.equal(snapshot.lines.length, 2);
  assert.equal(snapshot.lines[0].text, 'boot');
  assert.equal(snapshot.lines[0].hostTime, firstTime);

  socket.message({
    type: 'data',
    lines: [
      { text: 'one', hostTime: firstTime + 2 },
      { text: 'two', hostTime: firstTime + 3 },
    ],
  });
  snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.lines.length, 4);
  assert.equal(
    JSON.stringify(snapshot.lines.map(line => line.text)),
    JSON.stringify(['boot', '\x1b[32mready\x1b[0m', 'one', 'two']),
  );

  socket.message({ type: 'state', state: 'connected' });
  assert.equal(harness.logModel.getSnapshot().status, 'connected');
  unsubscribe();
});

test('the client log buffer keeps only the newest 2000 lines', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  const lines = [];
  for (let index = 1; index <= 2501; index += 1) {
    lines.push({ text: `line-${index}`, hostTime: 1700000000000 + index });
  }

  socket.message({ type: 'data', lines });
  const snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.lines.length, 2000);
  assert.equal(snapshot.lines[0].text, 'line-502');
  assert.equal(snapshot.lines[1999].text, 'line-2501');
  unsubscribe();
});

test('a failed open publishes the Host error without opening a socket', async () => {
  const request = ({ endpoint }) => {
    if (endpoint === 'serialLog/ports/list') return Promise.resolve(ok({ ports: [BRIDGE] }));
    if (endpoint === 'serialLog/session/open') {
      return Promise.resolve(failure('port/busy', 'COM5 is busy'));
    }
    return Promise.resolve(ok({ closed: true }));
  };
  const harness = boot({ request });
  const unsubscribe = await selectPort(harness, 'bridge-1');

  await harness.logModel.connect();
  const snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'error');
  assert.equal(snapshot.error.code, 'port/busy');
  assert.equal(snapshot.error.message, 'COM5 is busy');
  assert.equal(snapshot.session, null);
  assert.equal(harness.sockets.length, 0);
  unsubscribe();
});

test('disconnect closes the socket, calls session/close, and clears the session', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);

  const pending = harness.logModel.disconnect();
  assert.equal(harness.logModel.getSnapshot().status, 'disconnecting');
  assert.equal(socket.closed, true);
  const closeCall = harness.calls.find(call => call.endpoint === 'serialLog/session/close');
  assert.ok(closeCall, 'disconnect must call session/close');
  assert.equal(closeCall.channel, '/api');
  assert.equal(JSON.stringify(closeCall.payload), JSON.stringify({ sessionId: 'session-1' }));

  await pending;
  const snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'disconnected');
  assert.equal(snapshot.session, null);
  assert.equal(snapshot.error, null);

  socket.message({ type: 'data', lines: [{ text: 'late', hostTime: 1 }] });
  assert.equal(harness.logModel.getSnapshot().lines.length, 0, 'a closed socket must not publish late data');
  unsubscribe();
});

test('stream error, state error, and remote close are surfaced in the model state', async () => {
  const stateHarness = boot({ ports: [BRIDGE] });
  const state = await connectBridge(stateHarness);
  state.socket.message({ type: 'state', state: 'error', message: 'device reset' });
  let snapshot = stateHarness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'error');
  assert.equal(snapshot.error.message, 'device reset');

  state.socket.remoteClose();
  snapshot = stateHarness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'disconnected', 'a close after an error state must win');
  assert.equal(snapshot.session, null);
  assert.equal(snapshot.error, null);
  state.unsubscribe();

  const errorHarness = boot({ ports: [BRIDGE] });
  const streamError = await connectBridge(errorHarness);
  streamError.socket.error();
  snapshot = errorHarness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'error');
  assert.equal(snapshot.error.code, 'serialLog/stream-error');
  assert.equal(streamError.socket.closed, true);
  streamError.unsubscribe();

  const closeHarness = boot({ ports: [BRIDGE] });
  const close = await connectBridge(closeHarness);
  close.socket.remoteClose();
  snapshot = closeHarness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'disconnected');
  assert.equal(snapshot.session, null);
  close.unsubscribe();
});

test('reconnecting keeps the session, shows the reconnect state, locks switching, and can be disconnected', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  const session = harness.logModel.getSnapshot().session;

  socket.message({ type: 'state', state: 'reconnecting', message: 'Device disappeared' });
  let snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'reconnecting');
  assert.equal(snapshot.session, session, 'reconnecting must retain the session');
  assert.equal(snapshot.error, null);
  assert.equal(snapshot.statusMessage, 'Device disappeared');

  let tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  let text = flattenText(tree);
  assert.match(text, /Reconnecting…/);
  assert.match(text, /Device disappeared/);
  assert.ok(findAll(tree, node => node.props?.className === 'dsl-conn-badge dsl-conn-reconnecting')[0]);
  const disconnectButton = findButtons(tree).find(button => flattenText(button) === 'Disconnect');
  assert.ok(disconnectButton, 'reconnecting must still allow Disconnect');
  assert.equal(findAll(tree, node => node.type === 'select')[0].props.disabled, true);
  assert.ok(findRows(tree).every(row => row.props['aria-disabled'] === true));

  socket.message({ type: 'state', state: 'connected' });
  snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'connected');
  assert.equal(snapshot.session, session);
  assert.equal(snapshot.statusMessage, '');

  socket.message({
    type: 'snapshot',
    session: { ...session, path: 'COM9' },
    lines: [],
  });
  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.match(flattenText(tree), /COM9/, 'the toolbar must show a new COM path after reconnect');

  socket.message({ type: 'state', state: 'reconnecting' });
  snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'reconnecting');
  assert.equal(snapshot.statusMessage, '');
  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.match(flattenText(tree), /Waiting for it to come back/);
  const reconnectDisconnect = findButtons(tree).find(button => flattenText(button) === 'Disconnect');
  assert.ok(reconnectDisconnect, 'reconnecting must keep the Disconnect action');

  const pending = reconnectDisconnect.props.onClick();
  assert.equal(harness.logModel.getSnapshot().status, 'disconnecting');
  await pending;
  snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'disconnected');
  assert.equal(snapshot.session, null);
  assert.equal(socket.closed, true);
  const closeCall = harness.calls.find(call => call.endpoint === 'serialLog/session/close');
  assert.equal(JSON.stringify(closeCall.payload), JSON.stringify({ sessionId: session.id }));
  unsubscribe();
});

test('native USB fixes the baud rate at 115200 and disables the selector', async () => {
  const harness = boot({ ports: [NATIVE] });
  const unsubscribe = await selectPort(harness, 'native-1');

  harness.logModel.setBaudRate(921600);
  assert.equal(harness.logModel.getSnapshot().baudRate, 115200);

  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const select = findAll(tree, node => node.type === 'select')[0];
  assert.ok(select, 'the connection toolbar must expose a baud selector');
  assert.equal(select.props.disabled, true);
  assert.equal(select.props.value, '115200');
  assert.match(flattenText(tree), /baud rate is ignored/i);

  const connectButton = findButtons(tree).find(button => flattenText(button) === 'Connect');
  assert.ok(connectButton, 'the connection toolbar must expose a Connect action');
  await connectButton.props.onClick();
  const openCall = harness.calls.find(call => call.endpoint === 'serialLog/session/open');
  assert.equal(JSON.stringify(openCall.payload), JSON.stringify({
    path: 'COM3',
    baudRate: 115200,
    kind: 'native',
    stableId: 'native-1',
    autoReconnect: true,
    maxLines: 100000,
    maxBytes: 33554432,
  }));
  unsubscribe();
});

test('bridge baud selection reaches session/open and is remembered for that port', async () => {
  const harness = boot({ ports: [NATIVE, BRIDGE] });
  const unsubscribe = await selectPort(harness, 'bridge-1');

  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const select = findAll(tree, node => node.type === 'select')[0];
  assert.equal(select.props.disabled, false);
  assert.ok(select.props.children.some(option => option.props.value === '921600'));

  harness.logModel.setBaudRate(921600);
  assert.equal(harness.logModel.getSnapshot().baudRate, 921600);
  await harness.logModel.connect();
  const openCall = harness.calls.find(call => call.endpoint === 'serialLog/session/open');
  assert.equal(JSON.stringify(openCall.payload), JSON.stringify({
    path: 'COM5',
    baudRate: 921600,
    kind: 'bridge',
    stableId: 'bridge-1',
    autoReconnect: false,
    maxLines: 100000,
    maxBytes: 33554432,
  }));

  await harness.logModel.disconnect();
  harness.model.select('native-1');
  assert.equal(harness.logModel.getSnapshot().baudRate, 115200);
  harness.model.select('bridge-1');
  assert.equal(harness.logModel.getSnapshot().baudRate, 921600, 'the successful bridge baud rate must be remembered');
  unsubscribe();
});

test('the log viewport renders HH:MM:SS.mmm timestamps and ANSI colors without escape text', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  const hostTime = 1700000000123;
  socket.message({
    type: 'data',
    lines: [{
      text: '\x1b[31mERR\x1b[0m ok \x1b[91mbright\x1b[0m',
      hostTime,
    }],
  });

  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const text = flattenText(tree);
  assert.match(text, /ERR ok bright/);
  assert.ok(!text.includes('\x1b['), 'ANSI escapes must not reach the visible text');
  assert.match(text, new RegExp(expectedTime(hostTime).replaceAll('.', '\\.')));

  const red = findAll(tree, node => node.props?.className === 'dsl-ansi dsl-ansi-31');
  const bright = findAll(tree, node => node.props?.className === 'dsl-ansi dsl-ansi-91');
  assert.equal(red.length, 1);
  assert.equal(flattenText(red[0]), 'ERR');
  assert.equal(bright.length, 1);
  assert.equal(flattenText(bright[0]), 'bright');

  const style = findAll(tree, node => node.type === 'style')[0];
  const css = style.props.children.join('\n');
  for (const code of [30, 31, 32, 33, 34, 35, 36, 37, 90, 91, 92, 93, 94, 95, 96, 97]) {
    assert.match(css, new RegExp(`\\.dsl-ansi-${code}\\s*\\{`), `missing ANSI SGR class ${code}`);
  }
  unsubscribe();
});

test('new log lines scroll the viewport to the bottom', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message({ type: 'data', lines: [{ text: 'line', hostTime: 1700000000123 }] });

  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const viewport = findAll(tree, node => node.props?.className === 'dsl-log-viewport')[0];
  assert.ok(viewport, 'the log viewport must exist');
  assert.equal(typeof viewport.props.ref, 'function');
  const node = { scrollTop: 0, scrollHeight: 240 };
  viewport.props.ref(node);
  assert.equal(node.scrollTop, 240);
  unsubscribe();
});

test('a connected session disables port switching and shows the connected status badge', async () => {
  const harness = boot({ ports: [NATIVE, BRIDGE] });
  const { unsubscribe } = await connectBridge(harness);

  let tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  let text = flattenText(tree);
  assert.match(text, /Connected/);
  const badge = findAll(tree, node => node.props?.className === 'dsl-conn-badge dsl-conn-connected')[0];
  assert.ok(badge, 'the connected badge must be rendered');
  const disconnectButton = findButtons(tree).find(button => flattenText(button) === 'Disconnect');
  assert.ok(disconnectButton, 'the connection toolbar must expose a Disconnect action');
  const rows = findRows(tree);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.props['aria-disabled'], true);
    assert.equal(row.props.tabIndex, -1);
    assert.equal(row.props.onClick, undefined);
  }
  assert.match(text, /Disconnect before switching ports/);

  await disconnectButton.props.onClick();
  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  text = flattenText(tree);
  assert.match(text, /Disconnected/);
  assert.equal(findRows(tree).every(row => row.props.onClick !== undefined), true);
  assert.match(text, /Select a port to connect/);
  unsubscribe();
});

test('dispose closes the socket, stops late frames, and prevents new connections', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message({ type: 'data', lines: [{ text: 'before', hostTime: 1 }] });
  const linesBefore = harness.logModel.getSnapshot().lines.length;
  const callsBefore = harness.calls.length;

  harness.logModel.dispose();
  assert.equal(socket.closed, true);
  socket.message({ type: 'data', lines: [{ text: 'late', hostTime: 2 }] });
  assert.equal(harness.logModel.getSnapshot().lines.length, linesBefore);

  await harness.logModel.connect();
  assert.equal(harness.calls.length, callsBefore, 'a disposed model must not start another RPC');
  assert.doesNotThrow(() => unsubscribe());
});

const PORT_ERROR_CASES = [
  { code: 'port/busy', title: 'errorPortBusyTitle', body: 'errorPortBusyBody', action: 'retry' },
  { code: 'port/not-found', title: 'errorPortNotFoundTitle', body: 'errorPortNotFoundBody', action: 'refresh' },
  { code: 'port/driver-missing', title: 'errorDriverMissingTitle', body: 'errorDriverMissingBody', action: 'refresh' },
  { code: 'port/unsupported', title: 'errorUnsupportedTitle', body: 'errorUnsupportedBody', action: 'retry' },
  { code: 'port/open-failed', title: 'errorOpenFailedTitle', body: 'errorOpenFailedBody', action: 'retry' },
];

function errorCard(tree) {
  return findAll(tree, node => node.props?.className === 'dsl-error')[0] ?? null;
}

test('each port error code renders its own title, body, raw message, and action', async () => {
  for (const testCase of PORT_ERROR_CASES) {
    const request = ({ endpoint }) => {
      if (endpoint === 'serialLog/ports/list') return Promise.resolve(ok({ ports: [BRIDGE] }));
      if (endpoint === 'serialLog/session/open') {
        return Promise.resolve(failure(testCase.code, `raw message for ${testCase.code}`));
      }
      return Promise.resolve(ok({ closed: true }));
    };
    const harness = boot({ request });
    const unsubscribe = await selectPort(harness, 'bridge-1');
    await harness.logModel.connect();

    const dict = harness.locales.dictionaries.get('serialLog').en;
    const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
    const card = errorCard(tree);
    assert.ok(card, `${testCase.code} must render an error card`);
    const cardText = flattenText(card);
    assert.ok(cardText.includes(dict[testCase.title]), `${testCase.code} title`);
    assert.ok(cardText.includes(dict[testCase.body]), `${testCase.code} body`);
    assert.ok(cardText.includes(testCase.code), `${testCase.code} code should be visible for diagnostics`);
    assert.ok(cardText.includes(`raw message for ${testCase.code}`), `${testCase.code} raw message`);

    const action = findAll(card, node => node.type === 'button')[0];
    assert.ok(action, `${testCase.code} must render an action`);
    assert.equal(
      flattenText(action),
      testCase.action === 'refresh' ? dict.refreshPorts : dict.retry,
      `${testCase.code} action label`,
    );

    const callsBefore = harness.calls.length;
    await action.props.onClick();
    const endpoints = harness.calls.slice(callsBefore).map(call => call.endpoint);
    assert.ok(
      endpoints.includes(testCase.action === 'refresh' ? 'serialLog/ports/list' : 'serialLog/session/open'),
      `${testCase.code} action must call the right endpoint`,
    );
    unsubscribe();
  }
});

test('connection diagnostics are localized in Chinese', async () => {
  const request = ({ endpoint }) => {
    if (endpoint === 'serialLog/ports/list') return Promise.resolve(ok({ ports: [BRIDGE] }));
    if (endpoint === 'serialLog/session/open') return Promise.resolve(failure('port/busy', 'Chinese raw message'));
    return Promise.resolve(ok({ closed: true }));
  };
  const harness = boot({ request });
  const unsubscribe = await selectPort(harness, 'bridge-1');
  await harness.logModel.connect();
  harness.locales.setActive('zh');

  const dict = harness.locales.dictionaries.get('serialLog').zh;
  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const card = errorCard(tree);
  assert.ok(card);
  const text = flattenText(card);
  assert.ok(text.includes(dict.errorPortBusyTitle));
  assert.ok(text.includes(dict.errorPortBusyBody));
  assert.ok(text.includes('Chinese raw message'));
  assert.ok(text.includes(dict.retry));
  unsubscribe();
});

test('session/close-failed shows close diagnostics, keeps logs, and retry can reconnect', async () => {
  let failClose = false;
  const request = ({ endpoint, payload }) => {
    if (endpoint === 'serialLog/ports/list') return Promise.resolve(ok({ ports: [BRIDGE] }));
    if (endpoint === 'serialLog/session/open') {
      return Promise.resolve(ok({
        session: { id: 'session-1', path: payload.path, baudRate: payload.baudRate, kind: payload.kind },
      }));
    }
    if (endpoint === 'serialLog/session/close') {
      return Promise.resolve(failClose
        ? failure('session/close-failed', 'raw close failure')
        : ok({ closed: true }));
    }
    return Promise.resolve(failure('serialLog/unknown-endpoint', 'unknown'));
  };
  const harness = boot({ request });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message({ type: 'data', lines: [{ text: 'kept before close error', hostTime: 1 }] });

  failClose = true;
  await harness.logModel.disconnect();
  const snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'error');
  assert.equal(snapshot.error.code, 'session/close-failed');
  assert.equal(snapshot.lines.length, 1, 'a close error must keep existing logs');
  assert.equal(snapshot.selectedPort.stableId, 'bridge-1', 'a close error must keep the selected port');

  const dict = harness.locales.dictionaries.get('serialLog').en;
  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const card = errorCard(tree);
  assert.ok(card);
  const cardText = flattenText(card);
  assert.ok(cardText.includes(dict.errorCloseFailedTitle));
  assert.ok(cardText.includes(dict.errorCloseFailedBody));
  assert.ok(cardText.includes('session/close-failed'));
  assert.ok(cardText.includes('raw close failure'));

  const callsBefore = harness.calls.length;
  await findAll(card, node => node.type === 'button')[0].props.onClick();
  const endpoints = harness.calls.slice(callsBefore).map(call => call.endpoint);
  assert.ok(endpoints.includes('serialLog/session/open'), 'Retry after a close error must reopen the session');
  unsubscribe();
});

test('serialLog/stream-error shows stream diagnostics, keeps logs and session, and retry reconnects', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message({ type: 'data', lines: [{ text: 'kept before stream error', hostTime: 1 }] });
  socket.message({ type: 'state', state: 'error', message: 'raw stream failure' });

  let snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'error');
  assert.equal(snapshot.session.id, 'session-1', 'a stream error must retain the session');
  assert.equal(snapshot.lines.length, 1, 'a stream error must keep existing logs');

  const dict = harness.locales.dictionaries.get('serialLog').en;
  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const card = errorCard(tree);
  assert.ok(card);
  const cardText = flattenText(card);
  assert.ok(cardText.includes(dict.errorStreamTitle));
  assert.ok(cardText.includes(dict.errorStreamBody));
  assert.ok(cardText.includes('serialLog/stream-error'));
  assert.ok(cardText.includes('raw stream failure'));

  const callsBefore = harness.calls.length;
  await findAll(card, node => node.type === 'button')[0].props.onClick();
  const endpoints = harness.calls.slice(callsBefore).map(call => call.endpoint);
  assert.ok(endpoints.includes('serialLog/session/close'), 'stream Retry must close the current session first');
  assert.ok(endpoints.includes('serialLog/session/open'), 'stream Retry must reopen the session');
  unsubscribe();
});

test('an open error keeps the selected port and existing log lines', async () => {
  let failOpen = false;
  const request = ({ endpoint, payload }) => {
    if (endpoint === 'serialLog/ports/list') return Promise.resolve(ok({ ports: [BRIDGE] }));
    if (endpoint === 'serialLog/session/open') {
      return Promise.resolve(failOpen
        ? failure('port/open-failed', 'raw open failure')
        : ok({ session: { id: 'session-1', path: payload.path, baudRate: payload.baudRate, kind: payload.kind } }));
    }
    if (endpoint === 'serialLog/session/close') return Promise.resolve(ok({ closed: true }));
    return Promise.resolve(failure('serialLog/unknown-endpoint', 'unknown'));
  };
  const harness = boot({ request });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message({ type: 'data', lines: [{ text: 'kept log line', hostTime: 1 }] });
  await harness.logModel.disconnect();

  failOpen = true;
  await harness.logModel.connect();
  const snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'error');
  assert.equal(snapshot.error.code, 'port/open-failed');
  assert.equal(snapshot.lines.length, 1, 'an open error must keep existing log lines');
  assert.equal(snapshot.selectedPort.stableId, 'bridge-1', 'an open error must keep the selected port');
  assert.equal(harness.model.getSnapshot().selectedStableId, 'bridge-1');

  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.match(flattenText(tree), /kept log line/);
  const card = errorCard(tree);
  assert.ok(card);
  assert.ok(flattenText(card).includes('raw open failure'));
  unsubscribe();
});

test('a port list error keeps the selected port, port rows, and existing log lines', async () => {
  let failPorts = false;
  const request = ({ endpoint, payload }) => {
    if (endpoint === 'serialLog/ports/list') {
      return Promise.resolve(failPorts
        ? failure('port/list-failed', 'raw list failure')
        : ok({ ports: [BRIDGE] }));
    }
    if (endpoint === 'serialLog/session/open') {
      return Promise.resolve(ok({ session: { id: 'session-1', path: payload.path, baudRate: payload.baudRate, kind: payload.kind } }));
    }
    if (endpoint === 'serialLog/session/close') return Promise.resolve(ok({ closed: true }));
    return Promise.resolve(failure('serialLog/unknown-endpoint', 'unknown'));
  };
  const harness = boot({ request });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message({ type: 'data', lines: [{ text: 'kept while ports fail', hostTime: 1 }] });

  failPorts = true;
  await harness.model.refresh();
  const portSnapshot = harness.model.getSnapshot();
  assert.equal(portSnapshot.status, 'error');
  assert.equal(portSnapshot.ports.length, 1, 'a port-list error must keep known ports');
  assert.equal(portSnapshot.selectedStableId, 'bridge-1', 'a port-list error must keep selection');
  assert.equal(harness.logModel.getSnapshot().lines.length, 1, 'a port-list error must not clear logs');

  const dict = harness.locales.dictionaries.get('serialLog').en;
  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const text = flattenText(tree);
  assert.ok(text.includes(dict.loadFailed));
  assert.ok(text.includes('port/list-failed'));
  assert.ok(text.includes('raw list failure'));
  assert.ok(text.includes('kept while ports fail'));
  assert.equal(findRows(tree).filter(row => row.props['aria-selected'] === true).length, 1);

  const card = errorCard(tree);
  assert.ok(card);
  const callsBefore = harness.calls.length;
  await findAll(card, node => node.type === 'button')[0].props.onClick();
  assert.ok(harness.calls.slice(callsBefore).some(call => call.endpoint === 'serialLog/ports/list'));
  unsubscribe();
});

test('pause stops UI appends while the model keeps receiving, and resume reveals the backlog', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['one']));
  harness.logModel.pause();
  assert.equal(harness.logModel.getSnapshot().paused, true);

  socket.message(dataFrame(['two', 'three']));
  const paused = harness.logModel.getSnapshot();
  assert.equal(paused.paused, true);
  assert.equal(paused.lines.length, 1, 'the visible lines must stay frozen while paused');
  assert.equal(paused.pendingLines, 2);
  assert.equal(paused.lineCount, 3);
  assert.equal(socket.closed, false, 'pause must not stop the WebSocket');
  assert.equal(harness.logModel.exportText(), 'one\ntwo\nthree');

  harness.logModel.resume();
  const resumed = harness.logModel.getSnapshot();
  assert.equal(resumed.paused, false);
  assert.equal(resumed.pendingLines, 0);
  assert.equal(resumed.lines.length, 3);
  assert.equal(resumed.lines[2].text, 'three');
  unsubscribe();
});

test('clear empties the model without closing the session and new lines still arrive', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['old']));
  const sessionId = harness.logModel.getSnapshot().session.id;

  harness.logModel.clear();
  const cleared = harness.logModel.getSnapshot();
  assert.equal(cleared.lines.length, 0);
  assert.equal(cleared.lineCount, 0);
  assert.equal(cleared.pendingLines, 0);
  assert.equal(cleared.status, 'connected');
  assert.equal(cleared.session.id, sessionId);
  assert.equal(socket.closed, false);
  assert.equal(
    harness.calls.filter(call => call.endpoint === 'serialLog/session/close').length,
    0,
    'clear must not close the serial session',
  );

  socket.message(dataFrame(['new']));
  assert.equal(harness.logModel.getSnapshot().lines.length, 1);
  assert.equal(harness.logModel.getSnapshot().lines[0].text, 'new');
  unsubscribe();
});

test('snapshot, dropped, and stats frames update the drop counter and rates', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);

  socket.message({
    type: 'snapshot',
    session: { id: 'session-1', path: 'COM5', baudRate: 115200, kind: 'bridge' },
    lines: [{ text: 'snapshot', hostTime: 1 }],
    droppedLines: 3,
  });
  let snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.droppedLines, 3);
  assert.equal(snapshot.lineCount, 1);

  socket.message({ type: 'dropped', count: 2, total: 5 });
  assert.equal(harness.logModel.getSnapshot().droppedLines, 5);

  socket.message({
    type: 'stats',
    bytesPerSecond: 1234.6,
    linesPerSecond: 67.8,
    totalBytes: 999999,
    totalLines: 321,
    droppedLines: 7,
  });
  snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.bytesPerSecond, 1234.6);
  assert.equal(snapshot.linesPerSecond, 67.8);
  assert.equal(snapshot.droppedLines, 7);
  assert.equal(snapshot.lines[0].text, 'snapshot', 'stats must not alter log lines');

  socket.message({ type: 'dropped', count: 4 });
  assert.equal(harness.logModel.getSnapshot().droppedLines, 11, 'a dropped frame without total adds its count');
  unsubscribe();
});

test('the serial workbench exposes Fluent appbar, terminal card, collapsed filters/settings and status bar', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['I (1) app: ready']));
  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });

  assert.equal(findAll(tree, node => node.props?.className === 'dsl-head dsl-appbar').length, 1);
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-workspace').length, 1);
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-connection').length, 1);
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-terminal').length, 1);
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-statusbar').length, 1);

  const filterDetails = findAll(tree, node => node.props?.className === 'dsl-filter-details');
  assert.equal(filterDetails.length, 1);
  assert.equal(filterDetails[0].props.open, undefined, 'advanced filters must default to collapsed');
  assert.match(flattenText(filterDetails[0]), /Filters/);

  const settings = findAll(tree, node => node.props?.className === 'dsl-settings');
  assert.equal(settings.length, 1);
  assert.equal(settings[0].type, 'details');
  assert.equal(settings[0].props.open, undefined, 'settings must default to collapsed');

  const statusbar = findAll(tree, node => node.props?.className === 'dsl-statusbar')[0];
  assert.equal(statusbar.type, 'footer');
  assert.equal(statusbar.props.role, 'status');
  assert.match(flattenText(statusbar), /Lines: 1/);
  assert.match(flattenText(statusbar), /Bytes\/s:/);
  assert.match(flattenText(statusbar), /session-1/);
  const terminal = findAll(tree, node => node.props?.className === 'dsl-terminal')[0];
  assert.equal(terminal.props['data-dsl-terminal-card'], 'true');
  assert.equal(terminal.props['aria-label'], harness.locales.dictionaries.get('serialLog').en.logHeading);
  unsubscribe();
});

test('the log toolbar offers pause, resume, clear, save, auto-scroll and status metrics', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['one']));
  socket.message({
    type: 'stats',
    bytesPerSecond: 12345.6,
    linesPerSecond: 67.8,
    droppedLines: 5,
  });

  let tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  let text = flattenText(tree);
  assert.match(text, /Bytes\/s: 12345.6/);
  assert.match(text, /Lines\/s: 67.8/);
  assert.match(text, /Dropped 5 lines/);
  assert.match(text, /Pause/);
  assert.match(text, /Clear/);
  assert.match(text, /Save/);
  assert.match(text, /Auto-scroll/);
  assert.equal(findButtons(tree).some(button => flattenText(button) === 'Pause'), true);
  assert.equal(findButtons(tree).some(button => flattenText(button) === 'Clear'), true);
  assert.equal(findButtons(tree).some(button => flattenText(button) === 'Save'), true);
  const toggle = findAll(tree, node => node.type === 'input')[0];
  assert.ok(toggle);
  assert.equal(toggle.props.type, 'checkbox');
  assert.equal(toggle.props.checked, true);

  toggle.props.onChange({ target: { checked: false } });
  assert.equal(harness.logModel.getSnapshot().autoScroll, false);
  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const unfollowed = findAll(tree, node => node.props?.className === 'dsl-log-viewport')[0];
  assert.equal(unfollowed.props.ref, undefined, 'auto-scroll off must not force the viewport down');

  const pause = findButtons(tree).find(button => flattenText(button) === 'Pause');
  pause.props.onClick();
  assert.equal(harness.logModel.getSnapshot().paused, true);
  socket.message(dataFrame(['two']));
  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  text = flattenText(tree);
  assert.match(text, /Paused · 1 new lines/);
  assert.ok(!text.includes('two'), 'paused lines must not be appended to the visible log');
  const pausedViewport = findAll(tree, node => node.props?.className === 'dsl-log-viewport')[0];
  assert.equal(pausedViewport.props.ref, undefined, 'paused mode must not force scroll');

  const resume = findButtons(tree).find(button => flattenText(button) === 'Resume');
  resume.props.onClick();
  assert.equal(harness.logModel.getSnapshot().paused, false);
  assert.equal(harness.logModel.getSnapshot().lines.length, 2);
  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.ok(flattenText(tree).includes('two'));

  const clear = findButtons(tree).find(button => flattenText(button) === 'Clear');
  clear.props.onClick();
  assert.equal(harness.logModel.getSnapshot().lineCount, 0);
  assert.equal(harness.logModel.getSnapshot().session.id, 'session-1');
  assert.equal(socket.closed, false);
  unsubscribe();
});

test('exportText and the Save button download the raw UTF-8 log without touching document.body', async () => {
  savedDownloads.blobs.length = 0;
  savedDownloads.anchors.length = 0;
  savedDownloads.revoked.length = 0;
  savedDownloads.bodyAppends = 0;
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['\x1b[31mred\x1b[0m', 'plain']));
  assert.equal(harness.logModel.exportText(), '\x1b[31mred\x1b[0m\nplain');

  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const save = findButtons(tree).find(button => flattenText(button) === 'Save');
  assert.ok(save, 'the Save button must be present');
  assert.equal(save.props.disabled, false);
  assert.equal(save.props.onClick(), true);

  assert.equal(savedDownloads.blobs.length, 1);
  assert.equal(String(savedDownloads.blobs[0].parts[0]), '\x1b[31mred\x1b[0m\nplain');
  assert.equal(savedDownloads.blobs[0].type, 'text/plain;charset=utf-8');
  assert.equal(savedDownloads.anchors.length, 1);
  assert.equal(savedDownloads.anchors[0].download, 'serial-log.txt');
  assert.equal(savedDownloads.anchors[0].clicked, true);
  assert.equal(savedDownloads.bodyAppends, 0, 'download must not append anything to document.body');
  assert.equal(savedDownloads.revoked[0], 'blob:serial-log-test');
  unsubscribe();
});

test('SerialLogSettingsStore loads defaults, validates stored values, and reports invalid fields', () => {
  const entry = loadEntry();
  const plugin = entry.factory(() => fakeReact);
  const Store = plugin.SerialLogSettingsStore;
  assert.equal(Store.KEY, 'dsh.serial-log.settings.v1');

  const emptyStorage = createMemoryStorage();
  const empty = new Store(emptyStorage);
  let settings = empty.load();
  assert.equal(settings.defaultBaudRate, 115200);
  assert.equal(settings.maxLines, 100000);
  assert.equal(settings.maxBytes, 33554432);
  assert.equal(settings.autoReconnect, true);
  assert.equal(settings.defaultRawMode, false);
  assert.equal(settings.autoScroll, true);
  assert.equal(settings.lastPortStableId, null);
  assert.equal(settings.lastBaudRate, null);
  assert.equal(settings.errors.length, 0);
  assert.deepEqual(JSON.stringify(empty.getErrors()), '[]');

  const validStorage = createMemoryStorage({
    [Store.KEY]: JSON.stringify({
      defaultBaudRate: 921600,
      maxLines: 200000,
      maxBytes: 1048576,
      autoReconnect: false,
      defaultRawMode: true,
      autoScroll: false,
      lastPortStableId: 'bridge-1',
      lastBaudRate: 921600,
    }),
  });
  const valid = new Store(validStorage);
  settings = valid.load();
  assert.equal(settings.defaultBaudRate, 921600);
  assert.equal(settings.maxLines, 200000);
  assert.equal(settings.maxBytes, 1048576);
  assert.equal(settings.autoReconnect, false);
  assert.equal(settings.defaultRawMode, true);
  assert.equal(settings.autoScroll, false);
  assert.equal(settings.lastPortStableId, 'bridge-1');
  assert.equal(settings.lastBaudRate, 921600);

  const invalidStorage = createMemoryStorage({
    [Store.KEY]: JSON.stringify({
      defaultBaudRate: -1,
      maxLines: 999,
      maxBytes: 100,
      autoReconnect: 'yes',
      defaultRawMode: 0,
      lastPortStableId: 42,
      lastBaudRate: 0,
    }),
  });
  const invalid = new Store(invalidStorage);
  settings = invalid.load();
  assert.equal(settings.defaultBaudRate, 115200);
  assert.equal(settings.maxLines, 100000);
  assert.equal(settings.maxBytes, 33554432);
  assert.equal(settings.autoReconnect, true);
  assert.equal(settings.defaultRawMode, false);
  assert.equal(settings.lastPortStableId, null);
  assert.equal(settings.lastBaudRate, null);
  assert.equal(settings.errors.length, 7);
  const errors = invalid.getErrors();
  assert.equal(errors.length, 7);
  assert.deepEqual(
    JSON.stringify(errors.map(error => error.field).sort()),
    JSON.stringify(['autoReconnect', 'defaultBaudRate', 'defaultRawMode', 'lastBaudRate', 'lastPortStableId', 'maxBytes', 'maxLines']),
  );
});

test('SerialLogSettingsStore saves merged settings and reports storage failures', () => {
  const entry = loadEntry();
  const plugin = entry.factory(() => fakeReact);
  const Store = plugin.SerialLogSettingsStore;
  const storage = createMemoryStorage();
  const store = new Store(storage);
  store.load();

  let result = store.save({ defaultBaudRate: 57600, maxLines: 150000, lastPortStableId: 'bridge-1', lastBaudRate: 57600 });
  assert.equal(result.ok, true);
  assert.equal(result.value.defaultBaudRate, 57600);
  assert.equal(result.value.maxLines, 150000);
  assert.equal(result.value.maxBytes, 33554432);
  assert.equal(store.get().lastPortStableId, 'bridge-1');
  const persisted = JSON.parse(storage.values.get(Store.KEY));
  assert.equal(persisted.defaultBaudRate, 57600);
  assert.equal(persisted.maxLines, 150000);
  assert.equal(persisted.maxBytes, 33554432);
  assert.equal(persisted.lastBaudRate, 57600);
  assert.equal(persisted.lastPortStableId, 'bridge-1');

  const writesBefore = storage.calls.filter(call => call.type === 'set').length;
  result = store.save({ maxLines: 999 });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'serialLog/settings-invalid');
  assert.equal(storage.calls.filter(call => call.type === 'set').length, writesBefore);
  assert.equal(store.get().maxLines, 150000, 'invalid saves must not change current settings');

  const throwing = new Store({
    getItem() { return null; },
    setItem() { throw new Error('quota exceeded'); },
  });
  throwing.load();
  result = throwing.save({ defaultBaudRate: 57600 });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'serialLog/settings-write-failed');
  assert.match(result.error.message, /quota exceeded/);
});

test('SerialLogModel applies settings defaults and sends maxLines/maxBytes on session/open', async () => {
  const storage = createMemoryStorage({
    'dsh.serial-log.settings.v1': JSON.stringify({
      defaultBaudRate: 57600,
      maxLines: 123456,
      maxBytes: 1048576,
      autoReconnect: false,
      defaultRawMode: true,
    }),
  });
  const harness = boot({ ports: [BRIDGE], storage });
  assert.equal(harness.logModel.getSnapshot().rawMode, true);
  assert.equal(harness.logModel.getSnapshot().parsedMode, false);
  assert.equal(harness.logModel.getSnapshot().baudRate, 57600);

  const unsubscribe = await selectPort(harness, 'bridge-1');
  assert.equal(harness.logModel.getSnapshot().baudRate, 57600);
  await harness.logModel.connect();
  const openCall = harness.calls.find(call => call.endpoint === 'serialLog/session/open');
  assert.equal(openCall.payload.baudRate, 57600);
  assert.equal(openCall.payload.maxLines, 123456);
  assert.equal(openCall.payload.maxBytes, 1048576);
  assert.equal(openCall.payload.autoReconnect, false);
  unsubscribe();
});

test('SerialLogModel applies autoReconnect false to native sessions', async () => {
  const storage = createMemoryStorage({
    'dsh.serial-log.settings.v1': JSON.stringify({ autoReconnect: false }),
  });
  const harness = boot({ ports: [NATIVE], storage });
  const unsubscribe = await selectPort(harness, 'native-1');
  await harness.logModel.connect();
  const openCall = harness.calls.find(call => call.endpoint === 'serialLog/session/open');
  assert.equal(openCall.payload.autoReconnect, false);
  unsubscribe();
});

test('raw mode and auto-scroll preferences persist through a new settings store load', () => {
  const storage = createMemoryStorage();
  const first = boot({ ports: [BRIDGE], storage });
  first.logModel.setRawMode(true);
  first.logModel.setAutoScroll(false);
  const persisted = JSON.parse(storage.values.get('dsh.serial-log.settings.v1'));
  assert.equal(persisted.defaultRawMode, true);
  assert.equal(persisted.autoScroll, false);

  const second = boot({ ports: [BRIDGE], storage });
  assert.equal(second.logModel.getSnapshot().rawMode, true);
  assert.equal(second.logModel.getSnapshot().autoScroll, false);
});

test('SerialLogModel restores the last successful port and baud when it still exists', async () => {
  const storage = createMemoryStorage({
    'dsh.serial-log.settings.v1': JSON.stringify({
      lastPortStableId: 'bridge-1',
      lastBaudRate: 921600,
    }),
  });
  const harness = boot({ ports: [NATIVE, BRIDGE], storage });
  await harness.model.refresh();
  const unsubscribe = harness.logModel.subscribe(() => {});
  await tick();
  assert.equal(harness.model.getSnapshot().selectedStableId, 'bridge-1');
  const snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.selectedPort.stableId, 'bridge-1');
  assert.equal(snapshot.baudRate, 921600);

  await harness.logModel.connect();
  assert.equal(harness.logModel.getSnapshot().session.id, 'session-1');
  const persisted = JSON.parse(storage.values.get('dsh.serial-log.settings.v1'));
  assert.equal(persisted.lastPortStableId, 'bridge-1');
  assert.equal(persisted.lastBaudRate, 921600);
  unsubscribe();
});

test('SerialLogModel falls back to no selection when the stored port no longer exists', async () => {
  const storage = createMemoryStorage({
    'dsh.serial-log.settings.v1': JSON.stringify({
      lastPortStableId: 'missing-port',
      lastBaudRate: 921600,
    }),
  });
  const harness = boot({ ports: [BRIDGE], storage });
  await harness.model.refresh();
  const unsubscribe = harness.logModel.subscribe(() => {});
  await tick();
  assert.equal(harness.model.getSnapshot().selectedStableId, null);
  assert.equal(harness.logModel.getSnapshot().selectedPort, null);
  unsubscribe();
});

test('the settings panel saves values and reports save failures visibly', async () => {
  const storage = createMemoryStorage({
    'dsh.serial-log.settings.v1': JSON.stringify({ defaultBaudRate: 115200 }),
  });
  const harness = boot({ ports: [BRIDGE], storage });
  let tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const settings = findAll(tree, node => node.props?.className === 'dsl-settings');
  assert.equal(settings.length, 1);
  assert.match(flattenText(settings[0]), /Default baud rate/);
  assert.match(flattenText(settings[0]), /Max log lines/);
  assert.match(flattenText(settings[0]), /Max log bytes/);
  assert.match(flattenText(settings[0]), /Auto-reconnect/);
  assert.match(flattenText(settings[0]), /Default raw mode/);

  const baudInput = findAll(settings[0], node => node.props?.name === 'defaultBaudRate')[0];
  const linesInput = findAll(settings[0], node => node.props?.name === 'maxLines')[0];
  baudInput.props.onChange({ target: { value: '57600' } });
  linesInput.props.onChange({ target: { value: '200000' } });
  const save = findButtons(settings[0]).find(button => flattenText(button) === 'Save settings');
  save.props.onClick();
  assert.equal(harness.logModel.getSnapshot().settings.defaultBaudRate, 57600);
  assert.equal(harness.logModel.getSnapshot().settings.maxLines, 200000);
  const persisted = JSON.parse(storage.values.get('dsh.serial-log.settings.v1'));
  assert.equal(persisted.defaultBaudRate, 57600);
  assert.equal(persisted.maxLines, 200000);

  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.match(flattenText(tree), /Settings saved\./);

  const failing = boot({
    ports: [BRIDGE],
    storage: { getItem() { return null; }, setItem() { throw new Error('quota exceeded'); } },
  });
  tree = failing.component({ t: failing.t, model: failing.model, logModel: failing.logModel });
  const failingSettings = findAll(tree, node => node.props?.className === 'dsl-settings')[0];
  const failingInput = findAll(failingSettings, node => node.props?.name === 'maxLines')[0];
  failingInput.props.onChange({ target: { value: '200000' } });
  const failingSave = findButtons(failingSettings).find(button => flattenText(button) === 'Save settings');
  failingSave.props.onClick();
  tree = failing.component({ t: failing.t, model: failing.model, logModel: failing.logModel });
  assert.match(flattenText(tree), /Could not save settings\./);
});

test('SerialLogSettingsStore rejects invalid fields and falls back individually', () => {
  const entry = loadEntry();
  const plugin = entry.factory(() => fakeReact);
  const Store = plugin.SerialLogSettingsStore;
  const validStorage = createMemoryStorage({
    [Store.KEY]: JSON.stringify({
      defaultBaudRate: 9600,
      maxLines: 1000,
      maxBytes: 268435456,
      autoReconnect: false,
      defaultRawMode: true,
    }),
  });
  const valid = new Store(validStorage);
  let settings = valid.load();
  assert.equal(settings.defaultBaudRate, 9600);
  assert.equal(settings.maxLines, 1000);
  assert.equal(settings.maxBytes, 268435456);
  assert.equal(settings.autoReconnect, false);
  assert.equal(settings.defaultRawMode, true);

  settings = new Store(null).load();
  assert.equal(settings.defaultBaudRate, 115200, 'missing storage falls back to defaults');
  const noStorage = new Store(null).save({ defaultBaudRate: 9600 });
  assert.equal(noStorage.ok, false);
  assert.equal(noStorage.error.code, 'serialLog/settings-storage-unavailable');
});

test('getAiSummary includes session, rates, dropped lines, counts and timestamps', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['I (1) app: hello', 'E (2) net: fail']));
  socket.message({
    type: 'stats',
    bytesPerSecond: 1234.5,
    linesPerSecond: 67.8,
    droppedLines: 4,
  });

  const summary = harness.logModel.getAiSummary();
  assert.match(summary, /Serial Log AI Summary/);
  assert.match(summary, /session: COM5/);
  assert.match(summary, /baudRate: 115200/);
  assert.match(summary, /kind: bridge/);
  assert.match(summary, /visibleLines: 2/);
  assert.match(summary, /storedLines: 2/);
  assert.match(summary, /droppedLines: 4/);
  assert.match(summary, /bytesPerSecond: 1234\.5/);
  assert.match(summary, /linesPerSecond: 67\.8/);
  assert.match(summary, /truncated: false/);
  assert.match(summary, /\[\d{2}:\d{2}:\d{2}\.\d{3}\] I \(1\) app: hello/);
  unsubscribe();
});

test('getAiSummary bounds output to the default 100 lines and caps an explicit limit at 500', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(Array.from({ length: 600 }, (_, index) => `I (${index}) app: line-${index}`)));

  let summary = harness.logModel.getAiSummary();
  let included = summary.split('\n').filter(line => line.startsWith('['));
  assert.equal(included.length, 100);
  assert.match(summary, /truncated: true/);
  assert.match(summary, /windowLimit: 100/);
  assert.match(summary, /includedLines: 100/);
  assert.match(summary, /omittedLines: 500/);

  summary = harness.logModel.getAiSummary({ limit: 9999 });
  included = summary.split('\n').filter(line => line.startsWith('['));
  assert.equal(included.length, 500);
  assert.match(summary, /truncated: true/);
  assert.match(summary, /windowLimit: 500/);
  assert.match(summary, /omittedLines: 100/);
  unsubscribe();
});

test('getAiSummary marks a missing active session clearly', () => {
  const harness = boot({ ports: [BRIDGE] });
  const summary = harness.logModel.getAiSummary();
  assert.match(summary, /session: none/);
  assert.match(summary, /noActiveSession: true/);
  assert.match(summary, /No active session/);
  assert.match(summary, /droppedLines: 0/);
  assert.match(summary, /truncated: false/);
});

test('the Copy AI summary button copies the bounded summary and shows a short status', async () => {
  savedClipboard.length = 0;
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['I (1) app: hello']));

  let tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const button = findButtons(tree).find(item => flattenText(item) === 'Copy AI summary');
  assert.ok(button, 'the log toolbar must expose Copy AI summary');
  button.props.onClick();
  assert.equal(savedClipboard.length, 1);
  assert.match(savedClipboard[0], /Serial Log AI Summary/);
  assert.match(savedClipboard[0], /session: COM5/);
  assert.match(savedClipboard[0], /I \(1\) app: hello/);
  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.match(flattenText(tree), /AI summary copied\./);
  unsubscribe();
});

test('panel shortcuts pause, resume, clear, focus search, and save with browser default prevented', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['one', 'two']));
  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const root = panelRoot(tree);
  assert.ok(root.props.onKeyDown, 'the panel root must handle keyboard shortcuts');

  let event = keyboardEvent('p', { shiftKey: true });
  assert.equal(root.props.onKeyDown(event), true);
  assert.equal(event.prevented, true);
  assert.equal(harness.logModel.getSnapshot().paused, true);

  event = keyboardEvent('p', { shiftKey: true });
  assert.equal(root.props.onKeyDown(event), true);
  assert.equal(harness.logModel.getSnapshot().paused, false);

  event = keyboardEvent('p', { shiftKey: true, target: { tagName: 'INPUT' } });
  assert.equal(root.props.onKeyDown(event), false, 'shortcuts must not fire while typing in an input');
  assert.equal(harness.logModel.getSnapshot().paused, false);

  let focusCalls = 0;
  let selectCalls = 0;
  const searchNode = {
    focus() { focusCalls += 1; },
    select() { selectCalls += 1; },
  };
  const currentTarget = {
    querySelector(selector) {
      assert.equal(selector, '[data-dsl-search="true"]');
      return searchNode;
    },
  };
  event = keyboardEvent('k', { currentTarget });
  assert.equal(root.props.onKeyDown(event), true);
  assert.equal(event.prevented, true);
  assert.equal(focusCalls, 1);
  assert.equal(selectCalls, 1);
  event = keyboardEvent('k', { target: { tagName: 'TEXTAREA' }, currentTarget });
  assert.equal(root.props.onKeyDown(event), false, 'Ctrl/Cmd+K must not fire from a textarea');

  savedDownloads.blobs.length = 0;
  savedDownloads.anchors.length = 0;
  savedDownloads.bodyAppends = 0;
  event = keyboardEvent('s', { target: { tagName: 'INPUT' } });
  assert.equal(root.props.onKeyDown(event), true);
  assert.equal(event.prevented, true);
  assert.equal(savedDownloads.blobs.length, 1);
  assert.equal(String(savedDownloads.blobs[0].parts[0]), 'one\ntwo');

  event = keyboardEvent('l', { shiftKey: true });
  assert.equal(root.props.onKeyDown(event), true);
  assert.equal(harness.logModel.getSnapshot().lineCount, 0);
  assert.equal(harness.logModel.getSnapshot().session.id, 'session-1');
  assert.equal(socket.closed, false, 'clear shortcut must not close the session');

  event = keyboardEvent('p', { shiftKey: true, repeat: true });
  assert.equal(root.props.onKeyDown(event), false, 'held keys must not repeat actions');
  unsubscribe();
});

test('panel shortcuts connect and disconnect with Ctrl/Cmd+Enter', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const unsubscribe = await selectPort(harness, 'bridge-1');
  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const root = panelRoot(tree);

  let event = keyboardEvent('Enter');
  assert.equal(root.props.onKeyDown(event), true);
  assert.equal(event.prevented, true);
  await tick();
  const openCall = harness.calls.find(call => call.endpoint === 'serialLog/session/open');
  assert.ok(openCall, 'Ctrl/Cmd+Enter must open the selected port');

  harness.sockets[harness.sockets.length - 1].open();
  event = keyboardEvent('Enter');
  assert.equal(root.props.onKeyDown(event), true);
  await tick();
  const closeCall = harness.calls.find(call => call.endpoint === 'serialLog/session/close');
  assert.ok(closeCall, 'a second Ctrl/Cmd+Enter must close the active session');
  unsubscribe();
});

test('keyboard help text and accessibility metadata are localized', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['one']));
  let tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  let text = flattenText(tree);
  assert.match(text, /Shortcuts:/);
  assert.match(text, /Ctrl\/Cmd\+K/);
  assert.match(text, /Ctrl\/Cmd\+Shift\+P/);
  assert.match(text, /Ctrl\/Cmd\+Enter/);

  const search = findAll(tree, node => node.props?.['data-dsl-search'] === 'true')[0];
  assert.ok(search, 'the search input must be targetable by Ctrl/Cmd+K');
  assert.equal(search.props['aria-keyshortcuts'], 'Control+K Meta+K');
  const pause = findButtons(tree).find(button => flattenText(button) === 'Pause');
  assert.equal(pause.props['aria-keyshortcuts'], 'Control+Shift+P Meta+Shift+P');
  assert.match(pause.props.title, /Pause/);
  const viewport = findAll(tree, node => node.props?.className === 'dsl-log-viewport')[0];
  assert.equal(viewport.props.role, 'listbox');
  assert.equal(viewport.props['aria-multiselectable'], 'true');
  const logLine = findAll(tree, node => node.props?.role === 'option')[0];
  assert.ok(logLine, 'log rows must expose option semantics for keyboard selection');
  assert.equal(logLine.props['aria-selected'], false);
  assert.equal(logLine.props.tabIndex, 0);

  harness.locales.setActive('zh');
  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  text = flattenText(tree);
  assert.match(text, /快捷键/);
  assert.match(text, /暂停\/继续/);
  assert.match(text, /连接\/断开/);
  unsubscribe();
});

test('flashing and resuming keep the same session, viewport, filters and logs', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['I (1) app: before flash']));
  const sessionId = harness.logModel.getSnapshot().session.id;

  socket.message({
    type: 'state',
    state: 'flashing',
    message: 'AI flashing through COM5',
  });
  let snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'flashing');
  assert.equal(snapshot.session.id, sessionId, 'flashing must not clear the session');
  assert.equal(snapshot.lines.length, 1, 'flashing must not clear existing logs');
  assert.equal(socket.closed, false, 'flashing must not close the WebSocket');
  assert.equal(harness.model.getSnapshot().selectedStableId, 'bridge-1');

  let tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.match(flattenText(tree), /Flashing/);
  assert.match(flattenText(tree), /AI is flashing through this serial session/);
  assert.match(flattenText(tree), new RegExp(`Human observation active.*${sessionId}`));
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-log-viewport').length, 1);
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-filters').length, 1);
  const portRow = findRows(tree).find(row => row.props['data-stable-id'] === 'bridge-1');
  assert.equal(portRow.props['aria-disabled'], true, 'port switching must be locked during flashing');

  socket.message(dataFrame(['I (2) app: during flash']));
  snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'flashing', 'flash data must not end the flashing state');
  assert.equal(snapshot.lines.length, 2, 'flash output must continue in the same log buffer');
  assert.equal(snapshot.session.id, sessionId);
  assert.equal(harness.logModel.getAiSummary().includes('during flash'), true);

  socket.message({ type: 'state', state: 'resuming', message: 'Restoring serial after flash' });
  snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'resuming');
  assert.equal(snapshot.session.id, sessionId);
  assert.equal(snapshot.lines.length, 2);
  assert.equal(socket.closed, false);
  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.match(flattenText(tree), /Resuming/);
  assert.match(flattenText(tree), /Restoring serial after flash/);

  socket.message({ type: 'state', state: 'connected' });
  snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'connected');
  assert.equal(snapshot.session.id, sessionId);
  socket.message(dataFrame(['I (3) app: after flash']));
  assert.equal(harness.logModel.getSnapshot().lines.length, 3);
  unsubscribe();
});

test('flash and agent source lines render markers and appear in the AI summary', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message({
    type: 'data',
    lines: [
      { text: '\x1b[32mesptool writing\x1b[0m', hostTime: 1700000000010, source: 'flash' },
      { text: 'AI prepared the flash plan', hostTime: 1700000000020, source: 'agent' },
      { text: 'human typed command', hostTime: 1700000000025, source: 'human' },
      { text: 'boot: normal serial log', hostTime: 1700000000030 },
    ],
  });

  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const flashMarker = findAll(tree, node => typeof node.props?.className === 'string'
    && node.props.className.includes('dsl-flash-source'));
  const agentMarker = findAll(tree, node => typeof node.props?.className === 'string'
    && node.props.className.includes('dsl-agent-source'));
  const humanMarker = findAll(tree, node => typeof node.props?.className === 'string'
    && node.props.className.includes('dsl-human-source'));
  assert.equal(flashMarker.length, 1);
  assert.equal(flattenText(flashMarker[0]), 'flash');
  assert.equal(agentMarker.length, 1);
  assert.equal(flattenText(agentMarker[0]), 'AI');
  assert.equal(humanMarker.length, 1);
  assert.equal(flattenText(humanMarker[0]), 'Human');
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-log-line dsl-log-line-flash').length, 1);
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-log-line dsl-log-line-agent').length, 1);
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-log-line dsl-log-line-human').length, 1);
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-ansi dsl-ansi-32').length, 1);
  assert.ok(!flattenText(tree).includes('\x1b['), 'flash rendering must not expose ANSI escapes');
  assert.match(flattenText(tree), /esptool writing/);
  assert.match(flattenText(tree), /AI prepared the flash plan/);
  assert.match(flattenText(tree), /human typed command/);

  const summary = harness.logModel.getAiSummary();
  assert.match(summary, /flashLines: 1/);
  assert.match(summary, /agentLines: 1/);
  assert.match(summary, /humanLines: 1/);
  assert.match(summary, /\[flash\] .*esptool writing/);
  assert.match(summary, /\[AI\] AI prepared the flash plan/);
  assert.match(summary, /\[human\] human typed command/);
  unsubscribe();
});

test('session/current attaches an external session on first subscription and does not duplicate its socket', async () => {
  let currentCalls = 0;
  const request = ({ endpoint, payload }) => {
    if (endpoint === 'serialLog/ports/list') return Promise.resolve(ok({ ports: [BRIDGE] }));
    if (endpoint === 'serialLog/session/current') {
      currentCalls += 1;
      return Promise.resolve(ok(currentCalls === 1
        ? { session: null }
        : { session: { id: 'ai-session', path: 'COM5', baudRate: 115200, kind: 'bridge' } }));
    }
    if (endpoint === 'serialLog/session/close') return Promise.resolve(ok({ closed: true }));
    return Promise.resolve(failure('serialLog/unknown-endpoint', `unknown endpoint: ${endpoint}`));
  };
  const harness = boot({ ports: [BRIDGE], request });
  const unsubscribe = harness.logModel.subscribe(() => {});
  await tick();
  assert.equal(currentCalls, 1);
  assert.equal(harness.logModel.getSnapshot().session, null);

  await harness.logModel.pollCurrentSession();
  await tick();
  let snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.status, 'connected');
  assert.equal(snapshot.session.id, 'ai-session');
  assert.equal(snapshot.externalSessionAttached, true);
  assert.equal(harness.sockets.length, 1);
  assert.equal(harness.sockets[0].url, '/serialLog/stream?sessionId=ai-session');

  await harness.logModel.pollCurrentSession();
  assert.equal(harness.sockets.length, 1, 'the same session must not open a second socket');
  assert.equal(harness.logModel.attachSession({ id: 'ai-session', path: 'COM5', baudRate: 115200, kind: 'bridge' }), true);
  assert.equal(harness.sockets.length, 1);

  harness.sockets[0].open();
  harness.sockets[0].message({
    type: 'snapshot',
    session: { id: 'ai-session', path: 'COM5', baudRate: 115200, kind: 'bridge' },
    lines: [{ text: 'AI attached log', hostTime: 1700000000000 }],
  });
  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.match(flattenText(tree), /AI attached log/);
  assert.match(flattenText(tree), /AI\/external session attached/);
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-log-viewport').length, 1);
  unsubscribe();
});

test('manual disconnect does not immediately reattach the same closed AI session', async () => {
  const request = ({ endpoint }) => {
    if (endpoint === 'serialLog/ports/list') return Promise.resolve(ok({ ports: [BRIDGE] }));
    if (endpoint === 'serialLog/session/current') {
      return Promise.resolve(ok({ session: { id: 'old-ai-session', path: 'COM5', baudRate: 115200, kind: 'bridge' } }));
    }
    if (endpoint === 'serialLog/session/close') return Promise.resolve(ok({ closed: true }));
    return Promise.resolve(failure('serialLog/unknown-endpoint', `unknown endpoint: ${endpoint}`));
  };
  const harness = boot({ ports: [BRIDGE], request });
  const unsubscribe = harness.logModel.subscribe(() => {});
  await tick();
  assert.equal(harness.logModel.getSnapshot().session.id, 'old-ai-session');
  await harness.logModel.disconnect();
  await tick();
  assert.equal(harness.logModel.getSnapshot().session, null);
  await harness.logModel.pollCurrentSession();
  await tick();
  assert.equal(harness.logModel.getSnapshot().session, null, 'manual disconnect must not revive the closed session');
  unsubscribe();
});

test('pending approvals from snapshots and frames render a panel-local approval banner', async () => {
  const request = ({ endpoint }) => {
    if (endpoint === 'serialLog/ports/list') return Promise.resolve(ok({ ports: [BRIDGE] }));
    if (endpoint === 'serialLog/session/current') return Promise.resolve(ok({ session: null }));
    if (endpoint === 'serialLog/session/open') return Promise.resolve(ok({
      session: { id: 'session-1', path: 'COM5', baudRate: 115200, kind: 'bridge' },
    }));
    if (endpoint === 'serialLog/session/close') return Promise.resolve(ok({ closed: true }));
    return Promise.resolve(failure('serialLog/unknown-endpoint', `unknown endpoint: ${endpoint}`));
  };
  const harness = boot({ ports: [BRIDGE], request });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message({
    type: 'snapshot',
    session: { id: 'session-1', path: 'COM5', baudRate: 115200, kind: 'bridge' },
    lines: [{ text: 'before approval', hostTime: 1 }],
    pendingApproval: {
      token: 'approval-token-1',
      action: 'flash',
      reason: 'Write firmware to COM5',
      expiresAt: Date.now() + 60000,
    },
  });
  let snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.pendingApproval.token, 'approval-token-1');
  assert.equal(snapshot.lines.length, 1);

  let tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.match(flattenText(tree), /Human approval required/);
  assert.match(flattenText(tree), /Write firmware to COM5/);
  assert.ok(findButtons(tree).some(button => flattenText(button) === 'Approve once'));
  assert.ok(findButtons(tree).some(button => flattenText(button) === 'Reject'));

  socket.message({
    type: 'approval',
    token: 'approval-token-2',
    action: 'flash',
    reason: 'A second approval',
    expiresAt: Date.now() + 60000,
  });
  snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.pendingApproval.token, 'approval-token-2');
  socket.message({ type: 'approval-resolved', token: 'approval-token-2', decision: 'rejected' });
  assert.equal(harness.logModel.getSnapshot().pendingApproval, null);
  unsubscribe();
});

test('resolveApproval calls the approval RPC and clears pending on success', async () => {
  const approvalCalls = [];
  const request = ({ endpoint, payload }) => {
    if (endpoint === 'serialLog/ports/list') return Promise.resolve(ok({ ports: [BRIDGE] }));
    if (endpoint === 'serialLog/session/current') return Promise.resolve(ok({ session: null }));
    if (endpoint === 'serialLog/flash/approval') {
      approvalCalls.push(payload);
      return Promise.resolve(ok({ resolved: true }));
    }
    return Promise.resolve(failure('serialLog/unknown-endpoint', `unknown endpoint: ${endpoint}`));
  };
  const harness = boot({ ports: [BRIDGE], request });
  harness.logModel.setPendingApproval({
    token: 'approval-token',
    action: 'flash',
    reason: 'Flash firmware',
    expiresAt: Date.now() + 60000,
  });
  let tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const approve = findButtons(tree).find(button => flattenText(button) === 'Approve once');
  await approve.props.onClick();
  assert.equal(JSON.stringify(approvalCalls), JSON.stringify([
    { token: 'approval-token', decision: 'allow-once' },
  ]));
  assert.equal(harness.logModel.getSnapshot().pendingApproval, null);

  harness.logModel.setPendingApproval({
    token: 'approval-token-2',
    action: 'flash',
    reason: 'Second flash',
  });
  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const reject = findButtons(tree).find(button => flattenText(button) === 'Reject');
  await reject.props.onClick();
  assert.equal(approvalCalls[1].decision, 'reject');
});

test('approval failures remain pending and show the error in the panel', async () => {
  const request = ({ endpoint }) => {
    if (endpoint === 'serialLog/ports/list') return Promise.resolve(ok({ ports: [BRIDGE] }));
    if (endpoint === 'serialLog/session/current') return Promise.resolve(ok({ session: null }));
    if (endpoint === 'serialLog/flash/approval') return Promise.resolve(failure('flash/approval-unavailable', 'approval is unavailable'));
    return Promise.resolve(failure('serialLog/unknown-endpoint', `unknown endpoint: ${endpoint}`));
  };
  const harness = boot({ ports: [BRIDGE], request });
  harness.logModel.setPendingApproval({
    token: 'approval-fail',
    action: 'flash',
    reason: 'Will fail',
  });
  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const approve = findButtons(tree).find(button => flattenText(button) === 'Approve once');
  await approve.props.onClick();
  const snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.pendingApproval.token, 'approval-fail');
  assert.match(snapshot.approvalError, /approval is unavailable/);
  const updated = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.match(flattenText(updated), /Approval failed: approval is unavailable/);
});

test('ESP-IDF parsing is table-driven and preserves unparsed lines verbatim', () => {
  const harness = boot({ ports: [BRIDGE] });
  const parseLine = harness.plugin.parseEspLogLine;
  const parseAll = harness.plugin.parseEspLog;

  const parsedCases = [
    ['I (12345) wifi: connected', 'I', 12345, 'wifi', 'connected'],
    ['W (42) http: slow', 'W', 42, 'http', 'slow'],
    ['E (7) net: timeout', 'E', 7, 'net', 'timeout'],
    ['D (8) app: debug', 'D', 8, 'app', 'debug'],
    ['V (9) app: verbose', 'V', 9, 'app', 'verbose'],
    ['[00:00:01] W (7) app: prefixed', 'W', 7, 'app', 'prefixed'],
    ['\x1b[32mE (999) http: failed\x1b[0m', 'E', 999, 'http', 'failed\x1b[0m'],
    ['  I ( 31 )  tag with spaces : hello: world', 'I', 31, 'tag with spaces', 'hello: world'],
  ];
  for (const [text, level, deviceTime, tag, message] of parsedCases) {
    const parsed = parseLine(text);
    assert.equal(parsed.parsed, true, `${text} must parse`);
    assert.equal(parsed.level, level);
    assert.equal(parsed.deviceTime, deviceTime);
    assert.equal(parsed.tag, tag);
    assert.equal(parsed.message, message);
  }

  const unparsedCases = [
    'I (12345) : no tag',
    'I (31) boot: ESP-IDF v5.1 2nd stage bootloader',
    'E (77) panic: abort() was called',
    'ets Jun  8 2016 00:22:57',
    'rst:0x1 (POWERON_RESET),boot:0x13',
    'Guru Meditation Error: Core 0 panic\'ed (LoadProhibited)',
    '0x400d1234: app_main at /project/main.c:12',
    'just an unknown line',
  ];
  for (const text of unparsedCases) {
    const parsed = parseLine(text);
    assert.equal(parsed.parsed, false, `${text} must stay unparsed`);
    assert.equal(parsed.level, null);
    assert.equal(parsed.deviceTime, null);
    assert.equal(parsed.tag, null);
    assert.equal(parsed.message, text, 'unparsed lines must retain the original text');
  }

  const batch = parseAll([
    { text: 'I (1) app: one', hostTime: 1 },
    'bootloader',
  ]);
  assert.equal(batch.length, 2);
  assert.equal(batch[0].parsed, true);
  assert.equal(batch[0].tag, 'app');
  assert.equal(batch[1].parsed, false);
  assert.equal(batch[1].message, 'bootloader');
});

test('level, TAG, include, and exclude filters combine without changing stored lines', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  const texts = [
    'I (1) wifi: connected',
    'E (2) http: request failed',
    'W (3) wifi: weak signal',
    'I (4) boot: booting',
    'Guru Meditation Error: panic',
    'I (5) HTTP: upper tag',
    '\x1b[31mE (6) net: timeout\x1b[0m',
  ];
  socket.message(dataFrame(texts));
  const visibleTexts = () => harness.logModel.getSnapshot().visibleLines.map(line => line.text);

  assert.equal(visibleTexts().length, texts.length);
  assert.equal(harness.logModel.getSnapshot().visibleLines.length, 7);
  assert.equal(harness.logModel.getSnapshot().lines.length, 7, 'filters must not mutate stored lines');

  harness.logModel.setLevels(['E']);
  assert.equal(JSON.stringify(visibleTexts()), JSON.stringify([texts[1], texts[6]]));
  assert.equal(harness.logModel.exportText(), texts.join('\n'), 'filters must not affect saved/exported text');

  harness.logModel.setLevels(['error']);
  assert.equal(visibleTexts().length, 2, 'level names and letters are both accepted');
  harness.logModel.setLevels([]);
  assert.equal(visibleTexts().length, 7, 'empty level selection means no level filter');

  harness.logModel.setTagFilter('wifi');
  assert.equal(JSON.stringify(visibleTexts()), JSON.stringify([texts[0], texts[2]]));
  harness.logModel.setTagFilter('wi');
  assert.equal(visibleTexts().length, 2, 'prefix matching compares the TAG beginning');
  harness.logModel.setTagMode('exact');
  assert.equal(visibleTexts().length, 0, 'exact matching must not accept a partial TAG');
  harness.logModel.setTagFilter('HTTP');
  assert.equal(visibleTexts().length, 2, 'exact TAG matching is case-insensitive and matches both http tags');

  harness.logModel.clearFilters();
  harness.logModel.setIncludeFilter('WIFI');
  assert.equal(visibleTexts().length, 2, 'include keywords are case-insensitive');
  harness.logModel.setExcludeFilter('weak');
  assert.equal(visibleTexts().length, 1, 'include and exclude must combine');
  assert.equal(visibleTexts()[0], texts[0]);
  harness.logModel.setIncludeFilter('wifi,connected');
  assert.equal(visibleTexts().length, 1, 'comma-separated includes require all terms');
  harness.logModel.setExcludeFilter('connected');
  assert.equal(visibleTexts().length, 0);

  harness.logModel.clearFilters();
  assert.equal(visibleTexts().length, 7);
  assert.equal(harness.logModel.getSnapshot().lines.length, 7);
  unsubscribe();
});

test('search is case-insensitive, highlights ANSI text, and does not leak escapes', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame([
    'I (1) wifi: Error in HTTP',
    'E (2) net: \x1b[31mtimeout\x1b[0m',
  ]));

  harness.logModel.setSearch('error');
  assert.equal(harness.logModel.getSnapshot().visibleLines.length, 2, 'search highlights rather than dropping context');
  harness.logModel.setSearch('T');
  harness.logModel.clearSearch();
  harness.logModel.setSearch('timeout');

  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const marks = findAll(tree, node => node.props?.className === 'dsl-search-hit');
  assert.equal(marks.length, 1);
  assert.equal(flattenText(marks[0]), 'timeout');
  assert.ok(!flattenText(tree).includes('\x1b['), 'search rendering must not expose ANSI escapes');
  const ansi = findAll(tree, node => node.props?.className === 'dsl-ansi dsl-ansi-31');
  assert.equal(ansi.length, 1);
  assert.match(flattenText(ansi[0]), /timeout/);

  harness.logModel.setSearch('e');
  const many = findAll(
    harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel }),
    node => node.props?.className === 'dsl-search-hit',
  );
  assert.ok(many.length > 1, 'all case-insensitive matches should be highlighted');

  harness.logModel.clearSearch();
  assert.equal(harness.logModel.getSnapshot().search, '');
  const cleared = findAll(
    harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel }),
    node => node.props?.className === 'dsl-search-hit',
  );
  assert.equal(cleared.length, 0);
  unsubscribe();
});

test('selected lines copy in order, while no selection copies the currently visible lines', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['I (1) app: one', 'E (2) app: two', 'W (3) app: three']));

  let snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.selectedCount, 0);
  assert.equal(harness.logModel.copyText(), 'I (1) app: one\nE (2) app: two\nW (3) app: three');

  harness.logModel.toggleLine(snapshot.visibleLines[0]);
  snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.selectedCount, 1);
  assert.equal(harness.logModel.selectedText(), 'I (1) app: one');
  assert.equal(harness.logModel.copyText(), 'I (1) app: one');

  harness.logModel.selectLine(snapshot.visibleLines[2]);
  snapshot = harness.logModel.getSnapshot();
  assert.equal(snapshot.selectedCount, 2);
  assert.equal(harness.logModel.copyText(), 'I (1) app: one\nW (3) app: three');

  harness.logModel.selectLine(snapshot.visibleLines[0]);
  assert.equal(harness.logModel.getSnapshot().selectedCount, 2, 'selectLine must not toggle an existing selection');
  harness.logModel.toggleLine(snapshot.visibleLines[0]);
  assert.equal(harness.logModel.getSnapshot().selectedCount, 1);

  harness.logModel.setLevels(['E']);
  assert.equal(harness.logModel.copyText(), 'W (3) app: three', 'selected lines win even when hidden by a filter');
  harness.logModel.clearSelection();
  assert.equal(harness.logModel.copyText(), 'E (2) app: two', 'without a selection, only visible filtered lines are copied');
  harness.logModel.clearFilters();
  unsubscribe();
});

test('clicking a log line toggles selection and the Copy button writes selected text', async () => {
  savedClipboard.length = 0;
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['I (1) app: one', 'E (2) app: two']));

  let tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const lines = findAll(tree, node => typeof node.props?.className === 'string' && node.props.className.startsWith('dsl-log-line'));
  assert.equal(lines.length, 2);
  assert.equal(lines[0].props['aria-selected'], false);
  lines[0].props.onClick();
  assert.equal(harness.logModel.getSnapshot().selectedCount, 1);

  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const selected = findAll(tree, node => node.props?.className === 'dsl-log-line dsl-log-line-selected');
  assert.equal(selected.length, 1);
  assert.match(flattenText(tree), /Selected: 1/);
  const copy = findButtons(tree).find(button => flattenText(button) === 'Copy');
  assert.ok(copy, 'the copy action must be available');
  assert.equal(copy.props.disabled, false);
  copy.props.onClick();
  assert.equal(savedClipboard.length, 1);
  assert.equal(savedClipboard[0], 'I (1) app: one');
  unsubscribe();
});

test('parsed mode shows level, device time, TAG and message; raw mode shows the original line', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame([
    'E (123) net: boom',
    'Guru Meditation Error: Core 0 panic',
  ]));

  let tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const level = findAll(tree, node => node.props?.className === 'dsl-level dsl-level-E');
  assert.equal(level.length, 1);
  assert.equal(flattenText(level[0]), 'E');
  assert.match(flattenText(tree), /\(123\)/);
  assert.match(flattenText(tree), /net:/);
  assert.match(flattenText(tree), /boom/);
  assert.match(flattenText(tree), /Guru Meditation Error: Core 0 panic/, 'unparsed lines stay verbatim in parsed mode');

  const rawButton = findButtons(tree).find(button => flattenText(button) === 'Raw');
  assert.ok(rawButton);
  rawButton.props.onClick();
  assert.equal(harness.logModel.getSnapshot().rawMode, true);
  assert.equal(harness.logModel.getSnapshot().parsedMode, false);
  tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  assert.equal(findAll(tree, node => node.props?.className === 'dsl-level dsl-level-E').length, 0);
  assert.match(flattenText(tree), /E \(123\) net: boom/);

  const parsedButton = findButtons(tree).find(button => flattenText(button) === 'Parsed');
  parsedButton.props.onClick();
  assert.equal(harness.logModel.getSnapshot().parsedMode, true);
  unsubscribe();
});

test('the filter bar exposes level checkboxes, TAG mode, include/exclude and search controls', async () => {
  const harness = boot({ ports: [BRIDGE] });
  const { socket, unsubscribe } = await connectBridge(harness);
  socket.message(dataFrame(['I (1) wifi: connected']));

  const tree = harness.component({ t: harness.t, model: harness.model, logModel: harness.logModel });
  const filters = findAll(tree, node => node.props?.className === 'dsl-filters');
  assert.equal(filters.length, 1);
  assert.match(flattenText(filters[0]), /Levels/);
  assert.match(flattenText(filters[0]), /Info/);
  assert.match(flattenText(filters[0]), /Warn/);
  assert.match(flattenText(filters[0]), /Error/);
  assert.match(flattenText(filters[0]), /Debug/);
  assert.match(flattenText(filters[0]), /Verbose/);
  assert.match(flattenText(filters[0]), /TAG filter/);

  const checkboxes = findAll(filters[0], node => node.type === 'input' && node.props?.type === 'checkbox');
  assert.equal(checkboxes.length, 5);
  assert.equal(checkboxes.every(box => box.props.checked), true);

  const tagInput = findAll(filters[0], node => node.type === 'input' && node.props?.placeholder === 'e.g. wifi or HTTP')[0];
  assert.ok(tagInput);
  tagInput.props.onChange({ target: { value: 'wifi' } });
  assert.equal(harness.logModel.getSnapshot().tagFilter, 'wifi');

  const searchInput = findAll(filters[0], node => node.type === 'input' && node.props?.placeholder === 'Search visible log lines')[0];
  assert.ok(searchInput);
  searchInput.props.onChange({ target: { value: 'conn' } });
  assert.equal(harness.logModel.getSnapshot().search, 'conn');
  const clear = findButtons(filters[0]).find(button => flattenText(button) === 'Clear search');
  clear.props.onClick();
  assert.equal(harness.logModel.getSnapshot().search, '');
  unsubscribe();
});
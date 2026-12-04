import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clientPath = path.join(root, 'client.js');
const clientSource = readFileSync(clientPath, 'utf8');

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

function loadEntry() {
  let captured;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(entry) {
          captured = entry;
        },
      },
    },
    AbortController,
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

function createHarness(request) {
  const locales = createLocaleService();
  const calls = [];
  const slotRegistrations = [];
  const rightTabs = [];
  const openedTabs = [];
  const effects = [];
  let insideInject = 0;

  const connection = {
    rpc: {
      call(channel, endpoint, payload, signal) {
        calls.push({ channel, endpoint, payload, signal });
        return request({ channel, endpoint, payload, signal });
      },
    },
    openWebSocket(path) {
      calls.push({ channel: 'websocket', endpoint: path });
      return {
        addEventListener() {},
        removeEventListener() {},
        send() {},
        close() {},
      };
    },
  };

  const slots = {
    register(options, component) {
      if (insideInject !== 1) throw new Error('slots.register must be called from inside slots.inject');
      const record = { options, component, disposed: false };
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

  return { ctx, locales, calls, slotRegistrations, rightTabs, openedTabs, effects };
}

function boot(request) {
  const entry = loadEntry();
  const plugin = entry.factory((id) => {
    assert.equal(id, 'react');
    return fakeReact;
  });
  const harness = createHarness(request);
  plugin.apply(harness.ctx);
  const main = harness.slotRegistrations.find(({ options }) => options.name === 'main');
  assert.ok(main, 'apply must register the main panel');
  const injected = main.options.inject();
  const model = injected.model;
  const logModel = injected.logModel;
  assert.ok(model, 'the main panel inject face must expose the port model');
  assert.ok(logModel, 'the main panel inject face must expose the log model');
  return {
    entry,
    plugin,
    model,
    logModel,
    component: main.component,
    t: harness.locales.service.bind('serialLog'),
    ...harness,
  };
}

function ok(ports) {
  return { ok: true, value: { ports } };
}

function failure(code, message) {
  return { ok: false, error: { code, message, details: {} } };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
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

function findRows(tree) {
  return findAll(tree, node => node.type === 'tr' && node.props && node.props['data-stable-id']);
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
  serialNumber: '',
  pnpId: 'USB\\VID_10C4&PID_EA60\\BRIDGE1',
  vendorId: '10C4',
  productId: 'EA60',
  kind: 'bridge',
  chip: 'CP210x',
  stableId: 'bridge-1',
};

const UNKNOWN = {
  path: 'COM7',
  name: 'USB Serial Device',
  manufacturer: '',
  serialNumber: '',
  pnpId: 'USB\\VID_1234&PID_5678\\UNKNOWN1',
  vendorId: '1234',
  productId: '5678',
  kind: 'unknown',
  chip: '',
  stableId: 'unknown-1',
};

test('PortListModel refresh calls the shared /api serialLog/ports/list RPC and publishes a ready snapshot', async () => {
  const { model, calls } = boot(() => Promise.resolve(ok([NATIVE, BRIDGE, UNKNOWN])));

  assert.equal(model.getSnapshot().status, 'idle');
  assert.equal(model.getSnapshot().ports.length, 0);
  assert.equal(model.getSnapshot().error, null);
  assert.equal(model.getSnapshot().selectedStableId, null);
  assert.equal(model.getSnapshot().lastUpdated, null);
  assert.equal(calls.length, 0, 'constructing the panel must not enumerate ports');

  const pending = model.refresh();
  assert.equal(model.getSnapshot().status, 'loading');
  await pending;

  const snapshot = model.getSnapshot();
  assert.equal(snapshot.status, 'ready');
  assert.equal(snapshot.ports.length, 3);
  assert.equal(snapshot.ports[0].path, 'COM3');
  assert.equal(snapshot.ports[1].kind, 'bridge');
  assert.equal(snapshot.ports[2].kind, 'unknown');
  assert.equal(snapshot.error, null);
  assert.equal(snapshot.selectedStableId, null);
  assert.equal(typeof snapshot.lastUpdated, 'number');
  assert.equal(model.getSnapshot(), snapshot, 'getSnapshot must be stable until a state change');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].channel, '/api');
  assert.equal(calls[0].endpoint, 'serialLog/ports/list');
  assert.equal(JSON.stringify(calls[0].payload), '{}');
  assert.equal(typeof calls[0].signal.aborted, 'boolean');
});

test('PortListModel exposes Host failures, transport failures, and a working retry', async () => {
  let mode = 'result';
  const { model, calls } = boot(() => {
    if (mode === 'result') return Promise.resolve(failure('port/list-failed', 'Host is unavailable'));
    if (mode === 'throw') throw new Error('socket closed');
    return Promise.resolve(ok([BRIDGE]));
  });

  await model.refresh();
  let snapshot = model.getSnapshot();
  assert.equal(snapshot.status, 'error');
  assert.equal(snapshot.error.code, 'port/list-failed');
  assert.equal(snapshot.error.message, 'Host is unavailable');
  assert.equal(snapshot.ports.length, 0);

  mode = 'throw';
  await model.refresh();
  snapshot = model.getSnapshot();
  assert.equal(snapshot.status, 'error');
  assert.equal(snapshot.error.code, 'connection/rpc-failed');
  assert.equal(snapshot.error.message, 'socket closed');

  mode = 'success';
  await model.refresh();
  snapshot = model.getSnapshot();
  assert.equal(snapshot.status, 'ready');
  assert.equal(snapshot.error, null);
  assert.equal(snapshot.ports.length, 1);
  assert.equal(snapshot.ports[0].stableId, 'bridge-1');
  assert.equal(calls.length, 3);
});

test('PortListModel coalesces concurrent refreshes into one RPC', async () => {
  const gate = deferred();
  const { model, calls } = boot(() => gate.promise);

  const first = model.refresh();
  const second = model.refresh();
  assert.equal(first, second, 'duplicate refreshes must share the in-flight promise');
  assert.equal(calls.length, 1, 'only one RPC may be in flight');
  assert.equal(model.getSnapshot().status, 'loading');

  gate.resolve(ok([NATIVE]));
  await first;
  assert.equal(model.getSnapshot().status, 'ready');
  assert.equal(calls.length, 1);

  const third = model.refresh();
  assert.equal(calls.length, 2, 'a refresh after completion starts a new RPC');
  await third;
});

test('PortListModel selects known ports by stable id, survives COM changes, and clears vanished selections', async () => {
  let ports = [NATIVE, BRIDGE, UNKNOWN];
  const { model, calls } = boot(() => Promise.resolve(ok(ports)));
  await model.refresh();

  const before = model.getSnapshot();
  model.select('unknown-1');
  let snapshot = model.getSnapshot();
  assert.notEqual(snapshot, before);
  assert.equal(snapshot.selectedStableId, 'unknown-1');
  assert.equal(calls.length, 1, 'selection must not call the connection RPC');

  const selected = model.getSnapshot();
  model.select('unknown-1');
  assert.equal(model.getSnapshot(), selected, 'selecting the same port must not publish');

  model.select('missing-port');
  assert.equal(model.getSnapshot().selectedStableId, 'unknown-1');

  ports = [{ ...NATIVE, path: 'COM9' }, BRIDGE, UNKNOWN];
  await model.refresh();
  assert.equal(model.getSnapshot().selectedStableId, 'unknown-1', 'stable id selection must survive a COM change');

  ports = [BRIDGE];
  await model.refresh();
  assert.equal(model.getSnapshot().selectedStableId, null, 'a vanished port must lose its selection');

  model.select(null);
  assert.equal(model.getSnapshot().selectedStableId, null);
});

test('PortListModel loads on first subscribe and stops notifying after unsubscribe', async () => {
  const gate = deferred();
  const { model, calls } = boot(() => gate.promise);
  const seen = [];

  const unsubscribe = model.subscribe(() => {
    seen.push(model.getSnapshot().status);
  });
  assert.equal(calls.length, 1, 'the first subscriber starts the initial load');
  assert.equal(model.getSnapshot().status, 'loading');
  assert.deepEqual(seen, ['loading']);

  gate.resolve(ok([NATIVE]));
  await tick();
  assert.equal(model.getSnapshot().status, 'ready');
  assert.deepEqual(seen, ['loading', 'ready']);

  unsubscribe();
  await model.refresh();
  assert.deepEqual(seen, ['loading', 'ready'], 'unsubscribed listeners must not be called');
});

test('PortListModel dispose aborts the request and suppresses late publication', async () => {
  const gate = deferred();
  const { model, calls } = boot(() => gate.promise);
  const seen = [];
  const unsubscribe = model.subscribe(() => {
    seen.push(model.getSnapshot().status);
  });

  assert.equal(calls.length, 1);
  assert.equal(model.getSnapshot().status, 'loading');
  model.dispose();
  assert.equal(calls[0].signal.aborted, true);

  gate.resolve(ok([NATIVE]));
  await tick();
  assert.equal(model.getSnapshot().status, 'loading', 'a disposed model must not publish the late result');
  assert.equal(model.getSnapshot().ports.length, 0);
  assert.deepEqual(seen, ['loading']);

  const callsBefore = calls.length;
  await model.refresh();
  assert.equal(calls.length, callsBefore, 'a disposed model must not start new work');
  assert.doesNotThrow(() => unsubscribe());
  model.select('native-1');
  assert.equal(model.getSnapshot().selectedStableId, null);
});

test('panel renders the port table, localized kind badges, VID/PID, and lets an unknown port be selected', async () => {
  const { model, component, t, calls, locales } = boot(() => Promise.resolve(ok([NATIVE, BRIDGE, UNKNOWN])));
  await model.refresh();

  const tree = component({ t, model });
  const text = flattenText(tree);
  assert.match(text, /Available ports/);
  assert.match(text, /COM3/);
  assert.match(text, /COM5/);
  assert.match(text, /COM7/);
  assert.match(text, /ESP32-S3 USB Serial\/JTAG/);
  assert.match(text, /CP210x/);
  assert.match(text, /VID 303A · PID 1001/);
  assert.match(text, /SN-NATIVE-1/);
  assert.match(text, /USB\\VID_10C4&PID_EA60\\BRIDGE1/);
  assert.match(text, /Native USB/);
  assert.match(text, /UART bridge/);
  assert.match(text, /Unknown serial/);

  const table = findAll(tree, node => node.type === 'table');
  assert.equal(table.length, 1);
  assert.equal(findAll(tree, node => node.type === 'th').length, 5);

  const rows = findRows(tree);
  assert.equal(rows.length, 3);
  const unknownRow = rows.find(row => row.props['data-stable-id'] === 'unknown-1');
  assert.ok(unknownRow, 'the unknown device must be listed');
  assert.equal(unknownRow.props['aria-selected'], false);

  const callsBefore = calls.length;
  unknownRow.props.onClick();
  assert.equal(model.getSnapshot().selectedStableId, 'unknown-1');
  assert.equal(calls.length, callsBefore, 'selecting a row must not open or connect the port');

  const refreshed = component({ t, model });
  const selectedRows = findRows(refreshed).filter(row => row.props['aria-selected'] === true);
  assert.equal(selectedRows.length, 1);
  assert.equal(selectedRows[0].props['data-stable-id'], 'unknown-1');
  assert.match(selectedRows[0].props.className, /dsl-row-selected/);
  assert.match(flattenText(refreshed), /Select a port to connect/);

  locales.setActive('zh');
  const chinese = component({ t, model });
  const chineseText = flattenText(chinese);
  assert.match(chineseText, /可用端口/);
  assert.match(chineseText, /原生 USB/);
  assert.match(chineseText, /UART 桥/);
  assert.match(chineseText, /未知串口/);
  assert.match(chineseText, /刷新端口/);
  assert.match(chineseText, /选择端口后可连接/);

  const refreshButton = findButtons(tree).find(button => flattenText(button) === 'Refresh ports');
  assert.ok(refreshButton, 'the toolbar must expose a refresh button');
  assert.equal(refreshButton.props.disabled, false);
  const pending = refreshButton.props.onClick();
  assert.equal(calls.length, callsBefore + 1);
  await pending;
});

test('panel shows loading while a refresh is in flight and disables the refresh button', async () => {
  const gate = deferred();
  const { model, component, t } = boot(() => gate.promise);
  const pending = model.refresh();

  const tree = component({ t, model });
  const text = flattenText(tree);
  assert.match(text, /Refreshing ports…/);
  assert.match(text, /Looking for COM ports on this computer\./);
  assert.equal(findAll(tree, node => node.type === 'table').length, 0);

  const refreshButton = findButtons(tree).find(button => button.props['aria-busy'] === 'true');
  assert.ok(refreshButton, 'the refresh button must expose its busy state');
  assert.equal(refreshButton.props.disabled, true);

  gate.resolve(ok([]));
  await pending;
  const ready = component({ t, model });
  assert.match(flattenText(ready), /No serial port available yet/);
});

test('panel shows the error message, keeps connection guidance, and retries from the error state', async () => {
  const { model, component, t, calls } = boot(() => Promise.resolve(failure('port/list-failed', 'Host is offline')));
  await model.refresh();

  const tree = component({ t, model });
  const text = flattenText(tree);
  assert.match(text, /Port list failed to load/);
  assert.match(text, /Host is offline/);
  assert.match(text, /No serial port available yet/);
  assert.match(text, /Device Manager/);

  const retry = findButtons(tree).find(button => flattenText(button) === 'Retry');
  assert.ok(retry, 'the error state must expose a retry action');
  const callsBefore = calls.length;
  const pending = retry.props.onClick();
  assert.equal(calls.length, callsBefore + 1);
  await pending;
  assert.match(flattenText(component({ t, model })), /Port list failed to load/);
});

test('panel keeps the connection guidance when a refresh succeeds with no ports', async () => {
  const { model, component, t, calls } = boot(() => Promise.resolve(ok([])));
  await model.refresh();

  const tree = component({ t, model });
  const text = flattenText(tree);
  assert.match(text, /No serial port available yet/);
  assert.match(text, /Refresh ports/);
  assert.match(text, /Connect the development board/);
  assert.match(text, /Select that port/);
  assert.equal(findAll(tree, node => node.type === 'table').length, 0);

  const refreshButton = findButtons(tree).find(button => flattenText(button) === 'Refresh ports');
  const pending = refreshButton.props.onClick();
  assert.equal(calls.length, 2);
  await pending;
});
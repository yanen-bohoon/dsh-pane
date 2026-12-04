import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clientPath = path.join(root, 'client.js');
const clientSource = readFileSync(clientPath, 'utf8');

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
];

const PORT_LIST_KEYS = [
  'portsHeading',
  'refreshPorts',
  'refreshing',
  'loadingHint',
  'portsFound',
  'noPorts',
  'loadFailed',
  'retry',
  'errorNoPorts',
  'tablePort',
  'tableDevice',
  'tableKind',
  'tableChip',
  'tableIdentity',
  'kindNative',
  'kindBridge',
  'kindUnknown',
  'notAvailable',
  'vidPid',
  'selectHint',
];

const SERIAL_KEYS = [
  'connectionHeading',
  'baudRate',
  'connect',
  'disconnect',
  'connecting',
  'connected',
  'reconnecting',
  'flashing',
  'resuming',
  'externalSessionAttached',
  'externalSessionHint',
  'approvalHeading',
  'approvalAction',
  'approvalReason',
  'approvalApproveOnce',
  'approvalReject',
  'approvalExpiresIn',
  'approvalExpired',
  'approvalFailed',
  'approvalResolving',
  'flashHint',
  'resumeFlashHint',
  'humanObservationActive',
  'sessionId',
  'flashSource',
  'agentSource',
  'humanSource',
  'reconnectHint',
  'disconnecting',
  'disconnected',
  'connectionIdle',
  'connectionError',
  'connectionFailed',
  'errorPortBusyTitle',
  'errorPortBusyBody',
  'errorPortNotFoundTitle',
  'errorPortNotFoundBody',
  'errorDriverMissingTitle',
  'errorDriverMissingBody',
  'errorUnsupportedTitle',
  'errorUnsupportedBody',
  'errorOpenFailedTitle',
  'errorOpenFailedBody',
  'errorCloseFailedTitle',
  'errorCloseFailedBody',
  'errorStreamTitle',
  'errorStreamBody',
  'errorSessionClosedTitle',
  'errorSessionClosedBody',
  'errorOverflowTitle',
  'errorOverflowBody',
  'errorReconnectTimeoutTitle',
  'errorReconnectTimeoutBody',
  'baudIgnored',
  'logHeading',
  'logEmpty',
  'logWaiting',
  'linesCount',
  'pause',
  'resume',
  'clear',
  'save',
  'autoScroll',
  'settingsHeading',
  'settingsHint',
  'settingsDefaultBaud',
  'settingsMaxLines',
  'settingsMaxBytes',
  'settingsAutoReconnect',
  'settingsDefaultRawMode',
  'settingsSave',
  'settingsSaved',
  'settingsSaveFailed',
  'settingsLoadWarning',
  'settingsBytesHint',
  'settingsLinesHint',
  'settingsValidationHint',
  'filtersHeading',
  'levelFilter',
  'levelInfo',
  'levelWarn',
  'levelError',
  'levelDebug',
  'levelVerbose',
  'tagFilter',
  'tagPlaceholder',
  'tagMode',
  'tagPrefix',
  'tagExact',
  'tagFilterHint',
  'includeFilter',
  'includePlaceholder',
  'excludeFilter',
  'excludePlaceholder',
  'search',
  'searchPlaceholder',
  'clearSearch',
  'rawMode',
  'parsedMode',
  'copy',
  'copyAiSummary',
  'copyAiSummaryCopied',
  'copySucceeded',
  'copyFailed',
  'shortcutsHint',
  'shortcutSearch',
  'shortcutPause',
  'shortcutResume',
  'shortcutClear',
  'shortcutSave',
  'shortcutConnect',
  'shortcutDisconnect',
  'selectedCount',
  'noFilteredLines',
  'paused',
  'pausedPending',
  'statsBytes',
  'statsLines',
  'droppedLines',
  'timeUnavailable',
  'disconnectToSwitch',
];

/** A React-shaped tree node; enough for view assertions without React itself. */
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

/** Load the real client.js in an isolated browser-shaped VM and capture its entry. */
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
    // Browser baseline supplies this; vm contexts do not.
    AbortController,
  };
  vm.runInNewContext(clientSource, sandbox, { filename: clientPath });
  assert.ok(captured, 'client.js must call window.__ModuleLoader__.load');
  return captured;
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

function createHarness(options = {}) {
  const locales = createLocaleService();
  const injections = [];
  const slotRegistrations = [];
  const rightTabs = [];
  const openedTabs = [];
  const effects = [];
  const calls = [];
  let insideInject = 0;

  const request = options.request ?? (() => Promise.resolve({ ok: true, value: { ports: [] } }));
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
      if (insideInject !== 1) {
        throw new Error('slots.register must be called from inside slots.inject');
      }
      const record = { options, component, disposed: false };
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

  return { ctx, locales, injections, slotRegistrations, rightTabs, openedTabs, effects, calls };
}

function boot(options = {}) {
  const entry = loadEntry();
  assert.equal(typeof entry.factory, 'function', 'the captured entry must expose a factory');
  const required = [];
  const plugin = entry.factory((id) => {
    required.push(id);
    if (id !== 'react') throw new Error(`unexpected require: ${id}`);
    return fakeReact;
  });
  const harness = createHarness(options);
  plugin.apply(harness.ctx);
  const main = harness.slotRegistrations.find(({ options: slotOptions }) => slotOptions.name === 'main');
  assert.ok(main, 'apply must register the main panel');
  assert.equal(typeof main.options.inject, 'function', 'the main panel must inject its models');
  const injected = main.options.inject();
  const model = injected.model;
  const logModel = injected.logModel;
  assert.ok(model, 'the main panel inject face must expose the port model');
  assert.ok(logModel, 'the main panel inject face must expose the serial log model');
  return { entry, plugin, required, model, logModel, ...harness };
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

function singleton(records, predicate, label) {
  const matches = records.filter(predicate);
  assert.equal(matches.length, 1, `expected exactly one ${label}, found ${matches.length}`);
  return matches[0];
}

test('client.js loads the @local/dsh-serial-log entry and declares the required inject surface', () => {
  const entry = loadEntry();
  assert.equal(entry.id, '@local/dsh-serial-log');

  const plugin = entry.factory((id) => {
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
  assert.equal(typeof plugin.SerialLogSettingsStore, 'function');
  assert.equal(typeof plugin.parseEspLog, 'function');
  assert.equal(typeof plugin.parseEspLogLine, 'function');
  // The plugin object comes from another VM realm, so compare its array by value.
  assert.equal(plugin.inject.length, 5);
  assert.equal(plugin.inject[0], 'slots');
  assert.equal(plugin.inject[1], 'locale');
  assert.equal(plugin.inject[2], 'connection');
  assert.equal(plugin.inject[3], 'sidebarRight');
  assert.equal(plugin.inject[4], 'sidebarRightTabs');
  assert.equal(typeof plugin.apply, 'function');
});

test('apply registers complete English and Chinese runtime dictionaries for serialLog', () => {
  const { locales } = boot();
  assert.equal(locales.registrations.length, 1);

  const registration = locales.registrations[0];
  assert.equal(registration.ns, 'serialLog');
  assert.ok(registration.dicts.en && typeof registration.dicts.en === 'object');
  assert.ok(registration.dicts.zh && typeof registration.dicts.zh === 'object');
  assert.deepEqual(Object.keys(registration.dicts.en).sort(), Object.keys(registration.dicts.zh).sort());

  for (const key of [...REQUIRED_KEYS, ...PORT_LIST_KEYS, ...SERIAL_KEYS]) {
    for (const locale of ['en', 'zh']) {
      const value = registration.dicts[locale][key];
      assert.equal(typeof value, 'string', `${locale}.${key} must be a string`);
      assert.ok(value.trim().length > 0, `${locale}.${key} must not be empty`);
    }
  }

  assert.notEqual(
    registration.dicts.en.limitation,
    registration.dicts.zh.limitation,
    'the limitation must actually be localized',
  );
});

test('every slot registration happens through slots.inject inside a named effect', () => {
  const { injections, slotRegistrations, effects } = boot();

  assert.deepEqual(injections, ['main', 'sidebar.right.pane.tab', 'conversation.session.header.utilities']);
  assert.equal(slotRegistrations.length, 3);
  assert.equal(effects.length, 6);
  assert.ok(!injections.includes('sidebar.panellist'), 'the old sidebar entry must be removed');

  for (const effect of effects) {
    assert.equal(typeof effect.label, 'string');
    assert.ok(effect.label.trim().length > 0, 'effects must have a cleanup label');
  }
});

test('the main panel is registered as the keyed serial-log main slot with the serialLog locale', () => {
  const { slotRegistrations, model, logModel } = boot();
  const main = singleton(slotRegistrations, ({ options }) => options.name === 'main', 'main registration');

  assert.equal(main.options.key, 'serial-log');
  assert.equal(main.options.locale, 'serialLog');
  assert.equal(typeof main.component, 'function');
  assert.equal(main.component.name, 'SerialLogPanel');
  assert.equal(typeof main.options.inject, 'function');
  assert.equal(main.options.inject().model, model);
  assert.equal(main.options.inject().logModel, logModel);
  assert.equal(typeof model.refresh, 'function');
  assert.equal(typeof model.select, 'function');
  assert.equal(typeof model.subscribe, 'function');
  assert.equal(typeof model.getSnapshot, 'function');
  assert.equal(typeof model.dispose, 'function');
  assert.equal(typeof logModel.connect, 'function');
  assert.equal(typeof logModel.disconnect, 'function');
  assert.equal(typeof logModel.setBaudRate, 'function');
  assert.equal(typeof logModel.subscribe, 'function');
  assert.equal(typeof logModel.getSnapshot, 'function');
  assert.equal(typeof logModel.dispose, 'function');
});

test('the panel model loads ports through the shared /api serialLog/ports/list RPC', async () => {
  const { model, calls } = boot();
  await model.refresh();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].channel, '/api');
  assert.equal(calls[0].endpoint, 'serialLog/ports/list');
  assert.equal(JSON.stringify(calls[0].payload), '{}');
  assert.equal(typeof calls[0].signal.aborted, 'boolean');
});

test('the sidebar-right tab type is registered as serial-log with a locale-resolved title', () => {
  const { rightTabs, locales } = boot();
  assert.equal(rightTabs.length, 1);
  const tab = rightTabs[0];

  assert.equal(tab.options.id, '@local/dsh-serial-log/serial-log');
  assert.equal(tab.options.kind, 'serial-log');
  assert.equal(tab.options.keepMounted, true);
  assert.equal(typeof tab.options.title, 'function');

  locales.setActive('en');
  assert.equal(tab.options.title(), locales.translate('serialLog', 'panel'));
  assert.equal(tab.options.title(), 'Serial Log');

  locales.setActive('zh');
  assert.equal(tab.options.title(), locales.translate('serialLog', 'panel'));
  assert.equal(tab.options.title(), '串口日志');
});

test('the sidebar-right pane body injects the same models and renders SerialLogPanel', () => {
  const { slotRegistrations, model, logModel, locales } = boot();
  const pane = singleton(
    slotRegistrations,
    ({ options }) => options.name === 'sidebar.right.pane.tab',
    'sidebar.right.pane.tab registration',
  );

  assert.equal(pane.options.key, '@local/dsh-serial-log/serial-log');
  assert.equal(pane.options.locale, 'serialLog');
  assert.equal(typeof pane.options.inject, 'function');
  const injected = pane.options.inject('session-1');
  assert.equal(injected.model, model);
  assert.equal(injected.logModel, logModel);
  assert.equal(typeof injected.t, 'function');
  assert.equal(pane.component, singleton(
    slotRegistrations,
    ({ options }) => options.name === 'main',
    'main registration',
  ).component);

  const tree = pane.component({ ...injected, t: locales.service.bind('serialLog') });
  assert.ok(findAll(tree, node => node.props?.className === 'dsl-panel').length === 1);
});

test('the conversation header utility renders a compact button that opens the serial-log tab', () => {
  const { slotRegistrations, locales, openedTabs } = boot();
  const header = singleton(
    slotRegistrations,
    ({ options }) => options.name === 'conversation.session.header.utilities',
    'conversation.session.header.utilities registration',
  );

  assert.equal(header.options.id, 'serial-log');
  assert.equal(header.options.order, 20);
  assert.equal(header.options.locale, 'serialLog');
  assert.equal(typeof header.options.inject, 'function');
  const injected = header.options.inject('session-1');
  assert.equal(typeof injected.t, 'function');

  const t = locales.service.bind('serialLog');
  const tree = header.component({ ...injected, t });
  const button = singleton(findAll(tree, node => node.type === 'button'), () => true, 'header button');
  assert.equal(button.props.type, 'button');
  assert.equal(button.props.className, 'dsl-header-button');
  assert.equal(button.props.title, locales.translate('serialLog', 'panel'));
  assert.equal(button.props['aria-label'], locales.translate('serialLog', 'panel'));
  button.props.onClick();
  assert.deepEqual(openedTabs, ['serial-log']);

  const icon = singleton(findAll(button, node => node.type === 'svg'), () => true, 'header icon');
  assert.equal(icon.props.width, 18);
  assert.equal(icon.props.height, 18);
  assert.equal(icon.props.stroke, 'currentColor');
  const style = singleton(findAll(button, node => node.type === 'style'), () => true, 'header style');
  const css = style.props.children.join('\n');
  assert.match(css, /\.dsl-header-button\s*\{/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /var\(--dsw-alias-/);
});

test('the panel renders the empty state, all three connection steps, and the shell limitation in English', async () => {
  const { slotRegistrations, locales, model } = boot();
  await model.refresh();
  const main = singleton(slotRegistrations, ({ options }) => options.name === 'main', 'main registration');
  locales.setActive('en');
  const t = locales.service.bind('serialLog');
  const tree = main.component({ t, model });
  const text = flattenText(tree);
  const dict = locales.dictionaries.get('serialLog').en;

  for (const key of REQUIRED_KEYS) {
    assert.ok(text.includes(dict[key]), `panel should render ${key}: ${dict[key]}`);
  }
  assert.match(text, /not enabled yet/i);
  assert.ok(!text.includes('COM1'), 'the shell must not invent a connected port');

  const orderedSteps = singleton(findAll(tree, (node) => node.type === 'ol'), () => true, 'ordered step list');
  const steps = findAll(orderedSteps, (node) => node.type === 'li');
  assert.equal(steps.length, 3);
  assert.match(flattenText(steps[0]), /USB cable/i);
  assert.match(flattenText(steps[1]), /Device Manager/i);
  assert.match(flattenText(steps[2]), /Select that port/i);

  const refreshButton = singleton(findAll(tree, (node) => node.type === 'button'), () => true, 'refresh button');
  assert.equal(refreshButton.props.type, 'button');
  assert.equal(flattenText(refreshButton), dict.refreshPorts);
  const otherControls = findAll(
    tree,
    (node) => ['input', 'select', 'textarea', 'iframe'].includes(node.type),
  );
  assert.deepEqual(otherControls, [], 'the empty shell must not show fake connection controls');
});

test('the panel switches all copy to Chinese and keeps the limitation explicit', async () => {
  const { slotRegistrations, locales, model } = boot();
  await model.refresh();
  const main = singleton(slotRegistrations, ({ options }) => options.name === 'main', 'main registration');
  locales.setActive('zh');
  const t = locales.service.bind('serialLog');
  const tree = main.component({ t, model });
  const text = flattenText(tree);
  const dict = locales.dictionaries.get('serialLog').zh;

  for (const key of REQUIRED_KEYS) {
    assert.ok(text.includes(dict[key]), `panel should render zh ${key}: ${dict[key]}`);
  }
  assert.match(text, /尚未启用/);
  assert.ok(!text.includes('No serial port available yet'), 'Chinese rendering must not fall back to the English empty title');
});

test('the panel still renders the shell empty state when no model is injected', () => {
  const { slotRegistrations, locales } = boot();
  const main = singleton(slotRegistrations, ({ options }) => options.name === 'main', 'main registration');
  const tree = main.component({ t: locales.service.bind('serialLog') });
  const text = flattenText(tree);
  const dict = locales.dictionaries.get('serialLog').en;

  assert.ok(text.includes(dict.emptyTitle));
  assert.ok(text.includes(dict.step2));
  assert.equal(findAll(tree, node => node.type === 'table').length, 0);
  assert.equal(findAll(tree, node => node.type === 'button').length, 1);
});

test('the panel CSS uses DSH theme variables for every color', async () => {
  const { slotRegistrations, locales, model } = boot();
  await model.refresh();
  const main = singleton(slotRegistrations, ({ options }) => options.name === 'main', 'main registration');
  const tree = main.component({ t: locales.service.bind('serialLog'), model });
  const style = singleton(findAll(tree, (node) => node.type === 'style'), () => true, 'component-local style element');
  const css = style.props.children.join('\n');

  assert.ok((css.match(/var\(--dsw-alias-/g) ?? []).length >= 10, 'CSS should lean on theme alias tokens');
  assert.match(css, /\.dsl-shortcuts\s*\{/, 'the shortcut hint must have theme-aware styling');
  assert.match(css, /\.dsl-copy-status\s*\{/, 'copy status text must have theme-aware styling');
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, 'CSS must not hardcode hex colors');
  assert.doesNotMatch(css, /\b(?:rgb|hsl)a?\(/i, 'CSS must not hardcode rgb/hsl colors');

  const colorDeclarations = [
    ...css.matchAll(/(?:^|[;{\s])(color|background|background-color|border(?:-(?:top|right|bottom|left))?(?:-color)?)\s*:\s*([^;}]+)/g),
  ];
  assert.ok(colorDeclarations.length > 0, 'the CSS should declare colors');
  for (const [, property, value] of colorDeclarations) {
    assert.match(value, /var\(--dsw-alias-/, `${property} must use a DSH theme alias token, got: ${value.trim()}`);
  }
});

test('the panel CSS defines a responsive Fluent workbench layout', () => {
  const { slotRegistrations, locales, model } = boot();
  const main = singleton(slotRegistrations, ({ options }) => options.name === 'main', 'main registration');
  const tree = main.component({ t: locales.service.bind('serialLog'), model });
  const style = singleton(findAll(tree, (node) => node.type === 'style'), () => true, 'component-local style element');
  const css = style.props.children.join('\n');

  assert.match(css, /\.dsl-appbar\s*\{/);
  assert.match(css, /\.dsl-workspace\s*\{/);
  assert.match(css, /\.dsl-terminal\s*\{/);
  assert.match(css, /\.dsl-statusbar\s*\{/);
  assert.match(css, /\.dsl-filter-details\s*\{/);
  assert.match(css, /@container\s+dsl\s*\(min-width:\s*700px\)/);
  assert.match(css, /\.dsl-workspace\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /\.dsl-sidebar-column\s*\{[^}]*flex:\s*1 1 280px/);
  assert.match(css, /\.dsl-terminal\s*\{[^}]*flex:\s*1 1 360px/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /\.dsl-source-agent\s*\{[^}]*color:\s*var\(--dsw-alias-json-tree-keyword\)/);
  assert.match(css, /\.dsl-source-human\s*\{[^}]*color:\s*var\(--dsw-alias-state-warn-primary\)/);
  assert.match(css, /\.dsl-log-line-human\s*\{[^}]*border-left-color:\s*var\(--dsw-alias-state-warn-primary\)/);
});

test('the header icon is an original currentColor SVG sized compactly', () => {
  const { slotRegistrations, locales } = boot();
  const header = singleton(
    slotRegistrations,
    ({ options }) => options.name === 'conversation.session.header.utilities',
    'conversation.session.header.utilities registration',
  );
  const button = header.component({ t: locales.service.bind('serialLog') });
  const icon = singleton(findAll(button, node => node.type === 'svg'), () => true, 'header icon');

  assert.equal(icon.props.width, 18);
  assert.equal(icon.props.height, 18);
  assert.equal(icon.props.viewBox, '0 0 24 24');
  assert.equal(icon.props.stroke, 'currentColor');
  assert.equal(icon.props.fill, 'none');
  assert.equal(icon.props['aria-hidden'], true);

  const shapes = findAll(icon, (node) => ['path', 'rect', 'circle'].includes(node.type));
  assert.ok(shapes.length >= 4, 'the icon needs a recognizable serial-terminal drawing');
  for (const shape of shapes) {
    if ('fill' in shape.props) assert.ok(['none', 'currentColor'].includes(shape.props.fill));
    if ('stroke' in shape.props) assert.ok(['none', 'currentColor'].includes(shape.props.stroke));
  }
});

test('unloading the effects disposes every slot and dictionary registration without throwing', async () => {
  const { slotRegistrations, rightTabs, effects, locales, model, calls } = boot();
  assert.equal(slotRegistrations.every(({ disposed }) => disposed === false), true);
  assert.equal(rightTabs.every(({ disposed }) => disposed === false), true);

  for (const effect of [...effects].reverse()) {
    assert.doesNotThrow(() => effect.cleanup?.());
  }
  for (const effect of effects) {
    assert.equal(effect.disposed, true);
  }
  assert.equal(locales.registrations[0].disposed, true);
  assert.equal(locales.dictionaries.has('serialLog'), false);
  for (const registration of slotRegistrations) {
    assert.equal(registration.disposed, true);
  }
  for (const tab of rightTabs) {
    assert.equal(tab.disposed, true);
  }

  const callsBefore = calls.length;
  await model.refresh();
  assert.equal(calls.length, callsBefore, 'a disposed model must not start another RPC');

  for (const effect of [...effects].reverse()) {
    assert.doesNotThrow(() => effect.cleanup?.(), 'cleanup must be idempotent');
  }
});

test('the client module stays inside the slot API and never touches the document, iframes, or app root', () => {
  assert.doesNotMatch(clientSource, /document\.body/);
  assert.doesNotMatch(clientSource, /\biframe\b/i);
  assert.doesNotMatch(clientSource, /appendChild|append\(/);
  assert.doesNotMatch(clientSource, /\bcreatePortal\b/);
  assert.doesNotMatch(clientSource, /<[a-z][^>]*>/i, 'client.js must use React.createElement, not JSX');
});
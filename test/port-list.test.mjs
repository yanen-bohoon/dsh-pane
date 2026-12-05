import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PORTS,
  actionButton,
  boot,
  byClass,
  findAll,
  flattenText,
  makeRouter,
  prepare,
  renderPanel,
  singleton,
} from './client-harness.mjs';

test('PortListModel refreshes ports through the shared /api RPC and normalizes the snapshot', async () => {
  const router = makeRouter();
  const booted = boot({ router });
  await booted.model.refresh();
  const call = booted.calls.find(item => item.endpoint === 'serialLog/ports/list');
  assert.equal(call.channel, '/api');
  assert.equal(JSON.stringify(call.payload), '{}');
  assert.equal(typeof call.signal.aborted, 'boolean');

  const snapshot = booted.model.getSnapshot();
  assert.equal(snapshot.status, 'ready');
  assert.equal(snapshot.error, null);
  assert.deepEqual([...snapshot.ports].map(port => port.path), ['COM18', 'COM15']);
  assert.deepEqual([...snapshot.ports].map(port => port.kind), ['native', 'bridge']);
  assert.equal(typeof snapshot.lastUpdated, 'number');
});

test('PortListModel coalesces refreshes, selects known stable ids and ignores unknown ones', async () => {
  let resolves = 0;
  const router = makeRouter({
    'serialLog/ports/list': () => {
      resolves += 1;
      return { ok: true, value: { ports: DEFAULT_PORTS } };
    },
  });
  const booted = boot({ router });
  await Promise.all([booted.model.refresh(), booted.model.refresh(), booted.model.refresh()]);
  assert.equal(resolves, 1);
  booted.model.select('COM15');
  assert.equal(booted.model.getSnapshot().selectedStableId, 'COM15');
  booted.model.select('missing-port');
  assert.equal(booted.model.getSnapshot().selectedStableId, 'COM15', 'unknown ids keep the current selection');
});

test('PortListModel exposes transport failures and can retry', async () => {
  let attempts = 0;
  const router = makeRouter({
    'serialLog/ports/list': () => {
      attempts += 1;
      if (attempts === 1) throw new Error('device enumeration failed');
      return { ok: true, value: { ports: DEFAULT_PORTS } };
    },
  });
  const booted = boot({ router });
  await booted.model.refresh();
  let snapshot = booted.model.getSnapshot();
  assert.equal(snapshot.status, 'error');
  assert.equal(snapshot.error.code, 'connection/rpc-failed');
  assert.match(snapshot.error.message, /device enumeration failed/);
  await booted.model.refresh();
  snapshot = booted.model.getSnapshot();
  assert.equal(snapshot.status, 'ready');
  assert.equal(snapshot.ports.length, 2);
});

test('PortListModel loads on first subscribe and stops notifying after unsubscribe and dispose', async () => {
  const booted = boot({ router: makeRouter() });
  let notifications = 0;
  const unsubscribe = booted.model.subscribe(() => {
    notifications += 1;
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(notifications > 0);
  assert.equal(booted.model.getSnapshot().status, 'ready');
  unsubscribe();
  const count = notifications;
  booted.model.dispose();
  await booted.model.refresh();
  assert.equal(notifications, count, 'a disposed model must not publish');
});

test('the panel renders the no-port shell with the three connection steps and a refresh action', async () => {
  const router = makeRouter({
    'serialLog/ports/list': { ok: true, value: { ports: [] } },
  });
  const booted = await prepare(boot({ router }));
  const { tree } = renderPanel(booted, 'en');
  const text = flattenText(tree);
  const dict = booted.locales.dictionaries.get('serialLog').en;

  assert.match(text, new RegExp(dict.emptyTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(text, new RegExp(dict.noSessions.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(text, /USB cable/);
  assert.match(text, /Device Manager/);
  assert.match(text, /Select that port/);
  assert.equal(findAll(tree, node => node.type === 'table').length, 0);
  const refresh = actionButton(tree, 'refresh-ports');
  assert.equal(refresh.props.type, 'button');
  assert.match(flattenText(refresh), new RegExp(dict.refreshPorts));
});

test('the rail lists every discovered port as an accordion card with the serial fields', async () => {
  const booted = await prepare(boot({ router: makeRouter() }));
  const { tree } = renderPanel(booted, 'zh');
  const cards = byClass(tree, 'dsl-session');
  assert.equal(cards.length, 2);
  assert.equal(byClass(tree, 'dsl-session-body').length, 1, 'only one accordion is expanded');
  const expanded = cards.find(card => byClass(card, 'dsl-expanded').length === 1);
  assert.ok(expanded);
  const fields = byClass(expanded, 'dsl-field');
  assert.ok(fields.length >= 6);
  const text = flattenText(expanded);
  for (const label of ['端口', '波特率', '数据位', '校验位', '停止位', '流控', 'RTS', 'DTR', '自动重连', '连接']) {
    assert.ok(text.includes(label), `expanded port card must expose ${label}`);
  }
  assert.equal(byClass(expanded, 'dsl-checks').length, 1);
  assert.equal(byClass(expanded, 'dsl-btn').length, 1, 'a draft port has one connect button');
  assert.ok(!flattenText(tree).includes('VIRTUAL-A'));
  assert.ok(!flattenText(tree).toLowerCase().includes('loopback'));
});

test('a port without a friendly name falls back to its localized kind label', async () => {
  const router = makeRouter({
    'serialLog/ports/list': {
      ok: true,
      value: {
        ports: [{ path: 'COM9', stableId: 'COM9', kind: 'bridge' }],
      },
    },
  });
  const booted = await prepare(boot({ router }));
  const { tree } = renderPanel(booted, 'zh');
  assert.match(flattenText(tree), /UART 桥/);
  const card = singleton(byClass(tree, 'dsl-session'), () => true, 'port card');
  assert.equal(byClass(card, 'dsl-session-body').length, 1);
});

test('the panel shows the loading state and disables refresh while port discovery is in flight', async () => {
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const router = makeRouter({
    'serialLog/ports/list': () => pending,
  });
  const booted = boot({ router });
  void booted.model.refresh();
  await new Promise(resolve => setTimeout(resolve, 0));
  const { tree } = renderPanel(booted, 'zh');
  const text = flattenText(tree);
  assert.match(text, /正在查找本机 COM 口/);
  assert.match(text, /正在刷新端口/);
  const refreshButtons = findAll(tree, node => node.type === 'button'
    && node.props?.['data-dsl-action'] === 'refresh-ports');
  assert.ok(refreshButtons.length >= 1);
  assert.equal(refreshButtons[0].props.disabled, true);
  release({ ok: true, value: { ports: [] } });
  await new Promise(resolve => setTimeout(resolve, 0));
});

test('a port discovery failure renders the localized error and retries from the error state', async () => {
  let attempts = 0;
  const router = makeRouter({
    'serialLog/ports/list': () => {
      attempts += 1;
      return attempts === 1
        ? { ok: false, error: { code: 'port/list-failed', message: 'catalog unavailable' } }
        : { ok: true, value: { ports: DEFAULT_PORTS } };
    },
  });
  const booted = await prepare(boot({ router }));
  let { tree } = renderPanel(booted, 'zh');
  let text = flattenText(tree);
  assert.match(text, /端口列表读取失败/);
  assert.match(text, /catalog unavailable/);
  const retryButtons = findAll(tree, node => node.type === 'button'
    && node.props?.['data-dsl-action'] === 'refresh-ports');
  assert.ok(retryButtons.length >= 1);
  retryButtons[0].props.onClick();
  await new Promise(resolve => setTimeout(resolve, 0));
  tree = renderPanel(booted, 'zh').tree;
  text = flattenText(tree);
  assert.match(text, /COM18/);
  assert.ok(!text.includes('端口列表读取失败'));
});
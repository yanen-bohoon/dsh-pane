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

test('the panel starts without session cards or explanatory empty copy', async () => {
  const router = makeRouter({
    'serialLog/ports/list': { ok: true, value: { ports: [] } },
  });
  const booted = await prepare(boot({ router }));
  const { tree } = renderPanel(booted, 'en');
  assert.equal(byClass(tree, 'dsl-session').length, 0);
  assert.equal(byClass(tree, 'dsl-session-empty').length, 0);
  assert.doesNotMatch(flattenText(tree), /No sessions|USB cable|Device Manager|Select that port/);
  assert.equal(actionButton(tree, 'new-session').props.type, 'button');
  assert.equal(actionButton(tree, 'new-session-empty').props.type, 'button');
  actionButton(tree, 'new-session-empty-terminal').props.onClick();
  assert.equal(
    booted.logModel.getSnapshot().sessionCards.some(card => card.transport === 'new'),
    true,
    'the terminal empty action really opens the new-session card',
  );
  assert.equal(byClass(renderPanel(booted, 'en').tree, 'dsl-history-button').length, 1);
});

test('discovered ports stay out of the session list until the user creates a session', async () => {
  const booted = await prepare(boot({ router: makeRouter() }));
  let { tree } = renderPanel(booted, 'zh');
  assert.equal(byClass(tree, 'dsl-session').length, 0);
  actionButton(tree, 'new-session').props.onClick();
  tree = renderPanel(booted, 'zh').tree;
  actionButton(tree, 'new-session-com').props.onClick();
  tree = renderPanel(booted, 'zh').tree;
  const select = findAll(tree, node => node.props?.['data-dsl-new-port-select'] === 'true')[0];
  assert.ok(select);
  const values = select.props.children.map(option => option.props.value);
  assert.ok(values.includes('COM18'));
  assert.ok(values.includes('COM15'));
});

test('a port without a friendly name remains selectable in the new-session card', async () => {
  const router = makeRouter({
    'serialLog/ports/list': { ok: true, value: { ports: [{ path: 'COM9', stableId: 'COM9', kind: 'bridge' }] } },
  });
  const booted = await prepare(boot({ router }));
  let { tree } = renderPanel(booted, 'zh');
  actionButton(tree, 'new-session').props.onClick();
  tree = renderPanel(booted, 'zh').tree;
  actionButton(tree, 'new-session-com').props.onClick();
  tree = renderPanel(booted, 'zh').tree;
  const select = findAll(tree, node => node.props?.['data-dsl-new-port-select'] === 'true')[0];
  assert.ok(select.props.children.some(option => option.props.value === 'COM9'));
});

test('port discovery loading keeps the rail blank', async () => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const router = makeRouter({ 'serialLog/ports/list': () => pending });
  const booted = boot({ router });
  void booted.model.refresh();
  await new Promise(resolve => setTimeout(resolve, 0));
  const { tree } = renderPanel(booted, 'zh');
  assert.equal(byClass(tree, 'dsl-empty').length, 0);
  assert.doesNotMatch(flattenText(tree), /正在查找|正在刷新/);
  assert.equal(actionButton(tree, 'new-session').props.type, 'button');
  release({ ok: true, value: { ports: [] } });
  await new Promise(resolve => setTimeout(resolve, 0));
});

test('port discovery failure stays out of the UI and recovers through the model', async () => {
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
  const { tree } = renderPanel(booted, 'zh');
  assert.doesNotMatch(flattenText(tree), /端口列表读取失败|catalog unavailable/);
  assert.equal(byClass(tree, 'dsl-error').length, 0);
  await booted.model.refresh();
  assert.equal(booted.model.getSnapshot().status, 'ready');
  assert.equal(booted.model.getSnapshot().ports.length, 2);
});

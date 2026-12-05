import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  actionButton,
  boot,
  byClass,
  emitData,
  findAll,
  flattenText,
  makeRouter,
  prepare,
  renderPanel,
  sessionById,
  singleton,
} from './client-harness.mjs';

const WAITING_FIELDS = Object.freeze({
  transport: 'serial',
  presencePolicy: 'intermittent',
  stableId: 'USB\\VID_303A&PID_1001',
  lastSeen: null,
  offlineSince: null,
  reconnectAttempt: null,
});

function intermittentSession(overrides = {}) {
  return {
    id: 's-intermittent',
    path: 'COM18',
    baudRate: 115200,
    kind: 'native',
    transport: 'serial',
    stableId: 'USB\\VID_303A&PID_1001',
    presencePolicy: 'intermittent',
    state: 'waiting-device',
    lastSeen: Date.now() - 5000,
    offlineSince: Date.now() - 65000,
    reconnectAttempt: 2,
    ...overrides,
  };
}

function sessionsRouter(sessions) {
  return makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions } },
  });
}

function sleeps(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

test('intermittent open sends presencePolicy/stableId/absence/reconnect and keeps a waiting-device session', async () => {
  let payload = null;
  const router = makeRouter({
    'serialLog/session/open': request => {
      payload = { ...request };
      return {
        ok: true,
        value: {
          session: {
            ...WAITING_FIELDS,
            id: 's-offline',
            path: request.path,
            baudRate: request.baudRate,
            kind: request.kind,
            stableId: request.stableId,
            state: 'waiting-device',
            lastSeen: Date.now() - 4000,
            offlineSince: Date.now() - 9000,
            reconnectAttempt: 1,
          },
        },
      };
    },
  });
  const booted = await prepare(boot({ router }));
  const { logModel } = booted;
  const cards = logModel.getSnapshot().sessionCards.filter(item => item.sessionId === null);
  assert.ok(cards.length > 0, 'a serial draft card must exist');
  const card = cards[0];
  let draftTree = renderPanel(booted, 'zh').tree;
  const presenceSelect = findAll(draftTree, node => node.type === 'select'
    && node.props?.['data-dsl-presence-policy'] === card.cardId)[0];
  assert.ok(presenceSelect, 'the accordion exposes a presence policy control');
  assert.equal(presenceSelect.props.value, 'strict', 'strict is the default');
  presenceSelect.props.onChange({ target: { value: 'intermittent' } });
  assert.equal(
    logModel.getSnapshot().sessionCards.find(item => item.cardId === card.cardId).presencePolicy,
    'intermittent',
  );
  draftTree = renderPanel(booted, 'zh').tree;
  assert.ok(findAll(draftTree, node => node.props?.['data-dsl-stable-id'] === card.cardId).length === 1,
    'the known port auto-fills the stable ID instead of forcing typing');
  assert.match(flattenText(draftTree), /间歇设备 · 稳定 ID/);

  const result = await logModel.connect(card.cardId);
  assert.equal(result.ok, true);
  assert.equal(payload.presencePolicy, 'intermittent');
  assert.equal(payload.stableId, 'COM18');
  assert.equal(payload.absenceTimeoutMs, 0);
  assert.deepEqual([...payload.reconnectDelaysMs], [250, 500, 1000, 2000, 5000, 10000]);
  assert.equal(payload.waitForDeviceMs, 0);
  // Existing framing fields stay untouched.
  assert.equal(payload.path, 'COM18');
  assert.equal(payload.baudRate, 115200);
  assert.equal(payload.kind, 'native');
  assert.equal(payload.dataBits, 8);
  assert.equal(payload.parity, 'none');
  assert.equal(payload.stopBits, 1);
  assert.equal(payload.flow, 'none');

  const snapshot = logModel.getSnapshot();
  const session = sessionById(snapshot, 's-offline');
  assert.ok(session);
  assert.equal(session.state, 'waiting-device');
  assert.equal(session.presencePolicy, 'intermittent');
  assert.equal(session.error, null);
  assert.deepEqual([...snapshot.tabs], ['s-offline']);
  assert.equal(snapshot.activeSessionId, 's-offline');

  const { tree } = renderPanel(booted, 'zh');
  const text = flattenText(tree);
  assert.match(text, /等待设备唤醒/);
  assert.match(text, /设备离线（预期）/);
  assert.match(text, /间歇设备 · 稳定 ID/);
  assert.match(text, /最后在线/);
  assert.match(text, /已离线/);
  assert.doesNotMatch(text, /无法打开会话|连接错误|connection failed/i);
  assert.equal(byClass(tree, 'dsl-pane-error').length, 0);
  const pane = singleton(byClass(tree, 'dsl-pane'), () => true, 'terminal pane');
  assert.equal(pane.props['data-dsl-presence'], 'waiting-device');
  assert.equal(byClass(pane, 'dsl-presence').length, 1);
});

test('intermittent presence requires a non-empty stableId before any RPC', async () => {
  const booted = await prepare(boot());
  const { logModel } = booted;
  const cards = logModel.getSnapshot().sessionCards.filter(item => item.sessionId === null);
  assert.ok(cards.length > 0, 'a serial draft card must exist');
  const card = cards[0];
  logModel.updateSessionDraft(card.cardId, { presencePolicy: 'intermittent', stableId: '' });
  const callsBefore = booted.calls.filter(call => call.endpoint === 'serialLog/session/open').length;

  const result = await logModel.connect(card.cardId);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'device/stable-id-required');
  assert.equal(
    booted.calls.filter(call => call.endpoint === 'serialLog/session/open').length,
    callsBefore,
    'validation must not reach session/open',
  );
  const snapshot = logModel.getSnapshot();
  assert.equal(snapshot.sessions.length, 0);
  const failed = snapshot.sessionCards.find(item => item.cardId === card.cardId);
  assert.equal(failed.state, 'error');
  assert.equal(failed.error.code, 'device/stable-id-required');

  const { tree } = renderPanel(booted, 'zh');
  assert.match(flattenText(tree), /稳定 ID/);

  const explicit = await logModel.openPort({
    path: 'COM18',
    stableId: '',
    presencePolicy: 'intermittent',
  });
  assert.equal(explicit.ok, false);
  assert.equal(explicit.error.code, 'device/stable-id-required');
});

test('waiting-device keeps logs, filters, selection and shows localized lastSeen/offline duration while it ticks', async () => {
  const offlineSince = Date.now() - 65000;
  const router = sessionsRouter([intermittentSession({ offlineSince })]);
  const booted = await prepare(boot({ router }));
  const { logModel } = booted;
  emitData(booted, 's-intermittent', [
    { text: 'I (1) app: before sleep', hostTime: Date.now() },
    { text: 'I (2) app: last line', hostTime: Date.now() + 1 },
  ]);
  logModel.setSearch('app', 's-intermittent');
  logModel.setTagFilter('app', 'prefix', 's-intermittent');
  let tree = renderPanel(booted, 'zh').tree;
  const row = byClass(tree, 'dsl-log-row').find(item => flattenText(item).includes('before sleep'));
  assert.ok(row);
  row.props.onClick();

  let snapshot = logModel.getSnapshot();
  let session = sessionById(snapshot, 's-intermittent');
  assert.equal(session.selectedCount, 1);
  assert.equal(session.visibleLines.length, 2);
  assert.ok(session.offlineDurationMs >= 65000);

  const socket = booted.sockets.find(item => item.path.includes('sessionId=s-intermittent'));
  assert.ok(socket);
  socket.message({
    type: 'state',
    state: 'waiting-device',
    message: 'device asleep',
    path: 'COM18',
    lastSeen: Date.now() - 5000,
    offlineSince,
    reconnectAttempt: 2,
  });
  snapshot = logModel.getSnapshot();
  session = sessionById(snapshot, 's-intermittent');
  assert.equal(session.state, 'waiting-device');
  assert.equal(session.error, null);
  assert.equal(session.selectedCount, 1, 'selection survives the offline transition');
  assert.equal(session.visibleLines.length, 2, 'logs and filters survive');
  assert.equal(session.tagFilter, 'app');
  assert.equal(session.search, 'app');
  assert.deepEqual([...snapshot.tabs], ['s-intermittent']);
  assert.equal(booted.sockets.length, 1, 'offline does not open a second stream');

  tree = renderPanel(booted, 'zh').tree;
  const text = flattenText(tree);
  assert.match(text, /等待设备唤醒/);
  assert.match(text, /设备离线（预期）/);
  assert.match(text, /最后在线 \d{2}:\d{2}:\d{2}/);
  assert.match(text, /已离线 1 分 \d+ 秒/);
  assert.match(text, /重连尝试 2/);
  assert.equal(byClass(tree, 'dsl-pane-error').length, 0);

  let publishes = 0;
  const unsubscribe = logModel.subscribe(() => { publishes += 1; });
  const before = session.offlineDurationMs;
  await sleeps(1100);
  const after = sessionById(logModel.getSnapshot(), 's-intermittent').offlineDurationMs;
  assert.ok(publishes > 0, 'offline duration publishes without a page refresh');
  assert.ok(after >= before + 900, `duration must tick (${before} -> ${after})`);
  unsubscribe();
});

test('offline write and flash actions are disabled with a reason and recover on the same tab after a path change', async () => {
  const router = sessionsRouter([intermittentSession({ reconnectAttempt: 1 })]);
  const booted = await prepare(boot({ router }));
  const { logModel } = booted;
  const socket = booted.sockets.find(item => item.path.includes('sessionId=s-intermittent'));
  assert.ok(socket);
  socket.message({
    type: 'approval',
    token: 'flash-approval',
    action: 'flash',
    reason: 'firmware update',
    expiresAt: Date.now() + 60000,
  });

  let tree = renderPanel(booted, 'zh').tree;
  let pane = singleton(byClass(tree, 'dsl-pane'), () => true, 'terminal pane');
  let send = findAll(pane, node => node.type === 'button'
    && node.props?.['data-dsl-action'] === 'send')[0];
  assert.ok(send);
  assert.equal(send.props.disabled, true);
  assert.match(send.props.title, /设备离线，等待唤醒后才能/);
  const composerInput = byClass(pane, 'dsl-term-composer')[0].props.children[0];
  assert.equal(composerInput.props.disabled, true);
  assert.match(composerInput.props.title, /设备离线，等待唤醒后才能/);
  const allow = actionButton(pane, 'approval-allow');
  assert.equal(allow.props.disabled, true);
  assert.match(allow.props.title, /设备离线，等待唤醒后才能烧录/);

  const writesBefore = booted.calls.filter(call => call.endpoint === 'serialLog/session/write').length;
  const blocked = await logModel.writeSession('s-intermittent');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, 'device/offline');
  assert.equal(
    booted.calls.filter(call => call.endpoint === 'serialLog/session/write').length,
    writesBefore,
    'offline writes never reach session/write',
  );
  assert.equal(sessionById(logModel.getSnapshot(), 's-intermittent').sendError, 'device/offline');

  // Recovery reuses the same session id/tab/pane but the COM path migrated.
  socket.message({
    type: 'state',
    state: 'connected',
    path: 'COM21',
    lastSeen: Date.now(),
    offlineSince: null,
    reconnectAttempt: 0,
  });
  const recovered = logModel.getSnapshot();
  const session = sessionById(recovered, 's-intermittent');
  assert.equal(session.state, 'connected');
  assert.equal(session.path, 'COM21');
  assert.equal(session.reconnectAttempt, 0);
  assert.equal(session.offlineSince, null);
  assert.notEqual(session.restoredAt, null);
  assert.equal(session.restoredFromPath, 'COM18');
  assert.deepEqual([...recovered.tabs], ['s-intermittent']);
  assert.equal(recovered.sessions.length, 1);
  assert.equal(booted.sockets.length, 1, 'recovery reuses the existing stream');

  tree = renderPanel(booted, 'zh').tree;
  pane = singleton(byClass(tree, 'dsl-pane'), () => true, 'terminal pane');
  send = findAll(pane, node => node.type === 'button'
    && node.props?.['data-dsl-action'] === 'send')[0];
  assert.equal(send.props.disabled, false);
  assert.equal(byClass(pane, 'dsl-term-composer')[0].props.children[0].props.disabled, false);
  assert.equal(actionButton(pane, 'approval-allow').props.disabled, false);
  assert.match(flattenText(tree), /COM21/);
  assert.match(flattenText(tree), /已恢复/);

  const written = await logModel.writeSession('s-intermittent');
  assert.equal(written.ok, true);
  const writeCall = booted.calls.filter(call => call.endpoint === 'serialLog/session/write').at(-1);
  assert.equal(writeCall.payload.sessionId, 's-intermittent');

  // The Host writes this workflow event to the transcript as source agent +
  // kind presence; the panel localizes it and shows the path migration.
  socket.message({
    type: 'data',
    lines: [{
      text: '设备重新上线，路径 COM18 → COM21',
      hostTime: Date.now(),
      source: 'agent',
      kind: 'presence',
    }],
  });
  tree = renderPanel(booted, 'zh').tree;
  let eventRows = byClass(tree, 'dsl-log-event');
  assert.equal(eventRows.length, 1);
  assert.match(flattenText(eventRows[0]), /已恢复/);
  assert.match(flattenText(eventRows[0]), /COM18 → COM21/);
  assert.doesNotMatch(flattenText(eventRows[0]), /设备重新上线/);

  const english = flattenText(renderPanel(booted, 'en').tree);
  assert.match(english, /Restored · COM18 → COM21/);

  // A structured event frame is supported too.
  socket.message({
    type: 'event',
    event: 'device-restored',
    fromPath: 'COM18',
    toPath: 'COM21',
    hostTime: Date.now(),
  });
  eventRows = byClass(renderPanel(booted, 'zh').tree, 'dsl-log-event');
  assert.equal(eventRows.length, 2);
  assert.match(flattenText(eventRows[1]), /已恢复/);
  assert.match(flattenText(eventRows[1]), /COM18 → COM21/);
});

test('ambiguous device stays non-terminal, never auto-picks and exposes a refresh action', async () => {
  const router = sessionsRouter([
    intermittentSession({ state: 'ambiguous', reconnectAttempt: 0 }),
  ]);
  const booted = await prepare(boot({ router }));
  const { logModel } = booted;
  const listsBefore = booted.calls.filter(call => call.endpoint === 'serialLog/ports/list').length;

  let snapshot = logModel.getSnapshot();
  let session = sessionById(snapshot, 's-intermittent');
  assert.equal(session.state, 'ambiguous');
  assert.equal(session.error, null);
  assert.deepEqual([...snapshot.tabs], ['s-intermittent']);

  const { tree } = renderPanel(booted, 'zh');
  const pane = singleton(byClass(tree, 'dsl-pane'), () => true, 'terminal pane');
  assert.equal(pane.props['data-dsl-presence'], 'ambiguous');
  const text = flattenText(tree);
  assert.match(text, /多设备匹配歧义/);
  assert.doesNotMatch(text, /无法打开会话|连接错误/);
  const refresh = findAll(pane, node => node.type === 'button'
    && node.props?.['data-dsl-action'] === 'refresh-ports')[0];
  assert.ok(refresh);
  refresh.props.onClick();
  await sleeps(10);
  assert.ok(
    booted.calls.filter(call => call.endpoint === 'serialLog/ports/list').length > listsBefore,
    'ambiguous offers a manual refresh instead of guessing',
  );
  session = sessionById(logModel.getSnapshot(), 's-intermittent');
  assert.equal(session.state, 'ambiguous');
  assert.equal(session.path, 'COM18');

  const blocked = await logModel.writeSession('s-intermittent');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, 'device/ambiguous');
});

test('polling session/list adopts presence sessions without duplicates and never erases state/error/attempt fields', async () => {
  let current = [intermittentSession({ reconnectAttempt: 2 })];
  const router = makeRouter({
    'serialLog/session/list': () => ({ ok: true, value: { sessions: current } }),
  });
  const booted = await prepare(boot({ router }));
  const { logModel } = booted;
  const initial = logModel.getSnapshot();
  assert.deepEqual([...initial.tabs], ['s-intermittent']);
  assert.equal(booted.sockets.length, 1);
  const session = sessionById(initial, 's-intermittent');
  assert.equal(session.presencePolicy, 'intermittent');
  assert.equal(session.reconnectAttempt, 2);
  assert.notEqual(session.lastSeen, null);

  // Sparse poll: only id/path/state; presence policy, timestamps and attempt
  // must be preserved instead of being reset.
  current = [{
    id: 's-intermittent',
    path: 'COM18',
    baudRate: 115200,
    kind: 'native',
    stableId: 'USB\\VID_303A&PID_1001',
    state: 'waiting-device',
  }];
  await logModel.refreshSessions();
  let snapshot = logModel.getSnapshot();
  let record = sessionById(snapshot, 's-intermittent');
  assert.equal(record.state, 'waiting-device');
  assert.equal(record.presencePolicy, 'intermittent');
  assert.equal(record.reconnectAttempt, 2);
  assert.notEqual(record.lastSeen, null);
  assert.deepEqual([...snapshot.tabs], ['s-intermittent']);
  assert.equal(snapshot.sessions.length, 1);
  assert.equal(booted.sockets.length, 1, 'polling reuses the stream');

  // A poll without a state must not reset the non-terminal offline state to connected.
  current = [{
    id: 's-intermittent',
    path: 'COM18',
    baudRate: 115200,
    kind: 'native',
    stableId: 'USB\\VID_303A&PID_1001',
  }];
  await logModel.refreshSessions();
  snapshot = logModel.getSnapshot();
  record = sessionById(snapshot, 's-intermittent');
  assert.equal(record.state, 'waiting-device');
  assert.equal(record.presencePolicy, 'intermittent');
  assert.deepEqual([...snapshot.tabs], ['s-intermittent']);
  assert.equal(snapshot.sessions.length, 1);
  assert.equal(booted.sockets.length, 1);

  // The device comes back on a different COM path: same tab, no duplicate.
  current = [{
    ...WAITING_FIELDS,
    id: 's-intermittent',
    path: 'COM21',
    baudRate: 115200,
    kind: 'native',
    state: 'connected',
  }];
  await logModel.refreshSessions();
  snapshot = logModel.getSnapshot();
  record = sessionById(snapshot, 's-intermittent');
  assert.equal(record.state, 'connected');
  assert.equal(record.path, 'COM21');
  assert.deepEqual([...snapshot.tabs], ['s-intermittent']);
  assert.equal(snapshot.sessions.length, 1);
  assert.equal(booted.sockets.length, 1);
});

test('presence labels are localized in Chinese and English', async () => {
  const sessions = [
    intermittentSession({ id: 's-wait', path: 'COM18' }),
    // A second waiting session keeps the offline label visible after s-wait recovers.
    intermittentSession({ id: 's-wait-2', path: 'COM23', stableId: 'WAIT23' }),
    intermittentSession({
      id: 's-ambiguous',
      path: 'COM19',
      stableId: 'AMB19',
      state: 'ambiguous',
      offlineSince: Date.now() - 4000,
    }),
    intermittentSession({
      id: 's-reconnect',
      path: 'COM20',
      stableId: 'REC20',
      state: 'reconnecting',
      offlineSince: Date.now() - 2000,
    }),
  ];
  const booted = await prepare(boot({ router: sessionsRouter(sessions) }));
  const socket = booted.sockets.find(item => item.path.includes('sessionId=s-wait'));
  assert.ok(socket);

  const zhBefore = flattenText(renderPanel(booted, 'zh').tree);
  for (const label of [
    '等待设备唤醒',
    '设备离线（预期）',
    '正在重连',
    '多设备匹配歧义',
    '间歇设备 · 稳定 ID',
    '最后在线',
    '已离线',
  ]) {
    assert.ok(zhBefore.includes(label), `zh UI must contain ${label}`);
  }

  const enBefore = flattenText(renderPanel(booted, 'en').tree);
  for (const label of [
    'Waiting for device',
    'Device offline (expected)',
    'Reconnecting',
    'Ambiguous device',
    'Intermittent device · stable ID',
  ]) {
    assert.ok(enBefore.includes(label), `en UI must contain ${label}`);
  }

  socket.message({ type: 'state', state: 'connected', path: 'COM22', lastSeen: Date.now() });
  assert.ok(flattenText(renderPanel(booted, 'zh').tree).includes('已恢复'), 'zh restored label');
  assert.ok(flattenText(renderPanel(booted, 'en').tree).includes('Restored'), 'en restored label');
});

test('the AI summary reports presence policy, stable id, state, lastSeen, offlineSince and reconnectAttempt', async () => {
  const session = intermittentSession({ id: 's-summary' });
  const booted = await prepare(boot({ router: sessionsRouter([session]) }));
  const summary = booted.logModel.getAiSummary({ limit: 5 }, 's-summary');
  assert.match(summary, /presencePolicy: intermittent/);
  assert.match(summary, /stableId: USB\\VID_303A&PID_1001/);
  assert.match(summary, /state: waiting-device/);
  assert.match(summary, /lastSeen: \d+/);
  assert.match(summary, /offlineSince: \d+/);
  assert.match(summary, /reconnectAttempt: 2/);
  assert.match(summary, /offlineForMs: \d+/);

  const none = booted.logModel.getAiSummary({}, 'missing');
  assert.match(none, /presencePolicy: none/);
  assert.match(none, /lastSeen: none/);
});
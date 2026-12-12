import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createSerialLogRpcHandler } from '../host/rpc.js';
import { SerialLogArchive } from '../host/log-archive.js';
import {
  ArchiveViewerModel,
  MAX_VIEWER_BYTES,
  MAX_VIEWER_LINES,
  estimateViewerLineBytes,
  parsePageRecords,
} from '../client-src/model/archive-viewer-model.js';
import { HistoryBrowserModel } from '../client-src/model/history-browser-model.js';
import { SerialLogModel } from '../client-src/model/serial-log-model.js';
import { SerialLogSettingsStore } from '../client-src/model/serial-log-settings-store.js';
import { SerialLogDeletedLedger } from '../client-src/model/serial-log-deleted-ledger.js';
import { SETTINGS_STORAGE_KEY } from '../client-src/lib/settings-constants.js';

/**
 * item 27（界面侧消费落盘日志）的自证用例。
 *
 * 每条对应一条验收：分页边界、坏行跳过、来源过滤、prune 失败提示、设置生效、
 * 拒绝整份加载、`~n` 目录分别可见。都能被自测记录里的一个变异打红。
 *
 * 「设置生效」那条必须走**真实链路**：localStorage → SerialLogSettingsStore →
 * SerialLogModel → logs/prune 的 days → Host。直接构造请求或换一个 Host 实例都
 * 证明不了「界面上的设置真的传到了 Host」。
 */

/** 内存版 localStorage。 */
function memoryStorage() {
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
  };
}

/** 让一串微任务/定时器跑完：面板打开会并发发三条 RPC，回包顺序不确定。 */
async function settle() {
  // 打开面板这一下是「logs/sessions + logs/prune + logs/settings」三条并发，
  // prune 之后还要等一次在飞的 sessions 再刷新一次，链路比看上去长。
  for (let index = 0; index < 24; index += 1) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
}

/**
 * 用真实 `SerialLogModel` 起一个工作台，RPC 直接打到真实 `SerialLogArchive`。
 *
 * 这是「界面 → 请求参数 → Host 生效」这条链路的完整形状：中间的 `withScope`
 * 只加 dshSessionId，不碰 days。
 */
async function bootLogModel({ storage, handler, now = FIXED_NOW, wire = [] }) {
  const portModel = {
    getSnapshot: () => ({ status: 'idle', ports: [], error: null, selectedStableId: null, lastUpdated: null }),
    subscribe: () => () => {},
    refresh: async () => {},
  };
  const model = new SerialLogModel({
    portModel,
    dshSessionId: 'ds-a4',
    settingsStore: new SerialLogSettingsStore(storage),
    deletedLedger: new SerialLogDeletedLedger(storage),
    now: () => now,
    openSession: async () => ({ ok: true }),
    closeSession: async () => ({ ok: true }),
    openWebSocket: () => ({ addEventListener() {}, removeEventListener() {}, send() {}, close() {} }),
    listLogSessions: payload => handler('logs/sessions', payload, undefined, undefined),
    pruneLogs: (payload) => {
      wire.push({ ...payload });
      return handler('logs/prune', payload, undefined, undefined);
    },
    readLogPage: payload => handler('logs/read', payload, undefined, undefined),
    logSettings: payload => handler('logs/settings', payload, undefined, undefined),
  });
  return { logModel: model };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const FIXED_NOW = Date.parse('2025-03-10T08:00:00.000Z');

function tempDir(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `dsh-log27-${label}-`));
}

function cleanup(directory) {
  try {
    fs.rmSync(directory, { recursive: true, force: true });
  } catch {
    // 临时目录清不掉不影响用例结论。
  }
}

/** 直接落一个会话目录（不经过写入器：这些用例关心的是「读」）。 */
async function seedSession(archive, { projectKey, sessionId, directoryName = sessionId, records, closedAt = FIXED_NOW }) {
  const directory = path.join(archive.projectDirectory(projectKey), directoryName);
  fs.mkdirSync(directory, { recursive: true });
  const body = records.map(record => `${typeof record === 'string' ? record : JSON.stringify(record)}\n`).join('');
  fs.writeFileSync(path.join(directory, 'lines.ndjson'), body, 'utf8');
  fs.writeFileSync(path.join(directory, 'meta.json'), `${JSON.stringify({
    sessionId,
    kind: 'serial',
    path: 'COM18',
    baudRate: 115200,
    createdAt: FIXED_NOW,
    closedAt,
  })}\n`, 'utf8');
  return directory;
}

function record(index, source = 'rx', text = `line-${index}`) {
  return { t: FIXED_NOW + index, s: source, x: `${text}\n` };
}

/** 一个只会吐固定页码的假 Host，用来断言「一次只读一页」。 */
function pagedHost(pages, { maxBytes }) {
  const calls = [];
  return {
    calls,
    async fetchPage(request) {
      calls.push({ ...request });
      const page = pages.find(item => item.offset === request.offsetBytes);
      assert.ok(page, `unexpected offset ${request.offsetBytes}`);
      return {
        ok: true,
        value: {
          bytes: Buffer.from(page.body, 'utf8').toString('base64'),
          eof: page.eof === true,
          badLines: page.badLines ?? 0,
          nextOffsetBytes: page.offset + page.body.length,
        },
      };
    },
    get maxBytes() {
      return maxBytes;
    },
  };
}

test('item27 · 生效设置：logs/settings 只读给出 Host 真正在用的六项（不猜默认值）', async () => {
  const directory = tempDir('settings');
  try {
    const archive = new SerialLogArchive({
      directory,
      now: () => FIXED_NOW,
      retentionDays: 1,
      fsyncIntervalMs: 500,
      maxProjectBytes: 1024 * 1024,
      compressOnClose: false,
      pruneIntervalMs: 60_000,
      // 500 不在 [MIN_DRAIN_TIMEOUT_MS, MAX] 内，构造时整段退回默认 5000：界面读到的
      // 是**真实生效值**，不是配置里写的那个数。
      drainTimeoutMs: 500,
    });
    const handler = createSerialLogRpcHandler({
      service: { open: async () => null, close: async () => true, listOpenSessionIds: () => [] },
      logArchive: archive,
      resolveCallerScope: () => 'proj-settings',
    });
    const result = await handler('logs/settings', {}, undefined, undefined);
    assert.equal(result.ok, true);
    assert.deepEqual(result.value.settings, {
      retentionDays: 1,
      fsyncIntervalMs: 500,
      maxProjectBytes: 1024 * 1024,
      compressOnClose: false,
      pruneIntervalMs: 60_000,
      drainTimeoutMs: 5000,
    });
    assert.equal(archive.settings.retentionDays, 1, '实例 getter 与 RPC 同一份值');
    assert.equal(archive.drainTimeoutMs, 5000, 'drainTimeoutMs 也有实例 getter 了');

    // 归档不可用：如实失败，绝不回落到前端默认值。
    const withoutArchive = createSerialLogRpcHandler({
      service: { open: async () => null, close: async () => true },
      resolveCallerScope: () => 'proj-settings',
    });
    const missing = await withoutArchive('logs/settings', {}, undefined, undefined);
    assert.equal(missing.ok, false);
    assert.equal(missing.error.code, 'session/log-archive-unavailable');
  } finally {
    cleanup(directory);
  }
});

test('item27 · A4 真实链路：界面设 0 而 Host 构造值 3 时，5 天前的目录必须保留', async () => {
  const directory = tempDir('a4-zero');
  try {
    // Host 构造值是 3（评审给的复现条件）：如果界面不下发 days，Host 会按 3 天删。
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, retentionDays: 3, compressOnClose: false });
    await seedSession(archive, {
      projectKey: 'proj-a4',
      sessionId: 'five-days',
      records: [record(1)],
      closedAt: FIXED_NOW - 5 * DAY_MS,
    });
    const handler = createSerialLogRpcHandler({
      service: { open: async () => null, close: async () => true, listOpenSessionIds: () => [] },
      logArchive: archive,
      resolveCallerScope: () => 'proj-a4',
    });
    // 界面设置：用户在设置里存了 0（不按天删）。
    const storage = memoryStorage();
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ logRetentionDays: 0 }));
    const { logModel } = await bootLogModel({ storage, handler });
    try {
      logModel.openHistoryBrowser();
      await settle();
      const snapshot = logModel.getSnapshot();
      assert.equal(snapshot.logRetentionDays, 0, '设置读出来是 0');
      assert.equal(snapshot.historyBrowser.prune.ok, true);
      assert.equal(snapshot.historyBrowser.prune.requestedDays, 0, '下发的就是界面设置里的 0');
      assert.equal(snapshot.historyBrowser.prune.deleted, 0, '界面设 0 → 一个都不许删（Host 构造值 3 不许生效）');
      assert.equal(
        fs.existsSync(path.join(archive.projectDirectory('proj-a4'), 'five-days')),
        true,
        '5 天前的目录必须保留',
      );
    } finally {
      logModel.dispose();
    }
  } finally {
    cleanup(directory);
  }
});

test('item27 · A4 真实链路：界面设 1 时只删超过 1 天的，2 天前删、当天留', async () => {
  const directory = tempDir('a4-one');
  try {
    // Host 构造值是 30（几乎不删）：只有界面下发 1 才会真的删 2 天前那个。
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, retentionDays: 30, compressOnClose: false });
    await seedSession(archive, { projectKey: 'proj-a4b', sessionId: 'two-days', records: [record(1)], closedAt: FIXED_NOW - 2 * DAY_MS });
    await seedSession(archive, { projectKey: 'proj-a4b', sessionId: 'today', records: [record(2)], closedAt: FIXED_NOW - 1000 });
    const handler = createSerialLogRpcHandler({
      service: { open: async () => null, close: async () => true, listOpenSessionIds: () => [] },
      logArchive: archive,
      resolveCallerScope: () => 'proj-a4b',
    });
    const storage = memoryStorage();
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ logRetentionDays: 1 }));
    const { logModel } = await bootLogModel({ storage, handler });
    try {
      logModel.openHistoryBrowser();
      await settle();
      const prune = logModel.getSnapshot().historyBrowser.prune;
      assert.equal(prune.requestedDays, 1, '下发 1 天');
      assert.equal(prune.deleted, 1, '只删 2 天前那一个');
      assert.equal(prune.expired, 1, '记成「保留期到期」，不是崩溃残留');
      assert.equal(prune.crashed, 0);
      assert.equal(fs.existsSync(path.join(archive.projectDirectory('proj-a4b'), 'two-days')), false);
      assert.equal(fs.existsSync(path.join(archive.projectDirectory('proj-a4b'), 'today')), true, '当天的不许删');
    } finally {
      logModel.dispose();
    }
  } finally {
    cleanup(directory);
  }
});

test('item27 · A4 真实链路：storage 被清空时不下发 days，Host 的 30 天生效，5 天前保留', async () => {
  const directory = tempDir('a4-empty');
  try {
    // Host 构造值是 30 天；存储里没有用户设置。旧实现会把前端默认 3 发出去，
    // 5 天前（>3）的目录会被删——评审实测的那条缺陷。
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, retentionDays: 30, compressOnClose: false });
    const fiveDays = await seedSession(archive, {
      projectKey: 'proj-a4-empty', sessionId: 'five-days', records: [record(1)], closedAt: FIXED_NOW - 5 * DAY_MS,
    });
    const handler = createSerialLogRpcHandler({
      service: { open: async () => null, close: async () => true, listOpenSessionIds: () => [] },
      logArchive: archive,
      resolveCallerScope: () => 'proj-a4-empty',
    });
    const storage = memoryStorage();
    const wire = [];
    const { logModel } = await bootLogModel({ storage, handler, wire });
    try {
      logModel.openHistoryBrowser();
      await settle();
      const snapshot = logModel.getSnapshot();
      assert.equal(wire.length, 1);
      assert.equal('days' in wire[0], false, '存储里没有用户设置 → 请求里不许出现 days');
      assert.equal(snapshot.logRetentionDays, null, '没设置时快照不许是前端默认 3');
      assert.equal(snapshot.logRetentionDaysSource, 'unset');
      assert.equal(snapshot.logRetentionDaysDraft, null, '设置框里是「未设置」（空），不是 3');
      assert.equal(snapshot.historyBrowser.prune.deleted, 0, 'Host 的 30 天不许被前端 3 天覆盖');
      assert.equal(snapshot.historyBrowser.prune.days, 30, '回报的是 Host 生效值');
      assert.equal(fs.existsSync(fiveDays), true, '5 天前的目录必须保留');
    } finally {
      logModel.dispose();
    }
  } finally {
    cleanup(directory);
  }
});

test('item27 · A4 三种情况分开：键不存在 / 键存在且值=3 / 值非法', async () => {
  const makeStorage = (stored) => {
    const storage = memoryStorage();
    if (stored !== null) storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(stored));
    return storage;
  };
  const cases = [
    { label: '键不存在', storage: makeStorage(null), source: 'unset', value: null, days: undefined },
    { label: '键存在且值=3', storage: makeStorage({ logRetentionDays: 3 }), source: 'user', value: 3, days: 3 },
    { label: '值非法', storage: makeStorage({ logRetentionDays: 'abc' }), source: 'invalid', value: null, days: undefined },
    {
      label: 'getItem 抛异常',
      storage: {
        getItem() { throw new Error('storage is gone'); },
        setItem() {},
        removeItem() {},
        clear() {},
      },
      source: 'unreadable',
      value: null,
      days: undefined,
    },
  ];
  for (const item of cases) {
    const directory = tempDir('a4-cases');
    try {
      const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, retentionDays: 30, compressOnClose: false });
      const handler = createSerialLogRpcHandler({
        service: { open: async () => null, close: async () => true, listOpenSessionIds: () => [] },
        logArchive: archive,
        resolveCallerScope: () => 'proj-a4-cases',
      });
      const wire = [];
      const { logModel } = await bootLogModel({ storage: item.storage, handler, wire });
      try {
        logModel.openHistoryBrowser();
        await settle();
        const snapshot = logModel.getSnapshot();
        assert.equal(wire.length, 1, `${item.label}：必须发一次 prune`);
        assert.equal(wire[0].days, item.days, `${item.label}：请求里的 days`);
        assert.equal('days' in wire[0], item.days !== undefined, `${item.label}：days 是否出现`);
        assert.equal(snapshot.logRetentionDaysSource, item.source, `${item.label}：来源`);
        assert.equal(snapshot.logRetentionDays, item.value, `${item.label}：快照值`);
      } finally {
        logModel.dispose();
      }
    } finally {
      cleanup(directory);
    }
  }
});

test('item27 · prune 失败（无会话上下文）如实进快照，不静默', async () => {
  const directory = tempDir('prune-fail');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const handler = createSerialLogRpcHandler({
      service: { open: async () => null, close: async () => true, listOpenSessionIds: () => [] },
      logArchive: archive,
      resolveCallerScope: () => null,
    });
    const browser = new HistoryBrowserModel({
      entries: () => [],
      viewer: new ArchiveViewerModel({ fetchSettings: async () => ({ ok: false, error: { code: 'session/log-archive-unavailable' } }) }),
      pruneLogs: request => handler('logs/prune', request, undefined, undefined),
    });
    const result = await browser.runPrune();
    assert.equal(result.ok, false);
    assert.equal(result.code, 'session/scope-required', '错误码原样带出来，界面据此显示');
    const snapshot = browser.getSnapshot().historyBrowser;
    assert.equal(snapshot.prune.ok, false);
    assert.equal(snapshot.prune.code, 'session/scope-required');
    assert.equal(snapshot.pruneRunning, false);
  } finally {
    cleanup(directory);
  }
});

test('item27 · 分页边界：10 万行从第一页翻到 eof，单页不超过 maxBytes，不整份加载', async () => {
  const directory = tempDir('paged-100k');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const records = [];
    for (let index = 0; index < 100000; index += 1) records.push(record(index));
    const sessionDirectory = await seedSession(archive, {
      projectKey: 'proj-paged',
      sessionId: 'huge',
      records,
    });
    const totalBytes = fs.statSync(path.join(sessionDirectory, 'lines.ndjson')).size;
    assert.ok(totalBytes > 4 * 1024 * 1024, `样本要够大才有意义（实际 ${totalBytes} B）`);

    const pageBytes = 64 * 1024;
    const requested = [];
    let peakResidentLines = 0;
    const viewer = new ArchiveViewerModel({
      pageBytes,
      fetchPage: async (request) => {
        requested.push(request);
        const result = await archive.read({
          projectKey: 'proj-paged',
          sessionId: request.sessionId,
          offsetBytes: request.offsetBytes,
          maxBytes: request.maxBytes,
        });
        return { ok: true, value: result };
      },
    });
    await viewer.open({ sessionId: 'huge', directoryName: 'huge' });
    for (let guard = 0; guard < 500 && !viewer.getSnapshot().eof; guard += 1) {
      await viewer.loadMore();
      peakResidentLines = Math.max(peakResidentLines, viewer.getSnapshot().lines.length);
    }
    const snapshot = viewer.getSnapshot();
    assert.equal(snapshot.eof, true, '必须能翻到末尾');
    assert.ok(requested.length > 1, `必须真的分页（请求数 ${requested.length}）`);
    for (const request of requested) {
      assert.ok(request.maxBytes <= pageBytes, '每次只按固定页大小要，绝不「先整份」');
    }
    // Host 的页尾对齐到换行，所以一页最多比 maxBytes 多出一整行；用最长的单行做上界，
    // 而不是凭空给一个「差不多」的宽容值。
    const longestLine = Math.max(...records.map(item => Buffer.byteLength(`${JSON.stringify(item)}\n`, 'utf8')));
    assert.ok(
      snapshot.maxPageBytes <= pageBytes + longestLine,
      `单页最大字节 ${snapshot.maxPageBytes} 必须 <= ${pageBytes} + 一行 ${longestLine}`,
    );
    assert.ok(snapshot.maxPageBytes < totalBytes / 4, `单页 ${snapshot.maxPageBytes} B 远小于整份 ${totalBytes} B`);
    assert.ok(peakResidentLines <= MAX_VIEWER_LINES, '内存里最多保留 MAX_VIEWER_LINES 行');
    assert.equal(snapshot.pagesLoaded, requested.length);
    assert.equal(snapshot.nextOffsetBytes, totalBytes, '翻到底就是文件末尾');
    assert.ok(snapshot.droppedOldest > 0, '超出上限时丢最旧的，而不是无限涨');
    // 每行只读一次：最后一个 offset 一定等于文件总字节。
    assert.equal(snapshot.badLines, 0);
  } finally {
    cleanup(directory);
  }
});

test('item27 · 拒绝整份加载：一次只发一个分页请求，eof 之后不再请求', async () => {
  const host = pagedHost([
    { offset: 0, body: '{"t":1,"s":"rx","x":"a\\n"}\n', eof: false },
    { offset: 34, body: '{"t":2,"s":"rx","x":"b\\n"}\n', eof: true },
  ], { maxBytes: 1024 });
  const viewer = new ArchiveViewerModel({ pageBytes: 1024, fetchPage: host.fetchPage });
  await viewer.open({ sessionId: 's', directoryName: 's' });
  assert.equal(host.calls.length, 1, '打开只读第一页');
  assert.equal(viewer.getSnapshot().lines.length, 1);
  await viewer.loadMore();
  assert.equal(host.calls.length, 2);
  assert.equal(viewer.getSnapshot().eof, true);
  await viewer.loadMore();
  await viewer.loadMore();
  assert.equal(host.calls.length, 2, 'eof 之后滚动到底部不许再打 Host');
  assert.equal(host.calls[0].maxBytes, 1024);
});

test('item27 · 坏行跳过：分页里撕裂写留下的坏行被跳过并计数，前后行照常显示', async () => {
  const directory = tempDir('bad-lines');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const good1 = JSON.stringify(record(1));
    const good2 = JSON.stringify(record(2));
    await seedSession(archive, {
      projectKey: 'proj-bad',
      sessionId: 'torn',
      records: [good1, '{"t":3,"s":"rx","x":"torn', 'not-json-at-all', good2],
    });
    const viewer = new ArchiveViewerModel({
      fetchPage: request => archive.read({
        projectKey: 'proj-bad',
        sessionId: request.sessionId,
        offsetBytes: request.offsetBytes,
        maxBytes: request.maxBytes,
      }).then(value => ({ ok: true, value })),
    });
    await viewer.open({ sessionId: 'torn', directoryName: 'torn' });
    const snapshot = viewer.getSnapshot();
    assert.equal(snapshot.lines.length, 2, '两条好行都在');
    assert.deepEqual(snapshot.lines.map(line => line.text), ['line-1', 'line-2']);
    assert.equal(snapshot.badLines, 2, '两条坏行都被计数');
    assert.equal(snapshot.eof, true);
    // 坏行不影响行号：第二条好行仍然是文件里的第 2 行。
    assert.deepEqual(snapshot.lines.map(line => line.index), [1, 2]);
  } finally {
    cleanup(directory);
  }
});

test('item27 · 过滤：按行号区间与按来源各一次，都是客户端过滤、不额外发请求', async () => {
  const pages = [{
    offset: 0,
    body: [
      record(1, 'rx', 'boot'),
      record(2, 'tx', 'AT'),
      record(3, 'flash', 'writing'),
      record(4, 'sys', 'agent'),
      record(5, 'rx', 'ok'),
    ].map(item => `${JSON.stringify(item)}\n`).join(''),
    eof: true,
  }];
  const host = pagedHost(pages, { maxBytes: 4096 });
  const viewer = new ArchiveViewerModel({ pageBytes: 4096, fetchPage: host.fetchPage });
  await viewer.open({ sessionId: 's', directoryName: 's' });
  assert.equal(host.calls.length, 1);

  viewer.setSourceFilter('rx');
  assert.deepEqual(viewer.selectVisibleLines().map(line => line.text), ['boot', 'ok']);
  viewer.setSourceFilter('tx');
  assert.deepEqual(viewer.selectVisibleLines().map(line => line.text), ['AT']);
  viewer.setSourceFilter(null);
  viewer.setLineRange(2, 3);
  assert.deepEqual(viewer.selectVisibleLines().map(line => line.text), ['AT', 'writing']);
  assert.deepEqual(viewer.selectVisibleLines().map(line => line.index), [2, 3], '行号是文件里的，不随过滤重排');
  viewer.setLineRange(4, null);
  assert.deepEqual(viewer.selectVisibleLines().map(line => line.text), ['agent', 'ok']);
  // 来源 + 区间叠加
  viewer.setSourceFilter('rx');
  assert.deepEqual(viewer.selectVisibleLines().map(line => line.text), ['ok']);
  assert.equal(host.calls.length, 1, '过滤不额外请求 Host（过滤是客户端做的）');
});

test('item27 · ~n 目录：同名会话重启产生的多个目录分别显示、都能打开', async () => {
  const directory = tempDir('tilde');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    await seedSession(archive, { projectKey: 'proj-tilde', sessionId: 'serial-log-1', records: [record(1, 'rx', 'first')] });
    await seedSession(archive, { projectKey: 'proj-tilde', sessionId: 'serial-log-1', directoryName: 'serial-log-1~2', records: [record(2, 'rx', 'second')] });
    await seedSession(archive, { projectKey: 'proj-tilde', sessionId: 'serial-log-1', directoryName: 'serial-log-1~3', records: [record(3, 'rx', 'third')] });

    const sessions = await archive.listSessions({ projectKey: 'proj-tilde' });
    assert.deepEqual(sessions.map(item => item.directoryName).sort(), ['serial-log-1', 'serial-log-1~2', 'serial-log-1~3']);
    for (const item of sessions) {
      assert.equal(item.sessionId, 'serial-log-1', 'meta 里的 sessionId 是真实 id');
      assert.equal(item.fileKind, 'ndjson');
      assert.ok(item.bytes > 0);
    }

    const browser = new HistoryBrowserModel({
      entries: () => [{ key: 'serial:a', transport: 'serial', lastSessionId: 'serial-log-1' }],
      listLogSessions: async () => ({ ok: true, value: { sessions } }),
    });
    await browser.refreshLogArchive();
    const rows = browser.archiveRowsFor({ key: 'serial:a', transport: 'serial', lastSessionId: 'serial-log-1' });
    assert.equal(rows.length, 3, '三个目录三行，不许合并成一行');
    assert.deepEqual(rows.map(row => row.directoryName).sort(), ['serial-log-1', 'serial-log-1~2', 'serial-log-1~3']);
    for (const row of rows) assert.equal(row.status.state, 'archived');

    // 每个目录都能打开，且读到的是**它自己**的内容（不带 directoryName 只会读到最新那份）。
    const seenText = [];
    for (const row of rows) {
      const viewer = new ArchiveViewerModel({
        fetchPage: request => archive.read({
          projectKey: 'proj-tilde',
          sessionId: request.sessionId,
          directoryName: request.directoryName,
          offsetBytes: request.offsetBytes,
          maxBytes: request.maxBytes,
        }).then(value => ({ ok: true, value })),
      });
      await viewer.open({ sessionId: row.sessionId, directoryName: row.directoryName });
      const texts = viewer.getSnapshot().lines.map(line => line.text);
      assert.equal(texts.length, 1, `${row.directoryName} 能打开`);
      assert.ok(['first', 'second', 'third'].includes(texts[0]));
      seenText.push(texts[0]);
    }
    assert.deepEqual([...seenText].sort(), ['first', 'second', 'third'], '三份内容各不相同，不许都读成最新那份');

    // 目录名与 sessionId 对不上必须拒绝，而不是悄悄读别人的会话。
    const wrong = await archive.read({
      projectKey: 'proj-tilde',
      sessionId: 'serial-log-1',
      directoryName: 'serial-log-2~2',
      offsetBytes: 0,
      maxBytes: 1024,
    }).then(() => null, (error) => error);
    assert.equal(wrong?.code, 'session/validation-failed');
  } finally {
    cleanup(directory);
  }
});

test('item27 · 落盘状态四态：有文件 / 无文件 / 已删除（带原因）/ 无记录', async () => {
  const directory = tempDir('status');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    await seedSession(archive, { projectKey: 'proj-status', sessionId: 'with-file', records: [record(1)] });
    const emptyDirectory = path.join(archive.projectDirectory('proj-status'), 'empty');
    fs.mkdirSync(emptyDirectory, { recursive: true });
    fs.writeFileSync(path.join(emptyDirectory, 'meta.json'), `${JSON.stringify({
      sessionId: 'empty', kind: 'serial', path: 'COM18', baudRate: 115200, createdAt: FIXED_NOW, closedAt: FIXED_NOW,
    })}\n`, 'utf8');

    const sessions = await archive.listSessions({ projectKey: 'proj-status' });
    const browser = new HistoryBrowserModel({
      entries: () => [],
      listLogSessions: async () => ({ ok: true, value: { sessions } }),
    });
    await browser.refreshLogArchive();
    assert.equal(browser.archiveStatusOf('with-file', 'with-file').state, 'archived');
    assert.equal(browser.archiveStatusOf('empty', 'empty').state, 'none', '目录在、没文件 = 无文件');

    // 从没见过的会话 → 「无记录」，不是「无文件」（那是把「不知道」说成事实）。
    const unseen = browser.archiveRowsFor({ key: 'serial:gone', transport: 'serial', lastSessionId: 'gone' });
    assert.equal(unseen.length, 1);
    assert.equal(unseen[0].status.state, 'unrecorded');
  } finally {
    cleanup(directory);
  }
});

test('item27 · 逐目录删除原因照抄 Host：4 目录混合（保留 + 容量 + 崩溃残留 + 保留不动）', async () => {
  const storage = memoryStorage();
  const keep = {
    sessionId: 'keep-1', directoryName: 'keep-1', directoryIndex: 0, fileKind: 'ndjson',
    bytes: 400, createdAt: FIXED_NOW, closedAt: FIXED_NOW,
  };
  let sessions = [
    { sessionId: 'ret-1', directoryName: 'ret-1', directoryIndex: 0, fileKind: 'ndjson', bytes: 100, createdAt: FIXED_NOW, closedAt: FIXED_NOW },
    { sessionId: 'cap-1', directoryName: 'cap-1', directoryIndex: 0, fileKind: 'ndjson', bytes: 200, createdAt: FIXED_NOW, closedAt: FIXED_NOW },
    { sessionId: 'crash-1', directoryName: 'crash-1', directoryIndex: 0, fileKind: 'ndjson', bytes: 300, createdAt: FIXED_NOW, closedAt: null },
    keep,
  ];
  // Host 判定：ret-1 保留期到期、cap-1 容量淘汰、crash-1 崩溃残留清理；keep-1 不动。
  // 顺序故意打乱，且和「先崩溃再容量再保留」的旧配额顺序不同——照抄才可能对。
  const hostRemoved = [
    { directoryName: 'crash-1', reason: 'crash-residue' },
    { directoryName: 'ret-1', reason: 'retention' },
    { directoryName: 'cap-1', reason: 'capacity' },
  ];
  const first = new HistoryBrowserModel({
    entries: () => [],
    listLogSessions: async () => ({ ok: true, value: { sessions } }),
    deletedLedger: new SerialLogDeletedLedger(storage),
    now: () => FIXED_NOW,
    pruneLogs: async () => {
      sessions = [keep];
      return {
        ok: true,
        value: {
          deleted: 3, evicted: 1, crashed: 1, freedBytes: 600, days: 3, errors: [], removed: hostRemoved,
        },
      };
    },
  });
  await first.refreshLogArchive();
  assert.equal(Object.keys(first.getSnapshot().historyBrowser.logArchiveIndex).length, 4, '清理前必须看见 4 个目录');
  const summary = await first.runPrune();
  assert.equal(summary.removed.length, 3, 'Host 逐目录原因必须原样带进快照');
  assert.equal(summary.deleted, summary.removed.length, 'deleted 与 removed.length 必须自洽');
  await settle();

  const statusOf = name => first.archiveStatusOf(name, name);
  assert.deepEqual(
    Object.fromEntries(['ret-1', 'cap-1', 'crash-1'].map(name => [name, statusOf(name).reason])),
    { 'ret-1': 'retention', 'cap-1': 'capacity', 'crash-1': 'crash-residue' },
    '每个目录的原因必须等于 Host 的 removed[].reason（不是按顺序猜）',
  );
  for (const name of ['ret-1', 'cap-1', 'crash-1']) assert.equal(statusOf(name).state, 'deleted');
  assert.equal(statusOf('keep-1').state, 'archived', '没被删的目录不许出现在台账里');

  // 关键：**换一个模型实例**（= 刷新页面/新开窗口），台账从 localStorage 读回，原因仍在。
  const second = new HistoryBrowserModel({
    entries: () => [],
    listLogSessions: async () => ({ ok: true, value: { sessions: [keep] } }),
    deletedLedger: new SerialLogDeletedLedger(storage),
  });
  await second.refreshLogArchive();
  const reloaded = second.archiveStatusOf('crash-1', 'crash-1');
  assert.equal(reloaded.state, 'deleted', '刷新之后仍然是「已删除」，不许退回「无文件」');
  assert.equal(reloaded.reason, 'crash-residue', '刷新之后逐目录原因仍在');
  assert.equal(second.archiveStatusOf('never-seen', 'never-seen').state, 'unrecorded', '没记录的说「无记录」');
});

test('item27 · RPC 链路：logs/prune 的 removed 逐目录透传到前端（真实 handler + 真实归档）', async () => {
  const directory = tempDir('removed-rpc');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, retentionDays: 30, compressOnClose: false });
    const projectKey = 'proj-removed-rpc';
    const crash = await seedSession(archive, {
      projectKey, sessionId: 'crash-old', records: [record(1)], closedAt: FIXED_NOW - 4 * DAY_MS,
    });
    // 崩溃形态：closedAt=null，目录 mtime 4 天前（> max(days,1天)）。
    const metaPath = path.join(crash, 'meta.json');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    meta.closedAt = null;
    fs.writeFileSync(metaPath, `${JSON.stringify(meta)}\n`, 'utf8');
    const when = new Date(FIXED_NOW - 4 * DAY_MS);
    fs.utimesSync(crash, when, when);
    await seedSession(archive, { projectKey, sessionId: 'ret-5d', records: [record(2)], closedAt: FIXED_NOW - 5 * DAY_MS });
    await seedSession(archive, { projectKey, sessionId: 'cap-1d', records: [record(3)], closedAt: FIXED_NOW - 1 * DAY_MS });
    const kept = await seedSession(archive, { projectKey, sessionId: 'keep-today', records: [record(4)], closedAt: FIXED_NOW - 1000 });
    const bytesOf = dir => fs.readdirSync(dir)
      .filter(name => fs.statSync(path.join(dir, name)).isFile())
      .reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
    const maxProjectBytes = bytesOf(kept);
    const capacityArchive = new SerialLogArchive({
      directory, now: () => FIXED_NOW, retentionDays: 30, maxProjectBytes, compressOnClose: false,
    });
    const handler = createSerialLogRpcHandler({
      service: { open: async () => null, close: async () => true, listOpenSessionIds: () => [] },
      logArchive: capacityArchive,
      resolveCallerScope: () => projectKey,
    });
    const withScope = payload => ({ dshSessionId: 'ds-a4', ...payload });
    const browser = new HistoryBrowserModel({
      entries: () => [],
      listLogSessions: payload => handler('logs/sessions', withScope(payload), undefined, undefined),
      pruneLogs: payload => handler('logs/prune', withScope(payload), undefined, undefined),
      readRetentionDays: () => 3,
      deletedLedger: new SerialLogDeletedLedger(memoryStorage()),
      now: () => FIXED_NOW,
    });
    await browser.refreshLogArchive();
    const summary = await browser.runPrune();
    await settle();
    assert.equal(summary.ok, true);
    assert.equal(summary.deleted, 3);
    assert.equal(summary.deleted, summary.removed.length, 'RPC 之后 deleted 与 removed.length 仍自洽');
    assert.deepEqual(
      Object.fromEntries(summary.removed.map(item => [item.directoryName, item.reason])),
      { 'crash-old': 'crash-residue', 'ret-5d': 'retention', 'cap-1d': 'capacity' },
      'RPC 不许把 removed 丢掉',
    );
    assert.deepEqual(
      Object.fromEntries(['crash-old', 'ret-5d', 'cap-1d'].map(name => [name, browser.archiveStatusOf(name, name).reason])),
      { 'crash-old': 'crash-residue', 'ret-5d': 'retention', 'cap-1d': 'capacity' },
      '前端逐目录原因 = Host',
    );
    assert.equal(browser.archiveStatusOf('keep-today', 'keep-today').state, 'archived');
  } finally {
    cleanup(directory);
  }
});

test('item27 · 旧 Host 没有 removed 字段：逐目录写「原因未知」，不按顺序猜', async () => {
  const storage = memoryStorage();
  let sessions = [
    { sessionId: 'a', directoryName: 'a', directoryIndex: 0, fileKind: 'ndjson', bytes: 100, createdAt: FIXED_NOW, closedAt: FIXED_NOW },
    { sessionId: 'b', directoryName: 'b', directoryIndex: 0, fileKind: 'ndjson', bytes: 200, createdAt: FIXED_NOW, closedAt: null },
  ];
  const browser = new HistoryBrowserModel({
    entries: () => [],
    listLogSessions: async () => ({ ok: true, value: { sessions } }),
    deletedLedger: new SerialLogDeletedLedger(storage),
    now: () => FIXED_NOW,
    // 旧 Host：有 deleted/crashed/evicted 汇总，但没有逐目录的 removed。
    pruneLogs: async () => {
      sessions = [];
      return { ok: true, value: { deleted: 2, evicted: 1, crashed: 1, freedBytes: 300, days: 3, errors: [] } };
    },
  });
  await browser.refreshLogArchive();
  const summary = await browser.runPrune();
  assert.equal(summary.removedSupported, false);
  assert.equal(summary.removed.length, 0);
  await settle();
  assert.equal(browser.archiveStatusOf('a', 'a').reason, 'unknown', '没有 Host 原因就是 unknown');
  assert.equal(browser.archiveStatusOf('b', 'b').reason, 'unknown', '不许把 crashed 顺序套到某个目录上');
});

test('item27 · 台账里没有原因时写「无记录原因」，不编一个「过期删除」', async () => {
  const storage = memoryStorage();
  // 手写一条旧台账：有删除记录，但 reason 字段缺失。
  storage.setItem('dsh.serial-log.deleted-log-ledger.v1', JSON.stringify({
    legacy: { bytes: 512, sessionId: 'legacy', at: FIXED_NOW },
  }));
  const browser = new HistoryBrowserModel({
    entries: () => [],
    listLogSessions: async () => ({ ok: true, value: { sessions: [] } }),
    deletedLedger: new SerialLogDeletedLedger(storage),
  });
  await browser.refreshLogArchive();
  const status = browser.archiveStatusOf('legacy', 'legacy');
  assert.equal(status.state, 'deleted', '台账里有这条，确实是删掉的');
  assert.equal(status.reason, 'unknown', '原因缺失就是 unknown，不许猜成 retention');
  assert.equal(status.bytes, 512);
});

test('item27 · 客户端没有猜天数：用户设置读不出来时不下发 days（Host 用自己生效的值）', async () => {
  const calls = [];
  const browser = new HistoryBrowserModel({
    entries: () => [],
    viewer: new ArchiveViewerModel({
      fetchSettings: async () => ({ ok: false, error: { code: 'session/log-archive-unavailable', message: 'nope' } }),
    }),
    // 没有设置源 = 读不到用户设置。
    pruneLogs: async (request) => {
      calls.push({ ...request });
      return { ok: true, value: { deleted: 0, freedBytes: 0, days: 0, errors: [] } };
    },
  });
  await browser.viewer.refreshSettings();
  assert.equal(browser.viewer.getSettings(), null, '读不到就是 null，不许填默认值');
  assert.equal(browser.viewer.getSnapshot().settingsError.includes('session/log-archive-unavailable'), true);
  await browser.runPrune();
  assert.equal(calls[0].dryRun, false);
  assert.equal(calls[0].days, undefined, '不知道天数时不下发 days（Host 用自己生效的值）');
});

test('item27 · 用户设置里的天数优先：设置 7 时下发的就是 7，即使 Host 生效值是 3', async () => {
  const calls = [];
  let userDays = 7;
  const browser = new HistoryBrowserModel({
    entries: () => [],
    viewer: new ArchiveViewerModel({
      fetchSettings: async () => ({ ok: true, value: { settings: { retentionDays: 3 } } }),
    }),
    readRetentionDays: () => userDays,
    pruneLogs: async (request) => {
      calls.push({ ...request });
      return { ok: true, value: { deleted: 0, freedBytes: 0, days: request.days, errors: [] } };
    },
  });
  await browser.runPrune();
  assert.equal(calls[0].days, 7, '用户设置覆盖 Host 构造值');
  const prune = browser.getSnapshot().historyBrowser.prune;
  assert.equal(prune.requestedDays, 7);
  assert.equal(prune.days, 7, 'Host 回报的生效天数');
  userDays = 0;
  await browser.runPrune();
  assert.equal(calls[1].days, 0, '0 是合法值（不按天删），不是「没设置」');
});

test('item27 · parsePageRecords：base64 按 UTF-8 解，中文不碎、坏行计数', () => {
  const body = [
    `${JSON.stringify({ t: 1, s: 'rx', x: '温度 25℃\n' })}\n`,
    'broken\n',
    `${JSON.stringify({ t: 2, s: 'sys', x: 'agent\n' })}\n`,
  ].join('');
  const parsed = parsePageRecords(Buffer.from(body, 'utf8').toString('base64'));
  assert.deepEqual(parsed.records.map(item => item.x), ['温度 25℃\n', 'agent\n']);
  assert.deepEqual(parsed.records.map(item => item.s), ['rx', 'sys']);
  assert.equal(parsed.badLines, 1);
});

/**
 * 双闸门（行数 + 估算字节）的四组自证。
 *
 * 全部用**默认/显式上限**直接跑模型，不依赖「4 万行」的体量：闸门的边界必须能用
 * 小上限逼出来，否则每次验收都要灌几百 MB 才能证明一行代码。
 */

/** 一条长行的一页（ASCII，`body.length` 就是字节数，`nextOffsetBytes` 可以照着推）。 */
function longLinePage(offset, index, chars) {
  const body = `${JSON.stringify({ t: FIXED_NOW + index, s: 'rx', x: `${'X'.repeat(chars)}\n` })}\n`;
  return { offset, body };
}

/** 把若干条长行拼成假 Host 的页表：一次翻一页。 */
function longLinePages(count, chars) {
  const pages = [];
  let offset = 0;
  for (let index = 0; index < count; index += 1) {
    const page = longLinePage(offset, index + 1, chars);
    pages.push(page);
    offset += page.body.length;
  }
  return pages;
}

test('item27 · 驻留双闸门默认值：行 40000 不动，字节 16 MiB，且按 UTF-16 的 2×length 估', () => {
  assert.equal(MAX_VIEWER_LINES, 40000, '行数闸门的默认值保持不变');
  assert.equal(MAX_VIEWER_BYTES, 16 * 1024 * 1024, '字节闸门必须有默认值（16 MiB）');
  // 口径：JS 字符串在 V8 里是 UTF-16，每个码元 2 字节。中文 1 字 = 2 字节，
  // 不是 UTF-8 的 3 字节，更不是「1 个字符 = 1 字节」。
  assert.equal(estimateViewerLineBytes({ text: '中' }), 2, '一个 CJK 字符按 2 字节计（UTF-16）');
  assert.equal(estimateViewerLineBytes({ text: '中文ab' }), 8, '4 个码元 × 2 字节');
  assert.equal(estimateViewerLineBytes({}), 0, '没有文本就是 0 字节，不是 NaN');
  const viewer = new ArchiveViewerModel({});
  const snapshot = viewer.getSnapshot();
  assert.equal(snapshot.residentLimit, MAX_VIEWER_LINES);
  assert.equal(snapshot.residentLimitBytes, MAX_VIEWER_BYTES);
  assert.equal(snapshot.residentBytes, 0, '空查看器 0 字节');
});

test('item27 · 字节闸门：100 KB 长行灌入，在 16 MiB 处停下（记账字节 = 逐行 2×length）', async () => {
  const chars = 100 * 1024;                      // 一行 102400 个码元
  const perLine = estimateViewerLineBytes({ text: 'X'.repeat(chars) });
  assert.equal(perLine, 204800, '一行 100 KB 文本按 UTF-16 记 200 KB');
  const pages = longLinePages(90, chars);          // 90 行 = 18.4 MiB 文本，必然撞字节闸门
  const host = pagedHost(pages, { maxBytes: 256 * 1024 });
  const viewer = new ArchiveViewerModel({ fetchPage: host.fetchPage });
  await viewer.open({ sessionId: 'long', directoryName: 'long' });
  for (let guard = 0; guard < 100 && !viewer.getSnapshot().eof && viewer.getSnapshot().pagesLoaded < 90; guard += 1) {
    await viewer.loadMore();
  }
  const snapshot = viewer.getSnapshot();
  assert.equal(snapshot.pagesLoaded, 90, '90 页都读过了（闸门只释放旧行，不拦读取）');
  // 16 MiB / 200 KB = 81.92 → 只能驻留 81 行。
  assert.equal(snapshot.loadedLines, 81, `实际驻留 ${snapshot.loadedLines} 行`);
  assert.equal(snapshot.residentBytes, 81 * perLine, `实际驻留字节 ${snapshot.residentBytes}`);
  assert.ok(snapshot.residentBytes <= MAX_VIEWER_BYTES, '驻留字节必须 ≤ 上限');
  assert.ok(
    snapshot.residentBytes + perLine > MAX_VIEWER_BYTES,
    '再多留一行就会超限——说明确实「停在上限处」，不是提前收手',
  );
  // 与「估算」对照的「实际」：独立把驻留行的 2×length 再加一遍，必须与记账值逐字节相等。
  const actualUtf16Bytes = snapshot.lines.reduce((sum, line) => sum + line.text.length * 2, 0);
  assert.equal(actualUtf16Bytes, snapshot.residentBytes, '记账字节 = 逐行 2×length 的实际和');
  assert.equal(snapshot.lines.reduce((sum, line) => sum + line.text.length, 0), 81 * chars, '驻留字符数 81×102400');
  assert.equal(snapshot.droppedOldest, 9, '90 行里丢掉最旧的 9 行');
  assert.equal(snapshot.coverageLimited, true, '到限必须给出「只覆盖最近部分」的事实');
  assert.ok(snapshot.loadedLines < MAX_VIEWER_LINES, '这一场是字节闸门单独触发，行闸门远没到');
});

test('item27 · 释放顺序：双闸门都从最旧的行开始丢（逐页给出行号序列）', async () => {
  // ① 行闸门：上限 4 行，字节上限放到无穷，喂 6 页（一行一页），逐页记驻留行号。
  const linePages = longLinePages(6, 10);
  const lineHost = pagedHost(linePages, { maxBytes: 1024 });
  const byLine = new ArchiveViewerModel({
    fetchPage: lineHost.fetchPage,
    maxResidentLines: 4,
    maxResidentBytes: Number.MAX_SAFE_INTEGER,
  });
  await byLine.open({ sessionId: 'order-lines', directoryName: 'order-lines' });
  const lineSequence = [byLine.getSnapshot().lines.map(line => line.index)];
  while (byLine.getSnapshot().pagesLoaded < 6) {
    await byLine.loadMore();
    lineSequence.push(byLine.getSnapshot().lines.map(line => line.index));
  }
  assert.deepEqual(
    lineSequence,
    [[1], [1, 2], [1, 2, 3], [1, 2, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]],
    '行闸门：从头丢，保留的是最新的连续尾段（4 行满了之后每来一条丢最旧一条）',
  );
  assert.equal(byLine.getSnapshot().droppedOldest, 2);

  // ② 字节闸门：每行 10 个码元 = 20 B，上限 60 B 只能驻留 3 行，喂 5 页。
  const bytePages = longLinePages(5, 10);
  const byteHost = pagedHost(bytePages, { maxBytes: 1024 });
  const byBytes = new ArchiveViewerModel({
    fetchPage: byteHost.fetchPage,
    maxResidentLines: 1000,
    maxResidentBytes: 60,
  });
  await byBytes.open({ sessionId: 'order-bytes', directoryName: 'order-bytes' });
  const byteSequence = [byBytes.getSnapshot().lines.map(line => line.index)];
  while (byBytes.getSnapshot().pagesLoaded < 5) {
    await byBytes.loadMore();
    byteSequence.push(byBytes.getSnapshot().lines.map(line => line.index));
  }
  assert.deepEqual(byteSequence, [[1], [1, 2], [1, 2, 3], [2, 3, 4], [3, 4, 5]], '字节闸门：同样是丢掉最旧的，保留最新尾段');
  assert.equal(byBytes.getSnapshot().droppedOldest, 2);
  assert.equal(byBytes.getSnapshot().residentBytes, 60, '3 行 × 20 B');
});

test('item27 · 两道闸门各自单独生效：只撞行数时字节远未到限，只撞字节时行数远未到限', async () => {
  // ① 只撞行闸门：上限 5 行，字节上限给到默认 16 MiB 的量级（远未到）。
  const linePages = longLinePages(8, 10);
  const lineHost = pagedHost(linePages, { maxBytes: 1024 });
  const lineOnly = new ArchiveViewerModel({
    fetchPage: lineHost.fetchPage,
    maxResidentLines: 5,
    maxResidentBytes: MAX_VIEWER_BYTES,
  });
  await lineOnly.open({ sessionId: 'gate-lines', directoryName: 'gate-lines' });
  while (lineOnly.getSnapshot().pagesLoaded < 8) await lineOnly.loadMore();
  const lineSnapshot = lineOnly.getSnapshot();
  assert.equal(lineSnapshot.loadedLines, 5, '驻留行数正好撞到行闸门');
  assert.equal(lineSnapshot.residentBytes, 100, '5 行 × 20 B');
  assert.ok(lineSnapshot.residentBytes * 1000 < MAX_VIEWER_BYTES, '字节闸门离得很远，不是它触发的');

  // ② 只撞字节闸门：行数上限保持默认 40000，字节上限 100 B（只能 5 行）。
  const bytePages = longLinePages(8, 10);
  const byteHost = pagedHost(bytePages, { maxBytes: 1024 });
  const byteOnly = new ArchiveViewerModel({
    fetchPage: byteHost.fetchPage,
    maxResidentLines: MAX_VIEWER_LINES,
    maxResidentBytes: 100,
  });
  await byteOnly.open({ sessionId: 'gate-bytes', directoryName: 'gate-bytes' });
  while (byteOnly.getSnapshot().pagesLoaded < 8) await byteOnly.loadMore();
  const byteSnapshot = byteOnly.getSnapshot();
  assert.equal(byteSnapshot.loadedLines, 5, '字节闸门把行数压在 5');
  assert.equal(byteSnapshot.residentBytes, 100, '驻留字节正好到上限');
  assert.ok(byteSnapshot.loadedLines < MAX_VIEWER_LINES, '行闸门离得很远，不是它触发的');
  assert.equal(byteSnapshot.droppedOldest, 3);
});

test('item27 · SerialLogModel 接线：logs/sessions、logs/read、logs/prune 都带调用方作用域', async () => {
  const seen = [];
  const portModel = {
    getSnapshot: () => ({ status: 'idle', ports: [], error: null, selectedStableId: null, lastUpdated: null }),
    subscribe: () => () => {},
    refresh: async () => {},
  };
  const model = new SerialLogModel({
    portModel,
    dshSessionId: 'ds-27',
    openSession: async () => ({ ok: true }),
    closeSession: async () => ({ ok: true }),
    openWebSocket: () => ({ addEventListener() {}, removeEventListener() {}, send() {}, close() {} }),
    listLogSessions: async (request) => {
      seen.push({ endpoint: 'logs/sessions', request });
      return { ok: true, value: { sessions: [] } };
    },
    readLogPage: async (request) => {
      seen.push({ endpoint: 'logs/read', request });
      return { ok: true, value: { bytes: Buffer.from(`${JSON.stringify({ t: 1, s: 'rx', x: 'hi\n' })}\n`).toString('base64'), eof: true, badLines: 0, nextOffsetBytes: 60 } };
    },
    pruneLogs: async (request) => {
      seen.push({ endpoint: 'logs/prune', request });
      return { ok: true, value: { deleted: 0, freedBytes: 0, days: 3, errors: [] } };
    },
    logSettings: async (request) => {
      seen.push({ endpoint: 'logs/settings', request });
      return { ok: true, value: { settings: { retentionDays: 3 } } };
    },
  });
  try {
    await model.openLogViewer({ sessionId: 'serial-log-1', directoryName: 'serial-log-1~2' });
    assert.equal(seen.some(item => item.endpoint === 'logs/read'), true);
    await model.loadMoreLogLines();
    const snapshot = model.getSnapshot();
    assert.equal(snapshot.logViewer.open, true);
    assert.equal(snapshot.logViewer.target.directoryName, 'serial-log-1~2');
    assert.equal(snapshot.logViewerLines.length, 1);
    assert.equal(snapshot.logViewerLines[0].text, 'hi');
    for (const item of seen) {
      assert.equal(item.request.dshSessionId, 'ds-27', `${item.endpoint} 必须带 dshSessionId，Host 才能推出项目`);
    }
    model.closeLogViewer();
    assert.equal(model.getSnapshot().logViewer.open, false);
  } finally {
    model.dispose();
  }
});

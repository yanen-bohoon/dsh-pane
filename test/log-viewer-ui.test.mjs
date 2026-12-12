import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boot,
  byClass,
  findAll,
  flattenText,
  makeRouter,
  prepare,
  renderPanel,
  textOf,
} from './client-harness.mjs';
import { zh } from '../client-src/lib/i18n.js';
import { MAX_VIEWER_BYTES, MAX_VIEWER_LINES } from '../client-src/model/archive-viewer-model.js';

/**
 * item 27 的界面层自证：历史列表上的落盘状态、查看器、prune 提示、设置项。
 *
 * 这里走真实的面板渲染（`renderPanel`），而不是直接调模型：验收要求「界面上能看见」
 * 的东西，只有渲染出来的树才算数。
 */

const PROJECT_KEY = 'io-workbench-default';

/** 一条落盘过的串口历史（`lines` 非空才会出现在历史列表里）。 */
function serialHistoryEntry(overrides = {}) {
  return {
    key: 'serial:serial-log-1',
    transport: 'serial',
    origin: 'human',
    label: 'COM18',
    path: 'COM18',
    stableId: 'COM18',
    dshSessionId: '',
    projectKey: PROJECT_KEY,
    lastSessionId: 'serial-log-1',
    createdAt: Date.parse('2025-03-10T08:00:00.000Z'),
    lastUsedAt: Date.parse('2025-03-10T08:05:00.000Z'),
    archivedAt: Date.parse('2025-03-10T08:06:00.000Z'),
    lines: [{ text: 'boot ok', hostTime: Date.parse('2025-03-10T08:00:01.000Z'), source: null, kind: 'rx' }],
    ...overrides,
  };
}

function storageWithHistory(entry) {
  const state = new Map();
  return {
    getItem(key) {
      if (key === 'dsh.serial-log.session-history.v1') return JSON.stringify([entry]);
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

/** 历史列表要显示 SSH/COM 两组，这里给一条 SSH 记录让「串口行」不至于被当成唯一来源。 */
function routerWithLogs({ sessions = [], prune = { ok: true, value: { deleted: 0, freedBytes: 0, days: 3, errors: [] } }, page = null, settings = { ok: true, value: { settings: { retentionDays: 3 } } } } = {}) {
  return makeRouter({
    'serialLog/session/list': { ok: true, value: { projectKey: PROJECT_KEY, sessions: [] } },
    'serialLog/logs/sessions': () => ({ ok: true, value: { sessions } }),
    'serialLog/logs/prune': () => prune,
    'serialLog/logs/settings': () => settings,
    'serialLog/logs/read': () => (typeof page === 'function' ? page() : page ?? {
      ok: true,
      value: { bytes: Buffer.from('{"t":1700000000000,"s":"rx","x":"hello\\n"}\n', 'utf8').toString('base64'), eof: true, badLines: 0, nextOffsetBytes: 60 },
    }),
  });
}

async function bootWithHistory(options = {}) {
  const booted = await prepare(boot({
    router: options.router ?? routerWithLogs(options),
    storage: options.storage ?? storageWithHistory(options.entry ?? serialHistoryEntry()),
  }));
  booted.logModel.openHistoryBrowser();
  // 打开历史面板会并发发三件事：logs/sessions、logs/prune、logs/settings。
  for (let index = 0; index < 12; index += 1) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return booted;
}

test('item27 界面 · 历史列表每个会话目录一行落盘状态，~n 不合并', async () => {
  const booted = await bootWithHistory({
    sessions: [
      { sessionId: 'serial-log-1', directoryName: 'serial-log-1', directoryIndex: 0, fileKind: 'ndjson', bytes: 2048, createdAt: 1, closedAt: 2 },
      { sessionId: 'serial-log-1', directoryName: 'serial-log-1~2', directoryIndex: 2, fileKind: 'gz', bytes: 4096, createdAt: 3, closedAt: 4 },
    ],
  });
  const { tree } = renderPanel(booted);
  const rows = findAll(tree, node => node.props?.['data-dsl-log-row'] !== undefined);
  assert.deepEqual(
    rows.map(row => row.props['data-dsl-log-row']).sort(),
    ['serial-log-1', 'serial-log-1~2'],
    '两个目录必须分别显示',
  );
  for (const row of rows) assert.equal(row.props['data-dsl-log-state'], 'archived');
  const openButtons = findAll(tree, node => node.props?.['data-dsl-action'] === 'log-view-open');
  assert.equal(openButtons.length, 2, '每个有文件的目录都能点开「查看完整日志」');
  assert.equal(flattenText(openButtons[0]).includes('查看完整日志'), true);
});

test('item27 界面 · 没有落盘记录时显示「无记录」，不冒充「无文件」', async () => {
  const booted = await bootWithHistory({ sessions: [] });
  const { tree } = renderPanel(booted);
  const rows = findAll(tree, node => node.props?.['data-dsl-log-row'] !== undefined);
  assert.equal(rows.length, 1);
  // Host 里没有这个目录、台账里也没有 → 只能说「无记录」。以前这里显示「无文件」，
  // 那是把「不知道」说成「会话没产生内容」，评审点名的混淆。
  assert.equal(rows[0].props['data-dsl-log-state'], 'unrecorded');
  assert.equal(flattenText(rows[0]).includes('无记录'), true);
  assert.equal(flattenText(rows[0]).includes('无文件'), false, '不许把「无记录」写成「无文件」');
  assert.equal(findAll(tree, node => node.props?.['data-dsl-action'] === 'log-view-open').length, 0);
});

test('item27 界面 · 目录在但没有日志文件时才是「无文件」', async () => {
  const booted = await bootWithHistory({
    sessions: [{
      sessionId: 'serial-log-1',
      directoryName: 'serial-log-1',
      directoryIndex: 0,
      fileKind: null,
      bytes: 0,
      createdAt: 1,
      closedAt: 2,
    }],
  });
  const { tree } = renderPanel(booted);
  const rows = findAll(tree, node => node.props?.['data-dsl-log-row'] !== undefined);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].props['data-dsl-log-state'], 'none');
  assert.equal(flattenText(rows[0]).includes('无文件'), true);
});

test('item27 界面 · 打开一次真的 prune，提示按删除原因分开报', async () => {
  const calls = [];
  const booted = await bootWithHistory({
    sessions: [],
    router: makeRouter({
      'serialLog/session/list': { ok: true, value: { projectKey: PROJECT_KEY, sessions: [] } },
      'serialLog/logs/sessions': () => ({ ok: true, value: { sessions: [] } }),
      'serialLog/logs/prune': (payload) => {
        calls.push({ ...payload });
        // 4 个删除里 2 个是保留期到期、1 个是容量淘汰、1 个是崩溃残留清理——
        // 汇总必须分开报，不许把容量/崩溃都算成「过期删除」。
        return { ok: true, value: { deleted: 4, crashed: 1, evicted: 1, freedBytes: 4 * 1024 * 1024, days: 3, errors: [] } };
      },
      'serialLog/logs/settings': { ok: true, value: { settings: { retentionDays: 3 } } },
    }),
  });
  assert.equal(calls.length, 1, '面板打开只清一次');
  assert.equal(calls[0].dryRun, false);
  const { tree } = renderPanel(booted);
  const notice = findAll(tree, node => node.props?.['data-dsl-prune'] === 'done');
  assert.equal(notice.length, 1);
  const text = flattenText(notice[0]);
  assert.equal(text.includes('保留期到期 2 个'), true, `保留期到期要单独报：${text}`);
  assert.equal(text.includes('容量超限淘汰 1 个'), true, `容量淘汰要单独报：${text}`);
  assert.equal(text.includes('崩溃残留清理 1 个'), true, `崩溃残留要单独报：${text}`);
  assert.equal(text.includes('过期日志目录 4'), false, '不许把三类合成一个「过期删除」');
  assert.equal(text.includes('4.0 MB'), true, `提示里要有释放字节：${text}`);
});

test('item27 界面 · prune 失败如实显示错误，不静默', async () => {
  const booted = await bootWithHistory({
    sessions: [],
    prune: { ok: false, error: { code: 'session/scope-required', message: 'logs/prune requires dshSessionId' } },
  });
  const { tree } = renderPanel(booted);
  const notice = findAll(tree, node => node.props?.['data-dsl-prune'] === 'failed');
  assert.equal(notice.length, 1, '失败要有提示');
  const text = flattenText(notice[0]);
  assert.equal(text.includes('session/scope-required'), true);
  assert.equal(hasErrorClass(notice[0]), true);
});

function hasErrorClass(node) {
  const className = node?.props?.className;
  return typeof className === 'string' && className.split(/\s+/).includes('dsl-sheet-error');
}

test('item27 界面 · 保留天数未设置时为「未设置」并跟随 Host，不显示用户没设过的 3', async () => {
  const booted = await bootWithHistory({ sessions: [] });
  booted.logModel.setSettingsOpen(true);
  await new Promise(resolve => setTimeout(resolve, 10));
  let tree = renderPanel(booted).tree;
  const input = findAll(tree, node => node.props?.['data-dsl-log-retention'] === 'true')[0];
  assert.ok(input, '设置里必须有保留天数输入框');
  assert.equal(input.props.value, '', '用户没设过 → 空框，不是一个默认 3');
  assert.equal(input.props.placeholder, '未设置');
  const follows = findAll(tree, node => node.props?.['data-dsl-log-retention-follows-host'] === 'true')[0];
  assert.ok(follows, '未设置时必须写清跟随 Host');
  const followsText = flattenText(follows);
  assert.equal(followsText.includes('未设置'), true, `要标「未设置」：${followsText}`);
  assert.equal(followsText.includes('3 天'), true, `N 来自 logs/settings：${followsText}`);

  // 显式设 0 并保存：从这以后才是「用户设置」，下次打开要下发 days:0。
  input.props.onChange({ target: { value: '0' } });
  assert.equal(booted.logModel.getSnapshot().logRetentionDaysDraft, '0');
  booted.logModel.saveSettings();
  const snapshot = booted.logModel.getSnapshot();
  assert.equal(snapshot.logRetentionDays, 0);
  assert.equal(snapshot.logRetentionDaysSource, 'user');
  const stored = JSON.parse(booted.storage.getItem('dsh.serial-log.settings.v1'));
  assert.equal(stored.logRetentionDays, 0, '改的是下次打开要用的那个值');
  tree = renderPanel(booted).tree;
  assert.equal(
    findAll(tree, node => node.props?.['data-dsl-log-retention-follows-host'] === 'true').length,
    0,
    '设过之后不再是「未设置」',
  );
});

test('item27 界面 · 清空 storage：请求不带 days，提示「未设置跟随 Host 30 天」，不出现「按 3 天保留」', async () => {
  const pruneCalls = [];
  const booted = await bootWithHistory({
    // storage 里只有历史记录，没有 settings 键 = 用户从没设过。
    storage: storageWithHistory(serialHistoryEntry()),
    sessions: [],
    router: makeRouter({
      'serialLog/session/list': { ok: true, value: { projectKey: PROJECT_KEY, sessions: [] } },
      'serialLog/logs/sessions': () => ({ ok: true, value: { sessions: [] } }),
      'serialLog/logs/prune': (payload) => {
        pruneCalls.push({ ...payload });
        // Host 构造值是 30 天；没有用户 days 时 Host 用自己这个值。
        return { ok: true, value: { deleted: 0, evicted: 0, crashed: 0, freedBytes: 0, days: 30, errors: [] } };
      },
      'serialLog/logs/settings': { ok: true, value: { settings: { retentionDays: 30 } } },
    }),
  });
  assert.equal(pruneCalls.length, 1, '面板打开清一次');
  assert.equal('days' in pruneCalls[0], false, '没有用户设置，请求里不许出现 days');

  const { tree } = renderPanel(booted);
  const notice = findAll(tree, node => node.props?.['data-dsl-prune'] === 'done')[0];
  assert.ok(notice);
  const noticeText = flattenText(notice);
  assert.equal(noticeText.includes('按 Host 当前生效值 30 天'), true, `要写 Host 生效值：${noticeText}`);
  assert.equal(noticeText.includes('按 3 天保留'), false, '不许出现前端默认的「按 3 天保留」');

  // 设置面板同步显示「未设置，跟随 Host 30 天」。
  booted.logModel.setSettingsOpen(true);
  await new Promise(resolve => setTimeout(resolve, 10));
  const settingsTree = renderPanel(booted).tree;
  const input = findAll(settingsTree, node => node.props?.['data-dsl-log-retention'] === 'true')[0];
  assert.equal(input.props.value, '');
  const follows = findAll(settingsTree, node => node.props?.['data-dsl-log-retention-follows-host'] === 'true')[0];
  assert.equal(flattenText(follows).includes('30 天'), true, `设置里也要写 Host 的 30 天：${flattenText(follows)}`);
});

test('item27 界面 · 保留天数 0/负数写「不按天删除」，不把配置值拼进句子', async () => {
  for (const days of [0, -1]) {
    const booted = await bootWithHistory({
      sessions: [],
      router: makeRouter({
        'serialLog/session/list': { ok: true, value: { projectKey: PROJECT_KEY, sessions: [] } },
        'serialLog/logs/sessions': () => ({ ok: true, value: { sessions: [] } }),
        'serialLog/logs/prune': () => ({
          ok: true, value: { deleted: 0, evicted: 0, crashed: 0, freedBytes: 0, days, errors: [] },
        }),
        'serialLog/logs/settings': { ok: true, value: { settings: { retentionDays: days } } },
      }),
    });
    const { tree } = renderPanel(booted);
    const notice = findAll(tree, node => node.props?.['data-dsl-prune'] === 'done')[0];
    assert.ok(notice);
    const text = flattenText(notice);
    assert.equal(text.includes('不按天删除（仍受容量上限约束）'), true, `days=${days} 要说清语义：${text}`);
    assert.equal(text.includes(`按 ${days} 天保留`), false, `不许写「按 ${days} 天保留」`);
    assert.equal(text.includes('保留天数未知'), false);
  }
});

test('item27 界面 · 生效设置读不到时写「读不到」，不显示前端默认值', async () => {
  const booted = await bootWithHistory({
    sessions: [],
    settings: { ok: false, error: { code: 'session/log-archive-unavailable', message: 'no archive' } },
  });
  booted.logModel.setSettingsOpen(true);
  const { tree } = renderPanel(booted);
  const effective = findAll(tree, node => node.props?.['data-dsl-log-retention-effective'] === 'true')[0];
  assert.ok(effective);
  assert.equal(flattenText(effective).includes('读不到'), true);
});

test('item27 界面 · 查看器：行号 + 时间 + 来源 + 全文，长行不截断原文', async () => {
  const longText = 'X'.repeat(4000);
  const page = {
    ok: true,
    value: {
      bytes: Buffer.from([
        JSON.stringify({ t: 1700000000000, s: 'rx', x: 'hello\n' }),
        JSON.stringify({ t: 1700000001000, s: 'tx', x: `${longText}\n` }),
      ].join('\n') + '\n', 'utf8').toString('base64'),
      eof: true,
      badLines: 0,
      nextOffsetBytes: 5000,
    },
  };
  const booted = await bootWithHistory({ sessions: [], page });
  await booted.logModel.openLogViewer({ sessionId: 'serial-log-1', directoryName: 'serial-log-1' });
  await new Promise(resolve => setTimeout(resolve, 0));
  const { tree } = renderPanel(booted);
  const viewer = findAll(tree, node => node.props?.['data-dsl-log-viewer'] === 'serial-log-1')[0];
  assert.ok(viewer, '查看器要打开');
  const rows = findAll(viewer, node => node.props?.['data-dsl-line'] !== undefined);
  assert.equal(rows.length, 2);
  const cells = rows.map(row => findAll(row, node => node.props?.['data-dsl-msg'] === 'true')[0]);
  assert.equal(textOf(cells[0]), 'hello');
  assert.equal(textOf(cells[1]).length, 4000, '长行在 DOM 里必须是全文（截断只是视觉上的省略号）');
  assert.equal(hasClass(cells[1], 'dsl-log-clip'), true, '长行用 nowrap + 省略号，看得见被截');
  const indexCells = findAll(viewer, node => node.props?.className === 'dsl-log-index');
  assert.deepEqual(indexCells.map(cell => textOf(cell)), ['1', '2'], '行号对齐');
});

function hasClass(node, className) {
  const value = node?.props?.className;
  return typeof value === 'string' && value.split(/\s+/).includes(className);
}

test('item27 界面 · 查看器：来源过滤与行号区间真的改变渲染结果', async () => {
  const page = {
    ok: true,
    value: {
      bytes: Buffer.from([
        { t: 1, s: 'rx', x: 'a\n' },
        { t: 2, s: 'tx', x: 'b\n' },
        { t: 3, s: 'flash', x: 'c\n' },
        { t: 4, s: 'sys', x: 'd\n' },
      ].map(item => JSON.stringify(item)).join('\n') + '\n', 'utf8').toString('base64'),
      eof: true,
      badLines: 0,
      nextOffsetBytes: 400,
    },
  };
  const booted = await bootWithHistory({ sessions: [], page });
  await booted.logModel.openLogViewer({ sessionId: 'serial-log-1', directoryName: 'serial-log-1' });
  await new Promise(resolve => setTimeout(resolve, 0));

  let viewer = findAll(renderPanel(booted).tree, node => node.props?.['data-dsl-log-viewer'] === 'serial-log-1')[0];
  const select = findAll(viewer, node => node.props?.['data-dsl-log-source'] === 'true')[0];
  select.props.onChange({ target: { value: 'tx' } });
  viewer = findAll(renderPanel(booted).tree, node => node.props?.['data-dsl-log-viewer'] === 'serial-log-1')[0];
  let messages = findAll(viewer, node => node.props?.['data-dsl-msg'] === 'true').map(textOf);
  assert.deepEqual(messages, ['b'], '按来源过滤');

  // 回到「全部」，再单独验行号区间。
  findAll(viewer, node => node.props?.['data-dsl-log-source'] === 'true')[0].props.onChange({ target: { value: '' } });
  viewer = findAll(renderPanel(booted).tree, node => node.props?.['data-dsl-log-viewer'] === 'serial-log-1')[0];
  assert.equal(findAll(viewer, node => node.props?.['data-dsl-msg'] === 'true').length, 4);

  const from = findAll(viewer, node => node.props?.['data-dsl-log-range-from'] === 'true')[0];
  // 每次改完都重读一遍树：onChange 闭包里带的是**当时**那棵树的值，拿旧节点连续改
  // 会把前一次的区间写回去。
  from.props.onChange({ target: { value: '3' } });
  viewer = findAll(renderPanel(booted).tree, node => node.props?.['data-dsl-log-viewer'] === 'serial-log-1')[0];
  const to = findAll(viewer, node => node.props?.['data-dsl-log-range-to'] === 'true')[0];
  to.props.onChange({ target: { value: '4' } });
  viewer = findAll(renderPanel(booted).tree, node => node.props?.['data-dsl-log-viewer'] === 'serial-log-1')[0];
  messages = findAll(viewer, node => node.props?.['data-dsl-msg'] === 'true').map(textOf);
  assert.deepEqual(messages, ['c', 'd'], '行号区间 3-4');
});

test('item27 界面 · 查看器：过滤生效时必须提示「只过滤已加载的页」', async () => {
  const page = {
    ok: true,
    value: {
      bytes: Buffer.from([
        { t: 1, s: 'rx', x: 'a\n' },
        { t: 2, s: 'tx', x: 'b\n' },
      ].map(item => JSON.stringify(item)).join('\n') + '\n', 'utf8').toString('base64'),
      eof: false,
      badLines: 0,
      nextOffsetBytes: 100,
    },
  };
  const booted = await bootWithHistory({ sessions: [], page });
  await booted.logModel.openLogViewer({ sessionId: 'serial-log-1', directoryName: 'serial-log-1' });
  await new Promise(resolve => setTimeout(resolve, 0));

  // 没有过滤条件时不显示这条提示（不制造噪声）。
  let viewer = findAll(renderPanel(booted).tree, node => node.props?.['data-dsl-log-viewer'] === 'serial-log-1')[0];
  assert.equal(findAll(viewer, node => node.props?.['data-dsl-log-viewer-filter-scope'] !== undefined).length, 0);

  findAll(viewer, node => node.props?.['data-dsl-log-source'] === 'true')[0]
    .props.onChange({ target: { value: 'tx' } });
  viewer = findAll(renderPanel(booted).tree, node => node.props?.['data-dsl-log-viewer'] === 'serial-log-1')[0];
  const hint = findAll(viewer, node => node.props?.['data-dsl-log-viewer-filter-scope'] === 'true');
  assert.equal(hint.length, 1, '有过滤条件就必须有提示，不许让人以为滤了整个文件');
  const text = flattenText(hint[0]);
  assert.equal(text.includes('只作用于已加载'), true, `提示要说清范围：${text}`);
  assert.equal(text.includes('2 行'), true, `提示要给出已加载行数：${text}`);
});

test('item27 界面 · 查看器：撞到 40000 行上限时必须提示「只显示最近 N 行」', async () => {
  // 一个够长的文件，翻到超过驻留上限。
  const body = [];
  for (let index = 0; index < 40050; index += 1) {
    body.push(JSON.stringify({ t: index, s: 'rx', x: `line-${index}\n` }));
  }
  const all = Buffer.from(`${body.join('\n')}\n`, 'utf8');
  const half = Math.floor(all.length / 2);
  // 切成两页，第二页让总行数越过 40000。
  const firstBreak = all.indexOf(0x0a, half) + 1;
  const pages = {
    0: all.subarray(0, firstBreak),
    [firstBreak]: all.subarray(firstBreak),
  };
  const booted = await bootWithHistory({
    sessions: [],
    page: (payload) => {
      const offset = payload?.offsetBytes ?? 0;
      const chunk = pages[offset];
      if (chunk === undefined) return { ok: true, value: { bytes: '', eof: true, badLines: 0, nextOffsetBytes: offset } };
      return {
        ok: true,
        value: {
          bytes: chunk.toString('base64'),
          eof: offset === firstBreak,
          badLines: 0,
          nextOffsetBytes: offset === 0 ? firstBreak : all.length,
        },
      };
    },
  });
  await booted.logModel.openLogViewer({ sessionId: 'serial-log-1', directoryName: 'serial-log-1' });
  await new Promise(resolve => setTimeout(resolve, 0));
  await booted.logModel.loadMoreLogLines();
  await new Promise(resolve => setTimeout(resolve, 0));

  const viewer = findAll(renderPanel(booted).tree, node => node.props?.['data-dsl-log-viewer'] === 'serial-log-1')[0];
  const hint = findAll(viewer, node => node.props?.['data-dsl-log-viewer-coverage'] === 'true');
  assert.equal(hint.length, 1, '超出驻留上限必须有提示，不许只进控制台');
  const text = flattenText(hint[0]);
  assert.equal(text.includes('仅显示最近'), true, `提示要说清只覆盖最近的部分：${text}`);
  assert.equal(text.includes('40000'), true, `提示要给出覆盖行数：${text}`);
});

test('item27 界面 · 字节闸门撞限也要提示，且与行闸门是同一条文案（不静默丢）', async () => {
  // 一行 1 MiB 文本按 UTF-16 记 2 MiB：9 行就超过默认的 16 MiB。
  const body = Buffer.from(`${JSON.stringify({ t: 1700000000000, s: 'rx', x: `${'X'.repeat(1024 * 1024)}\n` })}\n`, 'utf8');
  const pageBytes = body.length;
  const page = (payload) => {
    const offset = payload?.offsetBytes ?? 0;
    const index = pageBytes === 0 ? 0 : offset / pageBytes;
    if (index >= 12) {
      return { ok: true, value: { bytes: '', eof: true, badLines: 0, nextOffsetBytes: offset } };
    }
    return {
      ok: true,
      value: {
        bytes: body.toString('base64'),
        eof: index === 11,
        badLines: 0,
        nextOffsetBytes: offset + pageBytes,
      },
    };
  };
  const booted = await bootWithHistory({ sessions: [], page });
  await booted.logModel.openLogViewer({ sessionId: 'serial-log-1', directoryName: 'serial-log-1' });
  for (let index = 0; index < 11; index += 1) {
    await booted.logModel.loadMoreLogLines();
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  const view = booted.logModel.getSnapshot().logViewer;
  assert.equal(view.residentLimit, MAX_VIEWER_LINES, '行数闸门默认值不变');
  assert.equal(view.residentLimitBytes, MAX_VIEWER_BYTES);
  assert.ok(view.residentBytes <= MAX_VIEWER_BYTES, `驻留字节 ${view.residentBytes} 必须 ≤ ${MAX_VIEWER_BYTES}`);
  assert.ok(view.loadedLines < MAX_VIEWER_LINES, '这一场由字节闸门触发，行数远没到 40000');
  assert.equal(view.loadedLines, 8, '16 MiB / 2 MiB = 8 行');
  assert.equal(view.droppedOldest, 4, '12 页丢掉最旧的 4 行');

  const viewer = findAll(renderPanel(booted).tree, node => node.props?.['data-dsl-log-viewer'] === 'serial-log-1')[0];
  const hint = findAll(viewer, node => node.props?.['data-dsl-log-viewer-coverage'] === 'true');
  assert.equal(hint.length, 1, '撞字节闸门也必须有提示');
  // 逐字符比对：与 item 27 行闸门用的是同一个 i18n key、同一句模板，只是数字不同。
  const expected = zh.logViewerCoverageLimited
    .replace('{kept}', String(view.loadedLines))
    .replace('{dropped}', String(view.droppedOldest));
  assert.equal(flattenText(hint[0]), expected, `文案必须与行闸门同一条：${flattenText(hint[0])}`);
  assert.equal(flattenText(hint[0]), '仅显示最近 8 行（已丢弃更早的 4 行）；更早的内容请在文件里查看。');
});

test('item27 界面 · 跨刷新：新窗口打开后仍分得清「保留期到期」与「无记录」', async () => {
  // 一个共享的 localStorage，模拟「同一个浏览器、刷新一次」。
  const shared = storageWithHistory(serialHistoryEntry());
  // 第一个窗口：Host 里有这个目录，然后被清理删掉。
  let sessions = [{
    sessionId: 'serial-log-1', directoryName: 'serial-log-1', directoryIndex: 0,
    fileKind: 'ndjson', bytes: 2048, createdAt: 1, closedAt: 2,
  }];
  const first = await bootWithHistory({
    storage: shared,
    router: makeRouter({
      'serialLog/session/list': { ok: true, value: { projectKey: PROJECT_KEY, sessions: [] } },
      'serialLog/logs/sessions': () => ({ ok: true, value: { sessions } }),
      'serialLog/logs/prune': () => {
        // 清理发生：这个目录被保留期删掉。逐目录原因由 Host 给出，前端照抄。
        sessions = [];
        return {
          ok: true,
          value: {
            deleted: 1, evicted: 0, crashed: 0, freedBytes: 2048, days: 3, errors: [],
            removed: [{ directoryName: 'serial-log-1', reason: 'retention' }],
          },
        };
      },
      'serialLog/logs/settings': { ok: true, value: { settings: { retentionDays: 3 } } },
    }),
  });
  for (let index = 0; index < 12; index += 1) await new Promise(resolve => setTimeout(resolve, 0));

  // 第二个窗口：全新 boot，Host 里已经没有这个目录，只有持久台账还在。
  const second = await bootWithHistory({
    storage: shared,
    sessions: [],
    router: makeRouter({
      'serialLog/session/list': { ok: true, value: { projectKey: PROJECT_KEY, sessions: [] } },
      'serialLog/logs/sessions': () => ({ ok: true, value: { sessions: [] } }),
      'serialLog/logs/prune': () => ({ ok: true, value: { deleted: 0, freedBytes: 0, days: 3, errors: [] } }),
      'serialLog/logs/settings': { ok: true, value: { settings: { retentionDays: 3 } } },
    }),
  });
  const { tree } = renderPanel(second);
  const rows = findAll(tree, node => node.props?.['data-dsl-log-row'] !== undefined);
  assert.equal(rows.length >= 1, true);
  const deletedRow = rows.find(row => row.props['data-dsl-log-state'] === 'deleted');
  assert.ok(deletedRow, '刷新之后仍然是「已删除」，不许退回「无记录」或「无文件」');
  const text = flattenText(deletedRow);
  assert.equal(text.includes('保留期到期'), true, `原因要能从台账读回：${text}`);
  // 第一个窗口关掉，别让它的定时器影响后续断言。
  first.logModel.dispose();
});

test('item27 界面 · 没有台账记录时如实写「无记录」，不猜成「无文件」', async () => {
  const booted = await bootWithHistory({ sessions: [] });
  const { tree } = renderPanel(booted);
  const rows = findAll(tree, node => node.props?.['data-dsl-log-row'] !== undefined);
  const text = flattenText(rows[0]);
  assert.equal(rows[0].props['data-dsl-log-state'], 'unrecorded');
  assert.equal(text.includes('无记录'), true);
});

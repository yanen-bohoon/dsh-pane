import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { promises as fsp } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';

import { SerialSession } from '../host/serial-session.js';
import { SerialLogService } from '../host/serial-service.js';
import { createSerialLogRpcHandler, SERIAL_LOG_ROUTES } from '../host/rpc.js';
import {
  DEFAULT_FSYNC_INTERVAL_MS,
  DEFAULT_LOG_RETENTION_DAYS,
  DEFAULT_MAX_PROJECT_BYTES,
  LOG_FILE_MODE,
  MAX_FSYNC_INTERVAL_MS,
  MIN_FSYNC_INTERVAL_MS,
  SerialLogArchive,
  SerialLogArchiveError,
  logRecordFor,
  logSessionBaseName,
  projectScopeHash,
  resolveLogArchiveDirectory,
  resolveLogArchiveSettings,
  resolveLogFsyncIntervalMs,
  resolveLogRetentionDays,
} from '../host/log-archive.js';

/**
 * 边收边落盘 + 保留期清理的自证用例。
 *
 * 每条都对应验收点或评审退回项，并在自测记录里对着一个变异证明它会红。
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const FIXED_NOW = Date.parse('2025-03-10T08:00:00.000Z');

function tempDir(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `dsh-log-${label}-`));
}

function cleanup(directory) {
  try {
    fs.rmSync(directory, { recursive: true, force: true });
  } catch {
    // 临时目录清不掉不影响用例结论。
  }
}

function linesFile(archive, projectKey, sessionId) {
  return path.join(archive.projectDirectory(projectKey), sessionId, 'lines.ndjson');
}

function readRecords(file) {
  const text = fs.readFileSync(file, 'utf8');
  assert.equal(text.endsWith('\n'), true, 'lines.ndjson 必须以换行结尾（整行写入）');
  const rows = text.split('\n');
  assert.equal(rows.pop(), '', '最后一段必须是空串：没有半行残留');
  return rows.map((row) => JSON.parse(row));
}

/** 把 meta.closedAt 拨到过去：模拟「这个会话是 N 天前收尾的」。 */
function backdateClosedAt(sessionDir, closedAt) {
  const metaPath = path.join(sessionDir, 'meta.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  fs.writeFileSync(metaPath, `${JSON.stringify({ ...meta, closedAt })}\n`);
}

async function seedClosedSession(archive, {
  sessionId,
  projectKey,
  now,
  ageDays = 0,
  lines = 1,
} = {}) {
  const writer = await archive.openSession({
    sessionId,
    projectKey,
    kind: 'serial',
    path: 'COM18',
    baudRate: 115200,
    createdAt: now - ageDays * DAY_MS,
  });
  for (let index = 0; index < lines; index += 1) {
    writer.appendLines([{ text: `${sessionId} line ${index} ${'x'.repeat(40)}`, hostTime: now - ageDays * DAY_MS }]);
  }
  await writer.close();
  if (ageDays > 0) {
    backdateClosedAt(writer.directory, now - ageDays * DAY_MS);
    const when = new Date(now - ageDays * DAY_MS);
    await fsp.utimes(writer.directory, when, when);
  }
  return writer.directory;
}

/**
 * 一条只抬数据的假串口：够 SerialSession 工作，也支持暂停/恢复读取，
 * 好验证回压真的落在串口读取上。
 */
class FakeTransport {
  constructor() {
    this.opened = false;
    this.closed = false;
    this.paused = false;
    this.dataListener = null;
    this.errorListener = null;
    this.closeListener = null;
  }

  async open() {
    this.opened = true;
  }

  async close() {
    this.closed = true;
    this.closeListener?.();
  }

  async write() {
    return { bytesWritten: 0 };
  }

  async setSignals() {}

  pauseReading() {
    this.paused = true;
    return true;
  }

  resumeReading() {
    this.paused = false;
  }

  onData(listener) {
    this.dataListener = listener;
    return () => {
      this.dataListener = null;
    };
  }

  onError(listener) {
    this.errorListener = listener;
    return () => {
      this.errorListener = null;
    };
  }

  onClose(listener) {
    this.closeListener = listener;
    return () => {
      this.closeListener = null;
    };
  }

  emitData(text) {
    this.dataListener?.(Buffer.from(text, 'utf8'));
  }
}

/** 打开端口的那一刻就吐 boot log：用来验证「先挂落盘再 open」。 */
class BootTransport extends FakeTransport {
  async open() {
    this.opened = true;
    this.emitData('BOOT: first\nBOOT: second\n');
  }
}

/** 把会话和归档接起来，和服务里的接法保持一致（含回压与失败上报）。 */
async function attachPersister(archive, session, { sessionId, projectKey, createdAt = FIXED_NOW }) {
  const writer = await archive.openSession({
    sessionId,
    projectKey,
    kind: 'serial',
    path: 'COM18',
    baudRate: 115200,
    createdAt,
    onBackpressure: (stalled) => {
      if (stalled === true) session.holdReading('log-persist');
      else session.releaseReading('log-persist');
    },
    onFailure: (failure) => session.notePersistFailure(failure, failure?.lostLines ?? 0),
  });
  session.setLinePersister({
    appendLines: (lines) => writer.appendLines(lines),
    stats: () => writer.stats(),
  });
  return writer;
}

/** 真实文件系统的可替换视图：只有 `open()` 会被用例换掉。 */
function baseLogFs() {
  return {
    mkdir: (target, options) => fsp.mkdir(target, options),
    chmod: (target, mode) => fsp.chmod(target, mode),
    readdir: (target) => fsp.readdir(target),
    stat: (target) => fsp.stat(target),
    lstat: (target) => fsp.lstat(target),
    realpath: (target) => Promise.resolve(fs.realpathSync.native(target)),
    rm: (target, options) => fsp.rm(target, options),
    readFile: (target, options) => fsp.readFile(target, options),
    writeFile: (target, data, options) => fsp.writeFile(target, data, options),
    rename: (from, to) => fsp.rename(from, to),
    open: (target, flags, mode) => fsp.open(target, flags, mode),
    exists: (target) => fs.existsSync(target),
  };
}

/** 把真实句柄包一层，只改 `write`：用来精确造出「写失败」「写很慢」两种磁盘。 */
function wrapWrites(fileSystem, makeWrite) {
  const open = fileSystem.open;
  return {
    ...fileSystem,
    open: async (target, flags, mode) => {
      const handle = await open(target, flags, mode);
      return new Proxy(handle, {
        get(object, property) {
          if (property === 'write') return makeWrite((...args) => object.write(...args));
          const value = object[property];
          return typeof value === 'function' ? value.bind(object) : value;
        },
      });
    },
  };
}

/** 写失败（磁盘满/权限）的文件系统替身：只有真正落到行文件的 write 会炸。 */
function fsWithWriteFailure(code = 'ENOSPC') {
  return wrapWrites(baseLogFs(), () => async () => {
    const error = new Error(code === 'ENOSPC' ? 'no space left on device' : 'write refused');
    error.code = code;
    throw error;
  });
}

/** 每次写都慢一点，并把 write/sync/close 的顺序记下来：证明「排空→fsync→关文件」。 */
function orderedSlowFs(delayMs, events) {
  const fileSystem = baseLogFs();
  const open = fileSystem.open;
  return {
    ...fileSystem,
    open: async (target, flags, mode) => {
      const handle = await open(target, flags, mode);
      return new Proxy(handle, {
        get(object, property) {
          if (property === 'write' || property === 'sync' || property === 'close' || property === 'truncate') {
            return async (...args) => {
              events.push(property);
              if (property === 'write') await new Promise((resolve) => setTimeout(resolve, delayMs));
              return object[property](...args);
            };
          }
          const value = object[property];
          return typeof value === 'function' ? value.bind(object) : value;
        },
      });
    },
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('日志契约：目录 hash、ndjson 字段、行源映射、meta 与 fsync 默认值区间', async () => {
  assert.equal(projectScopeHash('proj-a'), createHash('sha256').update('proj-a', 'utf8').digest('hex').slice(0, 16));
  assert.equal(projectScopeHash('proj-a').length, 16);
  assert.equal(resolveLogRetentionDays({}), DEFAULT_LOG_RETENTION_DAYS);
  assert.equal(resolveLogRetentionDays({ DSH_SERIAL_LOG_RETENTION_DAYS: '0' }), 0);
  assert.equal(resolveLogRetentionDays({ DSH_SERIAL_LOG_RETENTION_DAYS: 'nope' }), DEFAULT_LOG_RETENTION_DAYS);
  assert.equal(resolveLogFsyncIntervalMs({}), DEFAULT_FSYNC_INTERVAL_MS);
  assert.equal(resolveLogFsyncIntervalMs({ DSH_SERIAL_LOG_FSYNC_INTERVAL_MS: '250' }), 250);

  // fsync 间隔的契约：默认值必须落在一个有意义的区间里。改成 0 或 1e9 都要红。
  assert.equal(Number.isInteger(DEFAULT_FSYNC_INTERVAL_MS), true);
  assert.ok(
    DEFAULT_FSYNC_INTERVAL_MS >= MIN_FSYNC_INTERVAL_MS && DEFAULT_FSYNC_INTERVAL_MS <= MAX_FSYNC_INTERVAL_MS,
    `DEFAULT_FSYNC_INTERVAL_MS=${DEFAULT_FSYNC_INTERVAL_MS} 必须落在 ${MIN_FSYNC_INTERVAL_MS}..${MAX_FSYNC_INTERVAL_MS}ms`,
  );
  // 0 不是「关掉 fsync」：非法值回默认并且必须告警，不许静默。
  const zeroFsync = resolveLogArchiveSettings({ DSH_SERIAL_LOG_FSYNC_INTERVAL_MS: '0' });
  assert.equal(zeroFsync.fsyncIntervalMs, DEFAULT_FSYNC_INTERVAL_MS);
  assert.equal(zeroFsync.warnings.length, 1);
  const hugeFsync = resolveLogArchiveSettings({ DSH_SERIAL_LOG_FSYNC_INTERVAL_MS: '1000000000' });
  assert.equal(hugeFsync.fsyncIntervalMs, DEFAULT_FSYNC_INTERVAL_MS);
  assert.equal(hugeFsync.warnings.length, 1);
  const settings = resolveLogArchiveSettings({
    DSH_SERIAL_LOG_RETENTION_DAYS: '1',
    DSH_SERIAL_LOG_MAX_PROJECT_BYTES: '2048',
    DSH_SERIAL_LOG_COMPRESS_ON_CLOSE: 'false',
    DSH_SERIAL_LOG_PRUNE_INTERVAL_MS: '600000',
  });
  assert.deepEqual(
    {
      retentionDays: settings.retentionDays,
      maxProjectBytes: settings.maxProjectBytes,
      compressOnClose: settings.compressOnClose,
      pruneIntervalMs: settings.pruneIntervalMs,
    },
    { retentionDays: 1, maxProjectBytes: 2048, compressOnClose: false, pruneIntervalMs: 600000 },
  );
  assert.deepEqual(settings.warnings, []);

  assert.equal(
    resolveLogArchiveDirectory({ env: { DSH_HOME: 'C:/dsh-home' }, home: 'C:/Users/x' }),
    path.join('C:/dsh-home', 'storages', 'io-workbench', 'logs'),
  );
  assert.equal(
    resolveLogArchiveDirectory({ env: {}, home: 'C:/Users/x' }),
    path.join('C:/Users/x', '.dsh', 'storages', 'io-workbench', 'logs'),
  );

  const directory = tempDir('contract');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW });
    const writer = await archive.openSession({
      sessionId: 'serial-log-1',
      projectKey: 'proj-a',
      kind: 'serial',
      path: 'COM18',
      baudRate: 115200,
      createdAt: FIXED_NOW,
    });
    writer.appendLines([
      { text: 'boot', hostTime: FIXED_NOW },
      { text: 'AT', hostTime: FIXED_NOW, kind: 'tx', direction: 'tx' },
      { text: 'esptool line', hostTime: FIXED_NOW, source: 'flash' },
      { text: 'flash started', hostTime: FIXED_NOW, source: 'agent' },
    ]);
    await writer.close();

    const sessionDir = path.join(archive.projectDirectory('proj-a'), 'serial-log-1');
    assert.equal(
      sessionDir,
      path.join(directory, projectScopeHash('proj-a'), 'serial-log-1'),
      '会话目录必须是 <logs>/<hash 前 16 位>/<sessionId>',
    );
    const records = readRecords(path.join(sessionDir, 'lines.ndjson'));
    assert.equal(records.length, 4);
    for (const record of records) {
      assert.deepEqual(Object.keys(record).sort(), ['s', 't', 'x'], 'ndjson 字段固定为 t/s/x');
      assert.equal(Number.isInteger(record.t), true);
      assert.equal(record.x.endsWith('\n'), true, 'x 必须含换行符');
    }
    assert.deepEqual(records.map((record) => record.s), ['rx', 'tx', 'flash', 'sys']);
    assert.equal(records[0].x, 'boot\n');
    assert.equal(records[3].x, 'flash started\n');

    const meta = JSON.parse(fs.readFileSync(path.join(sessionDir, 'meta.json'), 'utf8'));
    assert.deepEqual(Object.keys(meta).sort(), ['baudRate', 'closedAt', 'createdAt', 'kind', 'path', 'sessionId']);
    assert.equal(meta.sessionId, 'serial-log-1');
    assert.equal(meta.kind, 'serial');
    assert.equal(meta.path, 'COM18');
    assert.equal(meta.baudRate, 115200);
    assert.equal(meta.createdAt, FIXED_NOW);
    assert.equal(Number.isInteger(meta.closedAt), true, '关闭后必须落 closedAt');

    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(sessionDir).mode & 0o777, 0o700);
      assert.equal(fs.statSync(path.join(sessionDir, 'lines.ndjson')).mode & 0o777, LOG_FILE_MODE);
    }
    assert.deepEqual(logRecordFor({ text: 'x', hostTime: 7 }), { t: 7, s: 'rx', x: 'x\n' });
  } finally {
    cleanup(directory);
  }
});

test('~n 目录名：11 次同名重启产生的 ~2..~11 都能被解析、清理和读取', async () => {
  // 评审阻断 1 的原形：整名过白名单会把 `~n` 全判死，重启一次后清理与 read 双失效。
  assert.equal(logSessionBaseName('serial-log-1'), 'serial-log-1');
  assert.equal(logSessionBaseName('serial-log-1~2'), 'serial-log-1');
  assert.equal(logSessionBaseName('serial-log-1~10'), 'serial-log-1', '~10 不能被漏掉');
  assert.equal(logSessionBaseName('serial-log-1~11'), 'serial-log-1');
  assert.equal(logSessionBaseName('a.b-c~3'), 'a.b-c');
  assert.equal(logSessionBaseName('serial-log-1~1'), null, '~1 不是本模块的后缀');
  assert.equal(logSessionBaseName('..'), null);
  assert.equal(logSessionBaseName('../escape'), null);
  assert.equal(logSessionBaseName('a/b'), null);

  const directory = tempDir('escape-suffix');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const created = [];
    // 11 次「重启」：同一个 sessionId，每次都必须拿到一个新目录。
    for (let run = 0; run < 11; run += 1) {
      const writer = await archive.openSession({
        sessionId: 'serial-log-1',
        projectKey: 'proj-suffix',
        kind: 'serial',
        createdAt: FIXED_NOW + run,
      });
      writer.appendLines([{ text: `run-${run + 1}`, hostTime: FIXED_NOW + run }]);
      await writer.close();
      created.push(writer.directory);
    }
    assert.equal(created.length, 11);
    assert.equal(new Set(created).size, 11, '11 次重启必须产生 11 个不同目录');
    assert.equal(path.basename(created[1]), 'serial-log-1~2');
    assert.equal(path.basename(created[9]), 'serial-log-1~10');
    assert.equal(path.basename(created[10]), 'serial-log-1~11');

    // read 必须命中「最新」那一次，而不是最早的 run-1（评审 P1-3）。
    const newest = await archive.read({ projectKey: 'proj-suffix', sessionId: 'serial-log-1' });
    const newestText = Buffer.from(newest.bytes, 'base64').toString('utf8');
    assert.match(newestText, /run-11/, 'read 要返回最新一次运行的日志');

    // prune 必须认得 ~2..~11，并把它们按保留期删掉（评审阻断 1 的直接后果）。
    for (const dir of created) backdateClosedAt(dir, FIXED_NOW - 10 * DAY_MS);
    const summary = await archive.prune({ projectKey: 'proj-suffix', days: 3 });
    assert.equal(summary.scanned, 11);
    assert.equal(summary.deleted, 11, '11 个目录（含 ~10 / ~11）都要能被清理');
    assert.deepEqual(summary.errors, [], '~n 目录不许再被当成「不是本模块创建的」');
    for (const dir of created) assert.equal(fs.existsSync(dir), false);
  } finally {
    cleanup(directory);
  }
});

test('落盘不依赖界面：一行不订阅也把 10 万行写全，droppedLines 为 0', async () => {
  const directory = tempDir('100k');
  const transport = new FakeTransport();
  const session = new SerialSession({
    id: 'serial-log-1',
    path: 'COM18',
    baudRate: 115200,
    transport,
    // 环形缓冲比数据多一截，保证「droppedLines 为 0」只取决于落盘这条链路。
    maxLines: 200000,
    maxBytes: 64 * 1024 * 1024,
  });
  try {
    await session.open();
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, fsyncIntervalMs: 50 });
    const writer = await attachPersister(archive, session, { sessionId: 'serial-log-1', projectKey: 'proj-100k' });

    // 关键：整条链路一个订阅者都没有。界面消费置零，数据也必须一行不少。
    const total = 100000;
    const perChunk = 2000;
    // 边泵边拼出「期望的 ndjson」（`t` 归一化为 0，因为它本来就是装配时刻）：
    // 不把 10 万行解析成对象留在内存里，否则光这些对象就会在同进程的视口基准
    // 用例里压出一次 major GC，把那条门的 p95 顶过一帧预算（8ms 已不再压单帧
    // worst，只压中位数与 p95）。
    const expectedChunks = [];
    for (let start = 0; start < total; start += perChunk) {
      let chunk = '';
      let expected = '';
      for (let index = start; index < start + perChunk; index += 1) {
        const text = `row-${String(index).padStart(6, '0')}\n`;
        chunk += text;
        expected += `{"t":0,"s":"rx","x":${JSON.stringify(text)}}\n`;
      }
      expectedChunks.push(expected);
      transport.emitData(chunk);
    }

    // 泵得比磁盘快，队列一定越过高水位：这一刻按住的必须是串口读取，不是丢行。
    assert.equal(writer.stats().backpressured, true, '队列满时必须按住读取（回压），而不是丢行');
    assert.deepEqual(session.getReadBackpressure().holds, ['log-persist']);

    // 排空即放开：暂停期间字节停在驱动里，一行没丢。
    await writer.flush();
    assert.equal(session.getReadBackpressure().holdCount, 0, '排空后必须放开读取');
    await session.close();
    await writer.close();

    const file = linesFile(archive, 'proj-100k', 'serial-log-1');
    const raw = fs.readFileSync(file);
    assert.equal(raw[raw.length - 1], 0x0a, '文件必须以完整行结尾（没有半行残留）');
    // 逐行逐字节比对（时间戳归一化）：每一行的 s/x 都必须和写进去的完全一致，
    // 比抽查首尾强得多，也不留 10 万个对象在堆里。
    const normalised = raw.toString('utf8').replace(/"t":\d+,/g, '"t":0,');
    assert.equal(normalised, expectedChunks.join(''), '磁盘内容必须与写进去的 10 万行逐字节相等');
    assert.equal(normalised.split('\n').length - 1, total, '行数必须一条不少');
    // 帧格式抽样（全量 JSON.parse 会产生 10 万个对象，没必要）。
    const rows = normalised.split('\n');
    rows.pop();
    for (const index of [0, 1, 2, 9999, 50000, 99997, 99998, 99999]) {
      const record = JSON.parse(rows[index]);
      assert.deepEqual(Object.keys(record).sort(), ['s', 't', 'x']);
      assert.equal(record.s, 'rx');
      assert.equal(record.x, `row-${String(index).padStart(6, '0')}\n`);
    }
    assert.equal(session.getStats().droppedLines, 0);
    const persistence = session.getPersistenceStats();
    assert.equal(persistence.acceptedLines, total);
    assert.equal(persistence.persistedLines, total);
    // 关闭时强制 fsync 过：三个口径在收尾后必须一致。
    assert.equal(persistence.durableLines, total, 'durableLines 必须是已 fsync 的行数');
    assert.equal(writer.stats().linesLost, 0);
  } finally {
    cleanup(directory);
  }
});

test('持久化口径：persistedLines 是「写进文件」，durableLines 才是「已 fsync」', async () => {
  const directory = tempDir('durable');
  try {
    // fsync 间隔拉长到 60s：定时 fsync 不会在用例窗口内发生，两个口径必须分得开。
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, fsyncIntervalMs: 60000 });
    const writer = await archive.openSession({
      sessionId: 'serial-log-1',
      projectKey: 'proj-durable',
      kind: 'serial',
      createdAt: FIXED_NOW,
    });
    writer.appendLines([{ text: 'one', hostTime: FIXED_NOW }, { text: 'two', hostTime: FIXED_NOW }]);
    await sleep(50);
    let stats = writer.stats();
    assert.equal(stats.linesPersisted, 2, '两行必须已经写进文件');
    assert.equal(stats.linesDurable, 0, '没有 fsync 之前不许说「已持久化」');
    await writer.flush();
    stats = writer.stats();
    assert.equal(stats.linesDurable, 2, 'flush 之后 durable 必须追上');

    writer.appendLines([{ text: 'three', hostTime: FIXED_NOW }]);
    await sleep(50);
    stats = writer.stats();
    assert.equal(stats.linesPersisted, 3);
    assert.equal(stats.linesDurable, 2, '新写的一行还没 fsync，durable 不该跟着涨');
    await writer.close();
    assert.equal(writer.stats().linesDurable, 3, '关闭时强制 fsync，durable 必须补齐');
  } finally {
    cleanup(directory);
  }
});

test('fsync 定时器真的按间隔发生：间隔 300ms 会让 durable 自己追上来', async () => {
  const directory = tempDir('fsync-timer');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, fsyncIntervalMs: 300 });
    const writer = await archive.openSession({
      sessionId: 'serial-log-1',
      projectKey: 'proj-fsync',
      kind: 'serial',
      createdAt: FIXED_NOW,
    });
    writer.appendLines(Array.from({ length: 50 }, (_, index) => ({ text: `line-${index}`, hostTime: FIXED_NOW })));
    // 不调 flush：只等定时器。把间隔改成 0 或 1e9，这条用例必须红。
    const deadline = Date.now() + 3000;
    for (;;) {
      const stats = writer.stats();
      if (stats.linesDurable === stats.linesPersisted && stats.linesPersisted > 0) break;
      if (Date.now() > deadline) {
        throw new Error(`3s 内没等到定时 fsync：${JSON.stringify(writer.stats())}`);
      }
      await sleep(25);
    }
    assert.ok(writer.stats().linesDurable >= 50);
    await writer.close();
  } finally {
    cleanup(directory);
  }
});

test('崩溃安全：重启后读不到半行，已 fsync 的行全部可读，并接着同一个目录写', async () => {
  const directory = tempDir('crash');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, fsyncIntervalMs: 20 });
    const first = await archive.openSession({
      sessionId: 'crash-1',
      projectKey: 'proj-crash',
      kind: 'serial',
      path: 'COM18',
      baudRate: 115200,
      createdAt: FIXED_NOW,
    });
    first.appendLines([
      { text: 'kept-1', hostTime: FIXED_NOW },
      { text: 'kept-2', hostTime: FIXED_NOW },
    ]);
    await first.flush();
    const file = first.filePath;
    const durable = fs.readFileSync(file);
    // 模拟进程被杀：队列里最后一行只写了一半，meta 也没来得及写 closedAt。
    fs.appendFileSync(file, '{"t":1730000000000,"s":"rx","x":"half');
    const metaPath = path.join(first.directory, 'meta.json');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    fs.writeFileSync(metaPath, `${JSON.stringify({ ...meta, closedAt: null })}\n`);
    await first.dispose();

    const restarted = new SerialLogArchive({ directory, now: () => FIXED_NOW, fsyncIntervalMs: 20 });
    const second = await restarted.openSession({
      sessionId: 'crash-1',
      projectKey: 'proj-crash',
      kind: 'serial',
      path: 'COM18',
      baudRate: 115200,
      createdAt: FIXED_NOW,
    });
    assert.equal(second.directory, first.directory, '未收尾的会话目录要被接着用，历史不分叉');
    assert.equal(fs.readFileSync(file).subarray(0, durable.length).equals(durable), true, '已 fsync 的行一字不差');
    assert.equal(fs.readFileSync(file).length, durable.length, '打开时把半行尾巴截掉');

    const read = await restarted.read({ projectKey: 'proj-crash', sessionId: 'crash-1' });
    const text = Buffer.from(read.bytes, 'base64').toString('utf8');
    assert.equal(text.endsWith('\n'), true);
    assert.equal(text.includes('half'), false, '读不到半行');
    assert.equal(read.eof, true);

    second.appendLines([{ text: 'after-restart', hostTime: FIXED_NOW }]);
    await second.close();
    const records = readRecords(file);
    assert.deepEqual(records.map((record) => record.x), ['kept-1\n', 'kept-2\n', 'after-restart\n']);
  } finally {
    cleanup(directory);
  }
});

test('崩溃发生在 ~n 目录时也能被接着用（不留下永久半行垃圾）', async () => {
  const directory = tempDir('crash-suffix');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    // run1 正常收尾 → 占住精确目录；run2 分配到 ~2 并在中途「崩掉」。
    await seedClosedSession(archive, { sessionId: 'serial-log-1', projectKey: 'proj-cs', now: FIXED_NOW });
    const second = await archive.openSession({
      sessionId: 'serial-log-1',
      projectKey: 'proj-cs',
      kind: 'serial',
      createdAt: FIXED_NOW + 1,
    });
    assert.equal(path.basename(second.directory), 'serial-log-1~2');
    second.appendLines([{ text: 'survive-me', hostTime: FIXED_NOW }]);
    await second.flush();
    const durable = fs.readFileSync(second.filePath);
    fs.appendFileSync(second.filePath, '{"t":1,"s":"rx","x":"hal');
    backdateClosedAt(second.directory, null);
    await second.dispose();

    // run3：必须接着用 ~2（修半行），而不是再造一个 ~3。
    const third = await archive.openSession({
      sessionId: 'serial-log-1',
      projectKey: 'proj-cs',
      kind: 'serial',
      createdAt: FIXED_NOW + 2,
    });
    assert.equal(third.directory, second.directory, '崩溃在 ~n 时也要接着用同一个目录');
    assert.equal(fs.readFileSync(third.filePath).length, durable.length, '~n 目录里的半行也要被截掉');
    third.appendLines([{ text: 'after-crash', hostTime: FIXED_NOW }]);
    await third.close();
    const records = readRecords(third.filePath).map((record) => record.x);
    assert.deepEqual(records, ['survive-me\n', 'after-crash\n']);
  } finally {
    cleanup(directory);
  }
});

test('会话关闭：先把队列写完，再 fsync，最后才关文件、记 closedAt', async () => {
  const directory = tempDir('close-order');
  try {
    const events = [];
    const archive = new SerialLogArchive({
      directory,
      now: () => FIXED_NOW,
      fileSystem: orderedSlowFs(5, events),
      fsyncIntervalMs: 60000,
      compressOnClose: false,
    });
    const writer = await archive.openSession({
      sessionId: 'slow-1',
      projectKey: 'proj-slow',
      kind: 'serial',
      path: 'COM18',
      baudRate: 115200,
    });
    for (let index = 0; index < 60; index += 1) {
      writer.appendLines([{ text: `line-${index}`, hostTime: FIXED_NOW }]);
    }
    const beforeClose = JSON.parse(fs.readFileSync(path.join(writer.directory, 'meta.json'), 'utf8'));
    assert.equal(beforeClose.closedAt, null);

    await archive.closeSession('slow-1');
    const records = readRecords(writer.filePath);
    assert.equal(records.length, 60, '关闭返回时队列必须已经写完');
    const meta = JSON.parse(fs.readFileSync(path.join(writer.directory, 'meta.json'), 'utf8'));
    assert.equal(Number.isInteger(meta.closedAt), true);
    assert.equal(writer.stats().linesPersisted, 60);
    assert.equal(writer.stats().linesDurable, 60, '关闭必须先 fsync 再关文件');
    // 顺序证据：写入全部发生在 fsync 之前，fsync 在关文件之前，关文件是最后一步。
    const closeIndex = events.lastIndexOf('close');
    const lastWriteIndex = events.lastIndexOf('write');
    assert.equal(closeIndex, events.length - 1, '关句柄必须是最后一步');
    assert.equal(lastWriteIndex < closeIndex, true, '不许先关文件再写队列');
    assert.equal(events.slice(lastWriteIndex, closeIndex).includes('sync'), true, '关文件前必须 fsync');
  } finally {
    cleanup(directory);
  }
});

test('落盘失败不静默：cause=persist-failed 如实上报，会话继续读（明确选择）', async () => {
  const directory = tempDir('disk-full');
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'serial-log-1', path: 'COM18', baudRate: 115200, transport });
  try {
    await session.open();
    const frames = [];
    session.subscribe((frame) => frames.push(frame));
    const archive = new SerialLogArchive({
      directory,
      now: () => FIXED_NOW,
      fileSystem: fsWithWriteFailure('ENOSPC'),
      compressOnClose: false,
    });
    const writer = await attachPersister(archive, session, { sessionId: 'serial-log-1', projectKey: 'proj-full' });

    transport.emitData('first line\nsecond line\n');
    await writer.flush();
    transport.emitData('third line\n');
    session.flushPendingData();

    const dropped = frames.filter((frame) => frame.type === 'dropped' && frame.cause === 'persist-failed');
    assert.equal(dropped.length, 1, '失败必须上报，且只报一次（不刷屏）');
    assert.equal(dropped[0].code, 'logs/write-failed');
    assert.match(dropped[0].message, /日志落盘失败/);
    assert.equal(dropped[0].count > 0, true);
    assert.equal(writer.failed.code, 'logs/write-failed');
    assert.match(writer.failed.message, /no space left/);
    assert.equal(writer.stats().linesLost > 0, true);

    // 选择：上报后继续读，界面照常收行——磁盘满不该把端口一起停掉。
    assert.equal(session.getState(), 'connected');
    const dataFrames = frames.filter((frame) => frame.type === 'data');
    assert.equal(dataFrames.length > 0, true, '失败后界面仍能收到行');
    assert.equal(session.getStats().droppedLines > 0, true, '没落盘的行必须算进 dropped，不许看起来像都记下了');
    assert.equal(session.getPersistenceStats().failure.code, 'logs/write-failed');
    await session.close();
    writer.dispose();
  } finally {
    cleanup(directory);
  }
});

test('目录被外部删掉：写入不许再报 accepted，必须失败并把行计入丢失', async () => {
  const directory = tempDir('vanished');
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'serial-log-1', path: 'COM18', baudRate: 115200, transport });
  try {
    await session.open();
    const frames = [];
    session.subscribe((frame) => frames.push(frame));
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const writer = await attachPersister(archive, session, { sessionId: 'serial-log-1', projectKey: 'proj-gone' });
    transport.emitData('before\n');
    await writer.flush();

    // 另一个进程/用户把整个会话目录删掉（Windows 上句柄开着也能删）。
    fs.rmSync(writer.directory, { recursive: true, force: true });
    assert.equal(fs.existsSync(writer.directory), false);

    const result = writer.appendLines([{ text: 'after', hostTime: FIXED_NOW }]);
    assert.equal(result.accepted, 0, '目录没了以后必须明确拒绝，不许报 accepted');
    assert.equal(result.rejected, 1);
    assert.equal(result.reported, true, '这一批已经算进 onFailure 的 lostLines（会话侧不许重复加）');
    assert.equal(writer.failed.code, 'logs/target-missing');
    assert.equal(writer.stats().linesLost >= 1, true, '没落盘的行要如实计入 linesLost');
    assert.equal(session.getPersistenceStats().failure.code, 'logs/target-missing');
    assert.equal(session.getStats().droppedLines >= 1, true);
    const dropped = frames.filter((frame) => frame.type === 'dropped' && frame.cause === 'persist-failed');
    assert.equal(dropped.length, 1);
    await session.close();
    writer.dispose();
  } finally {
    cleanup(directory);
  }
});

test('日志目录不可写：打开失败也按 persist-failed 上报，会话本身照常可用', async () => {
  const directory = tempDir('denied');
  const transport = new FakeTransport();
  const session = new SerialSession({ id: 'serial-log-1', path: 'COM18', baudRate: 115200, transport });
  try {
    await session.open();
    const frames = [];
    session.subscribe((frame) => frames.push(frame));
    const deniedFs = fsWithWriteFailure();
    deniedFs.open = async () => {
      const error = new Error('EACCES: permission denied');
      error.code = 'EACCES';
      throw error;
    };
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, fileSystem: deniedFs });
    await assert.rejects(
      () => archive.openSession({ sessionId: 'serial-log-1', projectKey: 'proj-denied' }),
      (error) => error.code === 'EACCES',
    );

    // 服务侧的选择：把打开失败当落盘失败上报，会话照常收行（端口没用坏）。
    session.notePersistFailure({ code: 'logs/open-failed', message: 'EACCES: permission denied' }, 0);
    transport.emitData('still works\n');
    session.flushPendingData();
    const dropped = frames.find((frame) => frame.type === 'dropped' && frame.cause === 'persist-failed');
    assert.equal(dropped.code, 'logs/open-failed');
    assert.equal(session.getState(), 'connected');
    await session.close();
  } finally {
    cleanup(directory);
  }
});

test('保留期四场景：days=3 只删 4 天前那个，活动会话即使很旧也保留', async () => {
  const directory = tempDir('retention');
  try {
    const archive = new SerialLogArchive({
      directory,
      now: () => FIXED_NOW,
      retentionDays: DEFAULT_LOG_RETENTION_DAYS,
      compressOnClose: false,
    });
    const seeded = {};
    for (const [sessionId, ageDays] of [['sess-2d', 2], ['sess-3d', 3], ['sess-4d', 4]]) {
      seeded[sessionId] = await seedClosedSession(archive, {
        sessionId,
        projectKey: 'proj-r',
        now: FIXED_NOW,
        ageDays,
      });
    }
    const active = await archive.openSession({
      sessionId: 'sess-active',
      projectKey: 'proj-r',
      kind: 'serial',
      createdAt: FIXED_NOW,
    });
    // 活动会话的目录 mtime 故意拨到 10 天前：判据是「写者还活着」，不是年龄。
    const activeWhen = new Date(FIXED_NOW - 10 * DAY_MS);
    await fsp.utimes(active.directory, activeWhen, activeWhen);
    seeded['sess-active'] = active.directory;

    const summary = await archive.prune({ projectKey: 'proj-r', days: 3 });

    assert.equal(summary.scanned, 4);
    assert.equal(summary.deleted, 1);
    assert.equal(summary.keptActive, 1);
    assert.equal(summary.keptRetained, 2);
    assert.equal(summary.freedBytes > 0, true);
    assert.deepEqual(summary.errors, []);
    assert.equal(fs.existsSync(seeded['sess-4d']), false, '4 天前那个必须删掉');
    assert.equal(fs.existsSync(seeded['sess-3d']), true, '正好 3 天保留');
    assert.equal(fs.existsSync(seeded['sess-2d']), true);
    assert.equal(fs.existsSync(seeded['sess-active']), true, '活动会话绝不能被删');
    await archive.closeSession('sess-active');
  } finally {
    cleanup(directory);
  }
});

test('崩溃会话的陈旧规则：closedAt=null 只在超过 max(days,1天) 后才清理', async () => {
  const directory = tempDir('crashed-rule');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const fresh = await seedClosedSession(archive, { sessionId: 'crashed-fresh', projectKey: 'proj-c', now: FIXED_NOW });
    const stale = await seedClosedSession(archive, {
      sessionId: 'crashed-stale',
      projectKey: 'proj-c',
      now: FIXED_NOW,
      ageDays: 4,
    });
    // 两个都改成「没来得及写 closedAt」的崩溃形态。
    backdateClosedAt(fresh, null);
    backdateClosedAt(stale, null);

    const summary = await archive.prune({ projectKey: 'proj-c', days: 3 });
    assert.equal(summary.deleted, 1, '只有陈旧的那个可以被当崩溃会话清理');
    assert.equal(summary.crashed, 1);
    assert.equal(fs.existsSync(fresh), true, '刚崩的不能立刻清（可能还能接着用）');
    assert.equal(fs.existsSync(stale), false, '超过 max(days,1天) 的崩溃会话必须能清掉');

    // days=0（不按天删）时，连陈旧的崩溃目录也不许动；容量没超也不许淘汰。
    const keepAll = await archive.prune({ projectKey: 'proj-c', days: 0 });
    assert.equal(keepAll.deleted, 0, 'days=0 连崩溃目录也不动');
    assert.equal(keepAll.evicted, 0);
    assert.equal(fs.existsSync(fresh), true);
  } finally {
    cleanup(directory);
  }
});

test('跨进程：另一个进程的 prune 不许删正在写的会话', async () => {
  const directory = tempDir('cross-process');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const writer = await archive.openSession({
      sessionId: 'live-session',
      projectKey: 'proj-x',
      kind: 'serial',
      createdAt: FIXED_NOW,
    });
    writer.appendLines([{ text: 'still writing', hostTime: FIXED_NOW }]);
    await writer.flush();
    // 目录 mtime 拨到 10 天前（评审实测：会话进行中目录 mtime 本来就不动）。
    const old = new Date(FIXED_NOW - 10 * DAY_MS);
    await fsp.utimes(writer.directory, old, old);

    const resultPath = path.join(directory, 'child-prune-result.json');
    const scriptPath = path.join(directory, 'child-prune.mjs');
    const moduleUrl = pathToFileURL(path.resolve('host/log-archive.js')).href;
    fs.writeFileSync(scriptPath, `import fs from 'node:fs';
import { SerialLogArchive } from ${JSON.stringify(moduleUrl)};
const [logsDir, projectKey, days, resultPath, fixedNow] = process.argv.slice(2);
const archive = new SerialLogArchive({ directory: logsDir, now: () => Number(fixedNow) });
const summary = await archive.prune({ projectKey, days: Number(days), activeSessionIds: [] });
fs.writeFileSync(resultPath, JSON.stringify(summary));
`);
    // 真·第二个进程：stdio 走 ignore（沙箱里管道 stdio 不可用），结果写文件。
    const child = spawnSync(
      process.execPath,
      [scriptPath, directory, 'proj-x', '3', resultPath, String(FIXED_NOW)],
      { stdio: 'ignore', timeout: 30000 },
    );
    assert.equal(child.status, 0, `子进程 prune 失败：${child.error?.message ?? child.status}`);
    const summary = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
    assert.equal(summary.deleted, 0, '另一个进程不许删除还活着的会话');
    assert.equal(summary.keptActive, 1, '活动判定必须靠「pid 活着 + 心跳新鲜」，不是目录 mtime');
    assert.equal(fs.existsSync(writer.directory), true);

    // 被删进程这边继续写仍然要成功（证明前面的保护不是靠运气）。
    const after = writer.appendLines([{ text: 'after child prune', hostTime: FIXED_NOW }]);
    assert.deepEqual(after, { accepted: 1, rejected: 0 });
    await writer.flush();

    // 写者真的没了（dispose 掉租约）+ 目录足够旧 → 才能被当崩溃会话清理。
    await writer.dispose();
    await sleep(30);
    const old2 = new Date(FIXED_NOW - 4 * DAY_MS);
    await fsp.utimes(writer.directory, old2, old2);
    const stale = await archive.prune({ projectKey: 'proj-x', days: 3 });
    assert.equal(stale.deleted, 1, '写者退出且陈旧后必须能清理');
    assert.equal(stale.crashed, 1);
  } finally {
    cleanup(directory);
  }
});

test('保留期：dryRun 只报不删、重复扫描幂等、days=0 不删', async () => {
  const directory = tempDir('retention-more');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const old = await seedClosedSession(archive, {
      sessionId: 'sess-old',
      projectKey: 'proj-r2',
      now: FIXED_NOW,
      ageDays: 5,
    });

    const dry = await archive.prune({ projectKey: 'proj-r2', days: 3, dryRun: true });
    assert.equal(dry.deleted, 1);
    assert.equal(dry.dryRun, true);
    assert.equal(dry.freedBytes > 0, true);
    assert.equal(fs.existsSync(old), true, 'dryRun 不许删');

    const real = await archive.prune({ projectKey: 'proj-r2', days: 3 });
    assert.equal(real.deleted, 1);
    assert.equal(fs.existsSync(old), false);

    const again = await archive.prune({ projectKey: 'proj-r2', days: 3 });
    assert.equal(again.deleted, 0);
    assert.deepEqual(again.errors, [], '同一天再扫一遍不许报错');

    const disabled = await archive.prune({ projectKey: 'proj-r2', days: 0 });
    assert.equal(disabled.deleted, 0);

    const survivor = await seedClosedSession(archive, {
      sessionId: 'sess-keep',
      projectKey: 'proj-r2',
      now: FIXED_NOW,
      ageDays: 5,
    });
    const zero = await archive.prune({ projectKey: 'proj-r2', days: 0 });
    assert.equal(zero.deleted, 0, 'days=0 不按天删');
    assert.equal(zero.evicted, 0, '容量没超就不淘汰');
    assert.equal(fs.existsSync(survivor), true);

    // `days=0` + 容量上限：这条路径必须真的扫一遍（否则容量永远不起作用），
    // 但保留期一条都不许删。
    const zeroWithCapacity = await archive.prune({
      projectKey: 'proj-r2',
      days: 0,
      maxBytes: 1024 * 1024 * 1024,
    });
    assert.equal(zeroWithCapacity.scanned, 1, '容量模式要先扫才能算字节');
    assert.equal(zeroWithCapacity.deleted, 0, 'days=0 时保留期一条都不删');
    assert.equal(fs.existsSync(survivor), true);
  } finally {
    cleanup(directory);
  }
});

test('容量上限：按最旧的已收尾会话淘汰，活动会话不动，仍超限要如实告警', async () => {
  const directory = tempDir('capacity');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const seeded = {};
    for (const [sessionId, ageDays] of [['cap-3d', 3], ['cap-2d', 2], ['cap-1d', 1]]) {
      seeded[sessionId] = await seedClosedSession(archive, {
        sessionId,
        projectKey: 'proj-cap',
        now: FIXED_NOW,
        ageDays,
        lines: 4,
      });
    }
    const active = await archive.openSession({
      sessionId: 'cap-active',
      projectKey: 'proj-cap',
      kind: 'serial',
      createdAt: FIXED_NOW,
    });
    active.appendLines(Array.from({ length: 6 }, (_, index) => ({
      text: `active-${index} ${'y'.repeat(40)}`,
      hostTime: FIXED_NOW,
    })));
    await active.flush();

    const bytesOf = (dir) => fs.readdirSync(dir)
      .filter((name) => fs.statSync(path.join(dir, name)).isFile())
      .reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
    const total = Object.values(seeded).reduce((sum, dir) => sum + bytesOf(dir), 0) + bytesOf(active.directory);
    const oldestBytes = bytesOf(seeded['cap-3d']);
    const maxBytes = total - oldestBytes;

    // days 放得很宽（30 天）→ 保留期一条都不删，全靠容量淘汰。
    const summary = await archive.prune({ projectKey: 'proj-cap', days: 30, maxBytes });
    assert.equal(summary.evicted, 1, '只淘汰到刚好降回上限');
    assert.equal(summary.deleted, 1);
    assert.equal(fs.existsSync(seeded['cap-3d']), false, '最旧的已收尾会话先被淘汰');
    assert.equal(fs.existsSync(seeded['cap-2d']), true);
    assert.equal(fs.existsSync(active.directory), true, '活动会话永不参与淘汰');
    assert.equal(summary.overCapacityBytes, 0);
    assert.equal(summary.projectBytes <= maxBytes, true);

    // 上限低到「只能删活动会话」才够：必须如实告警，而且不许删活动会话。
    const tiny = await archive.prune({ projectKey: 'proj-cap', days: 30, maxBytes: 1 });
    assert.equal(tiny.overCapacityBytes > 0, true);
    const capacityError = tiny.errors.find((error) => error.code === 'logs/capacity-exceeded');
    assert.ok(capacityError, '超限仍不够时必须有一条 capacity-exceeded');
    assert.equal(fs.existsSync(active.directory), true);
    await archive.closeSession('cap-active');
  } finally {
    cleanup(directory);
  }
});

test('prune 逐目录原因（removed）：4 目录混合原因由 Host 判定，deleted 与 removed.length 自洽', async () => {
  const directory = tempDir('removed-mixed');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const projectKey = 'proj-removed';
    // 1) 崩溃残留：closedAt=null，目录 mtime 4 天前（> max(days,1天)）。
    const crash = await seedClosedSession(archive, { sessionId: 'crash-old', projectKey, now: FIXED_NOW, ageDays: 4, lines: 2 });
    backdateClosedAt(crash, null);
    // 2) 保留期到期：5 天前收尾（days=3 实际满 4 天才删）。
    const retention = await seedClosedSession(archive, { sessionId: 'ret-5d', projectKey, now: FIXED_NOW, ageDays: 5, lines: 2 });
    // 3) 容量淘汰候选：1 天前收尾，保留期没到，但超过容量时最旧的已收尾会话先走。
    const capacity = await seedClosedSession(archive, { sessionId: 'cap-1d', projectKey, now: FIXED_NOW, ageDays: 1, lines: 2 });
    // 4) 保留不动：当天收尾，且在容量上限之内。
    const kept = await seedClosedSession(archive, { sessionId: 'keep-today', projectKey, now: FIXED_NOW, ageDays: 0, lines: 2 });

    const bytesOf = dir => fs.readdirSync(dir)
      .filter(name => fs.statSync(path.join(dir, name)).isFile())
      .reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
    // 上限刚好等于「保留不动」那个目录：清掉保留期+崩溃后仍超限，只能淘汰最旧的已收尾会话。
    const maxBytes = bytesOf(kept);
    const reasonsOf = summary => Object.fromEntries(summary.removed.map(item => [item.directoryName, item.reason]));

    // dryRun 只报不删，但逐目录原因和 deleted 必须与真删一致。
    const dry = await archive.prune({ projectKey, days: 3, maxBytes, dryRun: true });
    assert.equal(dry.deleted, dry.removed.length, 'dryRun：deleted 与 removed.length 自洽');
    assert.deepEqual(reasonsOf(dry), { 'crash-old': 'crash-residue', 'ret-5d': 'retention', 'cap-1d': 'capacity' });
    assert.equal(dry.crashed, 1);
    assert.equal(dry.evicted, 1);
    assert.equal(fs.existsSync(retention), true, 'dryRun 不许删');

    const real = await archive.prune({ projectKey, days: 3, maxBytes });
    assert.equal(real.deleted, 3);
    assert.equal(real.deleted, real.removed.length, 'deleted 与 removed.length 必须自洽');
    assert.equal(real.removed.length, 3, '被删的三个目录各一条');
    assert.deepEqual(reasonsOf(real), { 'crash-old': 'crash-residue', 'ret-5d': 'retention', 'cap-1d': 'capacity' });
    assert.equal(fs.existsSync(crash), false, '崩溃残留被清');
    assert.equal(fs.existsSync(retention), false, '保留期到期被清');
    assert.equal(fs.existsSync(capacity), false, '容量淘汰被清');
    assert.equal(fs.existsSync(kept), true, '保留期内的会话没被删，也不在 removed 里');
    // 既有字段含义不动：新字段只多不少。
    for (const field of ['scanned', 'deleted', 'keptActive', 'evicted', 'crashed', 'freedBytes', 'errors', 'days']) {
      assert.equal(field in real, true, `既有字段 ${field} 必须还在`);
    }
  } finally {
    cleanup(directory);
  }
});

test('prune 优先序：同时命中保留期与容量顺序时记 retention，容量不许抢', async () => {
  const directory = tempDir('priority-retention');
  try {
    const projectKey = 'proj-priority';
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const both = await seedClosedSession(archive, {
      sessionId: 'both-oldest', projectKey, now: FIXED_NOW, ageDays: 5, lines: 2,
    });
    const keep = await seedClosedSession(archive, {
      sessionId: 'keep-today', projectKey, now: FIXED_NOW, ageDays: 0, lines: 2,
    });
    const bytesOf = dir => fs.readdirSync(dir)
      .filter(name => fs.statSync(path.join(dir, name)).isFile())
      .reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
    // both-oldest 同时：超过保留期（5 > 3）且在容量「从旧到新」顺序里排第一；
    // 容量上限恰好只容得下 keep-today——如果容量先跑，它会先被当 capacity 淘汰。
    const maxBytes = bytesOf(keep);
    const summary = await archive.prune({ projectKey, days: 3, maxBytes });
    assert.equal(summary.deleted, 1);
    assert.deepEqual(
      summary.removed.map(item => `${item.directoryName}:${item.reason}`),
      ['both-oldest:retention'],
      '同时命中两层时必须记 retention',
    );
    assert.equal(summary.evicted, 0, '容量不许抢保留期的活');
    assert.equal(fs.existsSync(both), false);
    assert.equal(fs.existsSync(keep), true);

    // 对照组：关掉保留期（days=0）后，同一个目录才轮到容量淘汰——证明它确实在容量顺序里。
    await seedClosedSession(archive, { sessionId: 'both-oldest', projectKey, now: FIXED_NOW, ageDays: 5, lines: 2 });
    const control = await archive.prune({ projectKey, days: 0, maxBytes });
    assert.deepEqual(
      control.removed.map(item => `${item.directoryName}:${item.reason}`),
      ['both-oldest:capacity'],
      '保留期关闭后才应轮到容量',
    );
    assert.equal(control.evicted, 1);
    assert.equal(control.deleted, control.removed.length);
    assert.equal(fs.existsSync(keep), true);
  } finally {
    cleanup(directory);
  }
});

test('prune 优先序：容量只在存活（未超保留期）的已收尾会话里淘汰；崩溃残留先清', async () => {
  const directory = tempDir('priority-capacity');
  try {
    const projectKey = 'proj-priority2';
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    // 崩溃残留（4 天前、closedAt=null）+ 保留期到期（5 天前）+ 存活 2 天 + 存活 1 天。
    const crash = await seedClosedSession(archive, { sessionId: 'crash-old', projectKey, now: FIXED_NOW, ageDays: 4, lines: 2 });
    backdateClosedAt(crash, null);
    const expired = await seedClosedSession(archive, { sessionId: 'expired-5d', projectKey, now: FIXED_NOW, ageDays: 5, lines: 2 });
    const mid = await seedClosedSession(archive, { sessionId: 'mid-2d', projectKey, now: FIXED_NOW, ageDays: 2, lines: 2 });
    const fresh = await seedClosedSession(archive, { sessionId: 'fresh-1d', projectKey, now: FIXED_NOW, ageDays: 1, lines: 2 });
    const bytesOf = dir => fs.readdirSync(dir)
      .filter(name => fs.statSync(path.join(dir, name)).isFile())
      .reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
    const maxBytes = bytesOf(fresh);
    const summary = await archive.prune({ projectKey, days: 3, maxBytes });
    assert.deepEqual(
      Object.fromEntries(summary.removed.map(item => [item.directoryName, item.reason])),
      { 'crash-old': 'crash-residue', 'expired-5d': 'retention', 'mid-2d': 'capacity' },
      '崩溃先清、保留期第二、容量最后，且容量只在存活目录里挑',
    );
    assert.equal(summary.evicted, 1, '容量只淘汰了存活目录里最旧的 mid-2d，没把过期目录算成容量');
    assert.equal(summary.crashed, 1);
    assert.equal(summary.deleted, 3);
    assert.equal(summary.deleted, summary.removed.length);
    assert.equal(fs.existsSync(crash), false);
    assert.equal(fs.existsSync(expired), false);
    assert.equal(fs.existsSync(mid), false);
    assert.equal(fs.existsSync(fresh), true, '最年轻的存活目录留下');
  } finally {
    cleanup(directory);
  }
});

test('收尾压缩：关闭后压成 .ndjson.gz，分页读（含索引缺失回退）逐字节相等', async () => {
  const directory = tempDir('compress');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: true });
    const writer = await archive.openSession({
      sessionId: 'zip-1',
      projectKey: 'proj-zip',
      kind: 'serial',
      createdAt: FIXED_NOW,
    });
    const lines = [];
    for (let index = 0; index < 400; index += 1) lines.push({ text: `压缩-${index}-${'z'.repeat(20)}`, hostTime: FIXED_NOW });
    writer.appendLines(lines);
    await writer.flush();
    const plainBytes = fs.readFileSync(writer.filePath);
    await archive.closeSession('zip-1');

    const gzPath = path.join(writer.directory, 'lines.ndjson.gz');
    const indexPath = `${gzPath}.index.json`;
    assert.equal(fs.existsSync(writer.filePath), false, '压缩成功后原 ndjson 必须删掉');
    assert.equal(fs.existsSync(gzPath), true);
    assert.equal(fs.existsSync(indexPath), true);
    assert.equal(gunzipSync(fs.readFileSync(gzPath)).equals(plainBytes), true, '压缩内容必须与原文逐字节相等');
    assert.equal(fs.statSync(gzPath).size < plainBytes.length, true, '压缩要比原文小');

    // 分页读：多种页长都要与原文逐字节相等。
    for (const pageSize of [1024, 4096, 65536]) {
      const chunks = [];
      let offset = 0;
      for (;;) {
        const page = await archive.read({
          projectKey: 'proj-zip',
          sessionId: 'zip-1',
          offsetBytes: offset,
          maxBytes: pageSize,
        });
        const part = Buffer.from(page.bytes, 'base64');
        chunks.push(part);
        offset += part.length;
        if (page.eof) break;
      }
      assert.equal(Buffer.concat(chunks).equals(plainBytes), true, `页长 ${pageSize} 的分页读必须逐字节相等`);
    }

    // 索引丢了也要能读（整份解压回退）。
    fs.rmSync(indexPath);
    const fallback = await archive.read({ projectKey: 'proj-zip', sessionId: 'zip-1' });
    assert.equal(Buffer.from(fallback.bytes, 'base64').equals(plainBytes), true, '没有索引时回退到整份解压');

    // 越界仍然有明确错误。
    await assert.rejects(
      () => archive.read({ projectKey: 'proj-zip', sessionId: 'zip-1', offsetBytes: plainBytes.length + 1 }),
      (error) => error.code === 'session/validation-failed',
    );
  } finally {
    cleanup(directory);
  }
});

test('定时清理：pruneAllProjects 扫所有项目目录，定时器可启停且 dispose 会停', async () => {
  const directory = tempDir('timer');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const a = await seedClosedSession(archive, { sessionId: 's1', projectKey: 'proj-t1', now: FIXED_NOW, ageDays: 9 });
    const b = await seedClosedSession(archive, { sessionId: 's2', projectKey: 'proj-t2', now: FIXED_NOW, ageDays: 9 });
    const keep = await seedClosedSession(archive, { sessionId: 's3', projectKey: 'proj-t2', now: FIXED_NOW, ageDays: 1 });

    const summaries = await archive.pruneAllProjects({ days: 3 });
    assert.equal(summaries.length, 2, '两个项目目录各一份汇总');
    assert.equal(summaries.reduce((sum, item) => sum + item.deleted, 0), 2);
    assert.equal(fs.existsSync(a), false);
    assert.equal(fs.existsSync(b), false);
    assert.equal(fs.existsSync(keep), true);

    assert.equal(archive.startPruneTimer(), true);
    assert.equal(archive.startPruneTimer(), false, '重复启动返回 false');
    archive.stopPruneTimer();
    assert.equal(archive.startPruneTimer(), true);
    archive.dispose();
    assert.equal(archive.startPruneTimer(), true, 'dispose 之后可以重新起（说明 dispose 真的停了）');
    archive.stopPruneTimer();
  } finally {
    cleanup(directory);
  }
});

test('安全防护：链接、非本模块目录、普通文件、越界参数一律不动', async () => {
  const directory = tempDir('safety');
  const outside = tempDir('safety-outside');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const projectDir = archive.projectDirectory('proj-safe');
    fs.mkdirSync(projectDir, { recursive: true });

    // 1) 别人家的目录：哪怕很旧也不许删。
    const foreign = path.join(projectDir, 'someone-elses-dir');
    fs.mkdirSync(foreign);
    fs.writeFileSync(path.join(foreign, 'notes.txt'), 'keep me');
    const foreignWhen = new Date(FIXED_NOW - 30 * DAY_MS);
    fs.utimesSync(foreign, foreignWhen, foreignWhen);

    // 2) 普通文件冒充会话目录：不许删。
    const plain = path.join(projectDir, 'plain-file');
    fs.writeFileSync(plain, 'not a directory');
    fs.utimesSync(plain, foreignWhen, foreignWhen);

    // 3) junction 指向 logs 之外，但内容长得像我们的会话目录：必须拒绝。
    fs.writeFileSync(path.join(outside, 'meta.json'), '{"sessionId":"linked"}\n');
    fs.writeFileSync(path.join(outside, 'lines.ndjson'), '{"t":1,"s":"rx","x":"x\\n"}\n');
    const linked = path.join(projectDir, 'linked');
    fs.symlinkSync(outside, linked, 'junction');
    fs.utimesSync(outside, foreignWhen, foreignWhen);

    const summary = await archive.prune({ projectKey: 'proj-safe', days: 3 });
    assert.equal(summary.deleted, 0);
    assert.equal(fs.existsSync(foreign), true);
    assert.equal(fs.readFileSync(path.join(foreign, 'notes.txt'), 'utf8'), 'keep me');
    assert.equal(fs.existsSync(plain), true);
    assert.equal(fs.existsSync(path.join(outside, 'lines.ndjson')), true, '链接指向的内容一律不动');
    const codes = summary.errors.map((error) => error.code).sort();
    assert.deepEqual(codes, ['logs/not-a-session-directory', 'logs/not-our-directory', 'logs/unsafe-path']);

    // 4) 越界参数：`..` 在进入文件系统之前就被拒。
    for (const sessionId of ['..', '../outside', 'a/b', 'a\\b', '']) {
      await assert.rejects(
        () => archive.read({ projectKey: 'proj-safe', sessionId }),
        (error) => error instanceof SerialLogArchiveError && error.code === 'session/validation-failed',
      );
    }
    // 5) 项目目录本身是个 junction：清理直接拒绝，外面毫发无损。
    const escapedProject = path.join(directory, projectScopeHash('proj-escape'));
    fs.symlinkSync(outside, escapedProject, 'junction');
    await assert.rejects(
      () => archive.prune({ projectKey: 'proj-escape', days: 1 }),
      (error) => error.code === 'session/prune-refused',
    );
    assert.equal(fs.existsSync(path.join(outside, 'meta.json')), true);
  } finally {
    cleanup(directory);
    cleanup(outside);
  }
});

test('RPC logs/read：分页拼接与文件逐字节相等，越界参数有明确错误和 details', async () => {
  const directory = tempDir('rpc-read');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const writer = await archive.openSession({ sessionId: 'serial-log-7', projectKey: 'proj-read', kind: 'serial', createdAt: FIXED_NOW });
    const lines = [];
    for (let index = 0; index < 400; index += 1) lines.push({ text: `田${index}·line`, hostTime: FIXED_NOW });
    writer.appendLines(lines);
    await writer.close();

    // P1-6：日志的 read/prune 只认 Host 从 dshSessionId 推出的项目。
    const handler = createSerialLogRpcHandler({
      catalog: { list: async () => [] },
      logArchive: archive,
      resolveCallerScope: (id) => (id === 'dsh-read' ? 'proj-read' : null),
    });
    const file = writer.filePath;
    const expected = fs.readFileSync(file);

    const chunks = [];
    let offset = 0;
    for (;;) {
      const result = await handler('logs/read', {
        dshSessionId: 'dsh-read',
        sessionId: 'serial-log-7',
        offsetBytes: offset,
        // 1 KiB 一页：页数够多（20+），文件句柄开关不至于把整套测试拖慢。
        maxBytes: 1024,
      });
      assert.equal(result.ok, true);
      assert.deepEqual(
        Object.keys(result.value).sort(),
        ['badLines', 'bytes', 'eof', 'nextOffsetBytes'],
        '响应体字段：bytes/eof/badLines/nextOffsetBytes',
      );
      const bytes = Buffer.from(result.value.bytes, 'base64');
      chunks.push(bytes);
      assert.equal(result.value.badLines, 0);
      assert.equal(result.value.nextOffsetBytes, offset + bytes.length, '没有坏行时 nextOffsetBytes 就是偏移+字节数');
      offset = result.value.nextOffsetBytes;
      if (result.value.eof === true) break;
    }
    const joined = Buffer.concat(chunks);
    assert.equal(joined.equals(expected), true, '分页拼接必须和文件逐字节相等');

    const atEnd = await handler('logs/read', { dshSessionId: 'dsh-read', sessionId: 'serial-log-7', offsetBytes: expected.length });
    assert.equal(atEnd.ok, true);
    assert.equal(atEnd.value.bytes, '');
    assert.equal(atEnd.value.eof, true);

    const pastEnd = await handler('logs/read', {
      dshSessionId: 'dsh-read',
      sessionId: 'serial-log-7',
      offsetBytes: expected.length + 1,
    });
    assert.equal(pastEnd.ok, false);
    assert.equal(pastEnd.error.code, 'session/validation-failed');
    assert.match(pastEnd.error.message, /past the/);
    assert.deepEqual(
      pastEnd.error.details,
      { offsetBytes: expected.length + 1, sizeBytes: expected.length },
      'details 不许在 RPC 层被丢掉（评审 P2-3）',
    );

    for (const payload of [
      { sessionId: 'serial-log-7', offsetBytes: -1 },
      { sessionId: 'serial-log-7', offsetBytes: 1.5 },
      { sessionId: 'serial-log-7', maxBytes: 0 },
      { sessionId: 'serial-log-7', maxBytes: 8 * 1024 * 1024 },
      { sessionId: '../escape' },
      {},
    ]) {
      const result = await handler('logs/read', { dshSessionId: 'dsh-read', ...payload });
      assert.equal(result.ok, false);
      assert.equal(result.error.code, 'session/validation-failed');
    }

    const missing = await handler('logs/read', { dshSessionId: 'dsh-read', sessionId: 'nope' });
    assert.equal(missing.ok, false);
    assert.equal(missing.error.code, 'session/log-not-found');
  } finally {
    cleanup(directory);
  }
});

test('RPC logs/prune：汇总字段齐全，只清调用方这个项目', async () => {
  const directory = tempDir('rpc-prune');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const seeded = {};
    for (const projectKey of ['proj-a', 'proj-b']) {
      seeded[projectKey] = await seedClosedSession(archive, {
        sessionId: 'sess-1',
        projectKey,
        now: FIXED_NOW,
        ageDays: 6,
      });
    }

    const handler = createSerialLogRpcHandler({
      catalog: { list: async () => [] },
      logArchive: archive,
      resolveCallerScope: (id) => ({ 'dsh-a': 'proj-a', 'dsh-b': 'proj-b' })[id] ?? null,
    });
    const result = await handler('logs/prune', { dshSessionId: 'dsh-a', days: 3 });
    assert.equal(result.ok, true);
    assert.deepEqual(
      Object.keys(result.value).sort(),
      [
        'capacityBytes', 'crashed', 'days', 'deleted', 'dryRun', 'errors', 'evicted', 'freedBytes',
        'keptActive', 'keptRetained', 'keptUnfinished', 'overCapacityBytes', 'projectBytes', 'removed', 'scanned',
      ],
      '汇总字段必须齐全（含容量与崩溃会话的分项、逐目录原因 removed）',
    );
    assert.equal(result.value.deleted, 1);
    assert.equal(result.value.days, 3);
    assert.equal(fs.existsSync(seeded['proj-a']), false);
    assert.equal(fs.existsSync(seeded['proj-b']), true, '别的项目一行都不碰');

    const dry = await handler('logs/prune', { dshSessionId: 'dsh-b', days: 3, dryRun: true });
    assert.equal(dry.value.deleted, 1);
    assert.equal(fs.existsSync(seeded['proj-b']), true);

    const invalid = await handler('logs/prune', { dshSessionId: 'dsh-a', days: 1.5 });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.error.code, 'session/validation-failed');

    const invalidCapacity = await handler('logs/prune', { dshSessionId: 'dsh-a', maxBytes: -1 });
    assert.equal(invalidCapacity.ok, false);
    assert.equal(invalidCapacity.error.code, 'session/validation-failed');

    // 路由表里两条新 RPC 都在，路径/方法成对。
    const methods = SERIAL_LOG_ROUTES.map((route) => route.method);
    assert.equal(methods.includes('serialLog/logs/prune'), true);
    assert.equal(methods.includes('serialLog/logs/read'), true);
  } finally {
    cleanup(directory);
  }
});

test('服务端到端：打开瞬间的 boot log 也落盘，close 时先收尾再压缩', async () => {
  const directory = tempDir('service');
  const transport = new BootTransport();
  try {
    const service = new SerialLogService({
      sessionFactory: (options) => new SerialSession({ ...options, transport }),
    });
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, fsyncIntervalMs: 25 });
    service.setLogArchive(archive);

    const session = await service.open({ path: 'COM18', baudRate: 115200, projectKey: 'proj-svc', channel: 'panel' });
    const sessionId = session.getInfo().id;
    transport.emitData('alpha\nbeta\n');
    transport.emitData('gamma\n');

    const sessionDir = path.join(archive.projectDirectory('proj-svc'), sessionId);
    const openMeta = JSON.parse(fs.readFileSync(path.join(sessionDir, 'meta.json'), 'utf8'));
    assert.equal(openMeta.sessionId, sessionId);
    assert.equal(openMeta.kind, 'serial');
    assert.equal(openMeta.closedAt, null);

    assert.equal(await service.close(sessionId), true);
    // 压缩开着：收尾后原文变成 .gz，读取接口透明支持。
    assert.equal(fs.existsSync(path.join(sessionDir, 'lines.ndjson.gz')), true);
    assert.equal(fs.existsSync(path.join(sessionDir, 'lines.ndjson')), false);
    const read = await archive.read({ projectKey: 'proj-svc', sessionId });
    const records = Buffer.from(read.bytes, 'base64').toString('utf8')
      .split('\n').filter((row) => row !== '').map((row) => JSON.parse(row).x);
    assert.deepEqual(
      records,
      ['BOOT: first\n', 'BOOT: second\n', 'alpha\n', 'beta\n', 'gamma\n'],
      '打开瞬间的 boot log 必须在文件里（评审 P1-2）',
    );
    const closedMeta = JSON.parse(fs.readFileSync(path.join(sessionDir, 'meta.json'), 'utf8'));
    assert.equal(Number.isInteger(closedMeta.closedAt), true);
    assert.equal(archive.activeSessionIds().length, 0, '关闭后写入器必须已经收尾');
    assert.deepEqual(service.listOpenSessionIds(), []);
    await service.dispose();
  } finally {
    cleanup(directory);
  }
});

test('RPC 作用域（P1-6）：没有 dshSessionId 就拒绝，伪造 projectKey 也拒绝', async () => {
  const directory = tempDir('scope');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const seeded = await seedClosedSession(archive, {
      sessionId: 'sess-1',
      projectKey: 'proj-real',
      now: FIXED_NOW,
      ageDays: 6,
    });
    const handler = createSerialLogRpcHandler({
      catalog: { list: async () => [] },
      logArchive: archive,
      resolveCallerScope: (id) => (id === 'dsh-real' ? 'proj-real' : null),
    });

    // 1) 不带 dshSessionId：宁可失败，也不许回落到默认项目（那会清掉别人的历史）。
    for (const endpoint of ['logs/prune', 'logs/read']) {
      const result = await handler(endpoint, { sessionId: 'sess-1', projectKey: 'proj-real' });
      assert.equal(result.ok, false, `${endpoint} 没有会话上下文时必须失败`);
      assert.equal(result.error.code, 'session/scope-required');
    }
    // 2) 带了推不出项目的会话 id：同样拒绝。
    const unknown = await handler('logs/prune', { dshSessionId: 'dsh-unknown' });
    assert.equal(unknown.ok, false);
    assert.equal(unknown.error.code, 'session/scope-required');
    // 3) 伪造 projectKey：与派生值不一致就拒绝，并且一个都不许删。
    const forged = await handler('logs/prune', {
      dshSessionId: 'dsh-real',
      projectKey: 'someone-elses-project',
      days: 3,
    });
    assert.equal(forged.ok, false);
    assert.equal(forged.error.code, 'session/validation-failed');
    assert.equal(forged.error.details.claimedProjectKey, 'someone-elses-project');
    assert.equal(forged.error.details.derivedProjectKey, 'proj-real');
    assert.equal(fs.existsSync(seeded), true, '伪造 key 不许产生任何删除');

    const forgedRead = await handler('logs/read', {
      dshSessionId: 'dsh-real',
      projectKey: 'someone-elses-project',
      sessionId: 'sess-1',
    });
    assert.equal(forgedRead.ok, false);
    assert.equal(forgedRead.error.code, 'session/validation-failed');

    // 4) 正确的派生值照常工作（key 一致时 payload 里带上也不影响）。
    const ok = await handler('logs/prune', { dshSessionId: 'dsh-real', projectKey: 'proj-real', days: 3 });
    assert.equal(ok.ok, true);
    assert.equal(ok.value.deleted, 1);
    assert.equal(fs.existsSync(seeded), false);
  } finally {
    cleanup(directory);
  }
});

test('撕裂写的坏行（P1-7）：跳过并计数，前后行照常分页', async () => {
  const directory = tempDir('bad-line');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const writer = await archive.openSession({
      sessionId: 'torn-1',
      projectKey: 'proj-torn',
      kind: 'serial',
      createdAt: FIXED_NOW,
    });
    const lines = [];
    for (let index = 0; index < 40; index += 1) lines.push({ text: `good-${index}`, hostTime: FIXED_NOW });
    writer.appendLines(lines);
    await writer.close();

    // 人为制造一条「有换行但 JSON 非法」的整行（撕裂写的样子：带 NUL、不是 JSON）。
    const file = writer.filePath;
    const raw = fs.readFileSync(file, 'utf8').split('\n');
    raw.pop();
    const corrupt = `{"t":1,"s":"rx","x":"torn\0garbage`;
    raw.splice(20, 0, corrupt);
    fs.writeFileSync(file, `${raw.join('\n')}\n`);
    const size = fs.statSync(file).size;

    const chunks = [];
    let badLines = 0;
    let offset = 0;
    let pages = 0;
    for (;;) {
      const page = await archive.read({ projectKey: 'proj-torn', sessionId: 'torn-1', offsetBytes: offset, maxBytes: 256 });
      const bytes = Buffer.from(page.bytes, 'base64');
      chunks.push(bytes);
      badLines += page.badLines;
      assert.equal(page.nextOffsetBytes > offset, true, '每页必须往前走');
      offset = page.nextOffsetBytes;
      pages += 1;
      assert.ok(pages < 200, '不许因为一条坏行就死循环');
      if (page.eof) break;
    }
    assert.equal(badLines, 1, '坏行必须被数出来');
    const text = Buffer.concat(chunks).toString('utf8');
    assert.equal(text.includes('torn'), false, '坏行不许出现在返回的字节里');
    assert.equal(text.includes('"x":"good-19\\n"'), true, '坏行前面的行还在');
    assert.equal(text.includes('"x":"good-20\\n"'), true, '坏行后面的行还在');
    const records = text.split('\n').filter((row) => row !== '').map((row) => JSON.parse(row));
    assert.equal(records.length, 40, '40 条好行一条不少');
    assert.equal(offset, size, '分页推到最后正好是文件尾');
    assert.equal(text.length < size, true, '返回的字节比文件小（坏行被剔掉）');
  } finally {
    cleanup(directory);
  }
});

test('排空超时（P1-5）：flush 明确失败，close 如实记失败并把队列算进丢失', async () => {
  const directory = tempDir('drain-timeout');
  try {
    // 写永远不返回的盘：模拟网络盘/坏道卡死。
    const stuckFs = wrapWrites(baseLogFs(), () => () => new Promise(() => {}));
    const archive = new SerialLogArchive({
      directory,
      now: () => FIXED_NOW,
      fileSystem: stuckFs,
      drainTimeoutMs: 1000,
      compressOnClose: false,
    });
    const writer = await archive.openSession({
      sessionId: 'stuck-1',
      projectKey: 'proj-stuck',
      kind: 'serial',
      createdAt: FIXED_NOW,
    });
    writer.appendLines([{ text: 'never-written', hostTime: FIXED_NOW }]);
    const started = Date.now();
    await assert.rejects(
      () => writer.flush(),
      (error) => error.code === 'logs/drain-timeout',
    );
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 900 && elapsed < 5000, `flush 必须在有界时间内失败（实测 ${elapsed}ms）`);
    assert.equal(writer.stats().linesLost >= 1, true, '没写成的行要算进 linesLost');

    const closed = archive.closeSession('stuck-1');
    const closedStats = await closed;
    assert.equal(closedStats.drainTimedOut, true, 'close 要如实标出排空超时');
    assert.equal(closedStats.failed.code, 'logs/drain-timeout');
    assert.equal(closedStats.linesLost >= 1, true);
  } finally {
    cleanup(directory);
  }
});

test('写队列硬上限（P1-5）：到顶后明确拒绝、计入 linesLost、并只告警一次', async () => {
  const directory = tempDir('queue-cap');
  try {
    const stuckFs = wrapWrites(baseLogFs(), () => () => new Promise(() => {}));
    const failures = [];
    const archive = new SerialLogArchive({
      directory,
      now: () => FIXED_NOW,
      fileSystem: stuckFs,
      drainTimeoutMs: 1000,
      compressOnClose: false,
    });
    const writer = await archive.openSession({
      sessionId: 'cap-1',
      projectKey: 'proj-capq',
      kind: 'serial',
      createdAt: FIXED_NOW,
      onFailure: (failure) => failures.push(failure),
    });
    let rejected = 0;
    for (let round = 0; round < 80 && rejected === 0; round += 1) {
      const batch = Array.from({ length: 2000 }, (_, index) => ({
        text: `fill-${round}-${index}-${'q'.repeat(60)}`,
        hostTime: FIXED_NOW,
      }));
      rejected = writer.appendLines(batch).rejected;
    }
    const stats = writer.stats();
    assert.ok(rejected > 0, '硬上限到了必须拒绝，不许无限涨内存');
    assert.equal(stats.queuedBytes <= stats.maxQueuedBytes, true, '队列字节数不许超过硬上限');
    assert.equal(stats.linesLost > 0, true, '被拒的行必须算进 linesLost');
    const overflow = failures.filter((failure) => failure.code === 'logs/queue-overflow');
    assert.equal(overflow.length, 1, '队列溢出只告警一次（不刷屏）');
    writer.dispose();
  } finally {
    cleanup(directory);
  }
});

test('两层淘汰（3 天 + 2 GiB）：取先触发者；days=0 只关按天、容量仍生效', async () => {
  assert.equal(DEFAULT_MAX_PROJECT_BYTES, 2147483648, 'owner 定的每项目上限默认 2 GiB');
  const defaults = resolveLogArchiveSettings({});
  assert.equal(defaults.maxProjectBytes, 2147483648);
  assert.equal(defaults.retentionDays, 3);
  assert.equal(defaults.drainTimeoutMs, 5000);
  assert.equal(defaults.pruneIntervalMs, 60 * 60 * 1000, '定时清理按小时级');

  const directory = tempDir('two-layer');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    // 场景 A：都没超容量，但有一个超过 3 天 → 按天删。
    const old = await seedClosedSession(archive, { sessionId: 'old', projectKey: 'proj-two', now: FIXED_NOW, ageDays: 5 });
    const fresh = await seedClosedSession(archive, { sessionId: 'fresh', projectKey: 'proj-two', now: FIXED_NOW, ageDays: 1 });
    const scenarioA = await archive.prune({ projectKey: 'proj-two', days: 3 });
    assert.equal(scenarioA.deleted, 1);
    assert.equal(scenarioA.evicted, 0, '场景 A 是「按天」先触发');
    assert.equal(fs.existsSync(old), false);
    assert.equal(fs.existsSync(fresh), true);

    // 场景 B：都没超过 3 天，但总量超容量 → 按最旧的已收尾会话淘汰。
    const b1 = await seedClosedSession(archive, { sessionId: 'b1', projectKey: 'proj-two', now: FIXED_NOW, ageDays: 2, lines: 6 });
    const b2 = await seedClosedSession(archive, { sessionId: 'b2', projectKey: 'proj-two', now: FIXED_NOW, ageDays: 1, lines: 6 });
    const bytesOf = (dir) => fs.readdirSync(dir)
      .filter((name) => fs.statSync(path.join(dir, name)).isFile())
      .reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
    const total = bytesOf(fresh) + bytesOf(b1) + bytesOf(b2);
    const scenarioB = await archive.prune({
      projectKey: 'proj-two',
      days: 3,
      maxBytes: total - bytesOf(b1),
    });
    assert.equal(scenarioB.deleted, 1);
    assert.equal(scenarioB.evicted, 1, '场景 B 是「按容量」先触发');
    assert.equal(fs.existsSync(b1), false, '最旧的已收尾会话被淘汰');

    // days=0：只关掉「按天」，容量还生效。
    const c1 = await seedClosedSession(archive, { sessionId: 'c1', projectKey: 'proj-two', now: FIXED_NOW, ageDays: 30, lines: 6 });
    const keepByDays = await archive.prune({ projectKey: 'proj-two', days: 0 });
    assert.equal(keepByDays.deleted, 0, 'days=0 不按天删');
    assert.equal(fs.existsSync(c1), true);
    const capacityOnly = await archive.prune({ projectKey: 'proj-two', days: 0, maxBytes: 1 });
    assert.equal(capacityOnly.evicted > 0, true, 'days=0 时容量上限仍然生效');
  } finally {
    cleanup(directory);
  }
});

test('总账一致（P2-1）：首批被拒的行只算一次，会话与写入器逐场景相等', async () => {
  // 场景 1：目标消失（2 行已落盘 → 目录被删 → 再写 1 行）
  const directory = tempDir('ledger-target');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const transport = new FakeTransport();
    const session = new SerialSession({ id: 'serial-log-1', path: 'COM18', baudRate: 115200, transport });
    await session.open();
    const writer = await attachPersister(archive, session, { sessionId: 'serial-log-1', projectKey: 'proj-ledger' });
    transport.emitData('one\ntwo\n');
    await writer.flush();
    fs.rmSync(writer.directory, { recursive: true, force: true });
    transport.emitData('three\n');
    session.flushPendingData();
    const persistence = session.getPersistenceStats();
    assert.equal(persistence.rejectedLines, writer.stats().linesLost, '会话总账必须等于写入器总账');
    assert.equal(writer.stats().linesLost, 1, '前两行已经落盘，只有第三行丢');
    assert.equal(session.getStats().droppedLines, 1, 'droppedLines 也要是同一个数');
    await session.close();
    writer.dispose();
  } finally {
    cleanup(directory);
  }

  // 场景 2：队列溢出（写永不返回，一直灌到 8 MiB 硬上限）
  const directory2 = tempDir('ledger-overflow');
  try {
    const stuckFs = wrapWrites(baseLogFs(), () => () => new Promise(() => {}));
    const archive = new SerialLogArchive({
      directory: directory2,
      now: () => FIXED_NOW,
      fileSystem: stuckFs,
      drainTimeoutMs: 1000,
      compressOnClose: false,
    });
    const transport = new FakeTransport();
    const session = new SerialSession({ id: 'serial-log-1', path: 'COM18', baudRate: 115200, transport });
    await session.open();
    const writer = await attachPersister(archive, session, { sessionId: 'serial-log-1', projectKey: 'proj-ledger2' });
    for (let round = 0; round < 80; round += 1) {
      let chunk = '';
      for (let index = 0; index < 2000; index += 1) chunk += `fill-${round}-${index}-${'q'.repeat(60)}\n`;
      transport.emitData(chunk);
      if (writer.stats().linesRejected > 0) break;
    }
    const stats = writer.stats();
    assert.ok(stats.linesRejected > 0, '必须真的触发队列硬上限');
    const persistence = session.getPersistenceStats();
    assert.equal(persistence.rejectedLines, stats.linesLost, '溢出场景：会话总账必须等于写入器总账');
    assert.ok(persistence.rejectedLines > 0);
    await session.close();
    writer.dispose();
  } finally {
    cleanup(directory2);
  }
});

test('flush 超时的 details（P2-2）：pendingLines 与真正记进 linesLost 的行数一致', async () => {
  const directory = tempDir('drain-details');
  try {
    const stuckFs = wrapWrites(baseLogFs(), () => () => new Promise(() => {}));
    const archive = new SerialLogArchive({
      directory,
      now: () => FIXED_NOW,
      fileSystem: stuckFs,
      drainTimeoutMs: 1000,
      compressOnClose: false,
    });
    const writer = await archive.openSession({
      sessionId: 'stuck-2',
      projectKey: 'proj-details',
      kind: 'serial',
      createdAt: FIXED_NOW,
    });
    writer.appendLines([
      { text: 'never-1', hostTime: FIXED_NOW },
      { text: 'never-2', hostTime: FIXED_NOW },
      { text: 'never-3', hostTime: FIXED_NOW },
    ]);
    const error = await writer.flush().then(() => null, (thrown) => thrown);
    assert.equal(error.code, 'logs/drain-timeout');
    assert.equal(error.details.pendingLines, 3, 'details 必须说清楚有几行还没写进文件');
    assert.equal(error.details.linesLost, 3, '这次超时会记进 linesLost 的就是这 3 行');
    assert.equal(error.details.pendingLines, error.details.linesLost, '两个数不许自相矛盾');
    assert.equal(error.details.queuedLines, undefined, '旧的 queuedLines 已删除（它会报 0）');
    assert.equal(writer.stats().linesLost, 3);
    writer.dispose();
  } finally {
    cleanup(directory);
  }
});

test('小页（P2-3）：maxBytes 小于一行时只返回一整行，不放大到 64 KiB', async () => {
  const directory = tempDir('small-page');
  try {
    const archive = new SerialLogArchive({ directory, now: () => FIXED_NOW, compressOnClose: false });
    const writer = await archive.openSession({
      sessionId: 'short-page',
      projectKey: 'proj-short',
      kind: 'serial',
      createdAt: FIXED_NOW,
    });
    const firstText = 'A'.repeat(200);
    const secondText = 'B'.repeat(200);
    writer.appendLines([
      { text: firstText, hostTime: FIXED_NOW },
      { text: secondText, hostTime: FIXED_NOW },
    ]);
    await writer.close();

    const firstLine = `${JSON.stringify({ t: FIXED_NOW, s: 'rx', x: `${firstText}\n` })}\n`;
    const secondLine = `${JSON.stringify({ t: FIXED_NOW, s: 'rx', x: `${secondText}\n` })}\n`;

    // maxBytes=16 远小于一行：必须正好返回一行（200 B 文本 + 信封 ≈ 235 B），不是 64 KiB。
    const page = await archive.read({ projectKey: 'proj-short', sessionId: 'short-page', offsetBytes: 0, maxBytes: 16 });
    const bytes = Buffer.from(page.bytes, 'base64');
    assert.equal(bytes.toString('utf8'), firstLine, '只返回第一整行');
    assert.equal(bytes.length, firstLine.length);
    assert.ok(bytes.length < 1024, `不许放大到 64 KiB（实际 ${bytes.length} B）`);
    assert.equal(page.nextOffsetBytes, firstLine.length);
    assert.equal(page.badLines, 0);

    const second = await archive.read({
      projectKey: 'proj-short',
      sessionId: 'short-page',
      offsetBytes: page.nextOffsetBytes,
      maxBytes: 16,
    });
    assert.equal(Buffer.from(second.bytes, 'base64').toString('utf8'), secondLine);
    assert.equal(second.eof, true);
  } finally {
    cleanup(directory);
  }
});

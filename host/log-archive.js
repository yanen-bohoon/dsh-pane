import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join, resolve as resolvePath, sep } from 'node:path';
import * as nodeFs from 'node:fs/promises';
import * as nodeFsSync from 'node:fs';
import { gzip, gunzipSync } from 'node:zlib';
import { promisify } from 'node:util';
import { resolveSshDataDirectory } from './ssh-storage.js';

/**
 * 串口会话日志落盘 + 保留期清理 + 容量治理。
 *
 * 这一层存在的唯一理由：收数据不再依赖界面。行在装配出来的那一刻就进本模块的
 * 写队列，和 WebSocket / 面板渲染完全解耦；队列满时按既有源头回压按住串口读，
 * 而不是丢行。
 *
 * 文件格式是冻结契约（item 27 的前端查看器按它读），改一处就是换一份契约：
 *
 * ```
 * logs/
 *   <sha256(projectKey) 前 16 位 hex>/
 *     <sessionId>/
 *       lines.ndjson       一行一条 {"t":毫秒, "s":"rx|tx|flash|sys", "x":"该行完整文本\n"}
 *       lines.ndjson.gz    收尾压缩后的同一份字节（多段 gzip 成员）
 *       lines.ndjson.gz.index.json  压缩索引：每段的「解压起点 / 压缩起点 / 压缩长度」
 *       meta.json          {"sessionId","kind","path","baudRate","createdAt","closedAt"}
 *       .writing           写者租约 {"pid","startedAt","heartbeatAt"}，收尾即删
 * ```
 *
 * `<sessionId>` 目录在同一进程内唯一；但会话 id 每次启动都从 `serial-log-1`
 * 重新数，跨进程会撞名。撞名时用 `<sessionId>~2`、`~3`… 另起一个目录（`~` 不在
 * 合法 id 字符集里，所以能无歧义地剥掉），`meta.json` 里的 `sessionId` 仍是真实
 * id——否则新会话会往旧会话的文件里追加、并覆盖它的 meta，历史就串了。
 */

/** `s` 字段允许的取值。新增一种源要同时改这里和 `recordKindOf`。 */
export const LOG_RECORD_KINDS = Object.freeze(['rx', 'tx', 'flash', 'sys']);

/** 默认保留 3 天（owner 定的）。0 或负数表示「不自动删」。 */
export const DEFAULT_LOG_RETENTION_DAYS = 3;

/**
 * fsync 默认间隔 1 秒。
 *
 * 取 1 秒而不是「每条一行一次」：本机实测「写一行 + fsync」约 2.6–3.1 ms/行
 * （327–387 行/s），而 921600 8N1 按 32 B/行约 2880 行/s、1 Mbaud 约 3125 行/s，
 * 每行一次 fsync 会让磁盘变成收数据的天花板，而这正是本卡要解耦的东西。
 *
 * 取 1 秒而不是 10 秒：崩溃时最坏丢的是最近 1 秒内的行（115200 约 25 KB、
 * 1 Mbaud 约 216 KB，都小于写队列 256 KiB 高水位），所以「为省 fsync 而攒队列」
 * 没有意义——崩溃安全的边界就是 1 秒窗口。
 */
export const DEFAULT_FSYNC_INTERVAL_MS = 1000;

/**
 * fsync 间隔的合法区间（契约，守门用例断言默认值落在区间内）。
 *
 * 下限 200 ms：再小就是「每几行一次 fsync」，磁盘吞吐会压住收数据。
 * 上限 5000 ms：再大，崩溃窗口就超过写队列高水位能吸收的量（1 Mbaud 5 s ≈ 1 MB）。
 */
export const MIN_FSYNC_INTERVAL_MS = 200;
export const MAX_FSYNC_INTERVAL_MS = 5000;

/**
 * 写队列高/低水位。
 *
 * 高水位 256 KiB：比一次 fsync 窗口（1 Mbaud 约 216 KB）略大，正常磁盘根本填不满，
 * 只有磁盘真的卡住才会触发；触发后按住串口读，字节停在驱动缓冲里，一行不丢。
 * 低水位 64 KiB 拉出 4:1 回滞，避免队列在阈值上抖动 pause/resume。
 *
 * 已知边界（写进 README，不藏）：`host/read-backpressure.js` 的
 * `PAUSED_READ_CAPACITY_BYTES` 是 68 KiB，所以按住读取能吸收的时长 = 68 KiB ÷ 码率。
 * 高码率下「一行不丢」只在磁盘卡顿不超过「攒满高水位 + 吸收容量」时成立；
 * 超过之后驱动侧开始丢字节，由既有的 `read-paused-overflow` 告警发出来（不静默）。
 * 注意：`host/read-backpressure.js` 到上限会先放行一个窗口再告警，所以长停摆下
 * 真丢的只是计时器迟到的那几毫秒，不再是「按住多久就丢多久」。
 */
export const PERSIST_QUEUE_HIGH_WATERMARK_BYTES = 256 * 1024;
export const PERSIST_QUEUE_LOW_WATERMARK_BYTES = 64 * 1024;

/** 分页读的默认/最大块：一次 256 KiB 够查看器渲染几千行，又不至于卡住 Host。 */
export const DEFAULT_LOG_READ_MAX_BYTES = 256 * 1024;
export const MAX_LOG_READ_BYTES = 4 * 1024 * 1024;

export const LOG_DIRECTORY_MODE = 0o700;
export const LOG_FILE_MODE = 0o600;

/** 收尾压缩默认开：串口文本高度重复，实测压缩比见自测记录。 */
export const DEFAULT_COMPRESS_ON_CLOSE = true;

/** 压缩分段的解压块大小：1 MiB 一段，随机读只解一段。 */
export const COMPRESS_CHUNK_BYTES = 1024 * 1024;

/**
 * 定时清理默认 1 小时。
 *
 * owner 的要求是「按小时级低频跑」：比前端「打开页面清一次」稀疏得多，长期不开面板
 * 也不会一直积压；再密就是无意义的 IO（一天 24 次足够），再稀就变成「大半天不清」。
 */
export const DEFAULT_PRUNE_INTERVAL_MS = 60 * 60 * 1000;

/**
 * 每项目容量上限默认 2 GiB（owner 已拍板：**保留 3 天 + 每项目 2 GB，先触发者生效**）。
 *
 * 计量口径：只算「本项目目录下、本模块创建的会话目录」里的直接文件（`lines.ndjson` /
 * `.gz` / 索引 / `meta.json` / `.writing`），按**磁盘上的实际大小**算——所以收尾压缩
 * 之后就是压缩后的大小（这正是压缩能降低容量压力的原因）。项目目录下的其它文件
 * （别人放的、非本模块创建的目录）不计入、也不会被删。
 */
export const DEFAULT_MAX_PROJECT_BYTES = 2 * 1024 * 1024 * 1024;

/**
 * 写队列的硬内存上限：8 MiB / 会话。
 *
 * 正常情况下 256 KiB 高水位就会按住串口读，队列根本不会涨到这么大。这个上限只在
 * 「回压也救不了」时生效（例如传输层不支持暂停、或消费者是同步假串口）：到顶之后
 * 新行**明确拒绝并计入 `linesLost`**，绝不允许内存无限涨——这是评审 P1-5 要求的那条闸。
 * 8 MiB ≈ 1 Mbaud 下 37 个 fsync 窗口，足够扛住任何一次正常磁盘抖动。
 */
export const MAX_PERSIST_QUEUE_BYTES = 8 * 1024 * 1024;

/**
 * `close()` / `flush()` 等写队列排空的上限：默认 5 秒。
 *
 * 依据：1 Mbaud 下满队列（256 KiB 高水位）在正常盘上约 1.2 s 排空，5 s 是 4 倍余量；
 * 超过 5 s 基本可以判定盘卡死（网络盘/坏道/杀软），此时**如实报失败**并把没写成的行
 * 计进 `linesLost`，不能假装写完、也不能让「断开」永远转圈。
 */
export const DEFAULT_DRAIN_TIMEOUT_MS = 5000;
export const MIN_DRAIN_TIMEOUT_MS = 1000;
export const MAX_DRAIN_TIMEOUT_MS = 30000;


/**
 * 写者租约（`.writing`）的心跳与失效阈值。
 *
 * 心跳每 2 s 刷新一次，6 s 没刷新就认为写者已经不在了：这样「跨进程正在写的会话」
 * 不会被另一个进程的清理当成历史删掉，而崩溃留下的租约最多 6 s 就失效、可以按
 * 「崩溃会话」规则清理。只判 pid 不够（pid 会被复用），所以还要心跳新鲜。
 */
export const LEASE_FILE = '.writing';
export const LEASE_REFRESH_MS = 2000;
export const LEASE_STALE_MS = 6000;

const LINES_FILE = 'lines.ndjson';
const LINES_GZ_FILE = 'lines.ndjson.gz';
const LINES_INDEX_FILE = 'lines.ndjson.gz.index.json';
const META_FILE = 'meta.json';
const TAIL_SCAN_CHUNK_BYTES = 64 * 1024;
/**
 * 分页读「一整行比一页还长」时的向后找换行上限：4 MiB。
 *
 * 装配器把单行压到 64 KiB 以内，所以正常情况下增长几十 KB 就够；这个上限只是
 * 防止一条超长坏行把一次分页读拖成全文件扫描。
 */
const MAX_PAGE_GROW_BYTES = 4 * 1024 * 1024;
const VERIFY_THROTTLE_MS = 100;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 会话 id 段：不含 `~`，所以 `~n` 后缀能被无歧义地剥掉。 */
const SESSION_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
/** 完整目录名 = 合法 sessionId + 可选 `~n`（n ≥ 2，与分配上界 999 对齐）。 */
const SESSION_DIRECTORY = /^([A-Za-z0-9][A-Za-z0-9._-]{0,127})(?:~([0-9]{1,3}))?$/;

const gzipAsync = promisify(gzip);

/** Error with a stable Serial Log error code (shares the `session/` vocabulary). */
export class SerialLogArchiveError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'SerialLogArchiveError';
    this.code = code;
    this.details = details;
  }
}

const DEFAULT_LOG_FILE_SYSTEM = {
  mkdir: (path, options) => nodeFs.mkdir(path, options),
  chmod: (path, mode) => nodeFs.chmod(path, mode),
  readdir: (path) => nodeFs.readdir(path),
  stat: (path) => nodeFs.stat(path),
  lstat: (path) => nodeFs.lstat(path),
  realpath: (path) => Promise.resolve(nodeFsSync.realpathSync.native(path)),
  rm: (path, options) => nodeFs.rm(path, options),
  open: (path, flags, mode) => nodeFs.open(path, flags, mode),
  readFile: (path, options) => nodeFs.readFile(path, options),
  writeFile: (path, data, options) => nodeFs.writeFile(path, data, options),
  rename: (from, to) => nodeFs.rename(from, to),
  exists: (path) => nodeFsSync.existsSync(path),
};

/**
 * 日志根的解析规则与 `resolveSshDataDirectory` 完全同款：`$DSH_HOME` 优先，否则
 * `~/.dsh`；只是最后一级从 `ssh` 换成 `logs`，所以两个目录永远是兄弟。
 *
 * @param {{ env?: Record<string, string | undefined>, home?: string }} [options]
 * @returns {string}
 */
export function resolveLogArchiveDirectory({ env = process.env, home = homedir() } = {}) {
  return join(dirname(resolveSshDataDirectory({ env, home })), 'logs');
}

/**
 * 项目目录名：项目 key 的 sha256（UTF-8 字节）十六进制小写取前 16 位。
 *
 * 前端查看器必须用同一算式才能找到目录；不用 key 本身是因为它可能有大小写、
 * 分隔符、超长路径和保留字（`__proto__` 也是合法 key）。
 *
 * @param {string} projectKey
 * @returns {string}
 */
export function projectScopeHash(projectKey) {
  const key = typeof projectKey === 'string' && projectKey.trim() !== '' ? projectKey.trim() : '';
  return createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16);
}

function readEnvInteger(env, name, fallback, { min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY } = {}) {
  const raw = env?.[name];
  if (typeof raw !== 'string' || raw.trim() === '') return { value: fallback, warning: null };
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return {
      value: fallback,
      warning: `${name}=${raw.trim()} 不是合法整数（允许 ${min}..${max}），已按默认值 ${fallback} 处理`,
    };
  }
  return { value: parsed, warning: null };
}

/**
 * 把一条日志行的字段 → `s`。会话里一行只带 `source`/`kind`/`direction` 三处线索：
 * 界面写入的 TX 带 `direction: 'tx'`，esptool 输出带 `source: 'flash'`，AI 工作流
 * 事件带 `source: 'agent'`，其余都是串口收到的 RX。
 */
export function recordKindOf(line) {
  if (line?.source === 'agent') return 'sys';
  if (line?.source === 'flash') return 'flash';
  if (line?.kind === 'tx' || line?.direction === 'tx' || line?.source === 'human') return 'tx';
  return 'rx';
}

/** 一条会话行落成 ndjson 记录。`x` 一律补一个换行符，不做长度截断。 */
export function logRecordFor(line, now = Date.now) {
  const text = typeof line?.text === 'string' ? line.text : String(line?.text ?? '');
  const at = Number.isFinite(line?.hostTime) ? line.hostTime : now();
  return { t: at, s: recordKindOf(line), x: `${text}\n` };
}

/**
 * 配置项 `logRetentionDays`：`DSH_SERIAL_LOG_RETENTION_DAYS` 优先，否则默认 3。
 * 0 或负数表示不自动删；非法值退回默认。
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {number}
 */
export function resolveLogRetentionDays(env = process.env) {
  const raw = env?.DSH_SERIAL_LOG_RETENTION_DAYS;
  if (typeof raw !== 'string' || raw.trim() === '') return DEFAULT_LOG_RETENTION_DAYS;
  const parsed = Number(raw.trim());
  return Number.isInteger(parsed) ? parsed : DEFAULT_LOG_RETENTION_DAYS;
}

/**
 * 配置项 `logFsyncIntervalMs`：`DSH_SERIAL_LOG_FSYNC_INTERVAL_MS` 优先，否则 1000ms。
 * 非法值（含 0）退回默认——0 **不是**「关掉 fsync」，README 里写清楚了。
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {number}
 */
export function resolveLogFsyncIntervalMs(env = process.env) {
  const raw = env?.DSH_SERIAL_LOG_FSYNC_INTERVAL_MS;
  if (typeof raw !== 'string' || raw.trim() === '') return DEFAULT_FSYNC_INTERVAL_MS;
  return normalizeFsyncInterval(Number(raw.trim()));
}

function normalizeFsyncInterval(value) {
  return Number.isInteger(value) && value >= MIN_FSYNC_INTERVAL_MS && value <= MAX_FSYNC_INTERVAL_MS
    ? value
    : DEFAULT_FSYNC_INTERVAL_MS;
}

/**
 * 一次解析全部日志落盘设置（Host 侧配置面）。
 *
 * 非法值不静默吞掉：返回 `warnings[]`，由组合根在启动时打成一条告警。这样「0 被
 * 当成默认值」这种事不会变成一个没人知道的坑。
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {{
 *   retentionDays: number,
 *   fsyncIntervalMs: number,
 *   maxProjectBytes: number,
 *   compressOnClose: boolean,
 *   pruneIntervalMs: number,
 *   drainTimeoutMs: number,
 *   warnings: string[],
 * }}
 */
export function resolveLogArchiveSettings(env = process.env) {
  const warnings = [];
  const retention = readEnvInteger(env, 'DSH_SERIAL_LOG_RETENTION_DAYS', DEFAULT_LOG_RETENTION_DAYS, {
    min: -36500,
    max: 36500,
  });
  if (retention.warning !== null) warnings.push(retention.warning);

  const rawFsync = typeof env?.DSH_SERIAL_LOG_FSYNC_INTERVAL_MS === 'string'
    ? env.DSH_SERIAL_LOG_FSYNC_INTERVAL_MS.trim()
    : '';
  let fsyncIntervalMs = DEFAULT_FSYNC_INTERVAL_MS;
  if (rawFsync !== '') {
    const parsed = Number(rawFsync);
    fsyncIntervalMs = normalizeFsyncInterval(parsed);
    if (fsyncIntervalMs !== parsed) {
      warnings.push(
        `DSH_SERIAL_LOG_FSYNC_INTERVAL_MS=${rawFsync} 不可用（允许 ${MIN_FSYNC_INTERVAL_MS}..${MAX_FSYNC_INTERVAL_MS}，`
        + `0 不是「关闭 fsync」），已按默认值 ${DEFAULT_FSYNC_INTERVAL_MS}ms 处理`,
      );
    }
  }

  // owner 的措辞是 `logProjectMaxBytes`，早先的代码/README 用 `logMaxProjectBytes`；
  // 两个环境变量都认，语义完全一样（前者优先），避免因为名字对不上而「决定没落地」。
  const capacityName = typeof env?.DSH_SERIAL_LOG_PROJECT_MAX_BYTES === 'string'
    ? 'DSH_SERIAL_LOG_PROJECT_MAX_BYTES'
    : 'DSH_SERIAL_LOG_MAX_PROJECT_BYTES';
  const capacity = readEnvInteger(env, capacityName, DEFAULT_MAX_PROJECT_BYTES, {
    min: 0,
    max: Number.MAX_SAFE_INTEGER,
  });
  if (capacity.warning !== null) warnings.push(capacity.warning);

  const pruneInterval = readEnvInteger(env, 'DSH_SERIAL_LOG_PRUNE_INTERVAL_MS', DEFAULT_PRUNE_INTERVAL_MS, {
    min: 60_000,
    max: 7 * DAY_MS,
  });
  if (pruneInterval.warning !== null) warnings.push(pruneInterval.warning);

  const drain = readEnvInteger(env, 'DSH_SERIAL_LOG_DRAIN_TIMEOUT_MS', DEFAULT_DRAIN_TIMEOUT_MS, {
    min: MIN_DRAIN_TIMEOUT_MS,
    max: MAX_DRAIN_TIMEOUT_MS,
  });
  if (drain.warning !== null) warnings.push(drain.warning);

  const rawCompress = typeof env?.DSH_SERIAL_LOG_COMPRESS_ON_CLOSE === 'string'
    ? env.DSH_SERIAL_LOG_COMPRESS_ON_CLOSE.trim().toLowerCase()
    : '';
  let compressOnClose = DEFAULT_COMPRESS_ON_CLOSE;
  if (rawCompress !== '') {
    if (['1', 'true', 'yes', 'on'].includes(rawCompress)) compressOnClose = true;
    else if (['0', 'false', 'no', 'off'].includes(rawCompress)) compressOnClose = false;
    else warnings.push(`DSH_SERIAL_LOG_COMPRESS_ON_CLOSE=${rawCompress} 不是布尔值，已按默认值 true 处理`);
  }

  return {
    retentionDays: retention.value,
    fsyncIntervalMs,
    maxProjectBytes: capacity.value,
    compressOnClose,
    pruneIntervalMs: pruneInterval.value,
    drainTimeoutMs: drain.value,
    warnings,
  };
}

function isPlainDirectory(entry) {
  return entry !== null && typeof entry === 'object'
    && typeof entry.isDirectory === 'function' && entry.isDirectory() === true;
}

function isSymbolicLink(entry) {
  return entry !== null && typeof entry === 'object'
    && typeof entry.isSymbolicLink === 'function' && entry.isSymbolicLink() === true;
}

function isRegularFile(entry) {
  return entry !== null && typeof entry === 'object'
    && typeof entry.isFile === 'function' && entry.isFile() === true;
}

function samePath(left, right) {
  const a = resolvePath(left);
  const b = resolvePath(right);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** 一个路径段能不能当目录名：不许分隔符、不许 `.`/`..`、不许空。 */
export function isSafeLogSegment(name) {
  return typeof name === 'string' && SESSION_SEGMENT.test(name);
}

/**
 * `<sessionId>` 或 `<sessionId>~n` 的基名（真实 sessionId）；不是本模块的目录名时
 * 返回 null。
 *
 * 这里必须**整名一次匹配**：先拿整名去验 `isSafeLogSegment` 会把所有 `~n` 判死
 * （`~` 不在会话 id 字符集里），而那正是「重启一次之后保留期与 logs/read 双双
 * 失效」的成因。`~n` 的 n 用 `[0-9]{1,3}`，与分配上界 999 对齐，`~10` 不会被漏。
 */
export function logSessionBaseName(name) {
  if (typeof name !== 'string') return null;
  const match = SESSION_DIRECTORY.exec(name);
  if (match === null) return null;
  if (match[2] !== undefined) {
    const index = Number(match[2]);
    if (!Number.isInteger(index) || index < 2 || index > 999) return null;
  }
  return match[1];
}

/** `<sessionId>~n` 的 n（精确目录名是 0）。 */
function sessionDirectoryIndex(name) {
  const match = SESSION_DIRECTORY.exec(name);
  if (match === null) return null;
  return match[2] === undefined ? 0 : Number(match[2]);
}

function isInside(root, candidate) {
  const base = resolvePath(root);
  const target = resolvePath(candidate);
  return target === base || target.startsWith(`${base}${sep}`);
}

function randomSuffix() {
  return `${process.pid}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2)}`;
}

function isMissing(error) {
  return error !== null && typeof error === 'object'
    && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}

function errorMessageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * pid 还在不在。`EPERM` 说明进程存在但没权限发信号，同样算活着。
 * 只判 pid 不够（会被复用），所以租约还要心跳新鲜才算活动。
 */
function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error !== null && typeof error === 'object' && error.code === 'EPERM';
  }
}

/**
 * 文件内最后一个换行之后的偏移（= 可读的完整字节数）。没有换行时是 0。
 *
 * @param {{ read: Function }} handle
 * @param {number} size
 * @returns {Promise<number>}
 */
async function lastCompleteOffset(handle, size) {
  let position = size;
  while (position > 0) {
    const length = Math.min(TAIL_SCAN_CHUNK_BYTES, position);
    const start = position - length;
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, start);
    const index = bytesRead > 0 ? buffer.lastIndexOf(0x0a, bytesRead - 1) : -1;
    if (index >= 0) return start + index + 1;
    position = start;
  }
  return 0;
}

/**
 * 只保留合法的 ndjson 记录行：坏行**跳过并计数**（评审 P1-7）。
 *
 * 「有换行但 JSON 非法」的行（撕裂写、带 NUL 的整行）如果原样返回，查看器逐行
 * `JSON.parse` 会抛，一条坏行就能让整页打不开。这里把它剔掉，前后行照常返回，
 * 调用方从 `badLines` 知道丢了几行。
 *
 * @param {Buffer} buffer 一段以换行结尾的字节
 * @returns {{ bytes: Buffer, badLines: number }}
 */
function filterNdjsonLines(buffer) {
  const keep = [];
  let badLines = 0;
  let cursor = 0;
  while (cursor < buffer.length) {
    const newline = buffer.indexOf(0x0a, cursor);
    if (newline < 0) break; // 没有换行的尾巴不是完整行，不返回
    const line = buffer.subarray(cursor, newline);
    if (isValidNdjsonLine(line)) keep.push(buffer.subarray(cursor, newline + 1));
    else badLines += 1;
    cursor = newline + 1;
  }
  return {
    bytes: keep.length === 0 ? Buffer.alloc(0) : Buffer.concat(keep),
    badLines,
  };
}

function isValidNdjsonLine(line) {
  if (line.length === 0) return false;
  try {
    const value = JSON.parse(line.toString('utf8'));
    return value !== null && typeof value === 'object'
      && typeof value.t === 'number'
      && typeof value.s === 'string'
      && typeof value.x === 'string';
  } catch {
    return false;
  }
}

/** 读一个目录下直接子文件的总字节（不递归，我们的布局是平的）。 */async function directFileBytes(fs, directory) {
  let total = 0;
  let names;
  try {
    names = await fs.readdir(directory);
  } catch {
    return 0;
  }
  for (const name of names) {
    try {
      const entry = await fs.lstat(join(directory, name));
      if (isRegularFile(entry) && Number.isFinite(entry.size)) total += entry.size;
    } catch {
      // 扫描期间被删掉：跳过即可。
    }
  }
  return total;
}

/**
 * 一条会话的写入器：同步入队、异步顺序写、按间隔 fsync、租约心跳、关闭前排空。
 *
 * 入队是同步的，所以 `#appendLines` 调用它不会把串口读取路径变成异步；出队是
 * 单条写循环，保证行序等于装配序。
 */
export class SessionLogWriter {
  #fs;
  #sessionDir;
  #meta;
  #filePath;
  #fsyncIntervalMs;
  #now;
  #onBackpressure;
  #onFailure;
  #onClosed;
  #handle = null;
  #writePosition = 0;
  #queue = [];
  #queuedBytes = 0;
  #draining = false;
  #drainPromise = null;
  #fsyncTimer = null;
  #leaseTimer = null;
  #dirty = false;
  #closed = false;
  #closedNotified = false;
  #failed = null;
  #backpressured = false;
  #linesAccepted = 0;
  #linesPersisted = 0;
  #linesDurable = 0;
  #linesRejected = 0;
  #bytesQueued = 0;
  #bytesWritten = 0;
  #lastVerifyAt = 0;
  #startedAt;
  #drainTimeoutMs;
  #queueOverflowed = false;
  #drainTimedOut = false;

  constructor({
    sessionDir,
    meta,
    fs = DEFAULT_LOG_FILE_SYSTEM,
    fsyncIntervalMs = DEFAULT_FSYNC_INTERVAL_MS,
    drainTimeoutMs = DEFAULT_DRAIN_TIMEOUT_MS,
    now = Date.now,
    onBackpressure = null,
    onFailure = null,
    onClosed = null,
  } = {}) {
    if (typeof sessionDir !== 'string' || sessionDir.trim() === '') {
      throw new TypeError('SessionLogWriter requires a session directory');
    }
    if (meta === null || typeof meta !== 'object') throw new TypeError('SessionLogWriter requires session meta');
    this.#sessionDir = sessionDir;
    this.#meta = { ...meta };
    this.#filePath = join(sessionDir, LINES_FILE);
    this.#fs = fs;
    this.#fsyncIntervalMs = normalizeFsyncInterval(fsyncIntervalMs);
    this.#drainTimeoutMs = Number.isInteger(drainTimeoutMs)
      && drainTimeoutMs >= MIN_DRAIN_TIMEOUT_MS
      && drainTimeoutMs <= MAX_DRAIN_TIMEOUT_MS
      ? drainTimeoutMs
      : DEFAULT_DRAIN_TIMEOUT_MS;
    this.#now = typeof now === 'function' ? now : Date.now;
    this.#startedAt = this.#now();
    this.#onBackpressure = typeof onBackpressure === 'function' ? onBackpressure : null;
    this.#onFailure = typeof onFailure === 'function' ? onFailure : null;
    this.#onClosed = typeof onClosed === 'function' ? onClosed : null;
  }

  /** 会话目录（不含文件名）。 */
  get directory() {
    return this.#sessionDir;
  }

  get filePath() {
    return this.#filePath;
  }

  get failed() {
    return this.#failed === null ? null : { ...this.#failed };
  }

  get closed() {
    return this.#closed;
  }

  /**
   * `linesPersisted` = 已经交给文件系统的行数；`linesDurable` = 已经 fsync 过的
   * 行数（崩溃后能读回的那部分）。两者分开，`linesPersisted` 才不会被误读成
   * 「已经持久化」。
   *
   * `linesLost` = **这一会话里没能进文件的行数**：已收下但没写成的
   * （`linesAccepted - linesPersisted`）+ 落盘已失败后被拒的（`linesRejected`）。
   * 目录被删/磁盘满时这个数必须真的涨，不许是 0。
   */
  stats() {
    const pending = Math.max(0, this.#linesAccepted - this.#linesPersisted);
    return {
      linesAccepted: this.#linesAccepted,
      linesPersisted: this.#linesPersisted,
      linesDurable: this.#linesDurable,
      linesRejected: this.#linesRejected,
      linesLost: pending + this.#linesRejected,
      bytesQueued: this.#bytesQueued,
      bytesWritten: this.#bytesWritten,
      queuedBytes: this.#queuedBytes,
      maxQueuedBytes: MAX_PERSIST_QUEUE_BYTES,
      fsyncIntervalMs: this.#fsyncIntervalMs,
      // 「崩溃最多丢最近 N 毫秒」= fsync 间隔；会话诊断直接用这个字段。
      crashWindowMs: this.#fsyncIntervalMs,
      drainTimeoutMs: this.#drainTimeoutMs,
      drainTimedOut: this.#drainTimedOut,
      backpressured: this.#backpressured,
      failed: this.failed,
    };
  }

  /**
   * 建目录、修掉上次崩溃留下的半行、开句柄、写 meta、写租约。
   *
   * 修半行是崩溃安全的一半：写入是按行一次 `write()`，进程被杀只能截断在任意
   * 字节上；再打开时把最后一个换行之后的残片截掉，读取侧就永远看不到半行。
   *
   * 用 `r+`/`w+` 而不是 `a+`：Windows 的追加模式句柄不允许 ftruncate（EPERM），
   * 而截半行必须截。代价是写入要自己带偏移（见 `#drainLoop`）。
   */
  async open() {
    await this.#fs.mkdir(this.#sessionDir, { recursive: true, mode: LOG_DIRECTORY_MODE });
    await this.#chmod(this.#sessionDir, LOG_DIRECTORY_MODE);
    let handle;
    try {
      handle = await this.#fs.open(this.#filePath, 'r+', LOG_FILE_MODE);
    } catch (error) {
      if (!isMissing(error)) throw error;
      handle = await this.#fs.open(this.#filePath, 'w+', LOG_FILE_MODE);
    }
    this.#handle = handle;
    await this.#chmod(this.#filePath, LOG_FILE_MODE);
    await this.#repairTail();
    const info = await handle.stat();
    this.#writePosition = Number.isFinite(info?.size) ? info.size : 0;
    await this.#writeMeta({ closedAt: this.#meta.closedAt ?? null });
    await this.#writeLease();
    this.#startLeaseTimer();
    return this;
  }

  /**
   * 同步入队。返回这一批里被收下/被拒的行数。
   *
   * 失败（磁盘满、权限、目录被别的进程删掉）之后不再入队：继续攒在内存里就是
   * 「静默降级成内存缓冲」，只是把丢数据的时刻往后推。失败由 `onFailure` 上报
   * 一次，之前已收下的行按 `linesLost` 如实计入会话的 dropped 总账。
   */
  appendLines(lines) {
    if (!Array.isArray(lines) || lines.length === 0) return { accepted: 0, rejected: 0 };
    if (this.#closed || this.#failed !== null || this.#handle === null) {
      this.#linesRejected += lines.length;
      // reported:false —— 这次拒绝**没有**进 onFailure 的 lostLines，会话侧要自己补记。
      return { accepted: 0, rejected: lines.length, reported: false };
    }
    // 队列空 + 没有在途批次：这是一段「新写入」的开始，先确认目标还在。
    // 别的进程把会话目录删掉时，早一秒发现就少丢一行；steady state 下不付这个
    // 系统调用（在途批次由 #drainLoop 每 100ms 核一次）。
    if (this.#queue.length === 0 && !this.#draining && !this.#targetExistsSync()) {
      this.#linesRejected += lines.length;
      this.#reportFailure(
        Object.assign(new Error(`log file ${this.#filePath} is gone`), { code: 'ENOENT' }),
        'logs/target-missing',
      );
      // reported:true —— 上面这次 reportFailure 的 lostLines 已经包含这一批。
      return { accepted: 0, rejected: lines.length, reported: true };
    }
    const buffers = [];
    let bytes = 0;
    for (const line of lines) {
      const record = logRecordFor(line, this.#now);
      const buffer = Buffer.from(`${JSON.stringify(record)}\n`, 'utf8');
      buffers.push(buffer);
      bytes += buffer.length;
    }
    // 硬内存上限：高水位回压按不住的时候（传输层不支持暂停、或生产者是同步假串口），
    // 队列不许无限涨。到顶就把这一批明确拒掉并记进 linesLost，同时发一次告警——
    // 这比 OOM 诚实，也比「假装收下」诚实。
    if (this.#queuedBytes + bytes > MAX_PERSIST_QUEUE_BYTES) {
      this.#linesRejected += lines.length;
      // 只有触发这次告警的那一批算进上报的 `lostLines`；之后被拒的批次由会话侧
      // 按 `reported:false` 自己补记（否则会话总账会比写入器少）。
      let reported = false;
      if (!this.#queueOverflowed) {
        this.#queueOverflowed = true;
        reported = true;
        try {
          this.#onFailure?.({
            code: 'logs/queue-overflow',
            message: `写队列已达硬上限 ${MAX_PERSIST_QUEUE_BYTES} 字节，回压仍不够，新行将被丢弃`,
            lostLines: Math.max(0, this.#linesAccepted - this.#linesPersisted) + this.#linesRejected,
          });
        } catch {
          // 上报失败不该反过来把写入路径弄坏。
        }
      }
      return { accepted: 0, rejected: lines.length, reported };
    }
    for (const buffer of buffers) this.#queue.push(buffer);
    this.#queuedBytes += bytes;
    this.#bytesQueued += bytes;
    this.#linesAccepted += lines.length;
    if (!this.#backpressured && this.#queuedBytes >= PERSIST_QUEUE_HIGH_WATERMARK_BYTES) {
      this.#backpressured = true;
      try {
        this.#onBackpressure?.(true);
      } catch {
        // 回压只是「按住读取」，它自己失败不该把落盘弄坏。
      }
    }
    void this.#drain();
    return { accepted: lines.length, rejected: 0 };
  }

  /**
   * 排空队列并 fsync，**有界等待**：超过 `drainTimeoutMs` 就如实失败。
   *
   * 没有超时的等待就是锁死（评审 P1-5）：网络盘/坏道/杀软卡住时，用户点「断开」
   * 会一直转圈。超时后抛 `logs/drain-timeout`，没写成的行已经记进 `linesLost`。
   */
  async flush() {
    const drained = await this.#waitForDrain(this.#drainTimeoutMs);
    if (!drained) {
      // `pendingLines` 是「已经收下但还没写进文件」的行数（含在途批次）——超时会把这
      // 些行记进 linesLost，所以它必须和 `linesLost` 对得上。早先这里报的是
      // `#queue.length`，在途批次已经被取走，于是出现过「说 0 行、实际丢 3 行」。
      const pendingLines = Math.max(0, this.#linesAccepted - this.#linesPersisted);
      const linesLost = pendingLines + this.#linesRejected;
      throw new SerialLogArchiveError(
        'logs/drain-timeout',
        `flush timed out after ${this.#drainTimeoutMs}ms with ${pendingLines} lines not yet written`,
        { drainTimeoutMs: this.#drainTimeoutMs, pendingLines, linesLost },
      );
    }
    await this.#syncNow();
    return this.stats();
  }

  /**
   * 收尾：先把队列写完 → fsync → 记 closedAt → 删租约 → 关句柄。
   *
   * 这个顺序是硬要求，任何人都不要为了「少等一点」把中间的等待删掉：删掉
   * `waitForDrain` 会让 fsync 与关文件发生在队尾行之前，那些行就没了。
   * 等待本身有界（`drainTimeoutMs`）：超时就记 `logs/drain-timeout` + lostLines，
   * 然后照样把句柄关掉——「断开」不许被一块卡死的盘拖住。
   */
  async close() {
    if (this.#closed) return this.stats();
    const drained = await this.#waitForDrain(this.#drainTimeoutMs);
    if (!drained) {
      this.#drainTimedOut = true;
      this.#reportFailure(
        Object.assign(new Error(`drain timed out after ${this.#drainTimeoutMs}ms`), { code: 'ETIMEDOUT' }),
        'logs/drain-timeout',
      );
    }
    this.#clearFsyncTimer();
    this.#stopLeaseTimer();
    await this.#syncNow();
    this.#closed = true;
    if (this.#backpressured) {
      this.#backpressured = false;
      try {
        this.#onBackpressure?.(false);
      } catch {
        // 关闭时放开读取是尽力而为。
      }
    }
    await this.#writeMeta({ closedAt: this.#now() });
    await this.#removeLease();
    const handle = this.#handle;
    this.#handle = null;
    if (handle !== null) {
      try {
        await handle.close();
      } catch (error) {
        this.#reportFailure(error, 'logs/close-failed');
      }
    }
    this.#notifyClosed();
    return this.stats();
  }

  /** 立刻退役（插件卸载）：不等待落盘，删租约、关句柄。 */
  dispose() {
    this.#clearFsyncTimer();
    this.#stopLeaseTimer();
    this.#closed = true;
    const handle = this.#handle;
    this.#handle = null;
    this.#queue = [];
    this.#queuedBytes = 0;
    if (this.#backpressured) {
      this.#backpressured = false;
      try {
        this.#onBackpressure?.(false);
      } catch {
        // 同上。
      }
    }
    this.#notifyClosed();
    void this.#removeLease();
    if (handle === null) return Promise.resolve();
    return Promise.resolve(handle.close()).catch(() => {});
  }

  /**
   * 收尾之外的失败上报（例如压缩失败）：调用方拿到同一条 persist-failed 口径，
   * 但不会把写入器本身标成 failed。
   */
  noteFailure(code, message) {
    try {
      this.#onFailure?.({ code, message: String(message ?? ''), lostLines: 0 });
    } catch {
      // 上报失败不该反过来把收尾弄坏。
    }
  }

  /** 补写 meta（例如 intermittent 会话 open 之后才解析出真实端口）。 */
  async updateMeta(patch = {}) {
    if (this.#closed || this.#failed !== null) return;
    if (typeof patch?.path === 'string' && patch.path !== '') this.#meta.path = patch.path;
    if (Number.isFinite(patch?.baudRate) && patch.baudRate > 0) this.#meta.baudRate = patch.baudRate;
    await this.#writeMeta({ closedAt: this.#meta.closedAt ?? null });
  }

  async #chmod(path, mode) {
    try {
      await this.#fs.chmod(path, mode);
    } catch {
      // Windows 没有 POSIX mode，目录/文件继承 %USERPROFILE% 的 ACL。
    }
  }

  /** 把最后一次换行之后的残片截掉，保证读不到半行。 */
  async #repairTail() {
    const handle = this.#handle;
    if (handle === null || typeof handle.stat !== 'function') return;
    const info = await handle.stat();
    if (!Number.isFinite(info?.size) || info.size === 0) return;
    const complete = await lastCompleteOffset(handle, info.size);
    if (complete >= info.size) return;
    await handle.truncate(complete);
  }

  #targetExistsSync() {
    if (typeof this.#fs.exists !== 'function') return true;
    try {
      return this.#fs.exists(this.#filePath) === true;
    } catch {
      return true;
    }
  }

  /**
   * 目标文件还在不在（节流 100 ms）。
   *
   * 为什么要查：Windows 允许「句柄开着也能删掉目录」，删掉之后写入仍然返回成功，
   * 数据进了没有名字的 inode——不查就会一直报 accepted。查一次的系统调用成本是
   * 微秒级，100 ms 一次可以忽略。
   */
  async #verifyTarget() {
    if (this.#handle === null) return false;
    const at = this.#now();
    if (at - this.#lastVerifyAt < VERIFY_THROTTLE_MS) return true;
    this.#lastVerifyAt = at;
    try {
      const info = await this.#fs.lstat(this.#filePath);
      if (!isRegularFile(info)) {
        this.#reportFailure(
          Object.assign(new Error('log file is no longer a regular file'), { code: 'EINVAL' }),
          'logs/target-missing',
        );
        return false;
      }
      return true;
    } catch (error) {
      this.#reportFailure(error, 'logs/target-missing');
      return false;
    }
  }

  #drain() {
    return this.#drainLoop();
  }

  #drainLoop() {
    if (this.#draining) return this.#drainPromise ?? Promise.resolve();
    this.#draining = true;
    this.#drainPromise = (async () => {
      try {
        while (this.#queue.length > 0 && this.#handle !== null && this.#failed === null) {
          if (!await this.#verifyTarget()) break;
          const batch = this.#queue;
          this.#queue = [];
          this.#queuedBytes = 0;
          const buffer = batch.length === 1 ? batch[0] : Buffer.concat(batch);
          // 部分写会留下半行，所以必须写完整个 buffer 才往下走；中途失败的那截
          // 尾巴由下次打开的 #repairTail() 截掉。
          let offset = 0;
          while (offset < buffer.length) {
            const { bytesWritten } = await this.#handle.write(
              buffer,
              offset,
              buffer.length - offset,
              this.#writePosition + offset,
            );
            if (!Number.isInteger(bytesWritten) || bytesWritten <= 0) {
              throw new Error('short write while appending a log line');
            }
            offset += bytesWritten;
          }
          this.#writePosition += buffer.length;
          this.#linesPersisted += batch.length;
          this.#bytesWritten += buffer.length;
          this.#dirty = true;
          this.#maybeReleaseBackpressure();
        }
        if (this.#failed === null) this.#scheduleFsync();
      } catch (error) {
        this.#reportFailure(error, 'logs/write-failed');
        this.#queue = [];
        this.#queuedBytes = 0;
        this.#maybeReleaseBackpressure();
      } finally {
        this.#draining = false;
        this.#drainPromise = null;
      }
    })();
    return this.#drainPromise;
  }

  /**
   * 排空队列，最多等 `timeoutMs`。
   *
   * @param {number} [timeoutMs]
   * @returns {Promise<boolean>} true = 排空了；false = 超时（队列里还有行）
   */
  async #waitForDrain(timeoutMs = Number.POSITIVE_INFINITY) {
    const finite = Number.isFinite(timeoutMs) && timeoutMs > 0;
    const deadline = finite ? Date.now() + timeoutMs : Number.POSITIVE_INFINITY;
    for (;;) {
      if (!this.#draining && this.#queue.length === 0) return true;
      const running = this.#drainPromise;
      if (running !== null) {
        if (!finite) {
          await running;
          continue;
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) return false;
        let timer = null;
        const timedOut = await Promise.race([
          running.then(() => false, () => false),
          new Promise((resolve) => {
            // 这个定时器**不能 unref**：它撑着一次 await，unref 之后事件循环空转时
            // 进程会直接退出，flush/close 就永远不返回（实测踩到过）。排空先完成时
            // 由下面 clearTimeout 收掉，不会拖住进程退出。
            timer = setTimeout(() => resolve(true), remaining);
          }),
        ]);
        if (timer !== null) clearTimeout(timer);
        if (timedOut) return false;
        continue;
      }
      await this.#drainLoop();
    }
  }

  #maybeReleaseBackpressure() {
    if (!this.#backpressured) return;
    if (this.#queuedBytes > PERSIST_QUEUE_LOW_WATERMARK_BYTES) return;
    this.#backpressured = false;
    try {
      this.#onBackpressure?.(false);
    } catch {
      // 放开读取失败只意味着口子还按着；下一次 after-drain 还会再放一次。
    }
  }

  #scheduleFsync() {
    if (this.#fsyncTimer !== null || this.#closed || this.#failed !== null) return;
    if (!this.#dirty) return;
    const timer = setTimeout(() => {
      this.#fsyncTimer = null;
      // 还有批在途：等它写完再 sync（绝不并发 sync，否则「已 fsync」那句话不成立）。
      if (this.#draining || this.#queue.length > 0) {
        this.#scheduleFsync();
        return;
      }
      void this.#syncNow();
    }, this.#fsyncIntervalMs);
    timer.unref?.();
    this.#fsyncTimer = timer;
  }

  #clearFsyncTimer() {
    if (this.#fsyncTimer !== null) {
      clearTimeout(this.#fsyncTimer);
      this.#fsyncTimer = null;
    }
  }

  /**
   * fsync 一次，并把「这一下之前写进文件的行数」记成 durable。
   *
   * 这里**不再**顺手排空队列：排空是 `flush()`/`close()` 的显式责任。以前这里
   * 内部又等一次队列，导致「删掉 close 里的等待」这种缺陷测不出来（变异 M4 全绿）。
   */
  async #syncNow() {
    if (this.#handle === null || this.#failed !== null) return;
    if (!this.#dirty) return;
    const snapshot = this.#linesPersisted;
    this.#dirty = false;
    try {
      await this.#handle.sync();
      this.#linesDurable = snapshot;
    } catch (error) {
      this.#dirty = true;
      this.#reportFailure(error, 'logs/fsync-failed');
    }
  }

  async #writeMeta({ closedAt }) {
    const meta = {
      sessionId: this.#meta.sessionId,
      kind: this.#meta.kind,
      path: this.#meta.path,
      baudRate: this.#meta.baudRate,
      createdAt: this.#meta.createdAt,
      closedAt: closedAt ?? null,
    };
    const target = join(this.#sessionDir, META_FILE);
    const temporary = `${target}.${randomSuffix()}.tmp`;
    try {
      await this.#fs.writeFile(temporary, `${JSON.stringify(meta)}\n`, { encoding: 'utf8', mode: LOG_FILE_MODE });
      await this.#fs.rename(temporary, target);
      await this.#chmod(target, LOG_FILE_MODE);
      this.#meta.closedAt = meta.closedAt;
    } catch (error) {
      this.#reportFailure(error, 'logs/meta-failed');
    }
  }

  async #writeLease() {
    if (this.#closed) return;
    const target = join(this.#sessionDir, LEASE_FILE);
    const temporary = `${target}.${randomSuffix()}.tmp`;
    const lease = {
      pid: process.pid,
      startedAt: this.#startedAt,
      heartbeatAt: this.#now(),
      sessionId: this.#meta.sessionId,
    };
    try {
      await this.#fs.writeFile(temporary, `${JSON.stringify(lease)}\n`, { encoding: 'utf8', mode: LOG_FILE_MODE });
      await this.#fs.rename(temporary, target);
    } catch {
      // 租约是「别删我」的提示，不是正确性前提；写不出来最多让清理保守一点。
    }
  }

  async #removeLease() {
    try {
      await this.#fs.rm(join(this.#sessionDir, LEASE_FILE), { force: true });
    } catch {
      // 租约删不掉只意味这个目录要多等一个陈旧期才会被清理。
    }
  }

  #startLeaseTimer() {
    if (this.#leaseTimer !== null || typeof setInterval !== 'function') return;
    const timer = setInterval(() => { void this.#writeLease(); }, LEASE_REFRESH_MS);
    timer.unref?.();
    this.#leaseTimer = timer;
  }

  #stopLeaseTimer() {
    if (this.#leaseTimer !== null) {
      clearInterval(this.#leaseTimer);
      this.#leaseTimer = null;
    }
  }

  #reportFailure(error, code) {
    if (this.#failed !== null) return;
    const lostLines = Math.max(0, this.#linesAccepted - this.#linesPersisted) + this.#linesRejected;
    const failure = { code, message: errorMessageOf(error), lostLines };
    this.#failed = failure;
    this.#queue = [];
    this.#queuedBytes = 0;
    try {
      this.#onFailure?.(failure);
    } catch {
      // 上报失败告警不该反过来把写循环弄坏。
    }
  }

  /**
   * 关闭/退役都通知归档一次：让归档的「活动会话」表立刻少一个。
   */
  #notifyClosed() {
    if (this.#closedNotified) return;
    this.#closedNotified = true;
    try {
      this.#onClosed?.();
    } catch {
      // 归档表清不干净只是延迟清理，不许把关闭流程打回失败。
    }
  }
}

/**
 * 日志归档：管每一行的落点、每个会话的写入器、保留期/容量清理和分页读。
 *
 * 所有文件系统原语都可注入（`fileSystem`），所以磁盘满、权限拒绝这些路径能在
 * 测试里精确造出来，而不是去改真实目录的 ACL。
 */
export class SerialLogArchive {
  #directory;
  #fs;
  #retentionDays;
  #fsyncIntervalMs;
  #compressOnClose;
  #maxProjectBytes;
  #drainTimeoutMs;
  #onPrune;
  #now;
  #writers = new Map();
  #pruneTimer = null;
  #pruneIntervalMs;
  #lastPruneSummary = null;

  /**
   * @param {{
   *   directory: string,
   *   fileSystem?: object,
   *   retentionDays?: number,
   *   fsyncIntervalMs?: number,
   *   compressOnClose?: boolean,
   *   maxProjectBytes?: number,
   *   pruneIntervalMs?: number,
   *   drainTimeoutMs?: number,
   *   onPrune?: ((summary: object) => void) | null,
   *   now?: () => number,
   * }} options
   */
  constructor({
    directory,
    fileSystem = DEFAULT_LOG_FILE_SYSTEM,
    retentionDays = DEFAULT_LOG_RETENTION_DAYS,
    fsyncIntervalMs = DEFAULT_FSYNC_INTERVAL_MS,
    compressOnClose = DEFAULT_COMPRESS_ON_CLOSE,
    maxProjectBytes = DEFAULT_MAX_PROJECT_BYTES,
    pruneIntervalMs = DEFAULT_PRUNE_INTERVAL_MS,
    drainTimeoutMs = DEFAULT_DRAIN_TIMEOUT_MS,
    onPrune = null,
    now = Date.now,
  } = {}) {
    if (typeof directory !== 'string' || directory.trim() === '') {
      throw new TypeError('SerialLogArchive requires a logs directory');
    }
    if (!Number.isInteger(retentionDays)) {
      throw new TypeError('SerialLogArchive retentionDays must be an integer');
    }
    if (!Number.isInteger(maxProjectBytes) || maxProjectBytes < 0) {
      throw new TypeError('SerialLogArchive maxProjectBytes must be a non-negative integer');
    }
    this.#directory = resolvePath(directory);
    this.#fs = fileSystem;
    this.#retentionDays = retentionDays;
    this.#fsyncIntervalMs = normalizeFsyncInterval(fsyncIntervalMs);
    this.#compressOnClose = compressOnClose !== false;
    this.#maxProjectBytes = maxProjectBytes;
    this.#drainTimeoutMs = Number.isInteger(drainTimeoutMs)
      && drainTimeoutMs >= MIN_DRAIN_TIMEOUT_MS
      && drainTimeoutMs <= MAX_DRAIN_TIMEOUT_MS
      ? drainTimeoutMs
      : DEFAULT_DRAIN_TIMEOUT_MS;
    this.#onPrune = typeof onPrune === 'function' ? onPrune : null;
    this.#pruneIntervalMs = Number.isInteger(pruneIntervalMs) && pruneIntervalMs >= 60_000
      ? pruneIntervalMs
      : DEFAULT_PRUNE_INTERVAL_MS;
    this.#now = typeof now === 'function' ? now : Date.now;
  }

  /** 日志根目录（`.../io-workbench/logs`）。 */
  get directory() {
    return this.#directory;
  }

  get retentionDays() {
    return this.#retentionDays;
  }

  get fsyncIntervalMs() {
    return this.#fsyncIntervalMs;
  }

  get compressOnClose() {
    return this.#compressOnClose;
  }

  get maxProjectBytes() {
    return this.#maxProjectBytes;
  }

  get pruneIntervalMs() {
    return this.#pruneIntervalMs;
  }

  get drainTimeoutMs() {
    return this.#drainTimeoutMs;
  }

  /**
   * 生效设置的只读快照（item 27）。
   *
   * 存在的理由：界面必须显示「Host 真正在用的保留天数」，不许自己猜默认值。以前
   * 只能靠五个 getter + `resolveLogArchiveSettings()` 间接推断，`drainTimeoutMs`
   * 根本读不到；这里一次给出全部字段，值就是构造时生效的那份（含被钳位/回退后的
   * 真实值，例如 `drainTimeoutMs` 传 500 会在这里读到 5000）。
   *
   * @returns {{
   *   retentionDays: number,
   *   fsyncIntervalMs: number,
   *   maxProjectBytes: number,
   *   compressOnClose: boolean,
   *   pruneIntervalMs: number,
   *   drainTimeoutMs: number,
   * }}
   */
  get settings() {
    return Object.freeze({
      retentionDays: this.#retentionDays,
      fsyncIntervalMs: this.#fsyncIntervalMs,
      maxProjectBytes: this.#maxProjectBytes,
      compressOnClose: this.#compressOnClose,
      pruneIntervalMs: this.#pruneIntervalMs,
      drainTimeoutMs: this.#drainTimeoutMs,
    });
  }

  /** 最近一次（含定时）清理的汇总，供排障。 */
  get lastPruneSummary() {
    return this.#lastPruneSummary;
  }

  /** 某项目的会话目录根：`<logs>/<hash 前 16 位>`。 */
  projectDirectory(projectKey) {
    return join(this.#directory, projectScopeHash(projectKey));
  }

  /** 当前打开着写入器的会话 id（清理时永远不许删）。 */
  activeSessionIds() {
    return [...this.#writers.keys()];
  }

  /**
   * 为一条会话打开写入器。撞名的目录用 `~n` 后缀另起；未收尾（`closedAt` 为 null
   * 且没有活着的租约）的目录会被接着用，崩溃后的历史不分叉。
   *
   * @param {{
   *   sessionId: string,
   *   projectKey: string,
   *   kind: 'serial' | 'ssh',
   *   path?: string,
   *   baudRate?: number,
   *   createdAt?: number,
   *   onBackpressure?: (stalled: boolean) => void,
   *   onFailure?: (failure: { code: string, message: string, lostLines?: number }) => void,
   * }} options
   * @returns {Promise<SessionLogWriter>}
   */
  async openSession({
    sessionId,
    projectKey,
    kind = 'serial',
    path = '',
    baudRate = null,
    createdAt = null,
    onBackpressure = null,
    onFailure = null,
  } = {}) {
    if (!isSafeLogSegment(sessionId)) {
      throw new SerialLogArchiveError('session/validation-failed', 'sessionId is not a safe log directory name');
    }
    if (this.#writers.has(sessionId)) {
      // 同进程内 id 必须唯一（服务侧 #uniqueSessionId 保证）。真撞了要炸出来，
      // 不能悄悄覆盖：被覆盖的写入器会泄漏句柄，而且不再受清理保护。
      throw new SerialLogArchiveError('session/validation-failed', `session ${sessionId} already has an open log writer`);
    }
    const projectDir = this.projectDirectory(projectKey);
    await this.#fs.mkdir(projectDir, { recursive: true, mode: LOG_DIRECTORY_MODE });
    await this.#chmod(projectDir, LOG_DIRECTORY_MODE);
    const allocation = await this.#allocateSessionDirectory(projectDir, sessionId);
    const resolvedCreatedAt = Number.isFinite(createdAt)
      ? createdAt
      : (Number.isFinite(allocation.createdAt) ? allocation.createdAt : this.#now());
    const holder = { writer: null };
    const writer = new SessionLogWriter({
      sessionDir: allocation.directory,
      meta: {
        sessionId,
        kind,
        path: typeof path === 'string' ? path : '',
        baudRate: Number.isFinite(baudRate) ? baudRate : null,
        createdAt: resolvedCreatedAt,
        closedAt: null,
      },
      fs: this.#fs,
      fsyncIntervalMs: this.#fsyncIntervalMs,
      drainTimeoutMs: this.#drainTimeoutMs,
      now: this.#now,
      onBackpressure,
      onFailure,
      onClosed: () => {
        if (holder.writer !== null && this.#writers.get(sessionId) === holder.writer) {
          this.#writers.delete(sessionId);
        }
      },
    });
    holder.writer = writer;
    await writer.open();
    this.#writers.set(sessionId, writer);
    return writer;
  }

  /**
   * 关闭写入器：排空 + fsync + 记 closedAt + 删租约，然后（按配置）收尾压缩。
   */
  async closeSession(sessionId) {
    const writer = this.#writers.get(sessionId);
    if (writer === undefined) return null;
    this.#writers.delete(sessionId);
    const stats = await writer.close();
    if (this.#compressOnClose) {
      const compressed = await this.#compressSessionDirectory(writer.directory);
      if (compressed !== null && compressed.ok !== true) {
        writer.noteFailure(compressed.code, compressed.message);
      }
    }
    return stats;
  }

  /** 插件卸载：所有写入器退役，停掉定时清理。 */
  dispose() {
    this.stopPruneTimer();
    for (const writer of this.#writers.values()) writer.dispose();
    this.#writers.clear();
  }

  /**
   * 开始低频定时清理（兜底：长期不开面板也不会一直堆）。
   *
   * @param {{ intervalMs?: number }} [options]
   * @returns {boolean} 是否真的起了定时器（重复调用返回 false）
   */
  startPruneTimer({ intervalMs = this.#pruneIntervalMs } = {}) {
    if (this.#pruneTimer !== null || typeof setInterval !== 'function') return false;
    const period = Number.isInteger(intervalMs) && intervalMs >= 60_000 ? intervalMs : this.#pruneIntervalMs;
    const timer = setInterval(() => {
      // 只留一行汇总（owner 要求「别刷屏」）：项目数 / 删了几个 / 淘汰几个 / 释放字节 / 错误数。
      void this.pruneAllProjects()
        .then((summaries) => {
          const total = summaries.reduce((acc, item) => ({
            deleted: acc.deleted + item.deleted,
            evicted: acc.evicted + item.evicted,
            freedBytes: acc.freedBytes + item.freedBytes,
            errors: acc.errors + item.errors.length,
          }), { deleted: 0, evicted: 0, freedBytes: 0, errors: 0 });
          try {
            this.#onPrune?.({ projects: summaries.length, ...total });
          } catch {
            // 汇总日志失败不影响清理本身。
          }
        })
        .catch(() => {
          try {
            this.#onPrune?.({ projects: 0, deleted: 0, evicted: 0, freedBytes: 0, errors: 1, failed: true });
          } catch {
            // 同上。
          }
        });
    }, period);
    timer.unref?.();
    this.#pruneTimer = timer;
    return true;
  }

  stopPruneTimer() {
    if (this.#pruneTimer !== null) {
      clearInterval(this.#pruneTimer);
      this.#pruneTimer = null;
    }
  }

  /**
   * 保留期清理：只扫 `logs/<本项目 hash>` 这一层会话目录。
   *
   * 安全规则逐条落在代码里：
   * - 活动会话不删：本进程写入器表 ∪ 活着的写者租约（pid 活着 + 心跳新鲜）∪ 调用方名单；
   * - 只删 `meta.closedAt !== null` 的目录；未收尾的只有在「陈旧」时才当崩溃会话清理
   *   （`mtime` 早于 `max(days, 1 天)` 且没有活租约）；
   * - 符号链接/junction、`..`、非本模块创建的目录一律不删；
   * - 单个目录删不掉只记错、不中断；
   * - `dryRun` 只报不删；`days <= 0` 直接不扫；
   * - **优先序（钉死）**：① 崩溃残留清理先于两层判定（未收尾且陈旧 → `crash-residue`）；
   *   ② 保留期判定先于容量（同时超期且在容量顺序里 → `retention`）；
   *   ③ 容量只在**未超保留期的已收尾会话**（存活目录）里挑最旧的整目录淘汰；
   * - **`dryRun` 口径（相对旧版的变化）**：只报不删时 `deleted` 也把容量淘汰候选算进去，
   *   所以 `deleted === removed.length`（旧版 dryRun 的 `deleted` 不含容量候选）；真删口径不变；
   * - 超过 `maxBytes`（每项目容量上限，>0 才生效）时按「最旧的已收尾会话」淘汰，
   *   仍超限则如实记一条 `logs/capacity-exceeded`。
   *
   * @param {{
   *   projectKey: string,
   *   days?: number,
   *   dryRun?: boolean,
   *   activeSessionIds?: Iterable<string>,
   *   maxBytes?: number,
   * }} options
   * @returns {Promise<object>}
   */
  async prune({
    projectKey,
    days = this.#retentionDays,
    dryRun = false,
    activeSessionIds = [],
    maxBytes = this.#maxProjectBytes,
  } = {}) {
    if (!Number.isInteger(days)) {
      throw new SerialLogArchiveError('session/validation-failed', 'days must be an integer');
    }
    if (!Number.isInteger(maxBytes) || maxBytes < 0) {
      throw new SerialLogArchiveError('session/validation-failed', 'maxBytes must be a non-negative integer');
    }
    const summary = emptyPruneSummary({ days, dryRun, capacityBytes: maxBytes });
    if (days <= 0 && maxBytes === 0) return summary;

    const projectDir = this.projectDirectory(projectKey);
    const realRoot = await this.#realpathOrNull(this.#directory);
    const realProjectDir = await this.#realpathOrNull(projectDir);
    if (realProjectDir === null) return summary;
    if (realRoot === null || samePath(realRoot, realProjectDir) || !isInside(realRoot, realProjectDir)) {
      throw new SerialLogArchiveError('session/prune-refused', 'project log directory escapes the logs root');
    }
    const result = await this.#pruneDirectory({
      projectDir,
      realProjectDir,
      days,
      dryRun,
      activeSessionIds: [...activeSessionIds],
      maxBytes,
      summary,
    });
    this.#lastPruneSummary = result;
    return result;
  }

  /**
   * 对 `logs/` 下每个看起来像项目目录（16 位小写 hex）的目录各清一次。
   * 定时器用它；返回按项目汇总的数组。
   *
   * @param {{ days?: number, maxBytes?: number }} [options]
   * @returns {Promise<Array<object>>}
   */
  async pruneAllProjects({ days = this.#retentionDays, maxBytes = this.#maxProjectBytes } = {}) {
    let names;
    try {
      names = await this.#fs.readdir(this.#directory);
    } catch (error) {
      if (isMissing(error)) return [];
      throw new SerialLogArchiveError('session/prune-failed', errorMessageOf(error));
    }
    const summaries = [];
    for (const name of names) {
      if (!/^[0-9a-f]{16}$/.test(name)) continue;
      const projectDir = join(this.#directory, name);
      const realRoot = await this.#realpathOrNull(this.#directory);
      const realProjectDir = await this.#realpathOrNull(projectDir);
      if (realRoot === null || realProjectDir === null) continue;
      if (samePath(realRoot, realProjectDir) || !isInside(realRoot, realProjectDir)) continue;
      const summary = emptyPruneSummary({ days, dryRun: false, capacityBytes: maxBytes });
      try {
        summaries.push(await this.#pruneDirectory({
          projectDir,
          realProjectDir,
          days,
          dryRun: false,
          activeSessionIds: [],
          maxBytes,
          summary,
        }));
      } catch (error) {
        summary.errors.push({ sessionId: null, path: projectDir, code: 'logs/scan-failed', message: errorMessageOf(error) });
        summaries.push(summary);
      }
    }
    this.#lastPruneSummary = summaries;
    return summaries;
  }

  async #pruneDirectory({ projectDir, realProjectDir, days, dryRun, activeSessionIds, maxBytes, summary }) {
    let names;
    try {
      names = await this.#fs.readdir(projectDir);
    } catch (error) {
      if (isMissing(error)) return summary;
      summary.errors.push({ sessionId: null, path: projectDir, code: 'logs/scan-failed', message: errorMessageOf(error) });
      return summary;
    }

    const active = new Set(activeSessionIds);
    for (const sessionId of this.#writers.keys()) active.add(sessionId);
    const survivors = [];
    const now = this.#now();
    // `days <= 0` 表示「不自动删」：把保留期边界设成无穷，只保留容量淘汰那一条。
    const closedCutoffMs = days > 0 ? days * DAY_MS : Number.POSITIVE_INFINITY;
    // 崩溃会话的陈旧线：至少 1 天，避免「刚崩、马上被清」把还能恢复的半行丢掉。
    const staleCutoffMs = days > 0 ? Math.max(days * DAY_MS, DAY_MS) : Number.POSITIVE_INFINITY;

    for (const name of names) {
      summary.scanned += 1;
      const target = join(projectDir, name);
      const base = logSessionBaseName(name);
      if (base === null) {
        summary.errors.push({ sessionId: null, path: target, code: 'logs/unsafe-path', message: '目录名不是本模块创建的会话目录' });
        continue;
      }
      try {
        // 每一条都核真实路径：junction/符号链接一旦指向别处就整条拒绝。
        if (!await this.#isVerifiedChild(realProjectDir, target, name)) {
          summary.errors.push({ sessionId: base, path: target, code: 'logs/unsafe-path', message: '符号链接/junction 或指向别处的目录一律不处理' });
          continue;
        }
        const entry = await this.#fs.lstat(target);
        if (!isPlainDirectory(entry)) {
          summary.errors.push({ sessionId: base, path: target, code: 'logs/not-a-session-directory', message: '不是会话目录' });
          continue;
        }
        if (!await this.#isOwnSessionDirectory(target)) {
          summary.errors.push({ sessionId: base, path: target, code: 'logs/not-our-directory', message: '缺少 meta.json / lines.ndjson，不是本模块创建的目录' });
          continue;
        }
        const bytes = await directFileBytes(this.#fs, target);
        // 活动判定**不看目录 mtime**（追加写不动父目录 mtime），看「写者还活着」：
        // 本进程写入器表 ∪ 活着的写者租约（pid 活着 + 心跳新鲜）。
        if (active.has(base) || await this.#hasLiveLease(target, now)) {
          summary.keptActive += 1;
          survivors.push({ sessionId: base, directoryName: name, directory: target, bytes, closed: false, ageMs: 0, active: true });
          continue;
        }
        const meta = await this.#readMeta(target);
        if (meta === null) {
          summary.errors.push({ sessionId: base, path: target, code: 'logs/meta-unreadable', message: 'meta.json 读不出来，保守跳过' });
          continue;
        }
        const closed = Number.isFinite(meta.closedAt);
        // 年龄口径：已收尾按 `closedAt`（收尾那一刻起算，追加写不动目录 mtime）；
        // 未收尾只能按目录 mtime（= 崩溃前最后一次写 meta/租约的时刻）。
        const ageMs = closed ? Math.max(0, now - meta.closedAt) : Math.max(0, now - entry.mtimeMs);
        if (!closed) {
          // 未收尾：只在陈旧期之后按崩溃会话处理；否则留着（可能还能接着用）。
          if (ageMs <= staleCutoffMs) {
            summary.keptUnfinished += 1;
            survivors.push({ sessionId: base, directoryName: name, directory: target, bytes, closed: false, ageMs });
            continue;
          }
          if (dryRun) {
            summary.deleted += 1;
            summary.crashed += 1;
            summary.removed.push({ directoryName: name, reason: 'crash-residue' });
            summary.freedBytes += bytes;
            continue;
          }
          await this.#fs.rm(target, { recursive: true, force: false });
          summary.deleted += 1;
          summary.crashed += 1;
          summary.removed.push({ directoryName: name, reason: 'crash-residue' });
          summary.freedBytes += bytes;
          continue;
        }
        if (ageMs <= closedCutoffMs) {
          summary.keptRetained += 1;
          survivors.push({ sessionId: base, directoryName: name, directory: target, bytes, closed: true, ageMs });
          continue;
        }
        if (dryRun) {
          summary.deleted += 1;
          summary.removed.push({ directoryName: name, reason: 'retention' });
          summary.freedBytes += bytes;
          continue;
        }
        await this.#fs.rm(target, { recursive: true, force: false });
        summary.deleted += 1;
        summary.removed.push({ directoryName: name, reason: 'retention' });
        summary.freedBytes += bytes;
      } catch (error) {
        // 占用、权限、竞态：记下来继续下一个，绝不中断整体。
        summary.errors.push({
          sessionId: base,
          path: target,
          code: 'logs/delete-failed',
          message: errorMessageOf(error),
        });
      }
    }

    // 每项目容量上限：按「最旧的已收尾会话」整目录淘汰；活动/未收尾的不参与。
    summary.projectBytes = survivors.reduce((sum, candidate) => sum + candidate.bytes, 0);
    if (maxBytes > 0 && summary.projectBytes > maxBytes) {
      const evictable = survivors
        .filter((candidate) => candidate.closed && candidate.active !== true)
        .sort((left, right) => right.ageMs - left.ageMs);
      let remaining = summary.projectBytes;
      for (const candidate of evictable) {
        if (remaining <= maxBytes) break;
        if (dryRun) {
          remaining -= candidate.bytes;
          summary.evicted += 1;
          // dryRun 时 `deleted` 的口径是「将要删」；保留期/崩溃那两条都这样记，
          // 容量淘汰必须一致，否则 deleted 与 removed.length 对不上。
          summary.deleted += 1;
          summary.removed.push({ directoryName: candidate.directoryName, reason: 'capacity' });
          continue;
        }
        try {
          await this.#fs.rm(candidate.directory, { recursive: true, force: false });
          remaining -= candidate.bytes;
          summary.evicted += 1;
          summary.deleted += 1;
          summary.removed.push({ directoryName: candidate.directoryName, reason: 'capacity' });
          summary.freedBytes += candidate.bytes;
        } catch (error) {
          summary.errors.push({
            sessionId: candidate.sessionId,
            path: candidate.directory,
            code: 'logs/delete-failed',
            message: errorMessageOf(error),
          });
        }
      }
      if (dryRun) summary.freedBytes += summary.projectBytes - remaining;
      summary.projectBytes = remaining;
      if (remaining > maxBytes) {
        summary.overCapacityBytes = remaining - maxBytes;
        summary.errors.push({
          sessionId: null,
          path: projectDir,
          code: 'logs/capacity-exceeded',
          message: `清理完已收尾会话仍超出每项目容量上限 ${summary.overCapacityBytes} 字节：`
            + '活动会话与未收尾会话不能删，请调大上限或缩短保留期',
        });
      }
    }
    return summary;
  }

  /**
   * 列出本项目目录下的会话日志（只读）。
   *
   * 为什么不能省：`~n` 目录里的 `meta.json` 记的是**真实** sessionId，所以只按
   * sessionId 去猜目录名会漏掉同名的历史（重启一次就有 `~2`）。这里把每个目录
   * 单独列出来，`directoryName` 是磁盘上的真名，历史列表才能分别显示、分别打开。
   *
   * 与 `read()` 同一套安全规则：只扫 `logs/<本项目 hash>` 这一层，链接/junction
   * 一律跳过；单个目录读不出来只跳过它，不中断整张列表。
   *
   * @param {{ projectKey: string }} options
   * @returns {Promise<Array<{
   *   sessionId: string, directoryName: string, directoryIndex: number,
   *   fileKind: 'ndjson' | 'gz' | null, bytes: number,
   *   createdAt: number | null, closedAt: number | null, path: string, baudRate: number | null,
   * }>>}
   */
  async listSessions({ projectKey } = {}) {
    const projectDir = this.projectDirectory(projectKey);
    const realProjectDir = await this.#realpathOrNull(projectDir);
    if (realProjectDir === null) return [];
    let names;
    try {
      names = await this.#fs.readdir(projectDir);
    } catch (error) {
      if (isMissing(error)) return [];
      throw new SerialLogArchiveError('session/log-read-failed', errorMessageOf(error));
    }
    const entries = [];
    for (const name of names) {
      const base = logSessionBaseName(name);
      if (base === null) continue;
      const target = join(projectDir, name);
      try {
        if (!await this.#isVerifiedChild(realProjectDir, target, name)) continue;
        const entry = await this.#fs.lstat(target);
        if (!isPlainDirectory(entry)) continue;
        const meta = await this.#readMeta(target);
        if (meta === null) continue;
        const file = await this.#logFileOf(target);
        entries.push({
          sessionId: base,
          directoryName: name,
          directoryIndex: sessionDirectoryIndex(name) ?? 0,
          fileKind: file.kind,
          bytes: file.bytes,
          createdAt: Number.isFinite(meta.createdAt) ? meta.createdAt : null,
          closedAt: Number.isFinite(meta.closedAt) ? meta.closedAt : null,
          path: typeof meta.path === 'string' ? meta.path : '',
          baudRate: Number.isFinite(meta.baudRate) ? meta.baudRate : null,
        });
      } catch {
        // 竞态（列目录时被清理掉）与权限问题都只影响这一条。
      }
    }
    entries.sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0)
      || left.directoryName.localeCompare(right.directoryName));
    return entries;
  }

  /** 目录里的日志文件：原文优先，其次压缩；都没有就是 `none`。 */
  async #logFileOf(directory) {
    for (const [kind, name] of [['ndjson', LINES_FILE], ['gz', LINES_GZ_FILE]]) {
      try {
        const entry = await this.#fs.lstat(join(directory, name));
        if (isRegularFile(entry)) {
          return { kind, bytes: Number.isFinite(entry.size) ? entry.size : 0 };
        }
      } catch {
        // 不在就是不在，换下一种。
      }
    }
    return { kind: null, bytes: 0 };
  }

  /**
   * 按字节偏移分页读。
   *
   * 契约（item 27 的查看器按这个读）：
   * - `bytes` 是 **base64**：ndjson 字节流按 UTF-8 切页会切坏多字节字符，只有 base64
   *   才能保证「分页拼接后与文件逐字节相等」；
   * - 一页**至少一整行**、且只含完整行（`maxBytes` 比一行还小时会自动放大到那一行），
   *   所以页边界永远落在换行上；
   * - `badLines`：这一页里被**跳过**的坏行数（撕裂写留下的「有换行但 JSON 非法」的行）。
   *   坏行不会出现在 `bytes` 里，也不影响前后行；
   * - `nextOffsetBytes`：下一页从这里开始。**推进请用它**，不要用 `bytes.length`——
   *   有坏行被跳过时两者不相等（没有坏行时相等）；
   * - `eof`：可读末端已经到了。
   *
   * `directoryName` 是**新增的可选字段**（契约只加不改）：同名会话重启会产生
   * `<sessionId>~2`… 多个目录，不给它时按「最新优先」读——历史列表要分别打开
   * 每一份，就得把它传进来。传了但和 sessionId 对不上会拒绝，不会读到别的会话。
   *
   * @param {{
   *   projectKey: string, sessionId: string, offsetBytes?: number, maxBytes?: number,
   *   directoryName?: string,
   * }} options
   * @returns {Promise<{ bytes: string, eof: boolean, badLines: number, nextOffsetBytes: number }>}
   */
  async read({ projectKey, sessionId, offsetBytes = 0, maxBytes = DEFAULT_LOG_READ_MAX_BYTES, directoryName = null } = {}) {
    if (!isSafeLogSegment(sessionId)) {
      throw new SerialLogArchiveError('session/validation-failed', 'sessionId is not a safe log directory name');
    }
    if (!Number.isInteger(offsetBytes) || offsetBytes < 0) {
      throw new SerialLogArchiveError('session/validation-failed', 'offsetBytes must be a non-negative integer');
    }
    if (!Number.isInteger(maxBytes) || maxBytes <= 0 || maxBytes > MAX_LOG_READ_BYTES) {
      throw new SerialLogArchiveError(
        'session/validation-failed',
        `maxBytes must be an integer between 1 and ${MAX_LOG_READ_BYTES}`,
      );
    }
    const directory = await this.#findSessionDirectory(projectKey, sessionId, directoryName);
    if (directory === null) {
      throw new SerialLogArchiveError('session/log-not-found', `No archived log for session ${sessionId}`);
    }
    const source = await this.#openLogSource(directory);
    if (source === null) {
      throw new SerialLogArchiveError('session/log-not-found', `Session ${sessionId} has no log file`);
    }
    try {
      return await this.#readPage(source, offsetBytes, maxBytes);
    } finally {
      await source.close();
    }
  }

  /** 打开一条会话的日志源：优先未压缩原文，其次压缩后的 `.gz`。 */
  async #openLogSource(directory) {
    const plain = join(directory, LINES_FILE);
    if (typeof this.#fs.exists !== 'function' || this.#fs.exists(plain)) return this.#plainSource(plain);
    const compressed = join(directory, LINES_GZ_FILE);
    if (typeof this.#fs.exists !== 'function' || this.#fs.exists(compressed)) {
      return this.#compressedSource(directory);
    }
    return null;
  }

  async #plainSource(filePath) {
    const handle = await this.#openForRead(filePath);
    const info = await handle.stat();
    const end = await lastCompleteOffset(handle, info.size);
    return {
      end,
      async read(start, length) {
        if (length <= 0) return Buffer.alloc(0);
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
        return buffer.subarray(0, bytesRead);
      },
      async close() {
        try {
          await handle.close();
        } catch {
          // 读句柄关不掉不影响已经读到的字节。
        }
      },
    };
  }

  /**
   * 压缩源：按索引只解压命中的那几段（每段 1 MiB 解压后大小，段边界都落在换行上），
   * 最近解过的一段缓存起来，免得同一页跨段时重复解压。索引缺失时整份解压再切。
   */
  async #compressedSource(directory) {
    const gzPath = join(directory, LINES_GZ_FILE);
    const handle = await this.#openForRead(gzPath);
    const index = await this.#readCompressIndex(directory);
    const chunks = Array.isArray(index?.chunks) && index.chunks.length > 0 ? index.chunks : null;
    if (chunks === null) {
      const gzSize = (await handle.stat()).size;
      const whole = Buffer.alloc(gzSize);
      const { bytesRead } = await handle.read(whole, 0, gzSize, 0);
      const plain = gunzipSync(whole.subarray(0, bytesRead));
      const end = plain.lastIndexOf(0x0a) + 1;
      return {
        end,
        async read(start, length) {
          return Buffer.from(plain.subarray(start, Math.min(end, start + Math.max(0, length))));
        },
        async close() {
          try {
            await handle.close();
          } catch {
            // 同上。
          }
        },
      };
    }
    const totalBytes = Number.isFinite(index.totalBytes)
      ? index.totalBytes
      : chunks.reduce((sum, chunk, position) => (
        position + 1 < chunks.length ? Math.max(sum, chunks[position + 1][0]) : sum
      ), 0);
    const cache = { position: -1, plain: null };
    const decompressAt = async (position) => {
      if (cache.position === position) return cache.plain;
      const [, compressedStart, compressedLength] = chunks[position];
      const compressed = Buffer.alloc(compressedLength);
      const { bytesRead } = await handle.read(compressed, 0, compressedLength, compressedStart);
      const plain = gunzipSync(compressed.subarray(0, bytesRead));
      cache.position = position;
      cache.plain = plain;
      return plain;
    };
    const positionFor = (offset) => {
      let low = 0;
      let high = chunks.length - 1;
      let found = 0;
      while (low <= high) {
        const middle = (low + high) >> 1;
        if (chunks[middle][0] <= offset) {
          found = middle;
          low = middle + 1;
        } else {
          high = middle - 1;
        }
      }
      return found;
    };
    return {
      end: totalBytes,
      async read(start, length) {
        const parts = [];
        let cursor = start;
        let remaining = Math.min(Math.max(0, length), Math.max(0, totalBytes - start));
        let position = positionFor(start);
        while (remaining > 0 && position < chunks.length) {
          const chunkStart = chunks[position][0];
          const nextStart = position + 1 < chunks.length ? chunks[position + 1][0] : totalBytes;
          if (cursor >= nextStart) {
            position += 1;
            continue;
          }
          const plain = await decompressAt(position);
          const local = cursor - chunkStart;
          const take = Math.min(remaining, plain.length - local);
          if (take <= 0) {
            position += 1;
            continue;
          }
          parts.push(plain.subarray(local, local + take));
          cursor += take;
          remaining -= take;
          position += 1;
        }
        if (parts.length === 0) return Buffer.alloc(0);
        return parts.length === 1 ? parts[0] : Buffer.concat(parts);
      },
      async close() {
        try {
          await handle.close();
        } catch {
          // 同上。
        }
      },
    };
  }

  /**
   * 读一页：先把页尾对齐到换行（一页至少一整行），再把坏行剔掉、计数。
   *
   * 为什么要对齐：分页读如果切在半行上，查看器逐行 `JSON.parse` 会把最后那半行
   * 当成坏行；而且「坏行计数」也就永远算不准。对齐之后每一页都是完整记录。
   */
  async #readPage(source, offsetBytes, maxBytes) {
    if (offsetBytes > source.end) {
      throw new SerialLogArchiveError(
        'session/validation-failed',
        `offsetBytes ${offsetBytes} is past the ${source.end} readable bytes`,
        { offsetBytes, sizeBytes: source.end },
      );
    }
    if (offsetBytes === source.end) {
      return { bytes: '', eof: true, badLines: 0, nextOffsetBytes: offsetBytes };
    }
    const windowLength = Math.min(maxBytes, source.end - offsetBytes);
    const window = await source.read(offsetBytes, windowLength);
    const newline = window.lastIndexOf(0x0a);
    let pageEnd;
    if (newline >= 0) {
      pageEnd = offsetBytes + newline + 1;
    } else {
      // 一整行比一页还长：往后找**第一个**换行，正好把这一行完整返回。
      // 这里必须是 `indexOf` 而不是 `lastIndexOf`：一次读 64 KiB，用最后一个换行会
      // 把后续几十行一起塞进这一页（实测 maxBytes=16 却返回 ~64 KiB），与 README
      // 「一页至少一整行」不符。增长上限 4 MiB，防止超长坏行把一次分页读拖成全文件扫描。
      pageEnd = source.end;
      let cursor = offsetBytes + window.length;
      const limit = Math.min(source.end, offsetBytes + window.length + MAX_PAGE_GROW_BYTES);
      while (cursor < limit) {
        const more = await source.read(cursor, Math.min(64 * 1024, limit - cursor));
        if (more.length === 0) break;
        const index = more.indexOf(0x0a);
        if (index >= 0) {
          pageEnd = cursor + index + 1;
          break;
        }
        cursor += more.length;
      }
    }
    const pageBytes = pageEnd === offsetBytes
      ? Buffer.alloc(0)
      : await source.read(offsetBytes, pageEnd - offsetBytes);
    const filtered = filterNdjsonLines(pageBytes);
    return {
      bytes: filtered.bytes.toString('base64'),
      eof: pageEnd >= source.end,
      badLines: filtered.badLines,
      nextOffsetBytes: pageEnd,
    };
  }

  async #readCompressIndex(directory) {
    try {
      const text = await this.#fs.readFile(join(directory, LINES_INDEX_FILE), 'utf8');
      const value = JSON.parse(Buffer.isBuffer(text) ? text.toString('utf8') : String(text));
      if (value === null || typeof value !== 'object' || !Array.isArray(value.chunks)) return null;
      return value;
    } catch {
      return null;
    }
  }

  /**
   * 收尾压缩：把 `lines.ndjson` 按 1 MiB（按行对齐）切成多段 gzip 成员，追加成
   * `lines.ndjson.gz`，并写一个索引（每段的解压起点 / 压缩起点 / 压缩长度），这样
   * 分页读只解命中那一段，不用整份解压。
   *
   * 顺序：写 .tmp → rename gz → rename index → 删原文件。任何一步失败都保留原
   * `lines.ndjson`，只报 `logs/compress-failed`，不删任何东西。
   */
  async #compressSessionDirectory(directory) {
    const plain = join(directory, LINES_FILE);
    const gzPath = join(directory, LINES_GZ_FILE);
    const indexPath = join(directory, LINES_INDEX_FILE);
    const gzTemp = `${gzPath}.${randomSuffix()}.tmp`;
    const indexTemp = `${indexPath}.${randomSuffix()}.tmp`;
    let readHandle = null;
    let writeHandle = null;
    try {
      if (typeof this.#fs.exists === 'function' && !this.#fs.exists(plain)) return null;
      readHandle = await this.#fs.open(plain, 'r');
      const info = await readHandle.stat();
      if (!Number.isFinite(info.size) || info.size === 0) {
        await readHandle.close();
        readHandle = null;
        await this.#fs.rm(gzTemp, { force: true });
        return null;
      }
      writeHandle = await this.#fs.open(gzTemp, 'w');
      let readPosition = 0;
      let carry = Buffer.alloc(0);
      let compressedPosition = 0;
      let uncompressedStart = 0;
      const chunks = [];
      for (;;) {
        const chunk = Buffer.alloc(COMPRESS_CHUNK_BYTES);
        const { bytesRead } = await readHandle.read(chunk, 0, COMPRESS_CHUNK_BYTES, readPosition);
        if (bytesRead <= 0) break;
        readPosition += bytesRead;
        carry = carry.length === 0 ? chunk.subarray(0, bytesRead) : Buffer.concat([carry, chunk.subarray(0, bytesRead)]);
        let cut = carry.lastIndexOf(0x0a);
        if (cut < 0) continue;
        const body = carry.subarray(0, cut + 1);
        carry = carry.subarray(cut + 1);
        const gz = await gzipAsync(body);
        await writeHandle.write(gz, 0, gz.length, compressedPosition);
        chunks.push([uncompressedStart, compressedPosition, gz.length]);
        uncompressedStart += body.length;
        compressedPosition += gz.length;
      }
      // 原文件必须停在换行边界；否则不压（保留可读性优先）。
      if (carry.length > 0 || chunks.length === 0) {
        throw Object.assign(new Error('log file does not end at a line boundary'), { code: 'EINVAL' });
      }
      await writeHandle.sync();
      await writeHandle.close();
      writeHandle = null;
      await this.#fs.writeFile(indexTemp, JSON.stringify({
        version: 1,
        chunkBytes: COMPRESS_CHUNK_BYTES,
        totalBytes: uncompressedStart,
        chunks,
      }), { encoding: 'utf8', mode: LOG_FILE_MODE });
      await this.#fs.rename(gzTemp, gzPath);
      await this.#fs.rename(indexTemp, indexPath);
      await this.#fs.rm(plain, { force: true });
      return { ok: true, chunks: chunks.length, bytes: uncompressedStart, compressedBytes: compressedPosition };
    } catch (error) {
      try {
        await writeHandle?.close();
      } catch {
        // 失败路径上关不掉就交给 GC。
      }
      await this.#fs.rm(gzTemp, { force: true }).catch(() => {});
      await this.#fs.rm(indexTemp, { force: true }).catch(() => {});
      return { ok: false, code: 'logs/compress-failed', message: errorMessageOf(error) };
    } finally {
      try {
        await readHandle?.close();
      } catch {
        // 同上。
      }
    }
  }

  /**
   * 会话目录 → 写入器目录名。优先**最新**那一次，其次旧的。
   *
   * `directoryName` 可选：给了就只认这一个目录。没有它，「同名会话重启产生的
   * `~2`/`~11`」在查看器里就都只能读到最新的那一份——历史列表把每个目录各列一行，
   * 点开却是同一份内容，那是比不显示更糟的谎。不给则保持原来的「最新优先」语义。
   */
  async #findSessionDirectory(projectKey, sessionId, directoryName = null) {
    const projectDir = this.projectDirectory(projectKey);
    const realProjectDir = await this.#realpathOrNull(projectDir);
    if (realProjectDir === null) return null;
    let names;
    try {
      names = await this.#fs.readdir(projectDir);
    } catch {
      return null;
    }
    const wanted = typeof directoryName === 'string' && directoryName !== '' ? directoryName : null;
    if (wanted !== null && logSessionBaseName(wanted) !== sessionId) {
      throw new SerialLogArchiveError(
        'session/validation-failed',
        `directoryName ${wanted} does not belong to session ${sessionId}`,
        { sessionId, directoryName: wanted },
      );
    }
    const candidates = names
      .filter((name) => logSessionBaseName(name) === sessionId)
      .filter((name) => wanted === null || name === wanted)
      .sort((left, right) => (sessionDirectoryIndex(right) ?? 0) - (sessionDirectoryIndex(left) ?? 0));
    for (const name of candidates) {
      const candidate = join(projectDir, name);
      if (!await this.#isVerifiedChild(realProjectDir, candidate, name)) continue;
      if (!await this.#isOwnSessionDirectory(candidate)) continue;
      const meta = await this.#readMeta(candidate);
      if (meta !== null && meta.sessionId !== sessionId) continue;
      return candidate;
    }
    return null;
  }

  /** 分配会话目录：先接未收尾的同一个会话目录，否则取最小的空闲名。 */
  async #allocateSessionDirectory(projectDir, sessionId) {
    let names = [];
    try {
      names = await this.#fs.readdir(projectDir);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    const mine = names
      .filter((name) => logSessionBaseName(name) === sessionId)
      .sort((left, right) => (sessionDirectoryIndex(left) ?? 0) - (sessionDirectoryIndex(right) ?? 0));
    for (const name of mine) {
      const candidate = join(projectDir, name);
      const unfinished = await this.#unfinishedSessionMeta(candidate, sessionId);
      if (unfinished !== null) return { directory: candidate, adopted: true, createdAt: unfinished.createdAt };
    }
    const taken = new Set(mine);
    if (!taken.has(sessionId)) return { directory: join(projectDir, sessionId), adopted: false };
    for (let index = 2; index <= 999; index += 1) {
      const candidate = `${sessionId}~${index}`;
      if (!taken.has(candidate)) return { directory: join(projectDir, candidate), adopted: false };
    }
    throw new SerialLogArchiveError('session/log-unavailable', 'No free session log directory name');
  }

  /** 未收尾会话的 meta：本模块目录、closedAt 为 null、且没有活着的写者租约。 */
  async #unfinishedSessionMeta(path, sessionId) {
    if (!await this.#isOwnSessionDirectory(path)) return null;
    if (await this.#hasLiveLease(path, this.#now())) return null;
    const meta = await this.#readMeta(path);
    if (meta === null) return null;
    if (meta.sessionId !== sessionId) return null;
    if (Number.isFinite(meta.closedAt)) return null;
    return meta;
  }

  async #readMeta(path) {
    try {
      const text = await this.#fs.readFile(join(path, META_FILE), 'utf8');
      const value = JSON.parse(Buffer.isBuffer(text) ? text.toString('utf8') : String(text));
      return value !== null && typeof value === 'object' ? value : null;
    } catch {
      return null;
    }
  }

  /**
   * 这个目录有没有活着的写者租约。
   *
   * 判据是「pid 还活着 **且** 心跳新鲜」：单看 pid 会被复用骗过，单看心跳分不清
   * 「刚崩」和「还活着」。两者都要，才是跨进程可用的活动判据。
   */
  async #hasLiveLease(path, now) {
    let lease;
    try {
      const text = await this.#fs.readFile(join(path, LEASE_FILE), 'utf8');
      lease = JSON.parse(Buffer.isBuffer(text) ? text.toString('utf8') : String(text));
    } catch {
      return false;
    }
    if (lease === null || typeof lease !== 'object') return false;
    if (!processAlive(lease.pid)) return false;
    const heartbeat = Number.isFinite(lease.heartbeatAt) ? lease.heartbeatAt : 0;
    return now - heartbeat <= LEASE_STALE_MS;
  }

  async #openForRead(filePath) {
    try {
      return await this.#fs.open(filePath, 'r');
    } catch (error) {
      if (isMissing(error)) {
        throw new SerialLogArchiveError('session/log-not-found', 'This session has no readable log file yet');
      }
      throw new SerialLogArchiveError('session/log-read-failed', errorMessageOf(error));
    }
  }

  async #directoryExists(path) {
    try {
      await this.#fs.lstat(path);
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  }

  /** 「本模块创建的目录」的判据：不是链接，且 meta.json + 日志文件都在、都是普通文件。 */
  async #isOwnSessionDirectory(path) {
    try {
      const entry = await this.#fs.lstat(path);
      if (isSymbolicLink(entry)) return false;
      const meta = await this.#fs.lstat(join(path, META_FILE));
      if (!isRegularFile(meta)) return false;
      if (typeof this.#fs.exists !== 'function') return true;
      return this.#fs.exists(join(path, LINES_FILE)) || this.#fs.exists(join(path, LINES_GZ_FILE));
    } catch {
      return false;
    }
  }

  /** 目录真实路径；不存在或读不出来时返回 null。 */
  async #realpathOrNull(path) {
    try {
      return typeof this.#fs.realpath === 'function' ? await this.#fs.realpath(path) : resolvePath(path);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  /**
   * `target` 真的是 `parentReal` 下的 `<name>` 吗（按解析后的真实路径比）。
   *
   * junction/符号链接只在这里露馅：Windows 上 junction 的 lstat 就是个普通目录，
   * 解出来的真实路径却在别处，两侧一比就拒绝。这也是「只在 logs/ 根之下删」的
   * 唯一一道能拦住 junction 的闸。
   */
  async #isVerifiedChild(parentReal, target, name) {
    const real = await this.#realpathOrNull(target);
    if (real === null) return false;
    return samePath(real, join(parentReal, name));
  }

  async #chmod(path, mode) {
    try {
      await this.#fs.chmod(path, mode);
    } catch {
      // Windows 用 ACL 继承，不实现 POSIX mode。
    }
  }
}

function emptyPruneSummary({ days, dryRun, capacityBytes }) {
  return {
    scanned: 0,
    deleted: 0,
    keptActive: 0,
    keptUnfinished: 0,
    keptRetained: 0,
    crashed: 0,
    evicted: 0,
    // 逐目录的删除原因：`[{ directoryName, reason }]`，reason 由 Host 判定，
    // 取值 retention / capacity / crash-residue。前端照抄，不许按配额猜。
    removed: [],
    freedBytes: 0,
    projectBytes: 0,
    capacityBytes,
    overCapacityBytes: 0,
    errors: [],
    days,
    dryRun: dryRun === true,
  };
}

/**
 * 一条会话目录的落盘状态（历史浏览器逐条显示用）。
 *
 * - `none`：没有文件（目录里既没有 `lines.ndjson` 也没有 `.gz`）；
 * - `deleted`：**曾有过**文件，但已按保留期/容量清理删掉了（以界面记下的
 *   `knownBytes` 为准——文件已经不在了，Host 无从得知它原来多大）；
 * - `archived`：目录在，且有可读文件。
 */
export const LOG_ARCHIVE_STATES = Object.freeze(['archived', 'none', 'deleted']);

/**
 * 落盘日志的只读查看器（item 27）。
 *
 * 三个硬约束都落在这里，而不是散在界面里：
 *
 * 1. **不许整份读进内存**：一次只持有一页（`maxBytes` 由 Host 裁定上限），翻页
 *    靠 `nextOffsetBytes` 推进。没有「先读全文再切片」的旁路——唯一的读取入口是
 *    `fetchPage`，它一次只发一个分页请求。
 * 2. **没有读生效设置的通道就不显示设置**：`settings` 只由 `serialLog/logs/settings`
 *    填进来；读不到就是 `null`，界面如实说「读不到」，绝不拿前端默认值冒充。
 * 3. **「删了多少」只用汇总**：prune 的 `deleted/freedBytes` 直接来自 Host 的
 *    `logs/prune` 返回值；`queue-overflow` 告警里的 `lostLines` 是快照，不进这里。
 *
 * 过滤（行号区间 / 来源）在**客户端**做，只作用于已经拿到的页：Host 的分页只按
 * 字节切，按行号或来源裁剪都得先知道每行是什么，那等于整份读一遍。代价写在这里：
 * 过滤看得见的是「已加载的行」，翻页继续按同一条件筛。
 */

/** 一次分页请求的默认字节数：与 Host 的默认页一致（256 KiB）。 */
export const DEFAULT_VIEWER_PAGE_BYTES = 256 * 1024;

/** 最多在内存里保留多少行（超出丢最旧的）：4 万行 × 约 100 B 的文本 ≈ 4 MB 字符数据（不含每行对象开销）。 */
export const MAX_VIEWER_LINES = 40000;

/**
 * 驻留内容的字节上限（**按字符串内容估算**，不是精确 heap 占用），默认 16 MiB。
 *
 * 只按行数兜底挡不住「几行超大行」：一行 100 KB 时 4 万行 ≈ 3.8 GiB，足以把渲染
 * 进程吃穿——这正是 item 27 复核量出来的风险。所以字节闸门必须独立存在。
 *
 * **口径**：JS 字符串在 V8 里按 UTF-16 计，每个码元 2 字节，所以估算按
 * `2 × text.length`，不拿「字符数」冒充「字节数」。但**这个估算只覆盖字符串内容**，
 * 不含每行对象的固定开销（头部/对齐，实测 93–163 B/行），所以**整体方向是低估、不是
 * 偏安全**：中文长行约低估 1.5%，4 万行短行可低估 5–12 倍，最坏组合（4 万行 × 200
 * 中文字）实测真实占用 22.24 MiB，比名义 16 MiB 高 6.24 MiB。**别把它当精确上界**：
 * 真正兜住上界的是 `MAX_VIEWER_LINES` 这道硬闸门 + 每行开销有上界 ≈ 22–25 MiB
 * （详见 README 与 `estimateViewerLineBytes`）。
 */
export const MAX_VIEWER_BYTES = 16 * 1024 * 1024;

/** 每码元字节数：V8 的字符串是 UTF-16。 */
export const VIEWER_BYTES_PER_CHAR = 2;

/** 分页读的来源标签，与 `lines.ndjson` 的 `s` 字段一一对应。 */
export const VIEWER_SOURCES = Object.freeze(['rx', 'tx', 'flash', 'sys']);

function textOf(value) {
  return typeof value === 'string' ? value : '';
}

function integerOf(value, fallback) {
  return Number.isInteger(value) ? value : fallback;
}

/** base64 字母表（按 6 位取索引）。 */
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * base64 → 字节。
 *
 * 不依赖 `atob`：Client 单文件是在宿主的作用域里跑的，不是每个宿主都给它 `atob`/
 * `Buffer`（测试用的 vm 沙箱就没有）。自己按字母表解一次，30 行换来「哪里都能读」，
 * 比在每个调用点兜底可靠。
 */
export function decodeBase64(base64) {
  const source = typeof base64 === 'string' ? base64 : '';
  if (source === '') return new Uint8Array(0);
  const clean = source.replace(/[^A-Za-z0-9+/]/gu, '');
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let written = 0;
  for (let index = 0; index < clean.length; index += 1) {
    const digit = BASE64_ALPHABET.indexOf(clean[index]);
    if (digit < 0) continue;
    value = (value << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[written] = (value >> bits) & 0xff;
      written += 1;
    }
  }
  return written === bytes.length ? bytes : bytes.subarray(0, written);
}

/** base64 字符串 → 它编码的原始字节数（不建字节数组，只算长度）。 */
export function base64ByteLength(base64) {
  const source = typeof base64 === 'string' ? base64 : '';
  if (source === '') return 0;
  const padding = source.endsWith('==') ? 2 : (source.endsWith('=') ? 1 : 0);
  return Math.floor((source.length * 3) / 4) - padding;
}

/** 字节 → 字符串：优先 `TextDecoder`（浏览器/Node 都有），没有就按 UTF-8 自己解。 */
function decodeUtf8(bytes) {
  if (bytes.length === 0) return '';
  if (typeof TextDecoder === 'function') return new TextDecoder('utf-8').decode(bytes);
  let out = '';
  for (let index = 0; index < bytes.length;) {
    const first = bytes[index];
    let codePoint;
    let width;
    if (first < 0x80) {
      codePoint = first;
      width = 1;
    } else if (first >= 0xc2 && first < 0xe0) {
      codePoint = first & 0x1f;
      width = 2;
    } else if (first >= 0xe0 && first < 0xf0) {
      codePoint = first & 0x0f;
      width = 3;
    } else if (first >= 0xf0 && first < 0xf5) {
      codePoint = first & 0x07;
      width = 4;
    } else {
      out += '\uFFFD';
      index += 1;
      continue;
    }
    if (index + width > bytes.length) {
      out += '\uFFFD';
      break;
    }
    for (let offset = 1; offset < width; offset += 1) {
      codePoint = (codePoint << 6) | (bytes[index + offset] & 0x3f);
    }
    out += String.fromCodePoint(codePoint);
    index += width;
  }
  return out;
}

/**
 * base64 → UTF-8 文本。
 *
 * 不能直接 `atob` 再当字符串用：那是按 Latin-1 解的，中文会碎。先转字节再按 UTF-8 解。
 */
export function decodePageBytes(base64) {
  return decodeUtf8(decodeBase64(base64));
}

/**
 * 一页字节 → 记录数组。坏行（JSON 非法 / 字段不全）跳过并计数：Host 已经剔过一遍，
 * 这里再兜一次是因为「读到一半的文件」也可能在下一页尾部出现撕裂行。
 *
 * @param {string} base64
 * @returns {{ records: Array<{ t: number | null, s: string, x: string }>, badLines: number }}
 */
export function parsePageRecords(base64) {
  const text = decodePageBytes(base64);
  const records = [];
  let badLines = 0;
  for (const line of text.split('\n')) {
    if (line === '') continue;
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      badLines += 1;
      continue;
    }
    if (value === null || typeof value !== 'object' || typeof value.x !== 'string') {
      badLines += 1;
      continue;
    }
    records.push({
      t: Number.isFinite(value.t) ? value.t : null,
      s: VIEWER_SOURCES.includes(value.s) ? value.s : 'sys',
      x: value.x,
    });
  }
  return { records, badLines };
}

/**
 * 一行在内存里的估算字节数 = `2 × 文本字符数`（UTF-16，每码元 2 字节）。
 *
 * 这只是**字符串内容**的字节数：不含 V8 字符串头、行对象与 `index/hostTime/source`
 * 字段的固定开销，这部分实测 93–163 B/行（ASCII 12 码元 92.8 B、中文 6 码元 132.8 B、
 * 混合 15 码元 162.5 B）。因此误差方向**整体是低估，不是偏安全**：中文长行约低估 1.5%
 * （CJK 没有 ASCII 那 2 倍余量来吸收固定开销），4 万行短行可低估 5–12 倍，最坏组合
 * （4 万行 × 200 中文字）实测 22.24 MiB，比名义 16 MiB 高 6.24 MiB。**不要把它当成
 * 精确上界**：真正兜住上界的是 `MAX_VIEWER_LINES` 这道硬闸门 + 每行固定开销有上界
 * （≈ 22–25 MiB，详见 README）。逐字段精算是另一件事，本卡刻意不做：闸门要挡的是
 * 「一行 100 KB」这种几十万倍的放大，误差写清、不假装精确即可。
 */
export function estimateViewerLineBytes(line) {
  const text = typeof line?.text === 'string' ? line.text : '';
  return text.length * VIEWER_BYTES_PER_CHAR;
}

/** 「第 a-b 行」区间：两端都省略就是全选；非法输入退回「全选」而不是报错。 */
export function normalizeLineRange(from, to) {
  const low = Number.isInteger(from) && from > 0 ? from : 1;
  const high = Number.isInteger(to) && to >= low ? to : null;
  return { from: low, to: high };
}

export class ArchiveViewerModel {
  #fetchPage;
  #fetchSettings;
  #onChange;
  #disposed = false;
  #open = false;
  #loading = false;
  #error = null;
  /** 当前会话（`{ sessionId, directoryName, title }`），没打开时为 null。 */
  #target = null;
  #lines = [];
  #residentBytes = 0;
  /** 已经解析过的**好行**总数：行号按它递增，不能拿驻留行数当基数（丢旧行之后会重号）。 */
  #linesSeen = 0;
  #maxLines = MAX_VIEWER_LINES;
  #maxBytes = MAX_VIEWER_BYTES;
  #nextOffsetBytes = 0;
  #eof = true;
  #badLines = 0;
  #pagesLoaded = 0;
  #maxPageBytes = 0;
  #pageBytes;
  #droppedOldest = 0;
  #sourceFilter = null;
  #lineRange = Object.freeze({ from: 1, to: null });
  #settings = null;
  #settingsError = null;
  #requestSeq = 0;

  constructor({
    fetchPage = null,
    fetchSettings = null,
    onChange = null,
    pageBytes = DEFAULT_VIEWER_PAGE_BYTES,
    maxResidentLines = MAX_VIEWER_LINES,
    maxResidentBytes = MAX_VIEWER_BYTES,
  } = {}) {
    this.#fetchPage = typeof fetchPage === 'function' ? fetchPage : null;
    this.#fetchSettings = typeof fetchSettings === 'function' ? fetchSettings : null;
    this.#onChange = typeof onChange === 'function' ? onChange : () => {};
    this.#pageBytes = Number.isInteger(pageBytes) && pageBytes > 0 ? pageBytes : DEFAULT_VIEWER_PAGE_BYTES;
    // 两道上限都可配：默认值必须真实存在（行 40000 / 字节 16 MiB），测试与验收要能
    // 用小上限把两条闸门分别逼出来，而不是等 4 万行/16 MiB。
    this.#maxLines = Number.isInteger(maxResidentLines) && maxResidentLines > 0
      ? maxResidentLines
      : MAX_VIEWER_LINES;
    this.#maxBytes = Number.isInteger(maxResidentBytes) && maxResidentBytes > 0
      ? maxResidentBytes
      : MAX_VIEWER_BYTES;
  }

  get isOpen() {
    return this.#open;
  }

  /** 本查看器一次向 Host 要多少字节（固定，不随文件大小变化）。 */
  get pageBytes() {
    return this.#pageBytes;
  }

  getSettings() {
    return this.#settings;
  }

  getSnapshot() {
    const filterActive = this.#sourceFilter !== null
      || this.#lineRange.from > 1
      || this.#lineRange.to !== null;
    return Object.freeze({
      open: this.#open,
      loading: this.#loading,
      error: this.#error,
      target: this.#target,
      lines: Object.freeze(this.#lines.slice()),
      eof: this.#eof,
      nextOffsetBytes: this.#nextOffsetBytes,
      badLines: this.#badLines,
      pagesLoaded: this.#pagesLoaded,
      maxPageBytes: this.#maxPageBytes,
      droppedOldest: this.#droppedOldest,
      sourceFilter: this.#sourceFilter,
      lineRange: this.#lineRange,
      settings: this.#settings,
      settingsError: this.#settingsError,
      // 三条「覆盖范围」事实，界面必须**显式**说出来，不许让人以为滤/看了整份文件：
      // - `filterActive`：有过滤条件；
      // - `filterScope: 'loaded'`：过滤只作用于**已加载的页**（Host 分页只按字节切，
      //   按行号/来源裁剪得先知道每行是什么，那等于整份读一遍）；
      // - `coverageLimited`：任何一道驻留闸门（行数 / 估算字节）撞了上限，最旧的已被丢，
      //   实际只覆盖最后 `loadedLines` 行；两条闸门共用同一条界面提示，不许静默丢。
      filterActive,
      filterScope: 'loaded',
      loadedLines: this.#lines.length,
      residentLimit: this.#maxLines,
      residentBytes: this.#residentBytes,
      residentLimitBytes: this.#maxBytes,
      coverageLimited: this.#droppedOldest > 0,
    });
  }

  /** 打开一条会话的落盘文件并读第一页。已经打开同一个文件时不重复读。 */
  async open(target) {
    if (this.#disposed) return null;
    const sessionId = textOf(target?.sessionId).trim();
    if (sessionId === '') return null;
    const directoryName = textOf(target?.directoryName).trim() || sessionId;
    if (this.#open && this.#target !== null
      && this.#target.sessionId === sessionId && this.#target.directoryName === directoryName) {
      return this.getSnapshot();
    }
    this.#target = Object.freeze({
      sessionId,
      directoryName,
      title: textOf(target?.title) || directoryName,
    });
    this.#open = true;
    this.#lines = [];
    this.#residentBytes = 0;
    this.#linesSeen = 0;
    this.#nextOffsetBytes = 0;
    this.#eof = false;
    this.#badLines = 0;
    this.#pagesLoaded = 0;
    this.#maxPageBytes = 0;
    this.#droppedOldest = 0;
    this.#error = null;
    this.#requestSeq += 1;
    this.#onChange();
    await this.loadMore();
    return this.getSnapshot();
  }

  close() {
    if (this.#disposed || !this.#open) return;
    this.#open = false;
    this.#loading = false;
    this.#target = null;
    this.#lines = [];
    this.#residentBytes = 0;
    this.#linesSeen = 0;
    this.#requestSeq += 1;
    this.#onChange();
  }

  /**
   * 再读一页。`eof` 之后不再发请求（滚动到底部会反复触发，不许无限打 Host）。
   *
   * 同一时刻只允许一个分页请求在飞：并发翻页会让两页的 `nextOffsetBytes` 互相
   * 覆盖，最后加载的行数比实际少而没人发现。
   */
  async loadMore() {
    if (this.#disposed || !this.#open || this.#target === null) return null;
    if (this.#loading || this.#eof) return this.getSnapshot();
    if (this.#fetchPage === null) {
      this.#error = 'serialLog/logs/read is unavailable';
      this.#eof = true;
      this.#onChange();
      return this.getSnapshot();
    }
    const seq = ++this.#requestSeq;
    const offsetBytes = this.#nextOffsetBytes;
    const directoryName = this.#target.directoryName;
    this.#loading = true;
    this.#error = null;
    this.#onChange();
    let result;
    try {
      result = await Promise.resolve(this.#fetchPage({
        sessionId: this.#target.sessionId,
        // 同名会话重启产生的 `~n` 目录是不同的一次记录：不带目录名就只能读到最新那份。
        directoryName,
        offsetBytes,
        maxBytes: this.#pageBytes,
      }));
    } catch (error) {
      result = { ok: false, error: { code: 'serialLog/log-read-failed', message: error instanceof Error ? error.message : String(error) } };
    }
    if (this.#disposed || seq !== this.#requestSeq || !this.#open) return null;
    this.#loading = false;
    if (result === null || typeof result !== 'object' || result.ok !== true) {
      const error = result?.error ?? {};
      this.#error = `${textOf(error.code) || 'serialLog/log-read-failed'}: ${textOf(error.message)}`.trim();
      this.#eof = true;
      this.#onChange();
      return this.getSnapshot();
    }
    const value = result.value ?? {};
    const page = parsePageRecords(value.bytes);
    // 行号必须按「已经读过的好行总数」递增：用驻留行数当基数的话，丢旧行之后新行会
    // 跟旧行重号（`2×length` 的字节闸门让丢旧行来得比 4 万行早得多，这个错会被放大）。
    const baseIndex = this.#linesSeen;
    const appended = page.records.map((record, index) => Object.freeze({
      index: baseIndex + index + 1,
      hostTime: record.t,
      source: record.s,
      text: record.x.endsWith('\n') ? record.x.slice(0, -1) : record.x,
    }));
    this.#linesSeen += appended.length;
    this.#lines = this.#lines.concat(appended);
    this.#residentBytes += appended.reduce((sum, line) => sum + estimateViewerLineBytes(line), 0);
    this.#trimResident();
    // 峰值按**原始字节**算，不按 base64 字符串长度：base64 会放大 4/3，拿它当
    // 内存证据会虚报三分之一。
    const pageSize = base64ByteLength(textOf(value.bytes));
    if (pageSize > this.#maxPageBytes) this.#maxPageBytes = pageSize;
    this.#badLines += Math.max(integerOf(value.badLines, 0), page.badLines);
    this.#pagesLoaded += 1;
    this.#nextOffsetBytes = integerOf(value.nextOffsetBytes, offsetBytes);
    this.#eof = value.eof === true;
    this.#onChange();
    return this.getSnapshot();
  }

  /**
   * 双闸门释放：行数与估算字节任一超限，就**从最旧的行开始**丢（确定性：只看驻留
   * 顺序的头，不挑「最占内存的那行」）。先算要丢几条再一次性切片，避免逐条 shift 的
   * O(n²)。
   *
   * 单行本身就让字节超限时，它也会被丢掉（行闸门只管行数，不保底留一行）：宁可如实
   * 说「只覆盖最近 0 行」，也不让字节闸门被一行撑破。
   */
  #trimResident() {
    const lines = this.#lines;
    let dropCount = Math.max(0, lines.length - this.#maxLines);
    let bytes = this.#residentBytes;
    // 行闸门先给出保底丢弃数；字节闸门在同一个「从最旧」顺序上继续丢。
    for (let index = 0; index < dropCount; index += 1) {
      bytes -= estimateViewerLineBytes(lines[index]);
    }
    while (dropCount < lines.length && bytes > this.#maxBytes) {
      bytes -= estimateViewerLineBytes(lines[dropCount]);
      dropCount += 1;
    }
    if (dropCount === 0) return;
    this.#lines = lines.slice(dropCount);
    this.#residentBytes = bytes;
    this.#droppedOldest += dropCount;
  }

  /** 来源过滤（`null` = 全部）。 */
  setSourceFilter(source) {
    if (this.#disposed) return;
    const next = VIEWER_SOURCES.includes(source) ? source : null;
    if (next === this.#sourceFilter) return;
    this.#sourceFilter = next;
    this.#onChange();
  }

  setLineRange(from, to) {
    if (this.#disposed) return;
    const next = normalizeLineRange(from, to);
    if (next.from === this.#lineRange.from && next.to === this.#lineRange.to) return;
    this.#lineRange = Object.freeze(next);
    this.#onChange();
  }

  /**
   * 可见行 = 已加载行 ∩ 来源过滤 ∩ 行号区间。行号是**文件里的行号**（加载顺序），
   * 不随过滤重排：过滤之后仍然显示原来的行号，否则「按行号定位」就失去意义。
   */
  selectVisibleLines() {
    const { from, to } = this.#lineRange;
    const source = this.#sourceFilter;
    return this.#lines.filter((line) => {
      if (line.index < from) return false;
      if (to !== null && line.index > to) return false;
      if (source !== null && line.source !== source) return false;
      return true;
    });
  }

  /** 读一次生效设置（只读）。失败如实记 `settingsError`，不回落到前端默认值。 */
  async refreshSettings() {
    if (this.#disposed || this.#fetchSettings === null) return null;
    let result;
    try {
      result = await Promise.resolve(this.#fetchSettings({}));
    } catch (error) {
      result = { ok: false, error: { code: 'serialLog/log-settings-failed', message: error instanceof Error ? error.message : String(error) } };
    }
    if (this.#disposed) return null;
    const settings = result?.ok === true ? result.value?.settings : null;
    if (settings === null || typeof settings !== 'object') {
      const error = result?.error ?? {};
      this.#settings = null;
      this.#settingsError = `${textOf(error.code) || 'serialLog/log-settings-failed'}: ${textOf(error.message)}`.trim();
      this.#onChange();
      return null;
    }
    this.#settings = Object.freeze({ ...settings });
    this.#settingsError = null;
    this.#onChange();
    return this.#settings;
  }

  dispose() {
    this.#disposed = true;
    this.#lines = [];
  }
}

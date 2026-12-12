/**
 * 源头回压。
 *
 * 链路是「串口读 → 合帧(33ms) → WebSocket」。中间原本没有回压通道：消费者
 * （渲染侧）一慢，Host 只能把帧堆进 WebSocket 的发送缓冲，堆过 8 MiB 就静默
 * 丢帧——数据是在传输中途不见的。这里补上通道：发送缓冲到高水位时按住串口
 * 读取，回到低水位时放开。字节停在驱动缓冲里，一个字节都不丢。
 *
 * 水位怎么定的（不是随手取的数）：
 * - 一帧 `data` 最多 256 KiB（`host/serial-session.js` 的 MAX_PENDING_DATA_BYTES）。
 * - 高水位 **1 MiB = 4 个满帧**：足够吸收「一次长重绘 + 一帧在途」的抖动，
 *   又离 8 MiB 兜底闸门还有 7 MiB（28 个满帧）的余量——暂停发出时在途的几帧
 *   怎么排队都撞不到闸门，所以暂停后的丢帧计数增量为 0。
 * - 低水位 **256 KiB = 1 个满帧**：回滞 4:1。低水位若贴着高水位，消费者读掉
 *   几帧就立刻再次触顶，pause/resume 会按帧率抖动。
 * - 轮询 100 ms：`bufferedAmount` 只在 socket 排空时下降，不发帧就没人来查，
 *   所以暂停期间必须自己定时看。
 */
const FRAME_BYTES = 256 * 1024;

export const READ_BACKPRESSURE_HIGH_WATERMARK_BYTES = 4 * FRAME_BYTES;
export const READ_BACKPRESSURE_LOW_WATERMARK_BYTES = FRAME_BYTES;
export const READ_BACKPRESSURE_POLL_MS = 100;

/**
 * 暂停读取后，链路里还能吸收多少字节：驱动 RX 缓冲（Windows 串口默认 4 KiB，
 * serialport 不调 SetupComm）+ SerialPort 这条 Duplex 的 highWaterMark（默认
 * 64 KiB，暂停后排空前还能再进一池）。再往后的字节只能由设备侧挡住（USB 端点
 * NAK / UART FIFO 硬件流控），挡不住就是真的丢——所以超出这个容量必须告警。
 */
export const PAUSED_READ_CAPACITY_BYTES = 68 * 1024;

/**
 * 到安全窗口上限时一次放行多久。
 *
 * 到点必须放行：安全窗口本来就是「驱动缓冲在暂停中还能吸收多久」，按过它之后多
 * 出来的字节是在设备/驱动侧丢的——丢了就没了，不在任何一方手里，重载也补不回。
 * 但放行不能一次全放开：消费者还在停摆，突发灌进去的字节会直接顶到 8 MiB 兜底
 * 闸门，把「晚一点到」换成「成片丢帧」。所以按窗口放行——放 100 ms，消费者还按着
 * 就再按回去，下一个安全窗口到点再放一次。
 *
 * 100 ms 够不够，取决于「resume 之后传输层多久把驱动队列交出来」，而这条只在
 * **Windows + serialport→Duplex** 上观察过：本机 `resume()` 到首个 `data` 回调是
 * 个位数毫秒。**跨平台没验证**；要判断某平台够不够，就量这个指标——超过 100 ms
 * 说明每批放行不完整，下一段暂停会从半满的驱动开始（那条路径的少报已被
 * `test/source-backpressure.test.mjs` 的「排不空」用例钉住，不会静默）。
 *
 * 放行窗口内新到的字节 = 码率 × 0.1 s，最坏 5 Mbaud 下也才 50 KB，小于 68 KiB 的
 * 吸收容量——所以每一批都是「一个容量以内」的量，不会越放越大。
 */
export const READ_SAFE_WINDOW_RELEASE_MS = 100;

/** 8N1：每字节 10 bit。 */
export function readBytesPerSecond(baudRate) {
  const rate = Number.isFinite(baudRate) && baudRate > 0 ? baudRate : 115200;
  return rate / 10;
}

/**
 * 这条链路最多能把口子按住多久而不溢出：容量 ÷ 码率。
 *
 * 115200 → ≈6.0 s；921600 → ≈0.76 s；5 Mbaud → ≈0.14 s。可见「暂停多久算太久」
 * 完全取决于码率，这也是为什么告警判据必须按码率算，而不能定一个拍脑袋的秒数。
 */
export function safeReadPauseMs(baudRate, capacityBytes = PAUSED_READ_CAPACITY_BYTES) {
  const bytesPerSecond = readBytesPerSecond(baudRate);
  const capacity = Number.isFinite(capacityBytes) && capacityBytes > 0 ? capacityBytes : PAUSED_READ_CAPACITY_BYTES;
  return Math.max(1, Math.round((capacity / bytesPerSecond) * 1000));
}

/**
 * 水位的方向决策：`'pause'` / `'resume'` / `null`。
 *
 * 单独拎成纯函数，是因为这是整套回压唯一会「按水位开合口子」的地方：
 * 高水位必须明显低于 8 MiB 兜底闸门，低水位必须与高水位拉开回滞。
 */
export function readBackpressureTransition({ paused, bufferedBytes }) {
  const buffered = Number.isFinite(bufferedBytes) ? bufferedBytes : 0;
  if (paused !== true && buffered >= READ_BACKPRESSURE_HIGH_WATERMARK_BYTES) return 'pause';
  if (paused === true && buffered <= READ_BACKPRESSURE_LOW_WATERMARK_BYTES) return 'resume';
  return null;
}

/**
 * 一条会话的读取闸门：谁按住（hold）就暂停，全部放开才恢复。
 *
 * 按 token 而不是布尔，是为了按会话隔离：一条 WebSocket 连接一个 token，某个
 * 会话的慢消费者只按住它自己那个会话的串口，别的会话照常读。
 */
export class ReadBackpressureGate {
  #pause;
  #resume;
  #safePauseMs;
  #bytesRead;
  #now;
  #onOverflow;
  #holds = new Set();
  #paused = false;
  #pausedAt = 0;
  #bytesAtPause = 0;
  #overflowTimer = null;
  #releaseTimer = null;
  #releaseInterval = null;
  #pauses = 0;
  #overflows = 0;
  #reportedExcessMs = 0;
  #lastEpisode = null;

  /**
   * @param {{
   *   pause: () => boolean,
   *   resume: () => void,
   *   safePauseMs?: () => number,
   *   bytesRead?: () => number,
   *   now?: () => number,
   *   onOverflow?: ((info: object) => void) | null,
   * }} options
   *
   * `bytesRead` 必须是**原始字节**（`onData` 收到的 chunk 长度），不是「已装配成
   * 行的字节」：半行也是真的从口子里读出来了，用行字节会把「暂停期间读到半行」
   * 误判成「一个字节都没读」。
   */
  constructor({
    pause,
    resume,
    safePauseMs = () => 0,
    bytesRead = () => 0,
    now = Date.now,
    onOverflow = null,
  } = {}) {
    if (typeof pause !== 'function' || typeof resume !== 'function') {
      throw new TypeError('ReadBackpressureGate requires pause and resume functions');
    }
    this.#pause = pause;
    this.#resume = resume;
    this.#safePauseMs = safePauseMs;
    this.#bytesRead = bytesRead;
    this.#now = now;
    this.#onOverflow = onOverflow;
  }

  get paused() {
    return this.#paused;
  }

  get holdCount() {
    return this.#holds.size;
  }

  /** 某个消费者按住读取。返回 true 表示这一下真的把口子按住了。 */
  hold(token) {
    const key = normalizeToken(token);
    if (this.#holds.has(key)) return false;
    this.#holds.add(key);
    return this.#tryPause();
  }

  /** 某个消费者放开读取。返回 true 表示最后一个按住的人走了、口子真的放开了。 */
  release(token) {
    const key = normalizeToken(token);
    if (!this.#holds.delete(key)) return false;
    if (this.#holds.size > 0) return false;
    return this.#resumeNow('released');
  }

  /** 端口换了/没了：清暂停状态，但保留 hold——新端口连上后还要接着按住。 */
  detach() {
    this.#clearWindowTimers();
    this.#releaseInterval = null;
    this.#paused = false;
    this.#pausedAt = 0;
  }

  /** 重新尝试按住（重连成功、端口刚打开时用）。 */
  reapply() {
    return this.#tryPause();
  }

  /** 会话收尾：谁按着都放开，hold 全清，不留「永远暂停」。 */
  reset() {
    this.#holds.clear();
    return this.#resumeNow('reset');
  }

  snapshot() {
    return {
      paused: this.#paused,
      holds: [...this.#holds],
      holdCount: this.#holds.size,
      pauses: this.#pauses,
      overflows: this.#overflows,
      lastEpisode: this.#lastEpisode === null ? null : { ...this.#lastEpisode },
    };
  }

  /**
   * 正在进行的这段暂停：还在按着时返回它的事实，没按着返回 null。
   *
   * 收尾路径（会话 close 会 purge 驱动里的尾巴）要靠它把「暂停了多久、期间读出
   * 多少字节」算成可解释的丢弃量，而不是让这段字节无声消失。
   */
  currentEpisode() {
    if (!this.#paused) return null;
    return {
      // 单调递增的段号：同一段暂停只该被记账一次，调用方用它去重。
      id: this.#pauses,
      pausedAt: this.#pausedAt,
      pausedMs: Math.max(0, this.#now() - this.#pausedAt),
      bytesRead: Math.max(0, this.#bytesRead() - this.#bytesAtPause),
    };
  }

  #tryPause() {
    if (this.#paused || this.#holds.size === 0) return false;
    let paused = false;
    try {
      paused = this.#pause() !== false;
    } catch {
      paused = false;
    }
    // 端口没开（或传输层不支持）：hold 留着，连上后 reapply() 再按。
    if (!paused) return false;
    this.#paused = true;
    this.#pausedAt = this.#now();
    this.#bytesAtPause = this.#bytesRead();
    this.#reportedExcessMs = 0;
    this.#pauses += 1;
    this.#armOverflowTimer(this.#safeMs());
    return true;
  }

  #resumeNow(reason) {
    const wasPaused = this.#paused;
    this.#clearWindowTimers();
    this.#paused = false;
    // 除了自动放行，任何一次恢复都算「读了一整段」：下一段暂停的起点按「驱动已
    // 排空」算（起点余量 = 整个吸收容量）。只有自动放行的 100 ms 窗口可能排不空，
    // 那段时间的账由 `#releaseInterval` 单独记。
    if (reason !== 'safe-window') this.#releaseInterval = null;
    if (!wasPaused) return false;
    const resumedAt = this.#now();
    // 暂停期间读到的字节：正常是 0 或几十字节的收尾帧，不是 0 就说明数据确实
    // 停在驱动缓冲里等着，而不是被丢。
    this.#lastEpisode = {
      pausedAt: this.#pausedAt,
      resumedAt,
      pausedMs: Math.max(0, resumedAt - this.#pausedAt),
      bytesRead: Math.max(0, this.#bytesRead() - this.#bytesAtPause),
      reason,
    };
    this.#pausedAt = 0;
    try {
      this.#resume();
    } catch {
      // 端口已经没了：恢复只是尽力而为。
    }
    return true;
  }

  #safeMs() {
    try {
      const value = this.#safePauseMs();
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch {
      return 0;
    }
  }

  /**
   * 安全窗口到点：**先放行，再告警**。
   *
   * 旧行为是「到点只告警、口子照按」。可安全窗口算的就是「驱动缓冲在暂停中还能
   * 吸收多久」，按过它的每一毫秒都是在设备/驱动侧丢字节：设备侧缓冲溢出后那批
   * 字节不在 Host 手里、也不在客户端手里，重载补不回，也没有任何一方能数出它们。
   * 用「可恢复的闸门丢帧」（停在驱动里、晚一点到）换掉「不可恢复的驱动侧丢字节」
   * 是这条链路唯一划得来的交换，所以到点先放行。
   *
   * 放行只放一个窗口，消费者还按着就再按回去（见 `#releaseAtSafeWindow`）：一次全
   * 放开会把突发字节直接顶到 8 MiB 兜底闸门，那又变回成片丢帧了。
   */
  #armOverflowTimer(delayMs) {
    this.#clearWindowTimers();
    const safeMs = this.#safeMs();
    const timer = setTimeout(() => {
      this.#overflowTimer = null;
      if (!this.#paused) return;
      const now = this.#now();
      const pausedMs = Math.max(0, now - this.#pausedAt);
      const excessMs = Math.max(0, pausedMs - safeMs);
      const incrementMs = Math.max(0, excessMs - this.#reportedExcessMs);
      this.#reportedExcessMs = excessMs;
      this.#overflows += 1;
      // 记「丢了多少」的区间不能从这段暂停开始算——要看上一段是不是自动放行。
      //
      // - 上一段是自动放行（`#releaseInterval` 在）：放行那一刻驱动是满的，吸收
      //   容量已经用光，所以起点余量是 0，区间从放行那一刻起算。**驱动没排空时**
      //   （resume 之后一个字节都没交货）放行窗口里丢的那批也会被算进来；只按
      //   「暂停比窗口晚了多少毫秒」算的话，这一批就没人记账了。
      // - 否则：区间就是这段暂停，起点是消费者刚按住、驱动已排空的时刻，余量 = 整个
      //   吸收容量。
      const releaseInterval = this.#releaseInterval;
      const intervalMs = releaseInterval === null ? pausedMs : Math.max(0, now - releaseInterval.at);
      const intervalReadBytes = Math.max(
        0,
        this.#bytesRead() - (releaseInterval === null ? this.#bytesAtPause : releaseInterval.bytes),
      );
      const freeCapacityBytes = releaseInterval === null ? PAUSED_READ_CAPACITY_BYTES : 0;
      this.#releaseInterval = null;
      // 顺序是这个事件的全部要点：先放行，再告警。放行本身失败（端口没了）不许
      // 影响告警——告警说的是「曾按住到上限」，那件事已经发生了。
      this.#releaseAtSafeWindow();
      try {
        this.#onOverflow?.({
          pausedMs,
          safePauseMs: safeMs,
          excessMs: incrementMs,
          releasedMs: READ_SAFE_WINDOW_RELEASE_MS,
          intervalMs,
          intervalReadBytes,
          freeCapacityBytes,
        });
      } catch {
        // 告警不该把暂停本身弄坏。
      }
    }, Math.max(0, delayMs));
    timer.unref?.();
    this.#overflowTimer = timer;
  }

  /**
   * 放开读取一个窗口；窗口结束、消费者还按着就重新按住，等下一个安全窗口。
   *
   * 走 `#resumeNow` 而不是直接调 `#resume()`：这段暂停要按正常收尾记进
   * `lastEpisode`（reason 标成 `safe-window`），否则「按住多久、放行了多久」
   * 在快照里查不到，下一班人只能靠猜。
   */
  #releaseAtSafeWindow() {
    // 起点必须在 `resume()` 之前钉住：恢复可能**同步**交货（真传输层也可能在
    // 同一次 tick 里回一帧），那批字节属于「放行之后读走的」，要能抵消到达量，
    // 不能被当成「放行前就已经不在驱动里」而漏掉。
    const at = this.#now();
    const bytes = this.#bytesRead();
    this.#resumeNow('safe-window');
    this.#releaseInterval = { at, bytes };
    // 没有安全窗口（`safePauseMs` 没给，回 0）时分批没有意义：0 ms 窗口会把
    // 「放行→按回」变成一个每秒十几次的抖动循环，反而放大抖动。这种情况放一次
    // 就交给水位闸门。
    if (this.#safeMs() <= 0) return;
    const timer = setTimeout(() => {
      this.#releaseTimer = null;
      // 放行窗口里消费者可能已经走了：那就该一直读到下一次按住，别再按回去。
      if (this.#holds.size === 0) return;
      this.#tryPause();
    }, READ_SAFE_WINDOW_RELEASE_MS);
    timer.unref?.();
    this.#releaseTimer = timer;
  }

  /** 安全窗口这套状态机用到的两个定时器必须一起清掉，否则会互相踩状态。 */
  #clearWindowTimers() {
    if (this.#overflowTimer !== null) {
      clearTimeout(this.#overflowTimer);
      this.#overflowTimer = null;
    }
    if (this.#releaseTimer !== null) {
      clearTimeout(this.#releaseTimer);
      this.#releaseTimer = null;
    }
  }
}

function normalizeToken(token) {
  if (typeof token === 'string' && token.length > 0) return token;
  return String(token ?? 'anonymous');
}

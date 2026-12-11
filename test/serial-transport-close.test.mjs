import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { SerialPortTransport } from '../host/serial-transport.js';

/**
 * Close-path behaviour of the real `SerialPortTransport`.
 *
 * The driver here is modelled on what the ESP32 native USB port was measured
 * doing (deliverables/U-serial-close-drain-定位报告.md):
 * - while the device floods, the driver always has received-but-undelivered
 *   bytes, and it will not hand the COM handle back until that backlog is gone;
 * - `flush()` (PurgeComm) drops that backlog, which is what lets close return;
 * - `destroy()` only tears down the JavaScript object and never releases the
 *   handle, so reopening the same port afterwards is denied;
 * - `close()` can be made to never call back at all.
 */

const MB = 1024 * 1024;

const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms).unref?.(); });

class PortRegistry {
  constructor() {
    this.holders = new Map();
  }

  claim(path, holder) {
    if (this.holders.has(path)) return false;
    this.holders.set(path, holder);
    return true;
  }

  release(path, holder) {
    if (this.holders.get(path) === holder) this.holders.delete(path);
  }

  holderOf(path) {
    return this.holders.get(path) ?? null;
  }
}

class FakeComPort extends EventEmitter {
  constructor(options, scenario) {
    super();
    this.options = options;
    this.path = options.path;
    this.scenario = scenario;
    this.registry = scenario.registry;
    this.isOpen = false;
    this.events = [];
    this.receivedBytes = 0;
    this.closeCalls = 0;
    this.flushCalls = 0;
    this.destroyCalls = 0;
    this.purged = false;
    this.released = false;
    this.floodTimer = null;
    this.pendingClose = null;
    if (scenario.handleId !== undefined) this.port = { fd: scenario.handleId };
  }

  open(callback) {
    if (!this.registry.claim(this.path, this)) {
      // Exactly what the real port answers while DSH's desktop app owns it.
      const error = new Error(`Opening ${this.path}: Access denied`);
      queueMicrotask(() => callback(error));
      return;
    }
    this.isOpen = true;
    queueMicrotask(() => {
      callback(null);
      this.#startFlood();
    });
  }

  set(options, callback) {
    queueMicrotask(() => callback(null));
  }

  write(data, callback) {
    queueMicrotask(() => callback(null));
    return true;
  }

  flush(callback) {
    this.flushCalls += 1;
    this.events.push('flush');
    this.dropReceiveBacklog();
    queueMicrotask(() => callback(null));
  }

  close(callback) {
    this.closeCalls += 1;
    this.events.push('close');
    if (this.scenario.hangClose === true) {
      // Driver keeps the callback forever; the handle never comes back.
      this.pendingClose = callback;
      return;
    }
    if (this.scenario.floodBytesPerSecond > 0 && !this.purged) {
      // Flood still running: the backlog never empties, so the driver keeps the
      // handle until someone purges the queue.
      this.pendingClose = callback;
      return;
    }
    this.#release();
  }

  /** PurgeComm(PURGE_RXCLEAR): buffers dropped, close may now hand the handle back. */
  dropReceiveBacklog() {
    this.purged = true;
    if (this.pendingClose !== null) queueMicrotask(() => this.#release());
  }

  /** Simulate a driver that eventually gives up on its pending reads. */
  releaseWhenDriverLetsGo() {
    this.#release();
  }

  destroy() {
    // Real behaviour: the JS object is torn down, the COM handle is not.
    this.destroyCalls += 1;
    this.destroyed = true;
  }

  #startFlood() {
    const rate = this.scenario.floodBytesPerSecond ?? 0;
    if (!(rate > 0)) return;
    let last = performance.now();
    this.floodTimer = setInterval(() => {
      const now = performance.now();
      const bytes = Math.round((rate * (now - last)) / 1000);
      last = now;
      if (this.released || this.purged || bytes <= 0) return;
      this.receivedBytes += bytes;
      // Emit exactly the bytes the elapsed wall clock is worth, so the measured
      // rate stays at the configured one no matter how coarse timers are.
      let remaining = bytes;
      while (remaining > 0) {
        const size = Math.min(remaining, 4096);
        this.emit('data', Buffer.alloc(size, 0x41));
        remaining -= size;
      }
    }, 4);
    this.floodTimer.unref?.();
  }

  #release() {
    if (this.released) return;
    this.released = true;
    this.isOpen = false;
    if (this.floodTimer !== null) {
      clearInterval(this.floodTimer);
      this.floodTimer = null;
    }
    this.registry.release(this.path, this);
    const callback = this.pendingClose;
    this.pendingClose = null;
    queueMicrotask(() => {
      if (typeof callback === 'function') callback(null);
      this.emit('close');
    });
  }
}

/** A binding that does not expose `flush()` at all. */
class FakeComPortWithoutFlush extends FakeComPort {
  flush = undefined;
}

function createScenario({ floodBytesPerSecond = 0, hangClose = false, handleId, PortClass = FakeComPort } = {}) {
  return {
    registry: new PortRegistry(),
    floodBytesPerSecond,
    hangClose,
    handleId,
    PortClass,
    ports: [],
    lastPort: null,
  };
}

function createTransport({ scenario, path = 'COM30', closeTimeoutMs = 800, nativePurge } = {}) {
  const options = {
    path,
    baudRate: 115200,
    closeTimeoutMs,
    portFactory: (openOptions) => {
      const port = new scenario.PortClass(openOptions, scenario);
      scenario.ports.push(port);
      scenario.lastPort = port;
      return port;
    },
  };
  if (nativePurge !== undefined) options.nativePurge = nativePurge;
  return new SerialPortTransport(options);
}

test('SerialPortTransport: RX 洪水下 close 先丢弃积压并在 500 ms 内返回', async (t) => {
  const scenario = createScenario({ floodBytesPerSecond: 4 * MB });
  const transport = createTransport({ scenario });
  const chunks = [];
  transport.onData((chunk) => chunks.push(chunk.length));

  await transport.open();
  const port = scenario.lastPort;
  const floodStarted = performance.now();
  await delay(80);
  const floodSeconds = (performance.now() - floodStarted) / 1000;
  const flooded = chunks.reduce((sum, size) => sum + size, 0);
  assert.ok(
    flooded / floodSeconds >= 2.5 * MB,
    `假驱动是 4 MB/s 量级的洪水（量窗口含定时器粒度，实测 ${(flooded / floodSeconds / MB).toFixed(2)} MB/s）`,
  );

  const started = performance.now();
  await transport.close();
  const elapsed = performance.now() - started;

  assert.ok(elapsed <= 500, `close 到返回必须在 500 ms 内，实测 ${elapsed.toFixed(1)} ms`);
  t.diagnostic(`RX 洪水 ${(flooded / floodSeconds / MB).toFixed(2)} MB/s，close 到返回 ${elapsed.toFixed(1)} ms`);
  assert.equal(port.flushCalls, 1, 'close 前必须丢弃驱动里的接收积压');
  assert.deepEqual(port.events, ['flush', 'close'], '必须先丢弃接收积压再 close');
  assert.equal(transport.isOpen, false);
  assert.equal(port.released, true, 'close 返回时驱动必须已交还句柄');
  assert.equal(scenario.registry.holderOf('COM30'), null, '端口必须真的放开');
});

test('SerialPortTransport: close 返回后同一串口立刻能重新打开', async (t) => {
  const scenario = createScenario({ floodBytesPerSecond: 4 * MB });
  const first = createTransport({ scenario });
  await first.open();
  await delay(40);
  await first.close();
  assert.equal(scenario.registry.holderOf('COM30'), null);

  const second = createTransport({ scenario });
  await second.open(); // 失败即「Access denied」，说明句柄没释放
  t.diagnostic('close 返回后句柄已交还，同一串口立刻重开成功');
  assert.equal(second.isOpen, true);
  assert.equal(scenario.registry.holderOf('COM30'), scenario.lastPort);
  await second.close();
  assert.equal(scenario.registry.holderOf('COM30'), null);
});

test('SerialPortTransport: 驱动永不返回时如实上报未释放而不是谎报已断开', async (t) => {
  const scenario = createScenario({ hangClose: true, handleId: 7 });
  const nativeCalls = [];
  const transport = createTransport({
    scenario,
    closeTimeoutMs: 120,
    nativePurge: (request) => {
      nativeCalls.push(request);
      return false; // 驱动连放弃挂起读都不理
    },
  });
  await transport.open();
  const port = scenario.lastPort;

  await assert.rejects(transport.close(), (error) => {
    assert.equal(error.code, 'session/close-timeout');
    return true;
  });

  assert.equal(nativeCalls.at(-1).abort, true, '超时要再给驱动一次放弃挂起读的机会');
  t.diagnostic('驱动永不返回：close 以 session/close-timeout 如实失败，句柄仍归本会话');
  assert.equal(port.destroyCalls, 0, 'destroy 不释放句柄，不能拿它当成功');
  assert.equal(transport.isOpen, true, '句柄没交还，不能报已关闭');
  assert.equal(scenario.registry.holderOf('COM30'), port, '端口仍被这个会话占着');

  // 再点一次「断开」（同一个 session/close 端点）：不重发 close，如实回报同一个超时
  await assert.rejects(transport.close(), (error) => error.code === 'session/close-timeout');
  assert.equal(port.closeCalls, 1, 'binding 的 fd 已置空，不能重复发 close');

  // 恢复路径：驱动终于收手 → 迟到的 close 回调 → 句柄交还 → 再关闭直接成功
  port.releaseWhenDriverLetsGo();
  await delay(10);
  assert.equal(transport.isOpen, false, '句柄交还后必须不再报告仍占用');
  await transport.close();
  assert.equal(scenario.registry.holderOf('COM30'), null);
});

test('SerialPortTransport: 空闲端口关闭不退化，仍先丢弃再关闭', async (t) => {
  const scenario = createScenario();
  const transport = createTransport({ scenario });
  await transport.open();
  const port = scenario.lastPort;

  const started = performance.now();
  await transport.close();
  const elapsed = performance.now() - started;

  assert.ok(elapsed < 100, `空闲 close 不该变慢，实测 ${elapsed.toFixed(1)} ms`);
  t.diagnostic(`空闲 close ${elapsed.toFixed(2)} ms`);
  assert.equal(port.flushCalls, 1);
  assert.deepEqual(port.events, ['flush', 'close']);
  assert.equal(transport.isOpen, false);
  assert.equal(scenario.registry.holderOf('COM30'), null);

  const second = createTransport({ scenario });
  await second.open();
  await second.close();
});

test('SerialPortTransport: 端口没有 flush 能力时退到底层 PurgeComm', async (t) => {
  const scenario = createScenario({
    floodBytesPerSecond: 4 * MB,
    handleId: 33,
    PortClass: FakeComPortWithoutFlush,
  });
  const nativeCalls = [];
  const transport = createTransport({
    scenario,
    nativePurge: ({ fd, abort }) => {
      nativeCalls.push({ fd, abort });
      scenario.lastPort.dropReceiveBacklog(); // 等价于 PurgeComm(PURGE_RXCLEAR)
      return true;
    },
  });
  await transport.open();
  await delay(40);

  const started = performance.now();
  await transport.close();
  const elapsed = performance.now() - started;

  assert.ok(elapsed <= 500, `降级路径也必须快速返回，实测 ${elapsed.toFixed(1)} ms`);
  t.diagnostic(`无 flush 时改走 PurgeComm（fd=${nativeCalls[0]?.fd}），close 到返回 ${elapsed.toFixed(1)} ms`);
  assert.equal(scenario.lastPort.flushCalls, 0);
  assert.deepEqual(nativeCalls, [{ fd: 33, abort: false }]);
  assert.equal(transport.isOpen, false);
  assert.equal(scenario.registry.holderOf('COM30'), null);
});

test('SerialPortTransport: 句柄未交还时 open() 显式失败而不是静默成功', async (t) => {
  const scenario = createScenario({ hangClose: true, handleId: 9 });
  const transport = createTransport({
    scenario,
    closeTimeoutMs: 120,
    nativePurge: () => false,
  });
  await transport.open();
  const port = scenario.lastPort;
  await assert.rejects(transport.close(), (error) => error.code === 'session/close-timeout');

  const portsBefore = scenario.ports.length;
  await assert.rejects(transport.open(), (error) => {
    assert.equal(error.code, 'session/close-timeout');
    assert.match(error.message, /暂时不能重新打开/);
    return true;
  });
  t.diagnostic('open() 在句柄未交还时抛 session/close-timeout，不再静默成功');
  assert.equal(scenario.ports.length, portsBefore, '不能新建端口（旧句柄还握着）');
  assert.equal(scenario.registry.holderOf('COM30'), port, '端口仍被这个会话占着');

  // 驱动收手后 open() 恢复正常
  port.releaseWhenDriverLetsGo();
  await delay(10);
  scenario.hangClose = false; // 这次驱动配合关闭，用来收尾
  await transport.open();
  assert.equal(transport.isOpen, true);
  await transport.close();
  assert.equal(scenario.registry.holderOf('COM30'), null);
});

test('SerialPortTransport: Purge 与 close 兜底共用一个预算，最坏耗时不翻倍', async (t) => {
  // flush 与底层 PurgeComm 都不回调 + close 永不返回：最坏情况。
  // 若丢弃阶段与 close 阶段各拿一份独立预算，最坏会变成 200 + 200 + 200 = 600 ms。
  const scenario = createScenario({ hangClose: true });
  const transport = new SerialPortTransport({
    path: 'COM30',
    baudRate: 115200,
    closeTimeoutMs: 200,
    nativePurge: () => new Promise(() => {}), // 底层也永不返回
    portFactory: (openOptions) => {
      const port = new FakeComPort(openOptions, scenario);
      port.flush = () => {}; // 既不清积压也不回调
      scenario.ports.push(port);
      scenario.lastPort = port;
      return port;
    },
  });
  await transport.open();

  const started = performance.now();
  await assert.rejects(transport.close(), (error) => error.code === 'session/close-timeout');
  const elapsed = performance.now() - started;
  t.diagnostic(`Purge 挂住 + close 永返：总耗时 ${elapsed.toFixed(0)} ms（预算 200 + 兜底 200）`);
  assert.ok(elapsed < 550, `最坏耗时应 ≈ 400 ms，不能翻倍到 600 ms，实测 ${elapsed.toFixed(0)} ms`);

  scenario.lastPort.releaseWhenDriverLetsGo();
  await delay(10);
});

test('SerialPortTransport: 丢弃能力都不可用时降级为如实报告超时', async (t) => {
  const scenario = createScenario({
    floodBytesPerSecond: 4 * MB,
    PortClass: FakeComPortWithoutFlush,
  });
  const transport = createTransport({
    scenario,
    closeTimeoutMs: 100,
    nativePurge: () => false,
  });
  await transport.open();
  await delay(30);

  const started = performance.now();
  await assert.rejects(transport.close(), (error) => error.code === 'session/close-timeout');
  t.diagnostic(`丢弃能力不可用时 ${(performance.now() - started).toFixed(0)} ms 后如实报超时（兜底 100 ms）`);
  assert.equal(transport.isOpen, true);
  assert.equal(scenario.registry.holderOf('COM30'), scenario.lastPort);

  scenario.lastPort.releaseWhenDriverLetsGo();
  await delay(10);
});

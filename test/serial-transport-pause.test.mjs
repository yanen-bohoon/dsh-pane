import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { SerialPortTransport } from '../host/serial-transport.js';

/**
 * 生产传输层的源头回压：`SerialPortTransport.pauseReading()/resumeReading()`
 * 必须真的作用在 SerialPort 这条 Duplex 上。
 *
 * 这里用**真** `SerialPortTransport` + **真** Node `Readable`，只把「串口句柄」
 * 换成一个假 port：设备写进来的字节先进 `driver` 队列，只有流没被暂停时才由
 * `pump()` 推进 Readable。这样「暂停期间读到 0 字节」是传输层模型量出来的，
 * 不是会话侧替身自己的 if。
 *
 * 不碰真实设备：`nativePurge` 也注入成桩，绝不会走到 koffi/Windows API。
 */

class FakeSerialPort extends Readable {
  constructor(options) {
    super({ highWaterMark: 64 * 1024 });
    this.settings = options;
    this.isOpen = true;
    this.pauseCalls = 0;
    this.resumeCalls = 0;
    this.driver = [];
    this.driverBytes = 0;
    this.driverCapacityBytes = 4 * 1024 * 1024;
    this.overflowBytes = 0;
    this.purgedBytes = 0;
    this.flushCalls = 0;
    this.writes = [];
  }

  _read() {}

  open(callback) {
    this.isOpen = true;
    callback?.(null);
  }

  set(options, callback) {
    callback?.(null);
  }

  write(buffer, callback) {
    this.writes.push(buffer);
    callback?.(null);
  }

  /** close 路径会调它：PurgeComm(PURGE_RXCLEAR) 的替身——丢掉驱动里还没交出的字节。 */
  flush(callback) {
    this.flushCalls += 1;
    this.purgedBytes += this.driverBytes;
    this.driver = [];
    this.driverBytes = 0;
    callback?.(null);
  }

  close(callback) {
    this.isOpen = false;
    callback?.(null);
  }

  pause() {
    this.pauseCalls += 1;
    return super.pause();
  }

  resume() {
    this.resumeCalls += 1;
    const result = super.resume();
    // 真机里「恢复」之后那次 pending read 是异步回来的，所以这里也延后一拍：
    // 紧跟着的 flush()/PurgeComm（close 路径）会先把驱动队列清掉，字节就交不出来。
    setImmediate(() => this.pump());
    return result;
  }

  /** 设备往串口写：先入驱动队列，再由 pump 决定交不交。 */
  deviceWrite(chunk) {
    const room = Math.max(0, this.driverCapacityBytes - this.driverBytes);
    const accepted = chunk.subarray(0, Math.min(room, chunk.length));
    if (accepted.length > 0) {
      this.driver.push(accepted);
      this.driverBytes += accepted.length;
    }
    this.overflowBytes += chunk.length - accepted.length;
    this.pump();
  }

  pump() {
    if (this.isPaused() || this.driverBytes === 0) return;
    const all = Buffer.concat(this.driver, this.driverBytes);
    this.driver = [];
    this.driverBytes = 0;
    this.push(all);
  }
}

function createTransport() {
  let port = null;
  const transport = new SerialPortTransport({
    path: 'COM3',
    baudRate: 115200,
    portFactory: (options) => {
      port = new FakeSerialPort(options);
      return port;
    },
    // 绝不碰真实 Windows API：flush 正常工作，nativePurge 永远不该被调到。
    nativePurge: () => {
      throw new Error('nativePurge must not run in this test');
    },
    closeTimeoutMs: 300,
  });
  return { transport, portOf: () => port };
}

const tick = () => new Promise((resolve) => { setImmediate(resolve); });

test('SerialPortTransport: pauseReading 真的停住接收，resumeReading 把停住的字节原样交回', async () => {
  const { transport, portOf } = createTransport();
  const chunks = [];
  transport.onData((chunk) => chunks.push(chunk));

  await transport.open();
  const port = portOf();
  assert.equal(port instanceof FakeSerialPort, true);

  port.deviceWrite(Buffer.from('before-pause\r\n'));
  await tick();
  assert.equal(chunks.length, 1, '未暂停时照常交付');

  assert.equal(transport.pauseReading(), true, '第一次按住要返回 true');
  assert.equal(transport.pauseReading(), false, '已经按住时再按不重复计数');
  assert.equal(port.pauseCalls, 1, 'pause() 真的调到了 SerialPort 这条 Duplex 上');

  const deliveredBefore = chunks.length;
  port.deviceWrite(Buffer.from('while-paused-1\r\n'));
  port.deviceWrite(Buffer.from('while-paused-2\r\n'));
  await tick();
  assert.equal(chunks.length, deliveredBefore, '暂停期间 onData 一次都没触发');
  assert.equal(port.driverBytes > 0, true, '字节停在驱动队列里，而不是被丢');

  const resumeCallsBefore = port.resumeCalls;
  transport.resumeReading();
  await tick();
  assert.equal(port.resumeCalls > resumeCallsBefore, true, 'resume() 真的调到了 SerialPort 上');
  assert.equal(port.driverBytes, 0, '恢复后驱动队列被读空');
  assert.equal(
    Buffer.concat(chunks.slice(deliveredBefore)).toString('utf8'),
    'while-paused-1\r\nwhile-paused-2\r\n',
    '停住的字节一个不差、顺序不变',
  );

  // 再次按住是新的暂停，不是幂等吞掉。
  assert.equal(transport.pauseReading(), true);
  assert.equal(port.pauseCalls, 2);
  transport.resumeReading();
  await tick();

  await transport.close();
});

test('SerialPortTransport: 暂停中 close 会 purge 驱动里的尾巴（会话侧据此记账）', async () => {
  const { transport, portOf } = createTransport();
  const chunks = [];
  transport.onData((chunk) => chunks.push(chunk));
  await transport.open();
  const port = portOf();

  assert.equal(transport.pauseReading(), true);
  port.deviceWrite(Buffer.from('stuck-in-driver\r\n'));
  await tick();
  const deliveredWhilePaused = chunks.length;
  assert.equal(deliveredWhilePaused, 0);
  assert.equal(port.driverBytes > 0, true);

  await transport.close();
  assert.equal(port.flushCalls >= 1, true, 'close 会走 flush/PurgeComm');
  assert.equal(port.purgedBytes > 0, true, '驱动里没交出的字节确实被 purge 掉了');
  assert.equal(chunks.length, deliveredWhilePaused, '这些字节没有进会话');
  assert.equal(transport.pauseReading(), false, '端口关了就没有可暂停的读');
});

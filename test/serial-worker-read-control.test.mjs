import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DataBatcher } from '../host/data-batcher.js';
import { applyReadControl } from '../host/serial-worker.js';

/**
 * 子进程 worker 侧的源头回压顺序：**先把已经读到的字节交出去，再 pause**。
 *
 * 父进程只把 `{type:'pauseRead'}` 投过来，边界干不干净全靠这里的顺序：
 * `DataBatcher` 里攒着的是**已经**从驱动读出来的字节，不先 flush 出去，它们就会
 * 跟着一次 pause 停在 worker 里，和「暂停之后的字节」混在一起。
 *
 * 这里用真 `DataBatcher`（真合批逻辑）+ 一个记账用的假 port，直接驱动
 * `host/serial-worker.js` 导出的 `applyReadControl()`；不 fork 子进程、不碰真实设备。
 */

test('serial worker: pauseRead 先 flush 已读字节再 pause，半行也一起交出去', () => {
  const events = [];
  const batcher = new DataBatcher({
    send: (chunk) => events.push({ type: 'send', chunk: chunk.toString('utf8') }),
  });
  const port = {
    pause: () => events.push({ type: 'pause' }),
    resume: () => events.push({ type: 'resume' }),
  };

  // 暂停那一瞬间：worker 刚读到一批字节，还在合批里没发出去（含半行）。
  batcher.push(Buffer.from('half-a'));
  batcher.push(Buffer.from('half-b\r\nnext-partial'));
  assert.deepEqual(events, [], '还没到 16 ms 合批时机，字节仍压在 worker 里');
  assert.equal(batcher.pendingBytes > 0, true);

  assert.equal(applyReadControl({ type: 'pauseRead' }, { port, dataBatcher: batcher }), true);
  assert.deepEqual(
    events.map((event) => event.type),
    ['send', 'pause'],
    '顺序必须是「先交字节、再停读」',
  );
  assert.equal(
    events[0].chunk,
    'half-ahalf-b\r\nnext-partial',
    '交出去的是暂停瞬间已经读到的全部原始字节（半行也算）',
  );
  assert.equal(batcher.pendingBytes, 0, 'flush 之后合批里不再留字节');

  // 暂停之后读到的字节不再进合批（真机上它们停在驱动里），这里只验 resume 通路。
  assert.equal(applyReadControl({ type: 'resumeRead' }, { port, dataBatcher: batcher }), true);
  assert.deepEqual(events.map((event) => event.type), ['send', 'pause', 'resume']);

  assert.equal(applyReadControl({ type: 'open' }, { port, dataBatcher: batcher }), false, '不是读取控制消息就不碰');
  assert.equal(applyReadControl(null, { port, dataBatcher: batcher }), false);
  assert.deepEqual(events.map((event) => event.type), ['send', 'pause', 'resume'], '非读取控制消息不产生副作用');
});

test('serial worker: 没有 port 或没有 batcher 时也不炸（pauseRead 早于 open 的竞态）', () => {
  assert.equal(applyReadControl({ type: 'pauseRead' }, {}), true, '仍是读取控制消息');
  assert.equal(applyReadControl({ type: 'resumeRead' }, { port: null, dataBatcher: null }), true);

  const events = [];
  const port = { pause: () => events.push('pause') };
  assert.equal(applyReadControl({ type: 'pauseRead' }, { port }), true);
  assert.deepEqual(events, ['pause'], '没有合批对象时只 pause，不报错');
});

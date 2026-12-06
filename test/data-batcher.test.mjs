import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DataBatcher } from '../host/data-batcher.js';

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('DataBatcher: coalesces many small reads into one buffer on the timer', async () => {
  const sent = [];
  const batcher = new DataBatcher({ send: (chunk) => sent.push(chunk), flushIntervalMs: 10, maxBatchBytes: 1024 });

  for (let i = 0; i < 10; i += 1) batcher.push(Buffer.from(`packet-${i};`));
  assert.equal(sent.length, 0);
  assert.ok(batcher.pendingBytes > 0);

  await delay(30);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].toString(), Array.from({ length: 10 }, (_, i) => `packet-${i};`).join(''));
  assert.equal(batcher.pendingBytes, 0);
  batcher.close();
});

test('DataBatcher: flushes immediately at maxBatchBytes and preserves byte order', () => {
  const sent = [];
  const batcher = new DataBatcher({ send: (chunk) => sent.push(chunk), flushIntervalMs: 1000, maxBatchBytes: 128 });

  batcher.push(Buffer.alloc(64, 0x41));
  assert.equal(sent.length, 0);
  batcher.push(Buffer.alloc(64, 0x42));

  assert.equal(sent.length, 1);
  assert.equal(sent[0].length, 128);
  assert.equal(sent[0].subarray(0, 64).toString(), 'A'.repeat(64));
  assert.equal(sent[0].subarray(64).toString(), 'B'.repeat(64));
  batcher.close();
});

test('DataBatcher: close flushes the tail and ignores later pushes', () => {
  const sent = [];
  const batcher = new DataBatcher({ send: (chunk) => sent.push(chunk), flushIntervalMs: 1000 });

  batcher.push(Buffer.from('tail'));
  batcher.close();
  batcher.push(Buffer.from('after-close'));

  assert.equal(sent.length, 1);
  assert.equal(sent[0].toString(), 'tail');
});

test('DataBatcher: validates its constructor options', () => {
  assert.throws(() => new DataBatcher({}), TypeError);
  assert.throws(() => new DataBatcher({ send: () => {}, flushIntervalMs: 0 }), TypeError);
  assert.throws(() => new DataBatcher({ send: () => {}, maxBatchBytes: 0 }), TypeError);
});

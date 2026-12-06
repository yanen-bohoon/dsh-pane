import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogRingBuffer } from '../host/log-ring-buffer.js';

function line(text, hostTime = 1) {
  return { text, hostTime };
}

test('LogRingBuffer: keeps the newest lines under the line cap and accumulates droppedLines', () => {
  const buffer = new LogRingBuffer({ maxLines: 3, maxBytes: 1024 });

  assert.equal(buffer.append([line('a'), line('b'), line('c'), line('d'), line('e')]), 2);
  assert.deepEqual(buffer.snapshot(), {
    lines: [line('c'), line('d'), line('e')],
    droppedLines: 2,
  });
  assert.deepEqual(buffer.getStats(), {
    lines: 3,
    bytes: 3,
    droppedLines: 2,
  });
});

test('LogRingBuffer: enforces the UTF-8 byte cap and drops oldest lines', () => {
  const buffer = new LogRingBuffer({ maxLines: 100, maxBytes: 6 });

  assert.equal(buffer.append([line('ab'), line('cd'), line('ef'), line('gh')]), 1);
  assert.deepEqual(buffer.snapshot(), {
    lines: [line('cd'), line('ef'), line('gh')],
    droppedLines: 1,
  });
  assert.equal(buffer.getStats().bytes, 6);
});

test('LogRingBuffer: empty lines count as one line but zero bytes', () => {
  const buffer = new LogRingBuffer({ maxLines: 2, maxBytes: 1024 });

  assert.equal(buffer.append([line(''), line('x'), line('')]), 1);
  const snapshot = buffer.snapshot();
  assert.deepEqual(snapshot.lines.map((entry) => entry.text), ['x', '']);
  assert.equal(buffer.getStats().lines, 2);
  assert.equal(buffer.getStats().bytes, 1);
  assert.equal(snapshot.droppedLines, 1);
});

test('LogRingBuffer: snapshot returns a copy and clear resets lines, bytes, and dropped count', () => {
  const buffer = new LogRingBuffer({ maxLines: 2, maxBytes: 1024 });
  buffer.append([line('one'), line('two'), line('three')]);

  const snapshot = buffer.snapshot();
  snapshot.lines[0].text = 'mutated';
  assert.equal(buffer.snapshot().lines[0].text, 'two');

  buffer.clear();
  assert.deepEqual(buffer.snapshot(), { lines: [], droppedLines: 0 });
  assert.deepEqual(buffer.getStats(), { lines: 0, bytes: 0, droppedLines: 0 });
});

test('LogRingBuffer: append accepts an empty batch without changing stats', () => {
  const buffer = new LogRingBuffer({ maxLines: 2, maxBytes: 1024 });
  buffer.append([line('one')]);
  assert.equal(buffer.append([]), 0);
  assert.deepEqual(buffer.getStats(), { lines: 1, bytes: 3, droppedLines: 0 });
});

test('LogRingBuffer: a single line larger than maxBytes is dropped rather than blocking', () => {
  const buffer = new LogRingBuffer({ maxLines: 10, maxBytes: 3 });
  assert.equal(buffer.append([line('abcdef')]), 1);
  assert.deepEqual(buffer.snapshot(), { lines: [], droppedLines: 1 });
  assert.deepEqual(buffer.getStats(), { lines: 0, bytes: 0, droppedLines: 1 });
});

test('LogRingBuffer: preserves the truncated marker in snapshots', () => {
  const buffer = new LogRingBuffer({ maxLines: 2, maxBytes: 1024 });
  buffer.append([{ text: 'fragment', hostTime: 1, truncated: true }]);
  assert.deepEqual(buffer.snapshot().lines, [{ text: 'fragment', hostTime: 1, truncated: true }]);
});

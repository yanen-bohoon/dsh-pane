#!/usr/bin/env node
/**
 * Simulated 1 MB/s, 10-minute logical soak for the Serial Log host buffer.
 * This is a deterministic validation helper, not a live-device test.
 */
import { LineAssembler } from '../host/line-assembler.js';
import { LogRingBuffer } from '../host/log-ring-buffer.js';

const seconds = Number(process.argv[2] ?? 600);
const bytesPerSecond = 1024 * 1024;
const chunkSize = 64 * 1024;
const chunksPerSecond = Math.ceil(bytesPerSecond / chunkSize);
const assembler = new LineAssembler();
const buffer = new LogRingBuffer({ maxLines: 100000, maxBytes: 32 * 1024 * 1024 });
const lineSuffix = ' I (12345) APP: simulated serial log line with a bounded payload';
const line = Buffer.from(`I (12345) APP: ${'x'.repeat(64)}${lineSuffix}\n`);
const chunk = Buffer.from(line.toString().repeat(Math.ceil(chunkSize / line.length)).slice(0, chunkSize));
const baseline = process.memoryUsage().heapUsed;
let maxHeap = baseline;
const started = Date.now();

for (let second = 0; second < seconds; second += 1) {
  for (let n = 0; n < chunksPerSecond; n += 1) {
    const lines = assembler.push(chunk, Date.now());
    buffer.append(lines);
  }
  const heap = process.memoryUsage().heapUsed;
  if (heap > maxHeap) maxHeap = heap;
  if (second % 60 === 0) {
    const stats = buffer.getStats();
    console.log(JSON.stringify({
      simulatedSecond: second,
      heapUsedMB: Math.round(heap / 1024 / 1024),
      retainedLines: stats.lines,
      retainedBytes: stats.bytes,
      droppedLines: stats.droppedLines,
    }));
  }
}

const stats = buffer.getStats();
console.log(JSON.stringify({
  ok: stats.lines <= 100000 && stats.bytes <= 32 * 1024 * 1024,
  simulatedSeconds: seconds,
  bytesPerSecond,
  elapsedMs: Date.now() - started,
  maxHeapUsedMB: Math.round(maxHeap / 1024 / 1024),
  retainedLines: stats.lines,
  retainedBytes: stats.bytes,
  droppedLines: stats.droppedLines,
}));

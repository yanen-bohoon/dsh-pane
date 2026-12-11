#!/usr/bin/env node
/**
 * Measures how a flooded port reaches the panel: WebSocket frame rate, wire
 * bytes, event-loop lag, and how long a disconnect takes while it floods.
 * A frame per 64-byte USB packet is what used to freeze the Host.
 *
 * Run: node scripts/bench-serial-frame-rate.mjs [seconds] [mbPerSecond]
 */
import { SerialLogService } from '../host/serial-service.js';
import { SerialSession } from '../host/serial-session.js';

const SECONDS = Number(process.argv[2] ?? 6);
const MBPS = Number(process.argv[3] ?? 2);

class FloodTransport {
  constructor() {
    this.listeners = new Set();
    this.closed = false;
    this.chunks = 0;
  }
  onData(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  onError() { return () => {}; }
  onExit() { return () => {}; }
  async open() {}
  async close() { this.closed = true; }
  async write() { return { bytesWritten: 0 }; }
  setSignals() {}
  feed(chunk) {
    this.chunks += 1;
    for (const listener of [...this.listeners]) listener(chunk);
  }
}

const transport = new FloodTransport();
const service = new SerialLogService({
  createSession: (options) => new SerialSession({ ...options, transport }),
});

const session = await service.open({
  path: 'COM18',
  baudRate: 921600,
});

const received = { frames: 0, lines: 0, bytes: 0 };
const unsubscribe = service.subscribe(session.id, (frame) => {
  received.frames += 1;
  if (frame.type === 'data') {
    received.lines += frame.lines.length;
    received.bytes += JSON.stringify(frame).length;
  }
});

let maxLagMs = 0;
let lastTick = Date.now();
const lagger = setInterval(() => {
  const now = Date.now();
  maxLagMs = Math.max(maxLagMs, now - lastTick - 10);
  lastTick = now;
}, 10);

// 64-byte USB packets, as a real CDC device reports them.
const packet = Buffer.from(`${'x'.repeat(31)}\n`.repeat(2), 'utf8');
const bytesPerSecond = MBPS * 1024 * 1024;
const packetsPerTick = Math.max(1, Math.round(bytesPerSecond / 64 / 200));
const started = Date.now();
let sent = 0;

const pump = setInterval(() => {
  for (let i = 0; i < packetsPerTick; i += 1) {
    transport.feed(packet);
    sent += packet.length;
  }
}, 5);

await new Promise((resolve) => setTimeout(resolve, SECONDS * 1000));
clearInterval(pump);
clearInterval(lagger);
unsubscribe();

// Can the panel still disconnect after a flood?
const closeStart = process.hrtime.bigint();
await service.close(session.id);
const closeMs = Number(process.hrtime.bigint() - closeStart) / 1e6;

console.log(JSON.stringify({
  seconds: SECONDS,
  targetMbPerSecond: MBPS,
  fedMbPerSecond: Number(((sent / 1024 / 1024) / ((Date.now() - started) / 1000)).toFixed(2)),
  framesEmitted: received.frames,
  framesPerSecond: Math.round(received.frames / ((Date.now() - started) / 1000)),
  linesEmitted: received.lines,
  wireBytes: received.bytes,
  wireMbPerSecond: Number((received.bytes / 1024 / 1024 / ((Date.now() - started) / 1000)).toFixed(2)),
  maxEventLoopLagMs: Math.round(maxLagMs),
  closeMs: Number(closeMs.toFixed(2)),
}));

#!/usr/bin/env node
/**
 * How long the human's "断开" click really waits while a port floods.
 *
 * `scripts/bench-serial-frame-rate.mjs` measures the Host side of a disconnect
 * after the viewer has already unsubscribed, so it cannot say what the click in
 * the panel costs. This script drives the real Client bundle (`client.js`) with
 * the flood shape from the field (900 lines/s in 33 ms batches, ~1000 chars per
 * line) and the full panel tree, then times the two halves a click pays:
 *
 *   clickDelayMs        — how long a click queued behind in-flight repaints;
 *                         a `setTimeout(0)` probe sits in the same task queue a
 *                         click handler would, so its delay is the floor.
 *   closeHandlerSyncMs  — the synchronous part of the disconnect click: rebuild
 *                         the snapshot and repaint the pane before the RPC goes.
 *
 * Run: node scripts/bench-serial-click-latency.mjs [seconds] [lines/s] [chars]
 */
import { performance } from 'node:perf_hooks';
import { boot, prepare, makeRouter, sessionList } from '../test/client-harness.mjs';

const SECONDS = Number(process.argv[2] ?? 4);
const LINES_PER_SECOND = Number(process.argv[3] ?? 900);
const CHARS_PER_LINE = Number(process.argv[4] ?? 1000);
/** The Host coalesces receive lines into one frame per 33 ms. */
const FRAME_MS = 33;
const LINES_PER_FRAME = Math.max(1, Math.round(LINES_PER_SECOND * FRAME_MS / 1000));

const router = makeRouter({
  'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
});
const booted = await prepare(boot({ router }));
const socket = booted.sockets.find(item => item.path.includes('sessionId=s1'));
if (socket === undefined) throw new Error('the panel opened no stream for s1');
booted.locales.setActive('zh');
const t = booted.locales.service.bind('serialLog');
const renderPanelTree = () => booted.main.component({ t, model: booted.model, logModel: booted.logModel });

let repaints = 0;
let renderMs = 0;
let worstRenderMs = 0;
booted.logModel.subscribe(() => {
  const started = performance.now();
  renderPanelTree();
  const ms = performance.now() - started;
  repaints += 1;
  renderMs += ms;
  worstRenderMs = Math.max(worstRenderMs, ms);
});

// A probe every 200 ms: its delay is what a click would have to wait for the
// task queue, and the same queue holds every repaint the flood triggers.
const clickDelays = [];
const clickProbe = setInterval(() => {
  const asked = performance.now();
  setTimeout(() => { clickDelays.push(performance.now() - asked); }, 0);
}, 200);

const line = index => ({ text: `T: ${'A'.repeat(Math.max(0, CHARS_PER_LINE - 3))}${index}`, hostTime: Date.now() });
let sent = 0;
const startedAt = performance.now();
const pump = setInterval(() => {
  const batch = [];
  for (let index = 0; index < LINES_PER_FRAME; index += 1) {
    batch.push(line(sent));
    sent += 1;
  }
  socket.message({ type: 'data', lines: batch });
}, FRAME_MS);

await new Promise((resolve) => { setTimeout(resolve, SECONDS * 1000); });
clearInterval(pump);
clearInterval(clickProbe);
const elapsedMs = performance.now() - startedAt;

// The click itself: snapshot rebuild plus the immediate repaint happen before
// the first await inside closeSession, so this is what the human waits through.
const closeStart = performance.now();
const closing = booted.logModel.closeSession('s1');
const closeSyncMs = performance.now() - closeStart;
await closing;
const closeTotalMs = performance.now() - closeStart;
const closeRpcCalls = booted.calls.filter(call => call.endpoint === 'serialLog/session/close').length;

const sorted = [...clickDelays].sort((a, b) => a - b);
const percentile = p => (sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]);
const round = value => Number(value.toFixed(2));

console.log(JSON.stringify({
  seconds: round(elapsedMs / 1000),
  linesSent: sent,
  charsPerLine: CHARS_PER_LINE,
  repaints,
  repaintsPerSecond: round(repaints / (elapsedMs / 1000)),
  renderAvgMs: round(renderMs / Math.max(1, repaints)),
  renderWorstMs: round(worstRenderMs),
  renderDutyPercent: round((renderMs / elapsedMs) * 100),
  clickProbes: clickDelays.length,
  clickDelayMs: {
    avg: round(clickDelays.reduce((total, value) => total + value, 0) / Math.max(1, clickDelays.length)),
    p95: round(percentile(95)),
    worst: round(Math.max(0, ...clickDelays)),
  },
  closeHandlerSyncMs: round(closeSyncMs),
  closeTotalMs: round(closeTotalMs),
  closeRpcCalls,
}, null, 2));

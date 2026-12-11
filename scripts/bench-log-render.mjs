#!/usr/bin/env node
/**
 * Measures the Client's per-frame render budget while a port is flooding.
 *
 * The receive path is not the question (the Host card measured 0.06–0.64 ms of
 * receive work). The question is how much of the DSH renderer's main thread one
 * repaint of a flooded pane costs, because the Client half runs *inside* that
 * renderer and shares its thread with the chat UI.
 *
 * This drives the real Client bundle (`client.js`, loaded through the same
 * loader path the DSH host uses) with synthetic data frames shaped like the
 * field evidence: `T: AAAA…` lines, ~1000 chars each, 900 lines/s arriving in
 * 33 ms batches. It times:
 *
 *   modelMs  — handling the data frame: adopt lines, rebuild the snapshot.
 *   renderMs — the repaint the model's notify triggers (full panel tree).
 *   frame    — model + render, i.e. what one frame of this pane steals.
 *
 * Flood mode (default):  node scripts/bench-log-render.mjs [seconds] [lines/s] [chars/line]
 *   node scripts/bench-log-render.mjs 5 900 1000
 *
 * Fixed mode (a normal-rate comparison point: same buffer, both builds):
 *   node scripts/bench-log-render.mjs 0 0 80 150     # 150 lines of 80 chars
 */
import { performance } from 'node:perf_hooks';
import { boot, prepare, makeRouter, sessionList, byClass } from '../test/client-harness.mjs';

const SECONDS = Number(process.argv[2] ?? 5);
const LINES_PER_SECOND = Number(process.argv[3] ?? 900);
const CHARS_PER_LINE = Number(process.argv[4] ?? 1000);
const FIXED_LINES = Number(process.argv[5] ?? 150);
/** `render-all` as the last argument times the expanded view (no window). */
const RENDER_ALL = process.argv.slice(2).includes('render-all');

/** Host coalesces receive lines into one frame per 33 ms (serial-session). */
const FRAME_MS = 33;
/** One frame's budget on a 60 Hz renderer, shared with the chat UI. */
const FRAME_BUDGET_MS = 16;
const FIXED_MODE = !(LINES_PER_SECOND > 0);
const FIXED_RENDERS = 20;

const router = makeRouter({
  'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
});
const booted = await prepare(boot({ router }));
const socket = booted.sockets.find(item => item.path.includes('sessionId=s1'));
if (socket === undefined) throw new Error('the panel opened no stream for s1');
booted.locales.setActive('zh');
const t = booted.locales.service.bind('serialLog');
const renderPanelTree = () => booted.main.component({ t, model: booted.model, logModel: booted.logModel });

const lineText = index => `T: ${'A'.repeat(Math.max(0, CHARS_PER_LINE - 3))}${index}`;
const lineAt = index => ({ text: lineText(index), hostTime: Date.now() });
const LINES_PER_FRAME = Math.max(1, Math.round(LINES_PER_SECOND * FRAME_MS / 1000));

const renderTimes = [];
let renderThisFrame = 0;
let renderBetweenFrames = 0;
let inFrame = false;
let lastTree = null;
booted.logModel.subscribe(() => {
  const started = performance.now();
  lastTree = renderPanelTree();
  const ms = performance.now() - started;
  renderTimes.push(ms);
  if (inFrame) renderThisFrame += ms;
  else renderBetweenFrames += ms;
});

const frameTotals = [];
const frameParts = [];
const modelTimes = [];
let linesSent = 0;
let charsSent = 0;
const startRenders = renderTimes.length;
const startedAt = performance.now();

if (FIXED_MODE) {
  const batch = Array.from({ length: FIXED_LINES }, (_, index) => lineAt(index));
  const adoptStart = performance.now();
  socket.message({ type: 'data', lines: batch });
  modelTimes.push(performance.now() - adoptStart);
  linesSent = FIXED_LINES;
  charsSent = FIXED_LINES * CHARS_PER_LINE;
  // The expanded view is what the reader gets after clicking "expand": every
  // buffered line, no window. Timed here because it is the one view whose cost
  // grows with the buffer instead of staying at the window.
  if (RENDER_ALL) booted.logModel.setRenderAllLines(true, 's1');
  renderPanelTree(); // warm-up paint, not measured
  for (let index = 0; index < FIXED_RENDERS; index += 1) {
    renderTimes.push(0);
    const renderStart = performance.now();
    lastTree = renderPanelTree();
    renderTimes[renderTimes.length - 1] = performance.now() - renderStart;
  }
} else {
  const linesPerFrame = Math.max(1, Math.round(LINES_PER_SECOND * FRAME_MS / 1000));
  // Expanded view during the flood: what the reader gets after clicking
  // "expand" while the port is still pouring. It grows with the buffer.
  if (RENDER_ALL) booted.logModel.setRenderAllLines(true, 's1');
  await new Promise((resolve) => {
    const pump = setInterval(() => {
      // Feed by wall clock, not by tick count: Node's timers drift, and a slow
      // repaint must not silently lower the feed rate the run claims to test.
      const elapsed = performance.now() - startedAt;
      const due = Math.round(LINES_PER_SECOND * elapsed / 1000);
      const count = Math.max(0, due - linesSent);
      if (count === 0) return;
      const batch = [];
      for (let index = 0; index < count; index += 1) {
        batch.push(lineAt(linesSent));
        linesSent += 1;
        charsSent += CHARS_PER_LINE;
      }
      inFrame = true;
      const frameStart = performance.now();
      socket.message({ type: 'data', lines: batch });
      const handlingMs = performance.now() - frameStart;
      inFrame = false;
      // The model notifies inside the frame when its throttle allows, otherwise
      // its deferred notify fires between frames; both are this frame's cost.
      frameTotals.push(handlingMs + renderBetweenFrames);
      frameParts.push({ handlingMs, renderBetweenFrames });
      modelTimes.push(Math.max(0, handlingMs - renderThisFrame));
      renderThisFrame = 0;
      renderBetweenFrames = 0;
      if (elapsed >= SECONDS * 1000) {
        clearInterval(pump);
        resolve();
      }
    }, FRAME_MS);
  });
}

const totalMs = performance.now() - startedAt;
const elapsedSeconds = Math.max(0.001, totalMs / 1000);
const renders = renderTimes.slice(startRenders);
const snapshot = booted.logModel.getSnapshot();
const session = snapshot.sessions.find(item => item.id === 's1');

const sorted = values => [...values].sort((a, b) => a - b);
const percentile = (values, p) => {
  const list = sorted(values);
  if (list.length === 0) return 0;
  const index = Math.min(list.length - 1, Math.max(0, Math.ceil((p / 100) * list.length) - 1));
  return list[index];
};
const round = value => Number(value.toFixed(3));
const sum = values => values.reduce((total, value) => total + value, 0);

const worstFrame = Math.max(0, ...frameTotals);
const worstRender = Math.max(0, ...renders);

console.log(JSON.stringify({
  mode: FIXED_MODE ? 'fixed' : 'flood',
  renderAll: RENDER_ALL,
  seconds: round(elapsedSeconds),
  linesPerSecond: FIXED_MODE ? 0 : LINES_PER_SECOND,
  charsPerLine: CHARS_PER_LINE,
  frames: frameTotals.length,
  linesPerFrame: FIXED_MODE ? FIXED_LINES : LINES_PER_FRAME,
  linesSent,
  charsSent,
  renderedRows: lastTree === null ? 0 : byClass(lastTree, 'dsl-log-row').length,
  renderMs: {
    count: renders.length,
    perSecond: round(renders.length / elapsedSeconds),
    avg: round(sum(renders) / Math.max(1, renders.length)),
    p95: round(percentile(renders, 95)),
    worst: round(worstRender),
    worstBudgetPercent: round((worstRender / FRAME_BUDGET_MS) * 100),
  },
  modelMs: {
    avg: round(sum(modelTimes) / Math.max(1, modelTimes.length)),
    worst: round(Math.max(0, ...modelTimes)),
  },
  // Frame figures only mean something in flood mode: fixed mode has no frames.
  worstFrameMs: FIXED_MODE ? null : round(worstFrame),
  worstFrameParts: frameParts.length === 0 ? null : (() => {
    const worstIndex = frameTotals.indexOf(worstFrame);
    return {
      handlingMs: round(frameParts[worstIndex].handlingMs),
      betweenFrameRenderMs: round(frameParts[worstIndex].renderBetweenFrames),
      top5: sorted(frameTotals).slice(-5).map(round),
    };
  })(),
  worstFrameBudgetPercent: FIXED_MODE ? null : round((worstFrame / FRAME_BUDGET_MS) * 100),
  mainThreadDutyPercent: FIXED_MODE ? null : round(((sum(renders) + sum(modelTimes)) / totalMs) * 100),
  retained: {
    linesInModel: session === undefined ? 0 : session.lineCount,
    charsInModel: session === undefined ? 0 : session.lines.reduce((total, line) => total + line.text.length, 0),
  },
}, null, 2));

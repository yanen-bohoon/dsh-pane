import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  actionButton, boot, byClass, emitData, flattenText, makeRouter, prepare, renderPanel, sessionList, textOf,
} from './client-harness.mjs';
import { parseAnsiSegments } from '../client-src/lib/model-helpers.js';

/**
 * The render budget of a flooded log pane and the two promises it may not break.
 *
 * The field symptom was the whole DSH renderer freezing while COM18 poured in
 * ~900 lines/s of 1000+ char lines, because this pane painted its entire 2000
 * line buffer on every repaint. The painted window bounds that. Two rules keep
 * the bound from costing the reader anything:
 *
 *   - the DOM carries the whole line, so a drag selection or Ctrl+A copies the
 *     full text (a data cut here would silently truncate the clipboard);
 *   - the window follows the newest line only while the reader is at the bottom,
 *     and anchors where they are once they scroll up.
 */

/** One frame's share of a 60 Hz renderer, shared with the chat UI. */
const FRAME_BUDGET_MS = 8;
const WINDOW_ROWS = 200;
const CLIP_CHARS = 320;

const lineOf = (index, chars = 1000) => `T: #${index} ${'A'.repeat(Math.max(0, chars - 8 - String(index).length))}`;

async function floodedSession(lines) {
  const router = makeRouter({
    'serialLog/session/list': { ok: true, value: { sessions: sessionList(['s1']) } },
  });
  const booted = await prepare(boot({ router }));
  const socket = booted.sockets.find(item => item.path.includes('sessionId=s1'));
  assert.ok(socket, 'the panel opened a stream for s1');
  // A snapshot frame carries the buffer the Host already assembled; it is the
  // same path a reconnect replays, and it keeps the model under its 2000-line
  // cap so "what the buffer holds" and "what was fed" are the same number.
  socket.message({
    type: 'snapshot',
    session: { id: 's1', path: 'COM18', baudRate: 921600 },
    lines: lines.map((text, index) => ({ text, hostTime: index })),
    droppedLines: 0,
  });
  return booted;
}

function paneOf(tree) {
  return byClass(tree, 'dsl-pane').find(node => node.props['data-dsl-pane'] === 's1');
}

function paintedRows(pane) {
  return byClass(pane, 'dsl-log-row').filter(node => node.props['data-dsl-line'] !== undefined);
}

function foldRow(pane) {
  return byClass(pane, 'dsl-log-row').find(node => node.props['data-dsl-folded-lines'] !== undefined);
}

function belowRow(pane) {
  return byClass(pane, 'dsl-log-row').find(node => node.props['data-dsl-follow-lines'] !== undefined);
}

/** The pane's scroll element, as the browser hands it to `onScroll`. */
function logElement(tree) {
  return byClass(paneOf(tree), 'dsl-log')[0];
}

function scrollTo(booted, { top, height = 6000, client = 400 }) {
  const element = logElement(renderPanel(booted).tree);
  assert.ok(element, 'the log viewport is mounted');
  const target = {
    scrollHeight: height,
    scrollTop: top,
    clientHeight: client,
    dataset: {},
  };
  element.props.onScroll({ currentTarget: target });
  return target;
}

test('a flooded buffer paints a bounded window and the folded row says what it hides', async () => {
  const fed = Array.from({ length: 900 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);

  const { tree } = renderPanel(booted);
  const pane = paneOf(tree);
  const rows = paintedRows(pane);
  const fold = foldRow(pane);

  assert.ok(fold, 'the viewport must report the lines it does not paint');
  assert.equal(rows.length, WINDOW_ROWS, `painted ${rows.length} rows`);
  assert.equal(fold.props['data-dsl-folded-lines'], 700);
  assert.match(flattenText(fold), /700/, 'the folded row counts the hidden lines');
  assert.match(flattenText(fold), /展开/, 'the folded row offers the way in');
  // The newest lines are the ones on screen: the first painted row is line 700.
  assert.match(textOf(rows[0]), /#700 /, 'the window is the tail of the buffer');
  assert.match(textOf(rows.at(-1)), /#899 /, 'the newest line is painted');
  assert.equal(belowRow(pane), undefined, 'following the tail leaves nothing below');

  // Expanding is a paint decision: same model, every row rendered.
  fold.props.onClick();
  const expanded = paintedRows(paneOf(renderPanel(booted).tree));
  assert.equal(expanded.length, 900, 'expanding paints every buffered line');
  assert.equal(foldRow(paneOf(renderPanel(booted).tree)), undefined, 'nothing is folded when expanded');
  const collapse = byClass(paneOf(renderPanel(booted).tree), 'dsl-log-row')
    .find(node => node.props['data-dsl-action'] === 'fold-lines');
  assert.ok(collapse, 'the expanded view offers the way back to the bounded window');
  collapse.props.onClick();
  assert.equal(paintedRows(paneOf(renderPanel(booted).tree)).length, WINDOW_ROWS);
});

test('folding hides rows from the paint, never from the model, the copy or the save', async () => {
  const fed = Array.from({ length: 900 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);

  const snapshot = booted.logModel.getSnapshot();
  const session = snapshot.sessions.find(item => item.id === 's1');
  assert.equal(session.lineCount, 900, 'the buffer keeps every line');
  assert.equal(session.visibleLines.length, 900, 'folding is not a filter');

  const exported = booted.logModel.exportText('s1').split('\n');
  assert.equal(exported.length, 900, 'the saved log is complete');
  assert.equal(exported[0], fed[0], 'the oldest line survives the fold');
  assert.equal(exported.at(-1), fed.at(-1), 'the newest line survives the fold');

  // Painting never grew the model, so the next paint is bounded too.
  assert.equal(paintedRows(paneOf(renderPanel(booted).tree)).length, WINDOW_ROWS, 'still bounded on the next paint');
  assert.equal(booted.logModel.exportVisibleText('s1'), fed.join('\n'), 'exporting what is visible is complete too');
});

test('a long line is painted whole so a selection copies it whole', async () => {
  const long = `T: ${'A'.repeat(4970)}-tail-marker`;
  const booted = await floodedSession([long]);

  const { tree } = renderPanel(booted);
  const pane = paneOf(tree);
  const row = paintedRows(pane)[0];
  assert.ok(row, 'the line is painted');

  // The painted node text is what a drag selection (or Ctrl+A) hands to the
  // clipboard. It must be the whole line, not a painted prefix: the clip is CSS
  // (`dsl-log-clip`), not a data cut.
  const paintedText = textOf(row);
  assert.equal(paintedText.length, long.length, `painted ${paintedText.length} chars vs original ${long.length}`);
  assert.equal(paintedText, long, 'the painted text is the original line, tail marker included');
  const msg = byClass(row, 'dsl-log-msg')[0];
  assert.ok(msg, 'the message cell is there');
  assert.equal(msg.props.className, 'dsl-log-msg dsl-log-clip', 'the cell is clipped by CSS, not by data');
  // Exactly one text node: no ellipsis marker appended to the copied text.
  assert.deepEqual(msg.props.children, [long], 'the cell holds the whole line as one text node');
  assert.ok(long.length > CLIP_CHARS, 'the line is long enough to need the clip');

  // Copy and save read the model, not the painted text.
  const session = booted.logModel.getSnapshot().sessions.find(item => item.id === 's1');
  assert.equal(booted.logModel.copyText('s1'), long, 'copy keeps every character');
  assert.equal(booted.logModel.selectedText('s1'), '', 'nothing is selected yet');
  booted.logModel.toggleLine(session.lines[0], 's1');
  assert.equal(booted.logModel.selectedText('s1'), long, 'a selected line copies in full');

  // The toolbar copy action is the same path the human clicks.
  actionButton(tree, 'copy-log', 's1').props.onClick();
  assert.ok(booted.clipboard.at(-1).endsWith(long), 'the clipboard carries the full line');
  assert.equal(booted.logModel.exportText('s1'), long, 'saving keeps every character');

  // Hex view reads raw bytes, so it must not be clipped to one visual row.
  booted.logModel.toggleHexView('s1');
  const hexPane = paneOf(renderPanel(booted).tree);
  const hexMsg = byClass(paintedRows(hexPane)[0], 'dsl-log-msg')[0];
  assert.equal(hexMsg.props.className, 'dsl-log-msg', 'hex view is not clipped');
});

test('scrolling up anchors the window; arriving lines only land below it', async () => {
  const fed = Array.from({ length: 900 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);

  const target = scrollTo(booted, { top: 3000 });
  assert.equal(target.dataset.dslFollow, 'false', 'the scroll handler reports "not following"');
  const anchored = booted.logModel.getSnapshot().sessions.find(item => item.id === 's1');
  assert.equal(anchored.logFollow, false, 'the model stopped following the tail');
  assert.equal(
    anchored.logAnchorId,
    paintedRows(paneOf(renderPanel(booted).tree))[0].props['data-dsl-line'],
    'the window is anchored on the row that was at the top',
  );

  // Two new lines while the reader is looking at line 700.
  emitData(booted, 's1', [
    { text: lineOf(900), hostTime: 900 },
    { text: lineOf(901), hostTime: 901 },
  ]);
  let pane = paneOf(renderPanel(booted).tree);
  assert.match(textOf(paintedRows(pane)[0]), /#700 /, 'the view did not move');
  assert.equal(paintedRows(pane).length, WINDOW_ROWS, 'the window stays one screenful');
  assert.equal(foldRow(pane).props['data-dsl-folded-lines'], 700, 'what is folded above is unchanged');
  assert.equal(belowRow(pane).props['data-dsl-follow-lines'], 2, 'the two new lines are reported below');
  assert.match(flattenText(belowRow(pane)), /2/, 'the below row says how many');
  assert.match(flattenText(belowRow(pane)), /跳到底部/, 'the below row offers the way down');

  // A hundred more arrive: still no movement, only the count below grows.
  const more = Array.from({ length: 100 }, (_, index) => ({ text: lineOf(902 + index), hostTime: 902 + index }));
  emitData(booted, 's1', more);
  pane = paneOf(renderPanel(booted).tree);
  assert.match(textOf(paintedRows(pane)[0]), /#700 /, 'still anchored after a burst');
  assert.equal(belowRow(pane).props['data-dsl-follow-lines'], 102, 'the below count keeps up');

  // "Jump to bottom" returns to following the tail.
  belowRow(pane).props.onClick();
  pane = paneOf(renderPanel(booted).tree);
  assert.match(textOf(paintedRows(pane)[0]), /#802 /, 'the window moved to the newest screenful');
  assert.equal(belowRow(pane), undefined, 'nothing is below once following');
  const following = booted.logModel.getSnapshot().sessions.find(item => item.id === 's1');
  assert.equal(following.logFollow, true, 'the model follows again');
  assert.equal(following.logAnchorId, null, 'the anchor is dropped');

  // Scrolling back to the bottom by hand also resumes following.
  scrollTo(booted, { top: 3000 });
  assert.equal(booted.logModel.getSnapshot().sessions.find(item => item.id === 's1').logFollow, false);
  scrollTo(booted, { top: 5600, height: 6000, client: 400 });
  assert.equal(booted.logModel.getSnapshot().sessions.find(item => item.id === 's1').logFollow, true);
});

test('clear() restarts the pane: no leftover expansion or stale anchor', async () => {
  const fed = Array.from({ length: 900 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);
  foldRow(paneOf(renderPanel(booted).tree)).props.onClick();
  assert.equal(paintedRows(paneOf(renderPanel(booted).tree)).length, 900, 'expanded');

  booted.logModel.clear('s1');
  const cleared = booted.logModel.getSnapshot().sessions.find(item => item.id === 's1');
  assert.equal(cleared.lineCount, 0, 'cleared');
  assert.equal(cleared.renderAllLines, false, 'a cleared pane is not expanded');
  assert.equal(cleared.logFollow, true, 'a cleared pane follows the tail');

  emitData(booted, 's1', Array.from({ length: 300 }, (_, index) => ({ text: lineOf(index), hostTime: index })));
  assert.equal(paintedRows(paneOf(renderPanel(booted).tree)).length, WINDOW_ROWS, 'the fresh pane is bounded again');
});

test('the plain-line fast path parses exactly like the ANSI/control path', () => {
  // Painting a flooded pane parses one string per row, so the parser skips its
  // char loop for plain text. These are the cases where that shortcut must not
  // change what the pane shows.
  assert.deepEqual(parseAnsiSegments('T: AAAA plain'), [{ text: 'T: AAAA plain', color: null }]);
  assert.deepEqual(parseAnsiSegments('tab\tand\nnewline'), [{ text: 'tab\tand\nnewline', color: null }]);
  assert.deepEqual(parseAnsiSegments('\x1b[31mred\x1b[0m'), [{ text: 'red', color: 31 }]);
  assert.deepEqual(parseAnsiSegments('ab\x08c'), [{ text: 'ac', color: null }]);
  assert.deepEqual(parseAnsiSegments(''), []);
});

test('a flood of long lines repaints inside one frame budget', async () => {
  // The buffer is seeded to the state a 5 s flood leaves behind (900 lines of
  // 1000 chars); what is measured is one repaint of that pane, which is the
  // number the field freeze came from. `scripts/bench-log-render.mjs` measures
  // the same work with lines arriving at 900/s.
  const fed = Array.from({ length: 900 }, (_, index) => lineOf(index));
  const booted = await floodedSession(fed);
  const paint = () => {
    const started = performance.now();
    const { tree } = renderPanel(booted);
    return { tree, ms: performance.now() - started };
  };

  // Warm the row path on real data before timing, so JIT is not the number.
  paint();
  paint();
  const paints = [];
  for (let index = 0; index < 20; index += 1) paints.push(paint());
  const windowTimes = paints.map(item => item.ms).sort((left, right) => left - right);

  // The same pane expanded paints every buffered line. Comparing the two in one
  // run is what proves the window is what bounds the cost (and that the cheap
  // number is not "nothing was painted"); the ratio is machine-independent.
  booted.logModel.setRenderAllLines(true, 's1');
  const expanded = [];
  for (let index = 0; index < 5; index += 1) expanded.push(paint());
  const expandedTimes = expanded.map(item => item.ms).sort((left, right) => left - right);
  booted.logModel.setRenderAllLines(false, 's1');

  const median = values => values[Math.floor(values.length / 2)];
  const average = windowTimes.reduce((total, value) => total + value, 0) / windowTimes.length;
  const p90 = windowTimes[Math.ceil(0.9 * windowTimes.length) - 1];
  assert.ok(
    average <= FRAME_BUDGET_MS,
    `average repaint ${average.toFixed(2)}ms over ${windowTimes.length} paints exceeds one ${FRAME_BUDGET_MS}ms frame`,
  );
  assert.ok(
    p90 <= FRAME_BUDGET_MS * 2,
    `p90 repaint ${p90.toFixed(2)}ms (average ${average.toFixed(2)}ms) is more than two frames`,
  );
  assert.ok(
    median(expandedTimes) >= median(windowTimes) * 2,
    `expanded ${median(expandedTimes).toFixed(2)}ms vs window ${median(windowTimes).toFixed(2)}ms: the window is not what bounds the paint`,
  );
  assert.equal(paintedRows(paneOf(paints.at(-1).tree)).length, WINDOW_ROWS, 'the window stays bounded under the flood');
  assert.equal(
    paintedRows(paneOf(expanded.at(-1).tree)).length,
    900,
    'the expanded paint really paints every line',
  );
  assert.equal(
    booted.logModel.getSnapshot().sessions.find(item => item.id === 's1').lineCount,
    900,
    'the flood is retained in full',
  );
});

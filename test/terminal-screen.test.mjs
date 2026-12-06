import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TerminalScreen } from '../host/terminal-screen.js';

test('TerminalScreen: mirrors prompt text, dimensions and cursor using real @xterm/headless', async () => {
  const screen = new TerminalScreen({ cols: 40, rows: 8 });
  screen.write('dev@host:~$ init');
  const snapshot = await screen.snapshot();

  assert.equal(snapshot.cols, 40);
  assert.equal(snapshot.rows, 8);
  assert.equal(snapshot.altScreen, false);
  assert.equal(snapshot.title, '');
  assert.deepEqual(snapshot.cursor, { x: 16, y: 0 });
  assert.deepEqual(snapshot.lines, ['dev@host:~$ init']);
  assert.equal(snapshot.lineCount, 1);
  assert.equal(snapshot.totalLines, 1);
  assert.equal(snapshot.truncated, false);
  screen.dispose();
});

test('TerminalScreen: consumes ANSI colors and OSC titles instead of leaking control sequences', async () => {
  const screen = new TerminalScreen({ cols: 60, rows: 6 });
  screen.write('\x1b[31mred\x1b[0m \x1b[1mbold\x1b[0m\r\n');
  screen.write('\x1b]0;Build Box\x07ready');
  const snapshot = await screen.snapshot();

  assert.deepEqual(snapshot.lines, ['red bold', 'ready']);
  assert.equal(snapshot.title, 'Build Box');
  assert.doesNotMatch(JSON.stringify(snapshot), /\u001b/, 'the AI snapshot must not contain ESC bytes');
  screen.dispose();
});

test('TerminalScreen: cursor movement and clear-screen update the visible grid', async () => {
  const screen = new TerminalScreen({ cols: 20, rows: 5 });
  screen.write('abcdef\r\nxyz');
  screen.write('\x1b[2;2H');
  let snapshot = await screen.snapshot();
  assert.deepEqual(snapshot.cursor, { x: 1, y: 1 });
  assert.deepEqual(snapshot.lines, ['abcdef', 'xyz']);

  screen.write('\x1b[2J\x1b[H');
  snapshot = await screen.snapshot();
  assert.deepEqual(snapshot.lines, []);
  assert.deepEqual(snapshot.cursor, { x: 0, y: 0 });
  screen.dispose();
});

test('TerminalScreen: alternate screen reports altScreen and restores the normal buffer', async () => {
  const screen = new TerminalScreen({ cols: 40, rows: 6 });
  screen.write('normal prompt');
  screen.write('\x1b[?1049h\x1b[2J\x1b[Htop - 12:00');
  let snapshot = await screen.snapshot();
  assert.equal(snapshot.altScreen, true);
  assert.deepEqual(snapshot.lines, ['top - 12:00']);

  screen.write('\x1b[?1049l');
  snapshot = await screen.snapshot();
  assert.equal(snapshot.altScreen, false);
  assert.deepEqual(snapshot.lines, ['normal prompt']);
  screen.dispose();
});

test('TerminalScreen: snapshot row and character limits keep the newest visible content', async () => {
  const screen = new TerminalScreen({ cols: 120, rows: 10, maxSnapshotRows: 20, maxSnapshotChars: 5000 });
  screen.write(Array.from({ length: 30 }, (_, index) => `line-${index}`).join('\r\n'));
  let snapshot = await screen.snapshot({ maxRows: 3 });
  assert.deepEqual(snapshot.lines, ['line-27', 'line-28', 'line-29']);
  assert.equal(snapshot.totalLines, 10);
  assert.equal(snapshot.truncatedRows, 7);
  assert.equal(snapshot.truncated, true);

  screen.write(`\r\n${'X'.repeat(100)}`);
  snapshot = await screen.snapshot({ maxRows: 10, maxChars: 20 });
  assert.equal(snapshot.lines.length, 1);
  assert.equal(snapshot.lines[0].length, 20);
  assert.equal(snapshot.lines[0], 'X'.repeat(20));
  assert.equal(snapshot.truncatedChars, true);
  assert.equal(snapshot.truncated, true);
  assert.ok(snapshot.lines.join('\n').length <= 20);

  screen.write(`\x1b]0;${'T'.repeat(2000)}\x07`);
  snapshot = await screen.snapshot();
  assert.equal(snapshot.title.length, 512, 'OSC titles are bounded too');
  screen.dispose();
});

test('TerminalScreen: resize changes the grid and queued writes are drained before snapshot', async () => {
  const screen = new TerminalScreen({ cols: 20, rows: 4 });
  screen.write('one');
  screen.write(' two');
  screen.write(' three');
  const snapshot = await screen.snapshot();
  assert.deepEqual(snapshot.lines, ['one two three']);
  assert.deepEqual(snapshot.cursor, { x: 13, y: 0 });

  screen.resize(80, 12);
  const resized = await screen.snapshot();
  assert.equal(resized.cols, 80);
  assert.equal(resized.rows, 12);
  screen.dispose();
});

test('TerminalScreen: snapshot after dispose fails with a stable screen error', async () => {
  const screen = new TerminalScreen({ cols: 20, rows: 4 });
  screen.dispose();
  await assert.rejects(screen.snapshot(), (error) => error.code === 'terminal/screen-disposed');
  assert.throws(() => screen.write('x'), (error) => error.code === 'terminal/screen-disposed');
});

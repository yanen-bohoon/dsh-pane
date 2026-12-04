import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LineAssembler } from '../host/line-assembler.js';

function run(chunks, times) {
  const assembler = new LineAssembler();
  const lines = [];
  chunks.forEach((chunk, index) => {
    lines.push(...assembler.push(chunk, times?.[index] ?? 1000 + index));
  });
  lines.push(...assembler.flush(9000));
  return lines;
}

const CASES = [
  { name: 'CRLF and LF', chunks: ['hello\r\nworld\n'], expected: ['hello', 'world'] },
  { name: 'CRLF split across chunks', chunks: ['line1\r', '\nline2\r\n'], expected: ['line1', 'line2'] },
  { name: 'lone CR split across chunks', chunks: ['line1\r', 'line2\n'], expected: ['line1', 'line2'] },
  { name: 'LF split across chunks', chunks: ['line1\n', 'line2\n'], expected: ['line1', 'line2'] },
  { name: 'mixed CRLF, CR, LF, and final partial line', chunks: ['a\r\nb\rc\nd'], expected: ['a', 'b', 'c', 'd'] },
  { name: 'blank LF-terminated lines', chunks: ['\n\na\n'], expected: ['', '', 'a'] },
  { name: 'blank CRLF-terminated line', chunks: ['\r\n'], expected: [''] },
  { name: 'lone CR line at end of chunk', chunks: ['a\r', 'b'], expected: ['a', 'b'] },
  { name: 'ANSI escapes are preserved', chunks: ['\u001b[31mred\u001b[0m\n'], expected: ['\u001b[31mred\u001b[0m'] },
];

for (const testCase of CASES) {
  test(`LineAssembler: ${testCase.name}`, () => {
    assert.deepEqual(run(testCase.chunks).map((line) => line.text), testCase.expected);
  });
}

test('LineAssembler: split UTF-8 multi-byte characters are decoded correctly', () => {
  const bytes = Buffer.from('你好\n世界', 'utf8');
  const chunks = [
    bytes.subarray(0, 2),
    bytes.subarray(2, 6),
    bytes.subarray(6),
  ];

  assert.deepEqual(run(chunks).map((line) => line.text), ['你好', '世界']);
});

test('LineAssembler: hostTime follows the chunk that completes each line', () => {
  const assembler = new LineAssembler();

  assert.deepEqual(assembler.push('first\nsecond', 111), [
    { text: 'first', hostTime: 111 },
  ]);
  assert.deepEqual(assembler.flush(222), [
    { text: 'second', hostTime: 222 },
  ]);
});

test('LineAssembler: flush without a partial line returns an empty list', () => {
  const assembler = new LineAssembler();
  assert.deepEqual(assembler.push('complete\n', 1), [{ text: 'complete', hostTime: 1 }]);
  assert.deepEqual(assembler.flush(2), []);
});

test('LineAssembler: CR at a chunk boundary does not create a phantom line before the next LF', () => {
  const assembler = new LineAssembler();
  assert.deepEqual(assembler.push('abc\r', 10), [{ text: 'abc', hostTime: 10 }]);
  assert.deepEqual(assembler.push('\ndef\n', 20), [{ text: 'def', hostTime: 20 }]);
  assert.deepEqual(assembler.flush(30), []);
});

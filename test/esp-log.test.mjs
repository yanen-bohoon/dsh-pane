import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLevel, parseEspLog, parseEspLogLine } from '../host/esp-log.js';

test('esp-log: parses standard ESP-IDF level, device time, TAG, and message', () => {
  assert.deepEqual(parseEspLogLine('I (12345) WIFI: connected'), {
    level: 'I',
    deviceTime: 12345,
    tag: 'WIFI',
    message: 'connected',
    parsed: true,
  });

  assert.deepEqual(parseEspLogLine('E (7) HTTP: request failed: timeout'), {
    level: 'E',
    deviceTime: 7,
    tag: 'HTTP',
    message: 'request failed: timeout',
    parsed: true,
  });
});

test('esp-log: preserves unrecognized, bootloader, and panic lines as unparsed text', () => {
  for (const text of ['plain boot log', 'boot: starting', 'panic: guru meditation', '']) {
    const parsed = parseEspLogLine(text);
    assert.equal(parsed.level, null);
    assert.equal(parsed.tag, null);
    assert.equal(parsed.message, text);
    assert.equal(parsed.parsed, false);
  }
});

test('esp-log: treats empty TAG and boot/panic TAG names as unparsed', () => {
  for (const text of ['I (1) : empty tag', 'I (1) boot: x', 'W (2) panic: y']) {
    assert.equal(parseEspLogLine(text).parsed, false, text);
    assert.equal(parseEspLogLine(text).message, text);
  }
});

test('esp-log: parses arrays and strips ANSI from TAG', () => {
  const parsed = parseEspLog([
    { text: 'I (1) \u001b[31mAPP\u001b[0m: hello' },
    'W (2) NET: retry',
    { text: 'not parsed' },
  ]);

  assert.equal(parsed[0].tag, 'APP');
  assert.equal(parsed[0].message, 'hello');
  assert.equal(parsed[1].level, 'W');
  assert.equal(parsed[2].parsed, false);
});

test('esp-log: normalizes level names and letters', () => {
  assert.equal(normalizeLevel('info'), 'I');
  assert.equal(normalizeLevel('Warn'), 'W');
  assert.equal(normalizeLevel('error'), 'E');
  assert.equal(normalizeLevel('DEBUG'), 'D');
  assert.equal(normalizeLevel('verbose'), 'V');
  assert.equal(normalizeLevel('I'), 'I');
  assert.equal(normalizeLevel('nope'), null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeReact, loadEntry } from './client-harness.mjs';
import { parseEspLogLine as hostParseEspLogLine, parseEspLog as hostParseEspLog } from '../host/esp-log.js';

/**
 * The Client no longer carries its own ESP-IDF parser: `client.js` embeds a
 * generated copy of `host/esp-log.js`. This test proves the two behave the
 * same at runtime, so the panel and the `serial_log` tool cannot disagree.
 */
const CASES = [
  'I (12345) WIFI: connected',
  'E (7) HTTP: request failed: timeout',
  'W (0) BOOT: starting up',
  'D (99) APP: debug line',
  'V (1) TAG: verbose',
  'no level prefix at all',
  'bootloader: second stage',
  'I (12) boot: lowercase reserved tag',
  'I (13) PANIC: reserved tag',
  'I (14) : empty tag',
  '\u001b[32mI\u001b[0m (12345) \u001b[33mTAG\u001b[0m: \u001b[31mmessage\u001b[0m',
  '',
  'I (0) ZERO: timestamp zero',
  'I (16) COLON: a: b: c',
];

function clientParser() {
  const { entry } = loadEntry();
  return entry.factory(() => fakeReact);
}

// The Client factory runs in a `vm` context, so its plain objects carry that
// realm's Object.prototype. Compare structure, not realm identity.
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

test('client.js parser matches host/esp-log.js on the shared fixture table', () => {
  const plugin = clientParser();
  for (const line of CASES) {
    assert.deepEqual(
      plain(plugin.parseEspLogLine(line)),
      plain(hostParseEspLogLine(line)),
      `parser disagreement on: ${JSON.stringify(line)}`,
    );
  }
});

test('client.js parser handles non-string input the same way as the Host', () => {
  const plugin = clientParser();
  for (const value of [null, undefined, 42, { text: 'I (1) OBJ: value' }]) {
    assert.deepEqual(
      plain(plugin.parseEspLogLine(value)),
      plain(hostParseEspLogLine(value)),
      `parser disagreement on: ${String(value)}`,
    );
  }
});

test('client.js parseEspLog matches the Host for arrays and strings', () => {
  const plugin = clientParser();
  assert.deepEqual(plain(plugin.parseEspLog(CASES)), plain(hostParseEspLog(CASES)));
  assert.deepEqual(
    plain(plugin.parseEspLog([{ text: 'I (5) T: via object' }, 'plain'])),
    plain(hostParseEspLog([{ text: 'I (5) T: via object' }, 'plain'])),
  );
});

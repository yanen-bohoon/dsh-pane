import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CLIENT_PATH, ESP_LOG_SOURCE, renderEspLogBlock } from '../scripts/sync-esp-log.mjs';

test('client.js embeds an exact copy of host/esp-log.js', () => {
  const source = readFileSync(ESP_LOG_SOURCE, 'utf8');
  const client = readFileSync(CLIENT_PATH, 'utf8');

  assert.ok(
    client.includes(renderEspLogBlock(source)),
    'client.js esp-log block is stale — run: node scripts/sync-esp-log.mjs',
  );

  const sha256 = createHash('sha256').update(source).digest('hex');
  assert.ok(
    client.includes(`src="host/esp-log.js" sha256="${sha256}"`),
    'client.js esp-log block records a stale source hash — run: node scripts/sync-esp-log.mjs',
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIENT_REGIONS, buildClient } from '../scripts/build-client.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('client.js generated regions match their client-src sources', () => {
  const contents = readFileSync(path.join(root, 'client.js'), 'utf8');
  const sources = new Map();
  for (const region of CLIENT_REGIONS) {
    sources.set(region.id, readFileSync(path.join(root, region.file), 'utf8'));
  }

  const { changed } = buildClient(contents, sources);

  assert.deepEqual(
    changed,
    [],
    `stale generated regions: ${changed.join(', ')} — run node scripts/build-client.mjs`,
  );
});

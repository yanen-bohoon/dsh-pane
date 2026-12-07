import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIENT_REGIONS, buildClient, inspectClientBundle } from '../scripts/build-client.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readBundle() {
  return readFileSync(path.join(root, 'client.js'), 'utf8');
}

function describe(violations) {
  return violations.map(violation => `[${violation.check}] ${violation.detail}`).join('\n');
}

test('client.js generated regions match their client-src sources', () => {
  const contents = readBundle();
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

test('client.js keeps the generated-region seam one-way', () => {
  const { violations } = inspectClientBundle(readBundle());

  assert.deepEqual(
    violations,
    [],
    `generated regions may not read the hand-written half, and no factory-scope name may be declared twice:\n${describe(violations)}`,
  );
});

test('the seam guard reports a generated region that redeclares a hand-written name', () => {
  const bundle = [
    '  factory() {',
    '    function shared() {}',
    '    // @client-src:demo',
    '    function shared() {}',
    '    // @client-src:end',
    '  }',
  ].join('\n');

  const { violations } = inspectClientBundle(bundle);

  assert.equal(violations.length, 1, describe(violations));
  assert.equal(violations[0].check, 'duplicate-declaration');
  assert.match(violations[0].detail, /shared/);
});

test('the seam guard reports two regions declaring the same name', () => {
  const bundle = [
    '  factory() {',
    '    // @client-src:first',
    '    function shared() {}',
    '    // @client-src:end',
    '    // @client-src:second',
    '    function shared() {}',
    '    // @client-src:end',
    '  }',
  ].join('\n');

  const { violations } = inspectClientBundle(bundle);

  assert.equal(violations.length, 1, describe(violations));
  assert.equal(violations[0].check, 'duplicate-declaration');
});

test('the seam guard reports a generated region that reads a hand-written symbol', () => {
  const bundle = [
    '  factory() {',
    '    function helperOnlyHere() {}',
    '    // @client-src:demo',
    '    function usesIt() { return helperOnlyHere(); }',
    '    // @client-src:end',
    '  }',
  ].join('\n');

  const { violations } = inspectClientBundle(bundle);

  assert.equal(violations.length, 1, describe(violations));
  assert.equal(violations[0].check, 'generated-reads-hand-written');
  assert.match(violations[0].detail, /helperOnlyHere/);
});

test('the seam guard reports a class field whose initializer reads a hand-written symbol', () => {
  // A class field defines a property, not a binding, so the initializer still
  // reads the outer `copyText`. The fix is to rename one of them; that is what
  // `copyLogText` needed on the real bundle.
  const bundle = [
    '  factory() {',
    '    function copyText(value) { return value; }',
    '    // @client-src:demo',
    '    class Model {',
    '      copyText = (value) => copyText(value);',
    '    }',
    '    // @client-src:end',
    '  }',
  ].join('\n');

  const { violations } = inspectClientBundle(bundle);

  assert.equal(violations.length, 1, describe(violations));
  assert.equal(violations[0].check, 'generated-reads-hand-written');
});

test('the seam guard treats the generated esp-log block as generated', () => {
  const bundle = [
    '  factory() {',
    '    // @esp-log:generated src="host/esp-log.js"',
    '    const ESP_LEVELS = Object.freeze([\'I\']);',
    '    // @esp-log:end',
    '    // @client-src:demo',
    '    function levelCount() { return ESP_LEVELS.length; }',
    '    // @client-src:end',
    '  }',
  ].join('\n');

  const { violations } = inspectClientBundle(bundle);

  assert.deepEqual(violations, [], describe(violations));
});

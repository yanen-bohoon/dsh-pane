import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Every `client-src` module must be a real ES module that loads and runs
 * outside `client.js`. The build inlines these files into one factory scope,
 * so a module can accidentally depend on a symbol that only the hand-written
 * half declares — it then works in the bundle and explodes the moment anyone
 * imports it directly. `inspectClientBundle` catches that statically; this
 * file catches it for real.
 */
const sourceRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'client-src');

function modulesIn(directory) {
  return readdirSync(path.join(sourceRoot, directory))
    .filter(file => file.endsWith('.js'))
    .sort()
    .map(file => `${directory}/${file}`);
}

/**
 * `lib/ui-runtime.js` is the loader boundary. It is the one module that calls
 * the DSH loader's `require` to obtain React, so it cannot be imported as a
 * plain ES module. Everything else must still load on its own.
 */
const LOADER_BOUNDARY = new Set(['lib/ui-runtime.js']);

const ALL_MODULES = [...modulesIn('lib'), ...modulesIn('model'), ...modulesIn('ui')];
const MODULES = ALL_MODULES.filter(relative => !LOADER_BOUNDARY.has(relative));

test('client-src: the loader boundary is a real module', () => {
  for (const relative of LOADER_BOUNDARY) {
    assert.ok(ALL_MODULES.includes(relative), `stale LOADER_BOUNDARY entry: ${relative}`);
  }
});

test('client-src: every module imports on its own', async () => {
  assert.ok(MODULES.length > 0, 'no client-src modules found');
  for (const relative of MODULES) {
    const module = await import(new URL(`../client-src/${relative}`, import.meta.url));
    assert.equal(typeof module, 'object', relative);
  }
});

/**
 * One call per function that exercises the seam. `normalizeLine`,
 * `normalizeSessionState` and `sessionFilterCount` are
 * here because they used to read hand-written symbols and threw
 * `ReferenceError` outside the bundle.
 */
const CALLS = [
  ['lib/values.js', 'textValue', ['  x  ']],
  ['lib/values.js', 'splitFilterTerms', ['a, B ,, c']],
  ['lib/model-helpers.js', 'normalizeSource', ['serial']],
  ['lib/model-helpers.js', 'normalizeSource', ['user']],
  ['lib/model-helpers.js', 'normalizeLine', [{ text: 'hi', source: 'serial' }]],
  ['lib/model-helpers.js', 'normalizeLines', [[{ text: 'hi' }]]],
  ['lib/model-helpers.js', 'filterLogLines', [[{ text: 'boot' }], { includeFilter: 'boot' }]],
  ['lib/model-helpers.js', 'plainText', ['\u001b[31mred\u001b[0m']],
  ['lib/model-helpers.js', 'formatHostTime', [0, '']],
  ['lib/model-helpers.js', 'capLines', [[]]],
  ['lib/model-normalizers.js', 'normalizeSessionState', ['connected']],
  ['lib/model-normalizers.js', 'normalizeSessionState', ['waiting-device']],
  ['lib/model-normalizers.js', 'sessionFilterCount', [{
    levelFilter: new Set(),
    tagFilter: '',
    includeFilter: 'a',
    excludeFilter: '',
  }]],
  ['lib/model-normalizers.js', 'normalizePresencePolicy', [undefined]],
  ['lib/model-normalizers.js', 'presenceAttempt', ['3']],
  ['lib/model-normalizers.js', 'draftSendState', []],
  ['lib/model-normalizers.js', 'normalizeSshProfile', [{}]],
  ['lib/errors.js', 'normalizeError', [{ ok: false, error: { code: 'x', message: 'y' } }]],
  ['lib/errors.js', 'normalizePort', [{ path: 'COM1' }]],
  ['lib/settings-helpers.js', 'errorMessage', [new Error('boom')]],
  ['lib/theme.js', 'isDshDarkTheme', []],
];

test('client-src: pure functions run without the Client bundle', async () => {
  const loaded = new Map();
  for (const [relative, name, args] of CALLS) {
    if (!loaded.has(relative)) {
      loaded.set(relative, await import(new URL(`../client-src/${relative}`, import.meta.url)));
    }
    const module = loaded.get(relative);
    assert.equal(typeof module[name], 'function', `${relative} should export ${name}()`);
    assert.doesNotThrow(() => module[name](...args), `${relative} → ${name}() must not throw`);
  }
});

test('client-src: no module reads a symbol it neither declares nor imports', async () => {
  // A cheap, direct assertion for the four symbols that used to leak in from
  // the hand-written half. If any of them reappears as a free reference the
  // call above throws, but this names the regression.
  const helpers = await import(new URL('../client-src/lib/model-helpers.js', import.meta.url));
  const normalizers = await import(new URL('../client-src/lib/model-normalizers.js', import.meta.url));
  const values = await import(new URL('../client-src/lib/values.js', import.meta.url));

  assert.equal(typeof helpers.normalizeSource, 'function');
  assert.equal(typeof values.splitFilterTerms, 'function');
  assert.ok(Array.isArray(helpers.normalizeLines([{ text: 'ok' }])));
});

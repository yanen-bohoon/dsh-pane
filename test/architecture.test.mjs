import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Structural guards for docs/ARCHITECTURE.md.
 *
 * These are the rules a reviewer would otherwise have to remember. Each one is
 * cheap to check and expensive to notice by eye, which is exactly why it lives
 * here and not in a style guide.
 */

const ROOT = path.resolve(import.meta.dirname, '..');

/** The stable core: no npm packages, no Node builtins, no adapters. */
const L0_MODULES = Object.freeze([
  'host/line-assembler.js',
  'host/log-ring-buffer.js',
  'host/esp-log.js',
  'host/operation-result.js',
  'host/ssh-failure.js',
  'host/ssh-options.js',
  'host/project-scope.js',
  'host/terminal-keys.js',
  'host/terminal-text.js',
  'host/terminal-wait.js',
  'host/terminal-shell-integration.js',
  'host/terminal-input-arbiter.js',
  'host/data-batcher.js',
  'host/serial-open-options.js',
]);

/**
 * Host modules the Client half is allowed to import by source path. Growing
 * this list is an architecture decision: update docs/ARCHITECTURE.md with it.
 *
 * `host/terminal-keys.js` is here because it is a generated region, not a Host
 * module the Client reaches into: the build inlines it into `client.js`, so the
 * import is stripped exactly like a `client-src` one.
 */
const SHARED_KERNEL = Object.freeze(['host/esp-log.js', 'host/terminal-keys.js', 'host/project-scope.js']);

const toPosix = (value) => value.split(path.sep).join('/');
const relOf = (absolute) => toPosix(path.relative(ROOT, absolute));

function listSource(dir, extensions = /\.(js|mjs)$/) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) found.push(...listSource(full, extensions));
    else if (extensions.test(name)) found.push(full);
  }
  return found;
}

const IMPORT_RE = /^\s*(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]/gm;
const BARE_IMPORT_RE = /^\s*import\s+['"]([^'"]+)['"]/gm;
const DYNAMIC_IMPORT_RE = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Import specifiers of one file, with block comments removed first. */
function importsOf(file) {
  const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const specs = [];
  for (const re of [IMPORT_RE, BARE_IMPORT_RE, DYNAMIC_IMPORT_RE]) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(text)) !== null) specs.push(match[1]);
  }
  return specs;
}

const hostFiles = () => listSource(path.join(ROOT, 'host'));
const clientFiles = () => listSource(path.join(ROOT, 'client-src'));
const scriptFiles = () => listSource(path.join(ROOT, 'scripts'));

test('architecture: host/ never imports client-src/', () => {
  const offenders = [];
  for (const file of hostFiles()) {
    for (const spec of importsOf(file)) {
      if (!spec.startsWith('.')) continue;
      const target = relOf(path.resolve(path.dirname(file), spec));
      if (target.startsWith('client-src/')) offenders.push(`${relOf(file)} -> ${target}`);
    }
  }
  assert.deepEqual(offenders, [], 'the Host half owns the capability and must not depend on the UI');
});

test('architecture: client-src/ reaches host/ only through the shared kernel', () => {
  const offenders = [];
  for (const file of clientFiles()) {
    for (const spec of importsOf(file)) {
      if (!spec.startsWith('.')) continue;
      const target = relOf(path.resolve(path.dirname(file), spec));
      if (!target.startsWith('host/')) continue;
      if (!SHARED_KERNEL.includes(target)) offenders.push(`${relOf(file)} -> ${target}`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `allowed shared kernel: ${SHARED_KERNEL.join(', ')}; add to the list and to docs/ARCHITECTURE.md if this is deliberate`,
  );
});

test('architecture: the L0 core imports only other L0 modules', () => {
  const offenders = [];
  for (const modulePath of L0_MODULES) {
    for (const spec of importsOf(path.join(ROOT, modulePath))) {
      if (!spec.startsWith('.')) {
        offenders.push(`${modulePath} -> ${spec} (external package)`);
        continue;
      }
      const target = relOf(path.resolve(ROOT, path.dirname(modulePath), spec));
      if (!L0_MODULES.includes(target)) offenders.push(`${modulePath} -> ${target} (outside L0)`);
    }
  }
  assert.deepEqual(offenders, [], 'a core that knows an adapter is no longer a core');
});

test('architecture: scripts/ never imports client-src/', () => {
  const offenders = [];
  for (const file of scriptFiles()) {
    for (const spec of importsOf(file)) {
      if (!spec.startsWith('.')) continue;
      const target = relOf(path.resolve(path.dirname(file), spec));
      if (target.startsWith('client-src/')) offenders.push(`${relOf(file)} -> ${target}`);
    }
  }
  assert.deepEqual(offenders, [], 'build scripts read files; they do not link the two halves');
});

test('architecture: every client-src module is registered in the build REGIONS table', () => {
  const buildScript = readFileSync(path.join(ROOT, 'scripts/build-client.mjs'), 'utf8');
  const unregistered = clientFiles()
    .map(relOf)
    .filter((modulePath) => !buildScript.includes(`'${modulePath}'`));
  assert.deepEqual(unregistered, [], 'a module that is not registered never reaches client.js');
});

test('architecture: host/ never imports scripts/', () => {
  const offenders = [];
  for (const file of hostFiles()) {
    for (const spec of importsOf(file)) {
      if (!spec.startsWith('.')) continue;
      const target = relOf(path.resolve(path.dirname(file), spec));
      if (target.startsWith('scripts/')) offenders.push(`${relOf(file)} -> ${target}`);
    }
  }
  assert.deepEqual(offenders, [], 'product code must not depend on development scripts');
});

/**
 * The Client half shares one factory scope, so a region can read another
 * region's symbol without importing it and nothing complains. This rebuilds the
 * dependency graph from the sources and requires every borrowed name to be
 * imported, which is what makes the graph readable and the modules testable on
 * their own.
 */
const AMBIENT_REGION = 'client-src/lib/ui-runtime.js';

const KEYWORDS = new Set(('await async break case catch class const continue debugger default delete do else export ' +
  'extends false finally for from function get if import in instanceof let new null of return set static super switch ' +
  'this throw true try typeof undefined var void while with yield').split(' '));

const GLOBALS = new Set(('Array ArrayBuffer BigInt Boolean Buffer CustomEvent DataView Date Error Event Float64Array ' +
  'Function Headers Infinity Intl JSON KeyboardEvent Map Math MouseEvent MutationObserver NaN Number Object Promise Proxy ' +
  'RangeError Reflect RegExp Request ResizeObserver Response Set String Symbol TextDecoder TextEncoder TypeError URL ' +
  'URLSearchParams Uint8Array WeakMap WeakSet WebSocket alert atob btoa cancelAnimationFrame clearInterval clearTimeout ' +
  'confirm console crypto decodeURIComponent document encodeURIComponent fetch getComputedStyle globalThis isFinite ' +
  'isNaN localStorage matchMedia navigator parseFloat parseInt performance process prompt queueMicrotask ' +
  'requestAnimationFrame require sessionStorage setInterval setTimeout structuredClone window').split(' '));

const DECLARATION = /^(?:export\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/;

function clientRegions() {
  const buildScript = readFileSync(path.join(ROOT, 'scripts/build-client.mjs'), 'utf8');
  return [...buildScript.matchAll(/id: '([^']+)',\s*\n\s*file: '([^']+)'/g)]
    .map((match) => ({ id: match[1], file: match[2] }));
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

test('architecture: a client-src module imports every symbol it borrows', () => {
  const regions = clientRegions();
  const owner = new Map();
  const declaredBy = new Map();
  for (const region of regions) {
    const names = new Set();
    for (const line of stripComments(readFileSync(path.join(ROOT, region.file), 'utf8')).split('\n')) {
      const match = DECLARATION.exec(line);
      if (match) names.add(match[1]);
    }
    declaredBy.set(region.id, names);
    for (const name of names) if (!owner.has(name)) owner.set(name, region.id);
  }
  const ambient = declaredBy.get('lib/ui-runtime') ?? new Set();

  const offenders = [];
  for (const region of regions) {
    const text = stripComments(readFileSync(path.join(ROOT, region.file), 'utf8'));
    const imported = new Set([...text.matchAll(/^import\s*\{([^}]*)\}\s*from/gm)]
      .flatMap((match) => match[1].split(',').map((part) => part.trim().split(/\s+as\s+/).pop()))
      .filter(Boolean));
    const local = declaredBy.get(region.id);
    // `x.y` is a property, `{ x: ... }` is a key — neither is a binding.
    const masked = text.replace(/\.[A-Za-z_$][\w$]*/g, '.').replace(/([A-Za-z_$][\w$]*)\s*:/g, ':');
    for (const match of masked.matchAll(/\b([A-Za-z_$][\w$]*)\b/g)) {
      const name = match[1];
      if (KEYWORDS.has(name) || GLOBALS.has(name) || local.has(name) || imported.has(name)) continue;
      if (ambient.has(name)) continue;
      const target = owner.get(name);
      if (target === undefined || target === region.id) continue;
      offenders.push(`${region.file} uses "${name}" from ${target} without importing it`);
    }
  }
  assert.deepEqual([...new Set(offenders)], [], 'add the import (the build strips it; the graph needs it)');
});

test('architecture: the loader boundary is the only ambient module', () => {
  const regions = clientRegions();
  const ambientCandidates = regions.filter((region) => region.file === AMBIENT_REGION);
  assert.equal(ambientCandidates.length, 1, 'lib/ui-runtime must be a build region');
});

test('architecture: the project-scope rule lives only in project-scope.js', () => {
  const offenders = [];
  for (const file of hostFiles()) {
    const relative = relOf(file);
    if (relative === 'host/project-scope.js') continue;
    const source = readFileSync(file, 'utf8');
    if (source.includes("'io-workbench-default'")) offenders.push(`${relative} repeats DEFAULT_PROJECT_KEY`);
    if (source.includes('RESERVED_PROJECT_KEYS')) offenders.push(`${relative} repeats the reserved-key set`);
  }
  assert.deepEqual(
    offenders,
    [],
    'import from host/project-scope.js instead of restating what a project key is',
  );
});

test('architecture: session kind is asked of the registry, never sniffed off a session', () => {
  const source = readFileSync(path.join(ROOT, 'host/serial-service.js'), 'utf8');
  assert.ok(
    source.includes("from './session-registry.js'"),
    'SerialLogService must own its sessions through SessionRegistry',
  );
  const banned = /#is\w*Session\s*\(/g;
  const found = [...source.matchAll(banned)].map((match) => match[0]);
  assert.deepEqual(
    found,
    [],
    'a per-call-site "is this an SSH session?" predicate is what SessionRegistry replaced; add a kind instead',
  );
});

test('architecture: the documented L0 list matches the real core', () => {
  const doc = readFileSync(path.join(ROOT, 'docs/ARCHITECTURE.md'), 'utf8');
  const missing = L0_MODULES
    .map((modulePath) => path.basename(modulePath, '.js'))
    .filter((name) => !doc.includes(`\`${name}\``));
  assert.deepEqual(missing, [], 'docs/ARCHITECTURE.md must list every L0 module');
});

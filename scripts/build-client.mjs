import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const clientPath = path.join(root, 'client.js');

/**
 * Generated client regions. The Client module is a single file loaded by the
 * DSH module loader, so real source modules are inlined at build time instead
 * of imported at runtime. Never edit a region between its markers by hand:
 * run `node scripts/build-client.mjs`.
 */
export const CLIENT_REGIONS = Object.freeze([
  Object.freeze({
    id: 'lib/model-constants-early',
    file: 'client-src/lib/model-constants-early.js',
  }),
  Object.freeze({
    id: 'lib/settings-constants',
    file: 'client-src/lib/settings-constants.js',
  }),
  Object.freeze({
    id: 'lib/errors',
    file: 'client-src/lib/errors.js',
  }),
  Object.freeze({
    id: 'lib/values',
    file: 'client-src/lib/values.js',
  }),
  Object.freeze({
    id: 'lib/snapshots',
    file: 'client-src/lib/snapshots.js',
  }),
  Object.freeze({
    id: 'lib/settings-helpers',
    file: 'client-src/lib/settings-helpers.js',
  }),
  Object.freeze({
    id: 'lib/model-constants',
    file: 'client-src/lib/model-constants.js',
  }),
  Object.freeze({
    id: 'lib/model-helpers',
    file: 'client-src/lib/model-helpers.js',
  }),
  Object.freeze({
    id: 'lib/model-normalizers',
    file: 'client-src/lib/model-normalizers.js',
  }),
  Object.freeze({
    id: 'lib/ssh-terminal-viewport-constants',
    file: 'client-src/lib/ssh-terminal-viewport-constants.js',
  }),
  Object.freeze({
    id: 'model/ssh-terminal-viewport',
    file: 'client-src/model/ssh-terminal-viewport.js',
  }),
  Object.freeze({
    id: 'model/serial-log-settings-store',
    file: 'client-src/model/serial-log-settings-store.js',
  }),
  Object.freeze({
    id: 'model/serial-log-history-store',
    file: 'client-src/model/serial-log-history-store.js',
  }),
  Object.freeze({
    id: 'model/port-list-model',
    file: 'client-src/model/port-list-model.js',
  }),
  Object.freeze({
    id: 'host/terminal-keys',
    file: 'host/terminal-keys.js',
  }),
  Object.freeze({
    id: 'model/serial-log-model',
    file: 'client-src/model/serial-log-model.js',
  }),
  Object.freeze({
    id: 'model/ssh-terminal-model',
    file: 'client-src/model/ssh-terminal-model.js',
  }),
]);

const OPEN = id => `    // @client-src:${id}`;
const CLOSE = '    // @client-src:end';

/**
 * Strip module syntax and indent for inlining into the Client factory scope.
 *
 * @param {string} source
 * @returns {string[]}
 */
export function renderRegion(source) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inImport = false;
  for (const line of lines) {
    if (inImport) {
      if (line.trimEnd().endsWith(';')) inImport = false;
      continue;
    }
    if (line.startsWith('import ')) {
      if (!line.trimEnd().endsWith(';')) inImport = true;
      continue;
    }
    const stripped = line.startsWith('export ') ? line.slice('export '.length) : line;
    out.push(stripped === '' ? '' : `    ${stripped}`);
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out;
}

/**
 * Fill every generated region in the Client bundle.
 *
 * @param {string} contents
 * @param {Map<string, string>} sources region id -> module source
 * @returns {{ contents: string, changed: string[] }}
 */
export function buildClient(contents, sources) {
  const lines = contents.replace(/\r\n/g, '\n').split('\n');
  const changed = [];
  for (const region of CLIENT_REGIONS) {
    const source = sources.get(region.id);
    if (source === undefined) throw new Error(`missing source for region ${region.id}`);
    const openIndex = lines.indexOf(OPEN(region.id));
    if (openIndex < 0) throw new Error(`missing marker for region ${region.id}`);
    const closeIndex = lines.indexOf(CLOSE, openIndex + 1);
    if (closeIndex < 0) throw new Error(`missing closing marker after region ${region.id}`);
    const rendered = renderRegion(source);
    const current = lines.slice(openIndex + 1, closeIndex);
    if (current.join('\n') !== rendered.join('\n')) changed.push(region.id);
    lines.splice(openIndex + 1, closeIndex - openIndex - 1, ...rendered);
  }
  return { contents: lines.join('\n'), changed };
}

function readSources() {
  const sources = new Map();
  for (const region of CLIENT_REGIONS) {
    sources.set(region.id, fs.readFileSync(path.join(root, region.file), 'utf8'));
  }
  return sources;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const current = fs.readFileSync(clientPath, 'utf8');
  const { contents, changed } = buildClient(current, readSources());
  if (changed.length === 0) {
    console.log('client.js generated regions already up to date');
  } else {
    fs.writeFileSync(clientPath, contents);
    console.log(`client.js rebuilt: ${changed.join(', ')}`);
  }
}

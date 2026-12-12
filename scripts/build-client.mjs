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
    id: 'lib/i18n',
    file: 'client-src/lib/i18n.js',
  }),
  Object.freeze({
    id: 'lib/ui-runtime',
    file: 'client-src/lib/ui-runtime.js',
  }),
  Object.freeze({
    id: 'lib/panel-css',
    file: 'client-src/lib/panel-css.js',
  }),
  Object.freeze({
    id: 'lib/no-model',
    file: 'client-src/lib/no-model.js',
  }),
  Object.freeze({
    id: 'lib/error-copy',
    file: 'client-src/lib/error-copy.js',
  }),
  Object.freeze({
    id: 'lib/text',
    file: 'client-src/lib/text.js',
  }),
  Object.freeze({
    id: 'lib/log-viewport',
    file: 'client-src/lib/log-viewport.js',
  }),
  Object.freeze({
    id: 'lib/log-copy',
    file: 'client-src/lib/log-copy.js',
  }),
  Object.freeze({
    id: 'ui/glyphs',
    file: 'client-src/ui/glyphs.js',
  }),
  Object.freeze({
    id: 'ui/log-view',
    file: 'client-src/ui/log-view.js',
  }),
  Object.freeze({
    id: 'ui/terminal-runtime',
    file: 'client-src/ui/terminal-runtime.js',
  }),
  Object.freeze({
    id: 'ui/terminal-input',
    file: 'client-src/ui/terminal-input.js',
  }),
  Object.freeze({
    id: 'ui/ui-state',
    file: 'client-src/ui/ui-state.js',
  }),
  Object.freeze({
    id: 'ui/terminal-view',
    file: 'client-src/ui/terminal-view.js',
  }),
  Object.freeze({
    id: 'ui/sheets',
    file: 'client-src/ui/sheets.js',
  }),
  Object.freeze({
    id: 'ui/cards',
    file: 'client-src/ui/cards.js',
  }),
  Object.freeze({
    id: 'ui/panel',
    file: 'client-src/ui/panel.js',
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
    id: 'lib/theme',
    file: 'client-src/lib/theme.js',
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
    id: 'model/serial-log-deleted-ledger',
    file: 'client-src/model/serial-log-deleted-ledger.js',
  }),
  Object.freeze({
    id: 'model/serial-log-device-store',
    file: 'client-src/model/serial-log-device-store.js',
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
    id: 'host/project-scope',
    file: 'host/project-scope.js',
  }),
  Object.freeze({
    id: 'model/card-layout-state',
    file: 'client-src/model/card-layout-state.js',
  }),
  Object.freeze({
    id: 'model/ssh-profile-model',
    file: 'client-src/model/ssh-profile-model.js',
  }),
  Object.freeze({
    id: 'model/archive-viewer-model',
    file: 'client-src/model/archive-viewer-model.js',
  }),
  Object.freeze({
    id: 'model/history-browser-model',
    file: 'client-src/model/history-browser-model.js',
  }),
  Object.freeze({
    id: 'model/session-view',
    file: 'client-src/model/session-view.js',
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
 * Words that are never a reference to a generated symbol: JavaScript keywords,
 * literals, and the globals the Client half is allowed to touch.
 */
const NOT_REFERENCES = new Set([
  'await', 'async', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for',
  'from', 'function', 'get', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null',
  'of', 'return', 'set', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try',
  'typeof', 'undefined', 'var', 'void', 'while', 'with', 'yield',
  'Array', 'ArrayBuffer', 'AbortController', 'AbortSignal', 'BigInt', 'Boolean', 'Buffer',
  'CustomEvent', 'DataView', 'Date', 'Error', 'Event', 'Float64Array', 'Function', 'Headers',
  'Infinity', 'Intl', 'JSON', 'KeyboardEvent', 'Map', 'Math', 'MouseEvent', 'MutationObserver',
  'NaN', 'Number', 'Object', 'Promise', 'Proxy', 'RangeError', 'Reflect', 'RegExp', 'Request',
  'ResizeObserver', 'Response', 'Set', 'String', 'Symbol', 'TextDecoder', 'TextEncoder',
  'TypeError', 'URL', 'URLSearchParams', 'Uint8Array', 'WeakMap', 'WeakSet', 'WebSocket',
  'alert', 'atob', 'btoa', 'cancelAnimationFrame', 'clearInterval', 'clearTimeout', 'confirm',
  'console', 'crypto', 'decodeURIComponent', 'document', 'encodeURIComponent', 'fetch',
  'getComputedStyle', 'globalThis', 'isFinite', 'isNaN', 'localStorage', 'matchMedia',
  'navigator', 'parseFloat', 'parseInt', 'performance', 'process', 'prompt', 'queueMicrotask',
  'requestAnimationFrame', 'sessionStorage', 'setInterval', 'setTimeout', 'structuredClone',
  'window',
]);

/** Replace string literals and comments so they cannot look like references. */
function maskNonCode(text) {
  let out = '';
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index += 1;
      continue;
    }
    if (char === '/' && text[index + 1] === '*') {
      index += 2;
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index += 1;
      index += 2;
      out += ' ';
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      const quote = char;
      index += 1;
      while (index < text.length && text[index] !== quote) {
        if (text[index] === '\\') index += 1;
        index += 1;
      }
      index += 1;
      out += ' ';
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}

/**
 * Names a line declares at factory scope. Regions are indented four spaces by
 * `renderRegion`, so anything deeper belongs to a nested block or a class body
 * (a class field is not a factory-scope binding).
 */
function factoryDeclarationOf(line) {
  const match = /^ {0,4}(?:export\s+)?(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/.exec(line);
  return match === null ? null : match[1];
}

/** Every identifier in `text` that is not a property access and not a keyword. */
function referencedIdentifiers(text) {
  const masked = maskNonCode(text);
  const names = new Set();
  const pattern = /(^|[^.\w$])([A-Za-z_$][\w$]*)/gm;
  let match;
  while ((match = pattern.exec(masked)) !== null) {
    if (!NOT_REFERENCES.has(match[2])) names.add(match[2]);
  }
  return names;
}

/**
 * Split the Client bundle into its generated regions and the hand-written code
 * that surrounds them. The `@esp-log` block is generated by
 * `scripts/sync-esp-log.mjs`, so it counts as generated too: a region may read
 * it, and a client-src module that redeclared its symbols would collide.
 *
 * @param {string} contents
 * @returns {{ hand: string[], generated: { id: string, lines: string[], startLine: number }[] }}
 */
export function splitClientBundle(contents) {
  const lines = contents.replace(/\r\n/g, '\n').split('\n');
  const hand = [];
  const generated = [];
  let current = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (current !== null) {
      const closes = current.kind === 'src' ? CLOSE === line : /^ {4}\/\/ @esp-log:end/.test(line);
      if (closes) {
        current = null;
        continue;
      }
      current.lines.push(line);
      continue;
    }
    const sourceRegion = /^ {4}\/\/ @client-src:(?!end$)(\S+)\s*$/.exec(line);
    if (sourceRegion !== null) {
      current = { kind: 'src', id: sourceRegion[1], lines: [], startLine: index + 1 };
      generated.push(current);
      continue;
    }
    if (/^ {4}\/\/ @esp-log:generated/.test(line)) {
      current = { kind: 'esp', id: 'esp-log', lines: [], startLine: index + 1 };
      generated.push(current);
      continue;
    }
    hand.push(line);
  }
  return { hand, generated };
}

/**
 * Structural guards for the generated-region seam. `CONTEXT.md` states the
 * direction: the hand-written half may read generated symbols, generated
 * regions may not read hand-written ones. These two checks make that a build
 * failure instead of a convention.
 *
 * @param {string} contents Client bundle.
 * @returns {{ violations: { check: string, detail: string }[], declarations: number }}
 */
export function inspectClientBundle(contents) {
  const { hand, generated } = splitClientBundle(contents);
  const violations = [];

  const handDeclared = new Map();
  for (const line of hand) {
    const name = factoryDeclarationOf(line);
    if (name !== null && !handDeclared.has(name)) handDeclared.set(name, line.trim());
  }

  const owner = new Map();
  for (const region of generated) {
    for (const line of region.lines) {
      const name = factoryDeclarationOf(line);
      if (name === null) continue;
      if (handDeclared.has(name)) {
        violations.push({
          check: 'duplicate-declaration',
          detail: `"${name}" is declared by the hand-written half and by ${region.id}; the generated copy silently wins`,
        });
        continue;
      }
      if (owner.has(name)) {
        violations.push({
          check: 'duplicate-declaration',
          detail: `"${name}" is declared by ${owner.get(name)} and ${region.id}; the later one silently wins`,
        });
        continue;
      }
      owner.set(name, region.id);
    }
  }

  for (const region of generated) {
    if (region.id === 'esp-log') continue;
    const declared = new Set();
    for (const line of region.lines) {
      const name = factoryDeclarationOf(line);
      if (name !== null) declared.add(name);
    }
    const refs = referencedIdentifiers(region.lines.join('\n'));
    for (const name of refs) {
      if (declared.has(name) || owner.has(name)) continue;
      if (!handDeclared.has(name)) continue;
      violations.push({
        check: 'generated-reads-hand-written',
        detail: `${region.id} reads "${name}", which only the hand-written half declares`,
      });
    }
  }

  return { violations, declarations: handDeclared.size };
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

/**
 * `readFileSync(clientPath, 'utf8')` 既不剥 BOM 也不认 UTF-16：BOM 会作为 U+FEFF 留在文本里，
 * 让「生成区已是最新」误判成真、文件原封不动；UTF-16 则连区域标记都匹配不上，只会抛一条
 * 与编码毫无关系的 `missing marker`。所以先按字节判一次，让报错直接说清是编码问题、构建修不了它。
 */
function assertClientIsUtf8Text(bytes) {
  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 'utf8 BOM'
    : bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le BOM'
      : bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf16be BOM'
        : null;
  const kind = bom ?? (bytes.includes(0) ? 'NUL 字节（多半是 UTF-16）' : null);
  if (kind === null) return;
  throw new Error(
    `client.js 不是 UTF-8 文本（检测到 ${kind}）：构建不会修编码问题。`
    + '先用 git restore -- client.js 从 git 取回快照（或手动转成无 BOM 的 UTF-8），再重跑本轮构建',
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const bytes = fs.readFileSync(clientPath);
  assertClientIsUtf8Text(bytes);
  const current = bytes.toString('utf8');
  const { contents, changed } = buildClient(current, readSources());
  if (changed.length === 0 && contents === current) {
    console.log('client.js generated regions already up to date');
  } else {
    // 生成区没变也要写回：工作副本可能被别的工具写成 CRLF，字节变了就是脏，
    // 这里统一成 UTF-8 / LF，免得下次只剩行尾噪声 diff。（BOM/UTF-16 走上面的报错分支。）
    fs.writeFileSync(clientPath, contents, 'utf8');
    console.log(changed.length === 0 ? 'client.js normalized to UTF-8 / LF' : `client.js rebuilt: ${changed.join(', ')}`);
  }

  const { violations } = inspectClientBundle(contents);
  if (violations.length > 0) {
    console.error(`\n${violations.length} seam violation(s):`);
    for (const violation of violations) console.error(`  [${violation.check}] ${violation.detail}`);
    console.error('\nGenerated regions may not read the hand-written half, and no factory-scope name may be declared twice.');
    process.exitCode = 1;
  }
}

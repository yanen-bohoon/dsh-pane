import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), 'utf8');
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

test('package.json declares the required bundle, client, exports, and files contract', () => {
  const pkg = readJson('package.json');

  assert.equal(pkg.name, '@local/dsh-serial-log');
  assert.equal(pkg.version, '0.4.0');
  assert.equal(pkg.type, 'module');

  assert.deepEqual(pkg.exports, {
    '.': './index.js',
    './client': './client.js',
    './locale/*.json': './locale/*.json',
    './icon': './icon.svg',
  });

  assert.deepEqual(pkg.files, [
    'index.js',
    'host',
    'scripts',
    'client.js',
    'cordis.patch.yml',
    'locale/*.json',
    'docs',
    'icon.svg',
  ]);

  assert.deepEqual(pkg.dsh.bundle, { patch: './cordis.patch.yml' });

  assert.equal(pkg.dsh.client.platform, 'web');
  assert.equal(pkg.dsh.client.immediately, true);
  assert.ok(Array.isArray(pkg.dsh.client.inject), 'dsh.client.inject must be an array');
  assert.ok(
    pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-connection'),
    'dsh.client.inject must include @deepseek-ai/dsh-client-connection for the RPC client',
  );
  assert.ok(
    pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'),
    'dsh.client.inject must include @deepseek-ai/dsh-client-locale for the panel locale service',
  );
  assert.ok(
    pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-layout'),
    'dsh.client.inject must include @deepseek-ai/dsh-client-ui-layout',
  );
  assert.ok(
    pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar'),
    'dsh.client.inject must include @deepseek-ai/dsh-client-ui-sidebar',
  );
});

test('cordis.patch.yml inserts the serial-log plugin row', () => {
  const yaml = read('cordis.patch.yml').replace(/\r\n/g, '\n');

  assert.match(yaml, /^- insert:\s*$/m);
  assert.match(yaml, /^\s+-\s+id: serial-log\s*$/m);
  assert.match(yaml, /^\s+name: '@local\/dsh-serial-log'\s*$/m);
  assert.match(
    yaml,
    /-\s+id: serial-log\s*\n\s+name: '@local\/dsh-serial-log'/,
    'the id and name must belong to the same inserted row',
  );
});

test('locale metadata is complete in English and Chinese and points at the detail document', () => {
  const locales = {};

  for (const locale of ['en', 'zh']) {
    const file = `locale/${locale}.json`;
    assert.ok(existsSync(path.join(root, file)), `${file} must exist`);
    const meta = readJson(file).meta;

    assert.ok(meta && typeof meta === 'object', `${file} must contain a meta object`);
    for (const field of ['title', 'description', 'detail']) {
      assert.equal(typeof meta[field], 'string', `${file} meta.${field} must be a string`);
      assert.ok(meta[field].trim().length > 0, `${file} meta.${field} must not be empty`);
    }
    assert.equal(meta.detail, 'docs/DETAIL.md', `${file} meta.detail must point at docs/DETAIL.md`);
    assert.ok(existsSync(path.join(root, meta.detail)), `${file} meta.detail target must exist`);

    locales[locale] = meta;
  }

  // A product name may be a locale-invariant brand ("dsh-pane"); the copy that
  // must actually be localized is the description.
  assert.notEqual(locales.en.description, locales.zh.description, 'English and Chinese descriptions must be localized');
});

test('icon.svg is a small, well-formed SVG asset', () => {
  const iconPath = path.join(root, 'icon.svg');
  assert.ok(existsSync(iconPath), 'icon.svg must exist');

  const size = statSync(iconPath).size;
  assert.ok(size > 0, 'icon.svg must not be empty');
  assert.ok(size < 256 * 1024, 'icon.svg must be smaller than 256 KiB');

  const svg = readFileSync(iconPath, 'utf8');
  assert.ok(svg.startsWith('<svg'), 'icon.svg must start with <svg');
  assert.match(svg, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /viewBox="0 0 36 36"/);
  assert.match(svg, /<\/svg>\s*$/);
  assert.doesNotMatch(svg, /<script\b/i, 'icon.svg must not contain scripts');
});

test('docs/DETAIL.md exists and states the read-only port-discovery scope and privacy boundary', () => {
  const detailPath = path.join(root, 'docs', 'DETAIL.md');
  assert.ok(existsSync(detailPath), 'docs/DETAIL.md must exist');

  const detail = readFileSync(detailPath, 'utf8');
  assert.ok(detail.trim().length > 0, 'docs/DETAIL.md must not be empty');
  assert.match(detail, /read-only/i, 'the document must describe the read-only port discovery');
  assert.match(detail, /port discovery/i, 'the document must describe port discovery');
  assert.match(detail, /reconnect/i, 'the document must describe native USB auto-reconnect');
  assert.match(detail, /sidebar/i, 'the document must describe the sidebar entry');
  assert.match(detail, /panel/i, 'the document must describe the global panel');
  assert.match(detail, /empty state/i, 'the document must describe the empty state');
  assert.match(detail, /not enabled/i, 'the document must state which capabilities are not enabled');
  assert.match(detail, /privacy/i, 'the document must describe privacy');
  assert.match(detail, /serial/i, 'the document must describe its serial access scope');
});

test('index.js exports the connection-injected Host plugin and its apply function', async () => {
  const moduleUrl = pathToFileURL(path.join(root, 'index.js')).href;
  const mod = await import(moduleUrl);

  assert.deepEqual(Object.keys(mod).sort(), ['apply', 'inject'], 'index.js must export apply and inject');
  assert.deepEqual(mod.inject, ['connection', 'webServer', 'credentials', 'sessions'], 'the Host plugin must inject connection, webServer and credentials');
  assert.equal(typeof mod.apply, 'function');
  assert.equal(mod.apply.length, 1, 'apply must accept the plugin context');
});

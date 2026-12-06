import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerXtermAssets, XTERM_ASSET_ROUTES } from '../host/xterm-assets.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createWebServer() {
  const routes = [];
  return {
    routes,
    register(route) {
      routes.push(route);
      return () => {
        route.disposed = true;
      };
    },
  };
}

test('xterm assets: registers exact Host routes for xterm.mjs, addon-fit.mjs, addon-search.mjs and xterm.css', async () => {
  const webServer = createWebServer();
  const cleanup = registerXtermAssets({
    webServer,
    readFile: async (path) => Buffer.from(`asset:${path}`),
    resolveAsset: (packagePath) => `/resolved/${packagePath}`,
  });

  assert.deepEqual(webServer.routes.map((route) => route.path), XTERM_ASSET_ROUTES.map((route) => route.path));
  for (const route of webServer.routes) {
    assert.equal(route.kind, 'exact');
    assert.equal(typeof route.resource, 'function');
  }

  const js = webServer.routes.find((route) => route.path.endsWith('xterm.mjs'));
  const response = await js.resource(new Request('http://localhost/serialLog/vendor/xterm.mjs'));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/javascript/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(await response.text(), 'asset:/resolved/@xterm/xterm/lib/xterm.mjs');

  const search = webServer.routes.find((route) => route.path.endsWith('addon-search.mjs'));
  assert.ok(search, 'addon-search must have its own vendor route');
  const searchResponse = await search.resource(new Request('http://localhost/serialLog/vendor/addon-search.mjs'));
  assert.equal(searchResponse.status, 200);
  assert.match(searchResponse.headers.get('content-type'), /^text\/javascript/);
  assert.equal(await searchResponse.text(), 'asset:/resolved/@xterm/addon-search/lib/addon-search.mjs');

  const css = webServer.routes.find((route) => route.path.endsWith('xterm.css'));
  const cssResponse = await css.resource(new Request('http://localhost/serialLog/vendor/xterm.css'));
  assert.match(cssResponse.headers.get('content-type'), /^text\/css/);

  cleanup();
  assert.ok(webServer.routes.every((route) => route.disposed === true));
});

test('xterm assets: missing assets return 404 and an old webServer without register is tolerated', async () => {
  const webServer = createWebServer();
  registerXtermAssets({
    webServer,
    readFile: async () => {
      throw new Error('missing');
    },
    resolveAsset: (packagePath) => packagePath,
  });
  const response = await webServer.routes[0].resource(new Request('http://localhost/serialLog/vendor/xterm.mjs'));
  assert.equal(response.status, 404);

  const noop = registerXtermAssets({ webServer: {} });
  assert.equal(typeof noop, 'function');
  noop();
});

test('xterm assets: the packaged ES modules really load and export Terminal/FitAddon/SearchAddon', async () => {
  const webServer = createWebServer();
  const cleanup = registerXtermAssets({ webServer });
  const js = webServer.routes.find((route) => route.path.endsWith('xterm.mjs'));
  const response = await js.resource(new Request('http://localhost/serialLog/vendor/xterm.mjs'));
  assert.equal(response.status, 200);
  assert.match(await response.text(), /class .*Terminal|Terminal/);
  cleanup();

  const xterm = await import(pathToFileURL(path.join(root, 'node_modules/@xterm/xterm/lib/xterm.mjs')).href);
  const fit = await import(pathToFileURL(path.join(root, 'node_modules/@xterm/addon-fit/lib/addon-fit.mjs')).href);
  const search = await import(pathToFileURL(path.join(root, 'node_modules/@xterm/addon-search/lib/addon-search.mjs')).href);
  assert.equal(typeof xterm.Terminal, 'function');
  assert.equal(typeof fit.FitAddon, 'function');
  assert.equal(typeof search.SearchAddon, 'function');

  // The addon-search release is series-matched to xterm 6; verify the public
  // loadAddon contract still accepts both addons before the Client ships them.
  const terminal = new xterm.Terminal({ scrollback: 1000 });
  terminal.loadAddon(new fit.FitAddon());
  const searchAddon = new search.SearchAddon();
  terminal.loadAddon(searchAddon);
  assert.equal(typeof searchAddon.findNext, 'function');
  assert.equal(searchAddon.findNext('missing', { incremental: false }), false);
  terminal.dispose();
});
